import "./test-environment.js";

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import http from "node:http";
import app from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { connectRedis, disconnectRedis, default as redisClient } from "../src/config/redis.js";
import User from "../src/modules/users/user.model.js";
import { hashPassword, verifyPassword } from "../src/utils/password.js";
import { buildSessionKey, buildUserSessionsKey, createSession, getSession, revokeAllUserSessions } from "../src/modules/auth/session.service.js";

const testPassword = "Integration-password-2026!";
const testEmails = [];
const testUserIds = [];
let server;
let baseUrl;

function cookiePair(setCookie) {
  assert.ok(setCookie, "login must return a Set-Cookie header");
  const pair = setCookie.split(";", 1)[0];
  assert.match(pair, /^gwa_session=[a-f\d]{64}$/);
  return pair;
}

async function call(path, { method = "GET", cookie, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const responseText = await response.text();
  return {
    status: response.status,
    body: responseText ? JSON.parse(responseText) : null,
    setCookie: response.headers.get("set-cookie"),
  };
}

async function createActiveUser(email, passwordHash) {
  testEmails.push(email);
  const user = await User.create({
    name: { firstName: "Auth", lastName: "Integration" },
    email,
    passwordHash,
    role: "CLIENT",
    status: "ACTIVE",
    teamRole: null,
  });
  testUserIds.push(String(user._id));
  return user;
}

before(async () => {
  await connectDatabase();
  await connectRedis();
  process.env.NODE_ENV = "production";
  server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  for (const userId of testUserIds) {
    try { await revokeAllUserSessions(userId); } catch {}
  }
  if (testEmails.length) {
    try { await User.deleteMany({ email: { $in: testEmails } }); } catch {}
  }
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await disconnectRedis();
  await disconnectDatabase();
});

test("MongoDB, Redis, native Argon2id and HTTP auth lifecycle integrate safely", async () => {
  const passwordHash = await hashPassword(testPassword);
  assert.match(passwordHash, /^\$argon2id\$/);
  assert.equal(await verifyPassword(testPassword, passwordHash), true);
  assert.equal(await verifyPassword("Incorrect-password-2026!", passwordHash), false);

  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const userA = await createActiveUser(`auth-step5a-${suffix}@example.test`, passwordHash);
  const userB = await createActiveUser(`auth-step5b-${suffix}@example.test`, passwordHash);
  const persistedA = await User.findById(userA._id).select("+passwordHash").lean();
  assert.ok(persistedA);
  assert.equal(persistedA.email, userA.email);
  assert.equal(persistedA.passwordHash, passwordHash);

  const unauthenticated = await call("/api/v1/auth/me");
  assert.equal(unauthenticated.status, 401);

  const loginA = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: userA.email, password: testPassword },
  });
  assert.equal(loginA.status, 200);
  assert.equal(loginA.body.success, true);
  assert.equal(loginA.body.data.user.email, userA.email);
  assert.equal("passwordHash" in loginA.body.data.user, false);
  assert.equal("sessionId" in loginA.body.data, false);
  assert.doesNotMatch(JSON.stringify(loginA.body), /\$argon2id\$/);
  const cookieA = cookiePair(loginA.setCookie);
  assert.match(loginA.setCookie, /HttpOnly/i);
  assert.match(loginA.setCookie, /SameSite=Strict/i);
  assert.match(loginA.setCookie, /Path=\//i);
  assert.match(loginA.setCookie, /; Secure/i);

  const sessionA = cookieA.split("=", 2)[1];
  const redisSessionA = await getSession(sessionA);
  assert.equal(redisSessionA.userId, String(userA._id));
  assert.ok((await redisClient.sMembers(buildUserSessionsKey(String(userA._id)))).includes(sessionA));
  const ttl = await redisClient.ttl(buildSessionKey(sessionA));
  assert.ok(ttl > 0 && ttl <= 7 * 24 * 60 * 60);

  const currentA = await call("/api/v1/auth/me", { cookie: cookieA });
  assert.equal(currentA.status, 200);
  assert.equal(currentA.body.data.user.id, String(userA._id));
  assert.equal("passwordHash" in currentA.body.data.user, false);
  assert.equal("sessionId" in currentA.body.data.user, false);
  const updatedA = await User.findById(userA._id).lean();
  assert.ok(updatedA.lastLoginAt instanceof Date);

  const wrongPassword = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: userA.email, password: "Incorrect-password-2026!" },
  });
  assert.equal(wrongPassword.status, 401);

  const loginASecond = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: userA.email, password: testPassword },
  });
  const cookieASecond = cookiePair(loginASecond.setCookie);
  const sessionASecond = cookieASecond.split("=", 2)[1];

  const loggedOut = await call("/api/v1/auth/logout", { method: "POST", cookie: cookieASecond });
  assert.equal(loggedOut.status, 204);
  assert.match(loggedOut.setCookie, /^gwa_session=;/);
  assert.match(loggedOut.setCookie, /HttpOnly/i);
  assert.match(loggedOut.setCookie, /SameSite=Strict/i);
  assert.match(loggedOut.setCookie, /Path=\//i);
  assert.match(loggedOut.setCookie, /; Secure/i);
  assert.equal(await getSession(sessionASecond), null);
  assert.equal((await call("/api/v1/auth/me", { cookie: cookieASecond })).status, 401);
  assert.equal((await call("/api/v1/auth/logout", { method: "POST", cookie: cookieASecond })).status, 204);

  const loginBOne = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: userB.email, password: testPassword },
  });
  const loginBTwo = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: userB.email, password: testPassword },
  });
  const cookieBOne = cookiePair(loginBOne.setCookie);
  const cookieBTwo = cookiePair(loginBTwo.setCookie);
  const sessionBOne = cookieBOne.split("=", 2)[1];
  const sessionBTwo = cookieBTwo.split("=", 2)[1];

  const logoutAll = await call("/api/v1/auth/logout-all", { method: "POST", cookie: cookieBTwo });
  assert.equal(logoutAll.status, 200);
  assert.equal(logoutAll.body.data.revokedSessions, 2);
  assert.match(logoutAll.setCookie, /^gwa_session=;/);
  assert.equal(await getSession(sessionBOne), null);
  assert.equal(await getSession(sessionBTwo), null);
  assert.ok(await getSession(sessionA));
  assert.equal((await call("/api/v1/auth/me", { cookie: cookieA })).status, 200);
  assert.equal((await call("/api/v1/auth/me", { cookie: cookieBOne })).status, 401);

  const expiring = await createSession(String(userA._id));
  await redisClient.pExpire(buildSessionKey(expiring.sessionId), 1000);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  assert.equal(await getSession(expiring.sessionId), null);
  await redisClient.sRem(buildUserSessionsKey(String(userA._id)), expiring.sessionId);
});

