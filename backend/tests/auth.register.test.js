import "./test-environment.js";
import test from "node:test";
import assert from "node:assert/strict";
import { after } from "node:test";
import { connectRedis } from "../src/config/redis.js";
import { connectDatabase } from "../src/config/database.js";
import emailJob from "../src/jobs/email.job.js";
import events from "../src/events/events.js";
import controller from "../src/modules/auth/auth.controller.js";
import User from "../src/modules/users/user.model.js";
import redisClient, { disconnectRedis } from "../src/config/redis.js";
import { disconnectDatabase } from "../src/config/database.js";

async function seedAdmin() {
  return User.create({
    name: { firstName: "Seed", lastName: "Admin" },
    email: `seed-admin-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`,
    passwordHash: "test-only",
    role: "ADMIN",
    status: "ACTIVE",
  });
}

after(async () => {
  await disconnectRedis();
  await disconnectDatabase();
});

test("first registration becomes verified ACTIVE ADMIN and the next is a pending CLIENT", async () => {
  await connectDatabase();
  await connectRedis();
  assert.equal(
    await User.countDocuments({ role: "ADMIN" }),
    0,
    "test database must start without administrators",
  );
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const first = {
    firstName: "Founder",
    lastName: "User",
    email: `founder-${suffix}@example.test`,
    password: "validpassword12",
  };
  const second = {
    firstName: "Later",
    lastName: "User",
    email: `later-${suffix}@example.test`,
    password: "validpassword12",
  };
  emailJob.clearQueue();
  const register = async (body) => {
    const res = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      },
    };
    await controller.register({ body }, res, (err) => {
      if (err) throw err;
    });
    return res;
  };
  const founder = await register(first);
  assert.equal(founder.statusCode, 201);
  assert.equal(founder.body.data.role, "ADMIN");
  assert.equal(founder.body.data.status, "ACTIVE");
  assert.equal(founder.body.data.passwordHash, undefined);
  const savedFounder = await User.findById(founder.body.data.id).lean();
  assert.ok(savedFounder.emailVerifiedAt instanceof Date);
  assert.equal(emailJob.lastQueued(), null);

  const later = await register(second);
  assert.equal(later.statusCode, 201);
  assert.equal(later.body.data.role, "CLIENT");
  assert.equal(later.body.data.status, "PENDING");
  assert.equal(later.body.data.passwordHash, undefined);
  const job = emailJob.lastQueued();
  assert.equal(job.type, "EMAIL_VERIFICATION");
  assert.equal(job.payload.to, second.email);
  assert.ok(job.payload.token);
  await User.deleteMany({
    _id: { $in: [founder.body.data.id, later.body.data.id] },
  });

  const concurrentBodies = ["one", "two"].map((suffix) => ({
    firstName: suffix,
    lastName: "Concurrent",
    email: `concurrent-${suffix}-${Date.now()}@example.test`,
    password: "validpassword12",
  }));
  const [concurrentOne, concurrentTwo] = await Promise.all(
    concurrentBodies.map((body) => register(body)),
  );
  assert.deepEqual(
    [concurrentOne.statusCode, concurrentTwo.statusCode],
    [201, 201],
  );
  assert.deepEqual(
    new Set([concurrentOne.body.data.role, concurrentTwo.body.data.role]),
    new Set(["ADMIN", "CLIENT"]),
  );
  assert.equal(
    await User.countDocuments({ role: "ADMIN" }),
    1,
    "concurrent first signups must elect only one administrator",
  );
  assert.equal(
    await User.countDocuments({ status: "PENDING", role: "CLIENT" }),
    1,
  );
  await User.deleteMany({
    _id: { $in: [concurrentOne.body.data.id, concurrentTwo.body.data.id] },
  });
});

test("subsequent public registration creates PENDING CLIENT and enqueues verification", async () => {
  await connectDatabase();
  await connectRedis();
  const admin = await User.create({
    name: { firstName: "Existing", lastName: "Admin" },
    email: `seed-admin-${Date.now()}@example.test`,
    passwordHash: "test",
    role: "ADMIN",
    status: "ACTIVE",
  });
  const payload = {
    firstName: "Reg",
    lastName: "User",
    email: `reguser+${Date.now()}@example.com`,
    password: "validpassword12",
  };
  emailJob.clearQueue();
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
  await controller.register({ body: payload }, res, (err) => {
    if (err) throw err;
  });
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.data.role, "CLIENT");
  assert.equal(res.body.data.status, "PENDING");
  assert.equal(res.body.data.passwordHash, undefined);
  assert.equal(emailJob.lastQueued().type, "EMAIL_VERIFICATION");
  await User.deleteMany({
    email: { $in: [admin.email, payload.email.toLowerCase()] },
  });
});

