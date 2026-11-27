import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import argon2 from "argon2";

import redisClient from "../src/config/redis.js";
import authController from "../src/modules/auth/auth.controller.js";
import { requireAuth } from "../src/modules/auth/auth.middleware.js";
import User from "../src/modules/users/user.model.js";
import { COOKIE_NAME } from "../src/modules/auth/session.constants.js";
import { buildSessionKey, buildUserSessionsKey } from "../src/modules/auth/session.service.js";

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const users = new Map();
let redisValues;
let redisSets;
let rateLimits;
let nextId = 1;

function query(value) {
  return {
    select() { return this; },
    async lean() { return value ? structuredClone(value) : null; },
  };
}

function sessionCookie(header) {
  return header?.split(";", 1)[0] ?? "";
}

function cookieValue(header) {
  const [name, value] = sessionCookie(header).split("=");
  assert.equal(name, COOKIE_NAME);
  return value;
}

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    send() { this.sent = true; return this; },
    cookie(name, value, options = {}) {
      const parts = [`${name}=${value}`, `Path=${options.path ?? "/"}`];
      if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`);
      if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(options.maxAge / 1000)}`);
      if (options.httpOnly) parts.push("HttpOnly");
      if (options.secure) parts.push("Secure");
      if (options.sameSite) parts.push(`SameSite=${options.sameSite[0].toUpperCase()}${options.sameSite.slice(1)}`);
      this.setCookie = parts.join("; ");
      return this;
    },
    clearCookie(name, options = {}) { return this.cookie(name, "", options); },
  };
}

async function login(body) {
  const res = response();
  await authController.login({ body }, res, (error) => { if (error) throw error; });
  return { status: res.statusCode, body: res.body, setCookie: res.setCookie };
}

async function currentUser(cookie) {
  const [name, value] = (cookie ?? "").split("=", 2);
  const req = { cookies: name ? { [name]: value } : {} };
  const res = response();
  let completed = false;
  await requireAuth(req, res, async () => {
    completed = true;
    await authController.currentUser(req, res);
  });
  return { status: res.statusCode, body: res.body, completed };
}

async function logout(cookie) {
  const [name, value] = (cookie ?? "").split("=", 2);
  const res = response();
  await authController.logout({ cookies: name ? { [name]: value } : {} }, res);
  return { status: res.statusCode, body: res.body, setCookie: res.setCookie };
}

async function logoutAll(cookie) {
  const [name, value] = (cookie ?? "").split("=", 2);
  const req = { cookies: name ? { [name]: value } : {} };
  const res = response();
  await requireAuth(req, res, () => authController.logoutAll(req, res));
  return { status: res.statusCode, body: res.body, setCookie: res.setCookie };
}

function createUser({ email, status = "ACTIVE" }) {
  const id = `isolated-user-${nextId++}`;
  const user = {
    _id: id,
    name: { firstName: "Isolated", lastName: "User" },
    email,
    phone: null,
    passwordHash: "argon2id$test-hash",
    role: "CLIENT",
    teamRole: null,
    status,
    emailVerifiedAt: new Date("2025-01-01T00:00:00.000Z"),
    avatar: null,
    lastLoginAt: null,
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
    updatedAt: new Date("2025-01-01T00:00:00.000Z"),
  };
  users.set(id, user);
  users.set(email.toLowerCase(), user);
  return user;
}

before(() => {
  process.env.NODE_ENV = "test";
});

after(() => {
  process.env.NODE_ENV = ORIGINAL_NODE_ENV;
});

function isolate(t) {
  users.clear();
  redisValues = new Map();
  redisSets = new Map();
  rateLimits = new Map();

  t.mock.method(User, "findOne", (filter) => {
    const user = users.get(String(filter.email).toLowerCase());
    return query(user);
  });
  t.mock.method(User, "findById", (id) => query(users.get(String(id))));
  t.mock.method(User, "findByIdAndUpdate", async (id, update) => {
    const user = users.get(String(id));
    if (!user) return null;
    Object.assign(user, update);
    return structuredClone(user);
  });
  t.mock.method(argon2, "verify", async (hash, password) => hash === "argon2id$test-hash" && password === "Correct-Horse-Battery-9");

  t.mock.method(redisClient, "set", async (key, value) => {
    redisValues.set(key, value);
    return "OK";
  });
  t.mock.method(redisClient, "get", async (key) => redisValues.get(key) ?? null);
  t.mock.method(redisClient, "sAdd", async (key, member) => {
    const set = redisSets.get(key) ?? new Set();
    const oldSize = set.size;
    set.add(member);
    redisSets.set(key, set);
    return set.size - oldSize;
  });
  t.mock.method(redisClient, "sRem", async (key, member) => {
    const set = redisSets.get(key);
    return set?.delete(member) ? 1 : 0;
  });
  t.mock.method(redisClient, "sMembers", async (key) => [...(redisSets.get(key) ?? [])]);
  t.mock.method(redisClient, "expire", async () => 1);
  t.mock.method(redisClient, "del", async (key) => {
    const existed = redisValues.delete(key) || redisSets.delete(key);
    return existed ? 1 : 0;
  });
  t.mock.method(redisClient, "eval", async (_script, options) => {
    const key = options.keys[0];
    const count = (rateLimits.get(key) ?? 0) + 1;
    rateLimits.set(key, count);
    return count;
  });
}

