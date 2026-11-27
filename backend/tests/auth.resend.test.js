import "./test-environment.js";
import test from "node:test";
import assert from "node:assert/strict";
import { after } from "node:test";
import { connectRedis } from "../src/config/redis.js";
import { connectDatabase } from "../src/config/database.js";
import controller from "../src/modules/auth/auth.controller.js";
import User from "../src/modules/users/user.model.js";
import emailJob from "../src/jobs/email.job.js";
import redisClient from "../src/config/redis.js";
import emailVerification from "../src/modules/auth/emailVerification.service.js";
import events from "../src/events/events.js";
import { disconnectRedis } from "../src/config/redis.js";
import { disconnectDatabase } from "../src/config/database.js";

after(async () => {
  await disconnectRedis();
  await disconnectDatabase();
});

test("resend verification returns enumeration-safe response and enqueues token", async () => {
  await connectDatabase();
  await connectRedis();
  const email = `r-${Date.now()}@example.com`;
  const user = await User.create({
    name: { firstName: "R", lastName: "E" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  emailJob.clearQueue();
  const req = { body: { email } };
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
  await controller.resendVerification(req, res, () => {});
  assert.strictEqual(res.statusCode, 200);
  const job = emailJob.lastQueued();
  assert.ok(job);
  assert.strictEqual(job.type, "EMAIL_VERIFICATION_RESEND");
  assert.strictEqual(job.payload.to, email);
  assert.ok(job.payload.token);

  await User.deleteOne({ _id: user._id });
});

test("resend for non-existent email is enumeration-safe", async () => {
  await connectRedis();
  const req = { body: { email: `no-${Date.now()}@example.com` } };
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
  await controller.resendVerification(req, res, () => {});
  assert.strictEqual(res.statusCode, 200);
});

test("resend rotates to a new token and invalidates the previous one", async () => {
  await connectDatabase();
  await connectRedis();

  const email = `rotate-${Date.now()}@example.com`;
  const user = await User.create({
    name: { firstName: "R", lastName: "T" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const firstToken = await emailVerification.createVerificationToken(
    String(user._id),
  );
  const secondToken = await emailVerification.createVerificationToken(
    String(user._id),
  );

  const oldKey = emailVerification.buildVerificationKey(
    emailVerification.hashToken(firstToken.raw),
  );
  const newKey = emailVerification.buildVerificationKey(
    emailVerification.hashToken(secondToken.raw),
  );

  assert.strictEqual(await redisClient.get(oldKey), null);
  assert.ok(await redisClient.get(newKey));

  const firstResponse = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };
  await controller.verifyEmail(
    { body: { token: firstToken.raw } },
    firstResponse,
    () => {},
  );
  assert.notStrictEqual(firstResponse.statusCode, 200);

  const secondResponse = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };
  await controller.verifyEmail(
    { body: { token: secondToken.raw } },
    secondResponse,
    () => {},
  );
  assert.strictEqual(secondResponse.statusCode, 200);

  const finalUser = await User.findById(user._id).lean();
  assert.strictEqual(finalUser.status, "ACTIVE");
  assert.ok(finalUser.emailVerifiedAt);

  await User.deleteOne({ _id: user._id });
});

test("resend MongoDB failure returns 503 without leaking account state", async () => {
  await connectDatabase();
  await connectRedis();

  const email = `dbfail-resend-${Date.now()}@example.com`;
  const user = await User.create({
    name: { firstName: "Db", lastName: "Resend" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const originalFindOne = User.findOne;
  User.findOne = () => ({
    lean: async () => {
      const error = new Error("db unavailable");
      error.name = "MongoServerError";
      throw error;
    },
  });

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

  await controller.resendVerification({ body: { email } }, res, () => {});

  assert.strictEqual(res.statusCode, 503);
  assert.strictEqual(res.body.code, "SERVICE_UNAVAILABLE");
  assert.strictEqual(res.body.message, "Service unavailable");

  User.findOne = originalFindOne;
  await User.deleteOne({ _id: user._id });
});

test("resend event emission failure is post-commit only", async () => {
  await connectDatabase();
  await connectRedis();

  const email = `event-resend-${Date.now()}@example.com`;
  const user = await User.create({
    name: { firstName: "Evt", lastName: "Resend" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  emailJob.clearQueue();
  const originalEmit = events.emit;
  events.emit = () => {
    throw new Error("event infra failure");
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

  await controller.resendVerification({ body: { email } }, res, () => {});

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.code, "OK");
  assert.ok(emailJob.lastQueued());

  events.emit = originalEmit;
  await User.deleteOne({ _id: user._id });
});
