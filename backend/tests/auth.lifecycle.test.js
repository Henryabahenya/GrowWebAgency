import "./test-environment.js";
import test, { after } from "node:test";
import assert from "node:assert/strict";

import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { connectRedis, disconnectRedis } from "../src/config/redis.js";
import controller from "../src/modules/auth/auth.controller.js";
import User from "../src/modules/users/user.model.js";
import { hashPassword, verifyPassword } from "../src/utils/password.js";
import emailJob from "../src/jobs/email.job.js";
import { COOKIE_NAME } from "../src/modules/auth/session.constants.js";
import { getSession, createSession } from "../src/modules/auth/session.service.js";

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    cookie(name, value, options) { this.cookieArgs = [name, value, options]; return this; },
    clearCookie(name, options) { this.clearArgs = [name, options]; return this; },
    send() { this.sent = true; return this; },
  };
}

async function activeUser(prefix = "lifecycle") {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
  return User.create({
    name: { firstName: "Life", lastName: "Cycle" }, email,
    passwordHash: await hashPassword("original-password"), role: "CLIENT", status: "ACTIVE", teamRole: null,
  });
}

test("login creates opaque cookie session, updates login time, and never returns a hash", async () => {
  await connectDatabase(); await connectRedis();
  const user = await activeUser("login");
  const res = response();
  await controller.login({ body: { email: user.email, password: "original-password" } }, res, () => {});
  assert.equal(res.statusCode, 200);
  assert.equal(res.cookieArgs[0], COOKIE_NAME);
  assert.equal(res.cookieArgs[2].httpOnly, true);
  assert.equal(res.body.data.user.passwordHash, undefined);
  assert.ok(await getSession(res.cookieArgs[1]));
  assert.ok((await User.findById(user._id).lean()).lastLoginAt);
  await User.deleteOne({ _id: user._id });
});

test("login failures do not reveal whether an account exists", async () => {
  await connectDatabase(); await connectRedis();
  const user = await activeUser("bad-login");
  const wrong = response(); const missing = response();
  await controller.login({ body: { email: user.email, password: "wrong-password" } }, wrong, () => {});
  await controller.login({ body: { email: `missing-${Date.now()}@example.com`, password: "wrong-password" } }, missing, () => {});
  assert.equal(wrong.statusCode, 401); assert.deepEqual(wrong.body, missing.body);
  await User.deleteOne({ _id: user._id });
});

test("logout all revokes every server-side session", async () => {
  await connectDatabase(); await connectRedis();
  const user = await activeUser("logout-all");
  const first = await createSession(String(user._id)); const second = await createSession(String(user._id));
  const res = response();
  await controller.logoutAll({ user: { _id: user._id } }, res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.data.revokedSessions, 2);
  assert.equal(await getSession(first.sessionId), null); assert.equal(await getSession(second.sessionId), null);
  await User.deleteOne({ _id: user._id });
});

test("password change verifies current credential and revokes all sessions", async () => {
  await connectDatabase(); await connectRedis();
  const user = await activeUser("change-password");
  const session = await createSession(String(user._id)); const res = response();
  await controller.changePassword({ user: { _id: user._id }, body: { currentPassword: "original-password", newPassword: "replacement-password" } }, res);
  assert.equal(res.statusCode, 200); assert.equal(await getSession(session.sessionId), null);
  const changed = await User.findById(user._id).select("+passwordHash").lean();
  assert.equal(await verifyPassword("replacement-password", changed.passwordHash), true);
  await User.deleteOne({ _id: user._id });
});

test("password reset request is enumeration-safe and reset token is single-use", async () => {
  await connectDatabase(); await connectRedis(); emailJob.clearQueue();
  const user = await activeUser("reset");
  const existing = response(); const missing = response();
  await controller.requestPasswordReset({ body: { email: user.email } }, existing);
  await controller.requestPasswordReset({ body: { email: `none-${Date.now()}@example.com` } }, missing);
  assert.deepEqual(existing.body, missing.body);
  const token = emailJob.lastQueued().payload.token;
  const reset = response();
  await controller.resetPassword({ body: { token, password: "reset-password-123" } }, reset);
  assert.equal(reset.statusCode, 200);
  const replay = response();
  await controller.resetPassword({ body: { token, password: "another-password-123" } }, replay);
  assert.equal(replay.statusCode, 400); assert.equal(replay.body.code, "INVALID_TOKEN");
  const changed = await User.findById(user._id).select("+passwordHash").lean();
  assert.equal(await verifyPassword("reset-password-123", changed.passwordHash), true);
  await User.deleteOne({ _id: user._id });
});

after(async () => { await disconnectRedis(); await disconnectDatabase(); });