test("login normalizes email, verifies Argon2id credentials, persists session and returns no secrets", async (t) => {
  isolate(t);
  const user = createUser({ email: "login@example.com" });
  const response = await login({ email: "  LOGIN@Example.com ", password: "Correct-Horse-Battery-9" });

  assert.equal(response.status, 200);
  assert.equal(user.lastLoginAt instanceof Date, true);
  assert.equal(response.body.data.user.email, "login@example.com");
  assert.equal("passwordHash" in response.body.data.user, false);
  assert.equal("sessionId" in response.body.data, false);
  assert.equal(JSON.stringify(response.body).includes("argon2id$test-hash"), false);
  const setCookie = response.setCookie;
  assert.ok(setCookie);
  assert.match(setCookie, /^gwa_session=[a-f\d]{64};/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.match(setCookie, /Path=\//i);
  assert.doesNotMatch(setCookie, /; Secure/i);
  const sessionId = cookieValue(setCookie);
  const stored = JSON.parse(redisValues.get(buildSessionKey(sessionId)));
  assert.equal(stored.userId, String(user._id));
  assert.ok(redisSets.get(buildUserSessionsKey(String(user._id))).has(sessionId));

  process.env.NODE_ENV = "production";
  try {
    const productionCookie = await login({ email: user.email, password: "Correct-Horse-Battery-9" });
    assert.match(productionCookie.setCookie, /; Secure/i);
  } finally {
    process.env.NODE_ENV = "test";
  }
});

test("bad credentials, unknown email and invalid input use the same non-enumerating response", async (t) => {
  isolate(t);
  createUser({ email: "known@example.com" });
  const wrong = await login({ email: "known@example.com", password: "Wrong-password-123" });
  const missing = await login({ email: "unknown@example.com", password: "Wrong-password-123" });
  const invalid = await login({ email: "not-an-email", password: "x" });
  const absentFields = await login({ email: "known@example.com" });

  assert.equal(wrong.status, 401);
  assert.deepEqual(missing.body, wrong.body);
  assert.deepEqual(invalid.body, wrong.body);
  assert.deepEqual(absentFields.body, wrong.body);
});

test("login rejects all non-active account states without revealing account status", async (t) => {
  isolate(t);
  const wrongPassword = await login({ email: "pending@example.com", password: "Wrong-password-123" });
  const responses = [];
  for (const status of ["PENDING", "SUSPENDED", "DEACTIVATED"]) {
    createUser({ email: `${status.toLowerCase()}@example.com`, status });
    responses.push(await login({ email: `${status.toLowerCase()}@example.com`, password: "Correct-Horse-Battery-9" }));
  }
  assert.ok(responses.every((response) => response.status === 401));
  assert.ok(responses.every((response) => JSON.stringify(response.body) === JSON.stringify(wrongPassword.body)));
});

test("current user requires a valid session and returns a sanitized profile", async (t) => {
  isolate(t);
  const missing = await currentUser();
  assert.equal(missing.status, 401);

  const user = createUser({ email: "me@example.com" });
  const loginResult = await login({ email: user.email, password: "Correct-Horse-Battery-9" });
  const cookie = sessionCookie(loginResult.setCookie);
  const current = await currentUser(cookie);
  assert.equal(current.status, 200);
  assert.equal(current.body.data.user.id, user._id);
  assert.equal("passwordHash" in current.body.data.user, false);
  assert.equal("sessionId" in current.body.data.user, false);

  const sessionId = cookieValue(loginResult.setCookie);
  const expiredSession = JSON.parse(redisValues.get(buildSessionKey(sessionId)));
  expiredSession.expiresAt = new Date(Date.now() - 1000).toISOString();
  redisValues.set(buildSessionKey(sessionId), JSON.stringify(expiredSession));
  const expired = await currentUser(cookie);
  assert.equal(expired.status, 401);
  assert.equal(await redisClient.get(buildSessionKey(sessionId)), null);
});

test("logout clears cookie, revokes the session and is safe when repeated", async (t) => {
  isolate(t);
  const user = createUser({ email: "logout@example.com" });
  const loginResult = await login({ email: user.email, password: "Correct-Horse-Battery-9" });
  const cookie = sessionCookie(loginResult.setCookie);
  const sessionId = cookieValue(loginResult.setCookie);

  const loggedOut = await logout(cookie);
  assert.equal(loggedOut.status, 204);
  assert.match(loggedOut.setCookie, /^gwa_session=;/);
  assert.match(loggedOut.setCookie, /Path=\//i);
  assert.equal(await redisClient.get(buildSessionKey(sessionId)), null);
  const replay = await currentUser(cookie);
  assert.equal(replay.status, 401);

  const repeated = await logout(cookie);
  assert.equal(repeated.status, 204);
  assert.match(repeated.setCookie, /^gwa_session=;/);
});

test("logout-all revokes only the authenticated user's sessions", async (t) => {
  isolate(t);
  assert.equal((await logoutAll()).status, 401);
  const first = createUser({ email: "first@example.com" });
  const second = createUser({ email: "second@example.com" });
  const firstLogin = await login({ email: first.email, password: "Correct-Horse-Battery-9" });
  const secondLogin = await login({ email: second.email, password: "Correct-Horse-Battery-9" });
  const secondExtraSession = await login({ email: second.email, password: "Correct-Horse-Battery-9" });

  const firstSession = cookieValue(firstLogin.setCookie);
  const secondSession = cookieValue(secondLogin.setCookie);
  const extraSession = cookieValue(secondExtraSession.setCookie);
  const allLoggedOut = await logoutAll(sessionCookie(secondLogin.setCookie));
  assert.equal(allLoggedOut.status, 200);
  assert.equal(allLoggedOut.body.data.revokedSessions, 2);
  assert.equal(await redisClient.get(buildSessionKey(secondSession)), null);
  assert.equal(await redisClient.get(buildSessionKey(extraSession)), null);
  assert.ok(await redisClient.get(buildSessionKey(firstSession)));

  assert.equal((await currentUser(sessionCookie(firstLogin.setCookie))).status, 200);
  assert.equal((await currentUser(sessionCookie(secondLogin.setCookie))).status, 401);
});
