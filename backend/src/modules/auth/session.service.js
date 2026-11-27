import crypto from "node:crypto";

import redisClient from "../../config/redis.js";
import {
  ABSOLUTE_SESSION_LIFETIME,
  IDLE_SESSION_TIMEOUT,
  SESSION_ID_BYTE_LENGTH,
  SESSION_KEY_PREFIX,
  SESSION_STATUS,
  USER_SESSIONS_KEY_PREFIX,
  COOKIE_NAME,
  getCookieOptions,
} from "./session.constants.js";

export function buildSessionKey(sessionId) {
  return `${SESSION_KEY_PREFIX}${sessionId}`;
}

export function buildUserSessionsKey(userId) {
  return `${USER_SESSIONS_KEY_PREFIX}${userId}`;
}

export function generateSessionId() {
  return crypto.randomBytes(SESSION_ID_BYTE_LENGTH).toString("hex");
}

function normalizeSessionValue(value) {
  if (!value || typeof value !== "string") {
    return null;
  }

  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }

    if (
      !parsed.userId ||
      !parsed.createdAt ||
      !parsed.lastActivityAt ||
      !parsed.expiresAt
    ) {
      return null;
    }

    return {
      userId: String(parsed.userId),
      createdAt: String(parsed.createdAt),
      lastActivityAt: String(parsed.lastActivityAt),
      expiresAt: String(parsed.expiresAt),
    };
  } catch {
    return null;
  }
}

function isAbsoluteExpired(session) {
  const expiresAt = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresAt)) {
    return true;
  }

  return Date.now() >= expiresAt;
}

function isIdleExpired(session) {
  const lastActivityAt = Date.parse(session.lastActivityAt);
  if (!Number.isFinite(lastActivityAt)) {
    return true;
  }

  return Date.now() - lastActivityAt >= IDLE_SESSION_TIMEOUT;
}

function getRemainingAbsoluteLifetimeMs(session) {
  const expiresAt = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresAt)) {
    return 0;
  }

  return Math.max(0, expiresAt - Date.now());
}

export async function createSession(userId, options = {}) {
  if (!userId || typeof userId !== "string") {
    throw new Error("A valid userId is required to create a session");
  }

  const { res } = options;
  const sessionId = generateSessionId();
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const session = {
    userId,
    createdAt,
    lastActivityAt: createdAt,
    expiresAt: new Date(now + ABSOLUTE_SESSION_LIFETIME).toISOString(),
  };

  const sessionKey = buildSessionKey(sessionId);
  const userSessionsKey = buildUserSessionsKey(userId);

  await redisClient.set(sessionKey, JSON.stringify(session));
  await redisClient.sAdd(userSessionsKey, sessionId);
  await redisClient.expire(
    sessionKey,
    Math.max(1, Math.ceil(getRemainingAbsoluteLifetimeMs(session) / 1000)),
  );

  if (res && typeof res.cookie === "function") {
    res.cookie(COOKIE_NAME, sessionId, {
      ...getCookieOptions(),
      maxAge: ABSOLUTE_SESSION_LIFETIME,
      expires: new Date(now + ABSOLUTE_SESSION_LIFETIME),
    });
  }

  return { sessionId, session };
}

export async function getSession(sessionId) {
  if (!sessionId || typeof sessionId !== "string") {
    return null;
  }

  const raw = await redisClient.get(buildSessionKey(sessionId));
  if (!raw) {
    return null;
  }

  return normalizeSessionValue(raw);
}

export async function validateSession(sessionId) {
  if (!sessionId || typeof sessionId !== "string") {
    return {
      status: SESSION_STATUS.INVALID,
      session: null,
    };
  }

  const session = await getSession(sessionId);
  if (!session) {
    return {
      status: SESSION_STATUS.NOT_FOUND,
      session: null,
    };
  }

  if (isAbsoluteExpired(session)) {
    await revokeSession(sessionId);
    return {
      status: SESSION_STATUS.EXPIRED_ABSOLUTE,
      session: null,
    };
  }

  if (isIdleExpired(session)) {
    await revokeSession(sessionId);
    return {
      status: SESSION_STATUS.EXPIRED_IDLE,
      session: null,
    };
  }

  return {
    status: SESSION_STATUS.VALID,
    session,
  };
}

export async function refreshSessionActivity(sessionId, providedSession) {
  const session = providedSession ?? (await getSession(sessionId));
  if (!session) {
    return null;
  }

  const updatedSession = {
    ...session,
    lastActivityAt: new Date(Date.now()).toISOString(),
  };

  const remainingLifetimeMs = getRemainingAbsoluteLifetimeMs(updatedSession);
  if (remainingLifetimeMs <= 0) {
    await revokeSession(sessionId);
    return null;
  }

  await redisClient.set(
    buildSessionKey(sessionId),
    JSON.stringify(updatedSession),
    { PX: Math.max(1, Math.ceil(remainingLifetimeMs)) },
  );

  return updatedSession;
}

export async function revokeSession(sessionId) {
  if (!sessionId || typeof sessionId !== "string") {
    return false;
  }

  const sessionKey = buildSessionKey(sessionId);
  const session = await getSession(sessionId);

  if (session) {
    await redisClient.sRem(buildUserSessionsKey(session.userId), sessionId);
    const remaining = await redisClient.sMembers(
      buildUserSessionsKey(session.userId),
    );
    if (remaining.length === 0) {
      await redisClient.del(buildUserSessionsKey(session.userId));
    }
  }

  const deleted = await redisClient.del(sessionKey);
  return deleted > 0;
}

export async function revokeAllUserSessions(userId) {
  if (!userId || typeof userId !== "string") {
    return 0;
  }

  const userSessionsKey = buildUserSessionsKey(userId);
  const sessionIds = await redisClient.sMembers(userSessionsKey);

  if (!sessionIds.length) {
    await redisClient.del(userSessionsKey);
    return 0;
  }

  for (const sessionId of sessionIds) {
    await revokeSession(sessionId);
  }

  await redisClient.del(userSessionsKey);
  return sessionIds.length;
}

export const sessionService = {
  buildSessionKey,
  buildUserSessionsKey,
  generateSessionId,
  createSession,
  getSession,
  validateSession,
  refreshSessionActivity,
  revokeSession,
  revokeAllUserSessions,
};

export default sessionService;