test("AUTO_ACTIVATE_USERS creates ACTIVE client that can log in immediately", async () => {
  await connectDatabase();
  await connectRedis();
  const original = process.env.AUTO_ACTIVATE_USERS;
  let admin;
  let registered;

  try {
    process.env.AUTO_ACTIVATE_USERS = "true";
    admin = await User.create({
      name: { firstName: "Existing", lastName: "Admin" },
      email: `auto-admin-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`,
      passwordHash: "test",
      role: "ADMIN",
      status: "ACTIVE",
    });

    emailJob.clearQueue();
    const payload = {
      firstName: "Auto",
      lastName: "Activated",
      email: `auto-active-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`,
      password: "validpassword12",
    };
    const registerRes = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      },
    };

    await controller.register({ body: payload }, registerRes, (err) => {
      if (err) throw err;
    });

    assert.equal(registerRes.statusCode, 201);
    assert.equal(registerRes.body.data.role, "CLIENT");
    assert.equal(registerRes.body.data.status, "ACTIVE");
    assert.equal(emailJob.lastQueued(), null);

    registered = await User.findById(registerRes.body.data.id).lean();
    assert.equal(registered.status, "ACTIVE");
    assert.ok(registered.emailVerifiedAt instanceof Date);

    const loginRes = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      },
      cookie(name, value, options) {
        this.cookieArgs = [name, value, options];
        return this;
      },
    };
    await controller.login(
      { body: { email: payload.email, password: payload.password } },
      loginRes,
      () => {},
    );

    assert.equal(loginRes.statusCode, 200);
    assert.equal(loginRes.body.data.user.status, "ACTIVE");
  } finally {
    if (original === undefined) delete process.env.AUTO_ACTIVATE_USERS;
    else process.env.AUTO_ACTIVATE_USERS = original;
    const ids = [admin?._id, registered?._id].filter(Boolean);
    if (ids.length) await User.deleteMany({ _id: { $in: ids } });
  }
});

test("duplicate email registration rejected", async () => {
  await connectRedis();
  const email = `dup-${Date.now()}@example.com`;
  // create pre-existing user
  await User.create({
    name: { firstName: "A", lastName: "B" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const payload = {
    firstName: "X",
    lastName: "Y",
    email,
    password: "validpassword12",
  };
  const req = { body: payload };
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };
  await controller.register(req, res, () => {});
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "ACCOUNT_ALREADY_EXISTS");
  assert.equal(
    res.body.message,
    "That account already exists in the database.",
  );

  await User.deleteOne({ email });
});

test("invalid password rejected", async () => {
  await connectRedis();
  const payload = {
    firstName: "I",
    lastName: "J",
    email: `badpw-${Date.now()}@example.com`,
    password: "short",
  };
  const req = { body: payload };
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };
  await controller.register(req, res, () => {});
  assert.notStrictEqual(res.statusCode, 201);
});

test("registration rollback on Redis failure", async () => {
  const admin = await seedAdmin();
  await connectRedis();
  const em = `rb-${Date.now()}@example.com`;
  const origEval = redisClient.eval;
  redisClient.eval = async () => {
    throw new Error("sim");
  };

  const req = {
    body: {
      firstName: "R",
      lastName: "O",
      email: em,
      password: "validpassword12",
    },
  };
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };
  await controller.register(req, res, () => {});
  assert.strictEqual(res.statusCode, 503);

  const found = await User.findOne({ email: em }).lean();
  assert.strictEqual(found, null);

  redisClient.eval = origEval;
  await User.deleteOne({ _id: admin._id });
});

test("malicious role/status/teamRole inputs are ignored and forced to safe client defaults", async () => {
  const admin = await seedAdmin();
  await connectRedis();

  const req = {
    body: {
      firstName: "Mal",
      lastName: "User",
      email: `mal-${Date.now()}@example.com`,
      password: "validpassword12",
      role: "ADMIN",
      status: "ACTIVE",
      teamRole: "WEB_DEVELOPER",
    },
  };
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };

  await controller.register(req, res, () => {});

  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.body.data.role, "CLIENT");
  assert.strictEqual(res.body.data.status, "PENDING");
  assert.strictEqual(res.body.data.email, req.body.email.toLowerCase());
  assert.strictEqual(res.body.data.passwordHash, undefined);

  await User.deleteOne({ email: req.body.email.toLowerCase() });
  await User.deleteOne({ _id: admin._id });
});

test("database failure during user creation returns controlled 503", async () => {
  await connectRedis();
  const originalCreate = User.create;
  const error = new Error("database unavailable");
  error.name = "MongoServerError";
  User.create = async () => {
    throw error;
  };

  const req = {
    body: {
      firstName: "Db",
      lastName: "Fail",
      email: `dbfail-${Date.now()}@example.com`,
      password: "validpassword12",
    },
  };
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };

  await controller.register(req, res, () => {});
  assert.strictEqual(res.statusCode, 503);
  assert.strictEqual(res.body.code, "SERVICE_UNAVAILABLE");

  User.create = originalCreate;
});

test("registration event failure does not roll back a completed user record", async () => {
  await connectDatabase();
  await connectRedis();
  const admin = await seedAdmin();

  const email = `event-reg-${Date.now()}@example.com`;
  const originalEmit = events.emit;
  events.emit = () => {
    throw new Error("event infra failure");
  };

  const req = {
    body: {
      firstName: "Evt",
      lastName: "Reg",
      email,
      password: "validpassword12",
    },
  };
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };

  await controller.register(req, res, () => {});

  assert.strictEqual(res.statusCode, 201);
  const saved = await User.findOne({ email }).lean();
  assert.ok(saved);
  assert.strictEqual(saved.status, "PENDING");
  assert.ok(emailJob.lastQueued());

  events.emit = originalEmit;
  await User.deleteOne({ email });
  await User.deleteOne({ _id: admin._id });
});
