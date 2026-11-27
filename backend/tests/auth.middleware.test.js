import "./test-environment.js";
import test from "node:test";
import assert from "node:assert/strict";
import { after } from "node:test";

import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import redisClient, {
  connectRedis,
  disconnectRedis,
} from "../src/config/redis.js";
import { requireAuth } from "../src/modules/auth/auth.middleware.js";
import {
  COOKIE_NAME,
  getCookieOptions,
} from "../src/modules/auth/session.constants.js";
import {
  createSession,
  getSession,
  revokeSession,
} from "../src/modules/auth/session.service.js";
import User from "../src/modules/users/user.model.js";
import { USER_STATUSES } from "../src/modules/users/user.constants.js";

function buildRes() {
  return {
    statusCode: null,
    body: null,
    cookieArgs: null,
    clearArgs: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    cookie(name, value, options) {
      this.cookieArgs = [name, value, options];
      return this;
    },
    clearCookie(name, options) {
      this.clearArgs = [name, options];
      return this;
    },
  };
}

async function createUserWithStatus(status, email = null) {
  const uniqueEmail =
    email ??
    `auth-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
  const user = await User.create({
    name: { firstName: "Auth", lastName: "User" },
    email: uniqueEmail,
    passwordHash: "test-hash",
    role: "CLIENT",
    status,
    teamRole: null,
  });

  return user;
}

test("missing session cookie returns 401", async () => {
  await connectDatabase();
  await connectRedis();

  const req = { cookies: {} };
  const res = buildRes();
  let nextCalled = false;

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 401);
  assert.strictEqual(res.body.success, false);
  assert.strictEqual(res.body.code, "UNAUTHORIZED");
});

test("invalid session returns 401 and does not expose raw session id", async () => {
  await connectDatabase();
  await connectRedis();

  const sessionId = "not-a-real-session";
  const req = { cookies: { [COOKIE_NAME]: sessionId } };
  const res = buildRes();

  await requireAuth(req, res, () => {
    throw new Error("next should not be called");
  });

  assert.strictEqual(res.statusCode, 401);
  assert.strictEqual(JSON.stringify(res.body).includes(sessionId), false);
});

test("expired session is rejected with 401", async () => {
  await connectDatabase();
  await connectRedis();

  const userId = `expired-user-${Date.now()}`;
  const { sessionId } = await createSession(userId);
  const session = await getSession(sessionId);

  await redisClient.set(
    `session:${sessionId}`,
    JSON.stringify({
      ...session,
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    }),
  );

  const req = { cookies: { [COOKIE_NAME]: sessionId } };
  const res = buildRes();

  await requireAuth(req, res, () => {
    throw new Error("next should not be called");
  });

  assert.strictEqual(res.statusCode, 401);
  assert.strictEqual(res.body.code, "UNAUTHORIZED");
  assert.ok(!JSON.stringify(res.body).includes(sessionId));
});

test("revoked session is rejected with 401", async () => {
  await connectDatabase();
  await connectRedis();

  const userId = `revoked-user-${Date.now()}`;
  const { sessionId } = await createSession(userId);
  await revokeSession(sessionId);

  const req = { cookies: { [COOKIE_NAME]: sessionId } };
  const res = buildRes();

  await requireAuth(req, res, () => {
    throw new Error("next should not be called");
  });

  assert.strictEqual(res.statusCode, 401);
  assert.strictEqual(res.body.code, "UNAUTHORIZED");
});

test("valid session with ACTIVE MongoDB user passes and strips passwordHash", async () => {
  await connectDatabase();
  await connectRedis();

  const user = await createUserWithStatus(USER_STATUSES.ACTIVE);
  const { sessionId } = await createSession(String(user._id));

  const req = { cookies: { [COOKIE_NAME]: sessionId } };
  const res = buildRes();
  let nextCalled = false;

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.strictEqual(nextCalled, true);
  assert.ok(req.user);
  assert.strictEqual(String(req.user._id), String(user._id));
  assert.strictEqual(req.user.status, USER_STATUSES.ACTIVE);
  assert.strictEqual(req.user.passwordHash, undefined);

  await User.deleteOne({ _id: user._id });
});

test("SUSPENDED and DEACTIVATED users are rejected", async () => {
  await connectDatabase();
  await connectRedis();

  for (const status of [USER_STATUSES.SUSPENDED, USER_STATUSES.DEACTIVATED]) {
    const user = await createUserWithStatus(status);
    const { sessionId } = await createSession(String(user._id));
    const req = { cookies: { [COOKIE_NAME]: sessionId } };
    const res = buildRes();

    await requireAuth(req, res, () => {
      throw new Error("next should not be called");
    });

    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(res.body.code, "UNAUTHORIZED");

    await User.deleteOne({ _id: user._id });
  }
});

test("Redis failure during authentication returns controlled 503", async () => {
  await connectDatabase();
  await connectRedis();

  const user = await createUserWithStatus(USER_STATUSES.ACTIVE);
  const { sessionId } = await createSession(String(user._id));
  const originalGet = redisClient.get.bind(redisClient);

  redisClient.get = async () => {
    throw new Error("redis down");
  };

  const req = { cookies: { [COOKIE_NAME]: sessionId } };
  const res = buildRes();

  await requireAuth(req, res, () => {
    throw new Error("next should not be called");
  });

  assert.strictEqual(res.statusCode, 503);
  assert.strictEqual(res.body.code, "SERVICE_UNAVAILABLE");

  redisClient.get = originalGet;
  await User.deleteOne({ _id: user._id });
});

test("createSession sets the centralized cookie attributes", async () => {
  await connectRedis();

  const response = buildRes();
  const { sessionId } = await createSession("cookie-user", { res: response });

  assert.strictEqual(response.cookieArgs[0], COOKIE_NAME);
  assert.strictEqual(response.cookieArgs[1], sessionId);
  assert.strictEqual(response.cookieArgs[2].httpOnly, true);
  assert.strictEqual(response.cookieArgs[2].sameSite, "strict");
  assert.strictEqual(response.cookieArgs[2].path, "/");
  assert.strictEqual(response.cookieArgs[2].secure, getCookieOptions().secure);
  assert.strictEqual(response.cookieArgs[2].maxAge, 7 * 24 * 60 * 60 * 1000);
});

after(async () => {
  await disconnectRedis();
  await disconnectDatabase();
});
