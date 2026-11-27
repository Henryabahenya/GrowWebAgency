import "./test-environment.js";
import test from "node:test";
import assert from "node:assert/strict";
import { after } from "node:test";

import { connectRedis, disconnectRedis } from "../src/config/redis.js";
import {
  createSession,
  getSession,
  refreshSessionActivity,
  revokeAllUserSessions,
  revokeSession,
  validateSession,
} from "../src/modules/auth/session.service.js";
import {
  ABSOLUTE_SESSION_LIFETIME,
  IDLE_SESSION_TIMEOUT,
} from "../src/modules/auth/session.constants.js";

async function cleanupUserSessions(userId) {
  await revokeAllUserSessions(userId);
}

test("createSession creates a valid session and adds it to the user session index", async () => {
  await connectRedis();
  const userId = `session-user-${Date.now()}`;

  const result = await createSession(userId);

  assert.ok(result.sessionId);
  assert.ok(result.sessionId.length > 20);
  assert.strictEqual(result.session.userId, userId);
  assert.ok(result.session.createdAt);
  assert.ok(result.session.lastActivityAt);
  assert.ok(result.session.expiresAt);

  const stored = await getSession(result.sessionId);
  assert.ok(stored);
  assert.strictEqual(stored.userId, userId);

  await cleanupUserSessions(userId);
});

test("validateSession returns invalid for non-existent sessions", async () => {
  await connectRedis();
  const result = await validateSession("definitely-missing-session-id");

  assert.ok(result);
  assert.strictEqual(
    result.status === "not_found" || result.status === "invalid",
    true,
  );
});

test("validateSession rejects expired absolute sessions", async () => {
  await connectRedis();
  const userId = `abs-expire-${Date.now()}`;
  const { sessionId } = await createSession(userId);

  const session = await getSession(sessionId);
  const expiredSession = {
    ...session,
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  };

  await import("../src/config/redis.js").then(({ default: redisClient }) =>
    redisClient.set(`session:${sessionId}`, JSON.stringify(expiredSession)),
  );

  const validation = await validateSession(sessionId);
  assert.strictEqual(validation.status, "expired_absolute");

  await cleanupUserSessions(userId);
});

test("validateSession rejects expired idle sessions", async () => {
  await connectRedis();
  const userId = `idle-expire-${Date.now()}`;
  const { sessionId } = await createSession(userId);

  const session = await getSession(sessionId);
  const expiredSession = {
    ...session,
    lastActivityAt: new Date(
      Date.now() - IDLE_SESSION_TIMEOUT - 1000,
    ).toISOString(),
  };

  await import("../src/config/redis.js").then(({ default: redisClient }) =>
    redisClient.set(`session:${sessionId}`, JSON.stringify(expiredSession)),
  );

  const validation = await validateSession(sessionId);
  assert.strictEqual(validation.status, "expired_idle");

  await cleanupUserSessions(userId);
});

test("refreshSessionActivity updates lastActivityAt without extending absolute expiry", async () => {
  await connectRedis();
  const userId = `refresh-${Date.now()}`;
  const { sessionId, session } = await createSession(userId);

  const before = new Date(session.expiresAt).getTime();
  const refreshed = await refreshSessionActivity(sessionId);

  assert.ok(refreshed);
  assert.ok(
    new Date(refreshed.lastActivityAt).getTime() >=
      new Date(session.lastActivityAt).getTime(),
  );
  assert.strictEqual(new Date(refreshed.expiresAt).getTime(), before);

  await cleanupUserSessions(userId);
});

test("revokeSession removes the session and its membership from the user index", async () => {
  await connectRedis();
  const userId = `revoke-${Date.now()}`;
  const { sessionId } = await createSession(userId);

  const revoked = await revokeSession(sessionId);
  assert.strictEqual(revoked, true);

  const stored = await getSession(sessionId);
  assert.strictEqual(stored, null);

  await cleanupUserSessions(userId);
});

test("revokeAllUserSessions clears all sessions for a user", async () => {
  await connectRedis();
  const userId = `logout-all-${Date.now()}`;
  const first = await createSession(userId);
  const second = await createSession(userId);

  const count = await revokeAllUserSessions(userId);
  assert.strictEqual(count, 2);

  assert.strictEqual(await getSession(first.sessionId), null);
  assert.strictEqual(await getSession(second.sessionId), null);
});

test("createSession returns a consistent absolute expiration window", async () => {
  await connectRedis();
  const userId = `window-${Date.now()}`;
  const { session } = await createSession(userId);

  const expiryMs =
    new Date(session.expiresAt).getTime() -
    new Date(session.createdAt).getTime();
  assert.strictEqual(expiryMs, ABSOLUTE_SESSION_LIFETIME);

  await cleanupUserSessions(userId);
});

test("validateSession accepts a fresh session within both time limits", async () => {
  await connectRedis();
  const userId = `fresh-${Date.now()}`;
  const { sessionId } = await createSession(userId);

  const validation = await validateSession(sessionId);
  assert.strictEqual(validation.status, "valid");
  assert.ok(validation.session);

  await cleanupUserSessions(userId);
});

after(async () => {
  await disconnectRedis();
});
