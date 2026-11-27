import "./test-environment.js";
import test from "node:test";
import assert from "node:assert/strict";
import { after } from "node:test";
import { connectRedis } from "../src/config/redis.js";
import { connectDatabase } from "../src/config/database.js";
import controller from "../src/modules/auth/auth.controller.js";
import User from "../src/modules/users/user.model.js";
import emailVerification from "../src/modules/auth/emailVerification.service.js";
import redisClient from "../src/config/redis.js";
import events from "../src/events/events.js";
import { disconnectRedis } from "../src/config/redis.js";
import { disconnectDatabase } from "../src/config/database.js";

after(async () => {
  await disconnectRedis();
  await disconnectDatabase();
});

test("successful verification transitions PENDING -> ACTIVE and deletes token", async () => {
  await connectDatabase();
  await connectRedis();
  const email = `v-${Date.now()}@example.com`;
  const created = await User.create({
    name: { firstName: "V", lastName: "U" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const { raw, tokenHash } = await emailVerification.createVerificationToken(
    String(created._id),
  );

  const req = { body: { token: raw } };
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
  await controller.verifyEmail(req, res, () => {});
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);

  const u = await User.findById(created._id).lean();
  assert.ok(u.emailVerifiedAt);
  assert.strictEqual(u.status, "ACTIVE");

  const key = emailVerification.buildVerificationKey(tokenHash);
  const stored = await redisClient.get(key);
  assert.strictEqual(stored, null);

  await User.deleteOne({ _id: created._id });
});

test("invalid token rejected and not reveal info", async () => {
  await connectRedis();
  const req = { body: { token: "not-a-token" } };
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
  await controller.verifyEmail(req, res, () => {});
  assert.notStrictEqual(res.statusCode, 200);
});

test("expired/used token rejected", async () => {
  await connectRedis();
  const email = `v2-${Date.now()}@example.com`;
  const created = await User.create({
    name: { firstName: "V", lastName: "U" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const { raw } = await emailVerification.createVerificationToken(
    String(created._id),
  );
  await controller.verifyEmail(
    { body: { token: raw } },
    {
      status() {
        return this;
      },
      json() {
        return this;
      },
    },
    () => {},
  );

  const res2 = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
  };
  await controller.verifyEmail({ body: { token: raw } }, res2, () => {});
  assert.notStrictEqual(res2.statusCode, 200);

  await User.deleteOne({ _id: created._id });
});

test("concurrent verification attempts result in exactly one successful verification", async () => {
  await connectDatabase();
  await connectRedis();

  const email = `concurrent-${Date.now()}@example.com`;
  const user = await User.create({
    name: { firstName: "Con", lastName: "Current" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const { raw } = await emailVerification.createVerificationToken(
    String(user._id),
  );

  const runVerify = async () => {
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

    await controller.verifyEmail({ body: { token: raw } }, res, () => {});
    return res;
  };

  const [first, second] = await Promise.all([runVerify(), runVerify()]);
  const successCount = [first.statusCode, second.statusCode].filter(
    (code) => code === 200,
  ).length;

  assert.strictEqual(successCount, 1);

  const finalUser = await User.findById(user._id).lean();
  assert.strictEqual(finalUser.status, "ACTIVE");
  assert.ok(finalUser.emailVerifiedAt);

  await User.deleteOne({ _id: user._id });
});

test("verification MongoDB failure returns 503 and leaves the user pending", async () => {
  await connectDatabase();
  await connectRedis();

  const email = `dbfail-verify-${Date.now()}@example.com`;
  const user = await User.create({
    name: { firstName: "Db", lastName: "Verify" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const { raw } = await emailVerification.createVerificationToken(
    String(user._id),
  );
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  User.findOneAndUpdate = async () => {
    const error = new Error("db unavailable");
    error.name = "MongoServerError";
    throw error;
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

  await controller.verifyEmail({ body: { token: raw } }, res, () => {});

  assert.strictEqual(res.statusCode, 503);
  assert.strictEqual(res.body.code, "SERVICE_UNAVAILABLE");

  const dbUser = await User.findById(user._id).lean();
  assert.strictEqual(dbUser.status, "PENDING");

  User.findOneAndUpdate = originalFindOneAndUpdate;
  await User.deleteOne({ _id: user._id });
});

test("event emission failure after verification is post-commit only", async () => {
  await connectDatabase();
  await connectRedis();

  const email = `event-verify-${Date.now()}@example.com`;
  const user = await User.create({
    name: { firstName: "Evt", lastName: "Fail" },
    email,
    passwordHash: "h",
    role: "CLIENT",
    status: "PENDING",
    teamRole: null,
  });

  const { raw } = await emailVerification.createVerificationToken(
    String(user._id),
  );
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

  await controller.verifyEmail({ body: { token: raw } }, res, () => {});

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.code, "OK");

  const dbUser = await User.findById(user._id).lean();
  assert.strictEqual(dbUser.status, "ACTIVE");

  events.emit = originalEmit;
  await User.deleteOne({ _id: user._id });
});

test("verification token payload is minimal and raw token never appears in Redis", async () => {
  await connectRedis();
  const userId = `token-user-${Date.now()}`;
  const { raw, tokenHash } =
    await emailVerification.createVerificationToken(userId);
  const redisKey = emailVerification.buildVerificationKey(tokenHash);
  const stored = await redisClient.get(redisKey);
  const parsed = JSON.parse(stored);

  assert.ok(stored);
  assert.strictEqual(stored.includes(raw), false);
  assert.deepEqual(Object.keys(parsed).sort(), ["createdAt", "userId"]);
  assert.ok(parsed.createdAt);
  assert.strictEqual(parsed.userId, userId);

  const pointerKey = emailVerification.buildUserVerificationPointer(userId);
  const pointerHash = await redisClient.get(pointerKey);
  assert.strictEqual(pointerHash, tokenHash);

  const ttl = await redisClient.ttl(redisKey);
  assert.ok(ttl > 0 && ttl <= 1800);

  await redisClient.del(redisKey, pointerKey);
});

test("sequential verification-token rotation invalidates the previous token", async () => {
  await connectRedis();
  const userId = `rotation-${Date.now()}`;

  const first = await emailVerification.createVerificationToken(userId);
  const second = await emailVerification.createVerificationToken(userId);

  const firstKey = emailVerification.buildVerificationKey(
    emailVerification.hashToken(first.raw),
  );
  const secondKey = emailVerification.buildVerificationKey(
    emailVerification.hashToken(second.raw),
  );

  assert.strictEqual(await redisClient.get(firstKey), null);
  assert.ok(await redisClient.get(secondKey));

  const pointerHash = await redisClient.get(
    emailVerification.buildUserVerificationPointer(userId),
  );
  assert.strictEqual(pointerHash, emailVerification.hashToken(second.raw));

  await redisClient.del(
    firstKey,
    secondKey,
    emailVerification.buildUserVerificationPointer(userId),
  );
});

test("verification-token rotation rejects when Redis fails", async () => {
  await connectRedis();
  const userId = `rotation-fail-${Date.now()}`;
  const originalEval = redisClient.eval;
  redisClient.eval = async () => {
    throw new Error("redis down");
  };

  await assert.rejects(() => emailVerification.createVerificationToken(userId));

  redisClient.eval = originalEval;
  await redisClient.del(emailVerification.buildUserVerificationPointer(userId));
});

test("concurrent token creation (rotation) and consumption: old token consumed, new token survives", async () => {
  await connectRedis();
  const userId = `race-${Date.now()}`;

  // Create first token
  const token1 = await emailVerification.createVerificationToken(userId);
  const token1Key = emailVerification.buildVerificationKey(token1.tokenHash);
  const pointerKey = emailVerification.buildUserVerificationPointer(userId);

  // Verify token1 and pointer exist
  assert.ok(await redisClient.get(token1Key));
  assert.strictEqual(await redisClient.get(pointerKey), token1.tokenHash);

  // Fire off consumption of token1 (without awaiting)
  const consume1Promise = emailVerification.consumeVerificationToken(token1.raw);

  // Immediately create token2 for the same user (rotates pointer)
  const token2 = await emailVerification.createVerificationToken(userId);
  const token2Key = emailVerification.buildVerificationKey(token2.tokenHash);

  // Verify token2 and updated pointer exist
  assert.ok(await redisClient.get(token2Key));
  assert.strictEqual(await redisClient.get(pointerKey), token2.tokenHash);

  // Now await the consumption of token1
  const result1 = await consume1Promise;

  // Verify token1 was consumed successfully
  assert.ok(result1);
  assert.strictEqual(result1.userId, userId);
  assert.ok(result1.createdAt);

  // Verify token1 is gone
  assert.strictEqual(await redisClient.get(token1Key), null);

  // Verify token2 still exists and is unconsumed (pointer may or may not still exist, but token2 should be valid)
  const token2Payload = await redisClient.get(token2Key);
  assert.ok(token2Payload, "token2 should still exist in Redis after token1 consumption");

  // Verify consuming token2 now works
  const result2 = await emailVerification.consumeVerificationToken(token2.raw);
  assert.ok(result2);
  assert.strictEqual(result2.userId, userId);

  // Verify token2 is now gone
  assert.strictEqual(await redisClient.get(token2Key), null);

  // Verify pointer is gone (cleaned up by successful token2 consumption)
  assert.strictEqual(await redisClient.get(pointerKey), null);

  // Cleanup
  await redisClient.del(token1Key, token2Key, pointerKey);
});
