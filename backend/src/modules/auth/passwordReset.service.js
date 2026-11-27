import crypto from "node:crypto";

import redisClient from "../../config/redis.js";

const KEY_PREFIX = "password_reset:";
const USER_POINTER_PREFIX = "password_reset_user:";
export const PASSWORD_RESET_TTL_SECONDS = 30 * 60;

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function buildPasswordResetKey(tokenHash) {
  return `${KEY_PREFIX}${tokenHash}`;
}

export function buildUserPasswordResetPointer(userId) {
  return `${USER_POINTER_PREFIX}${userId}`;
}

export async function createPasswordResetToken(userId) {
  if (!userId || typeof userId !== "string") throw new Error("userId is required");

  const raw = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(raw);
  const key = buildPasswordResetKey(tokenHash);
  const pointerKey = buildUserPasswordResetPointer(userId);
  const payload = JSON.stringify({ userId, createdAt: new Date().toISOString() });
  const script = `
    local previousHash = redis.call("GET", KEYS[1])
    if previousHash and previousHash ~= ARGV[1] then redis.call("DEL", ARGV[4] .. previousHash) end
    redis.call("SET", KEYS[2], ARGV[2], "EX", tonumber(ARGV[3]))
    redis.call("SET", KEYS[1], ARGV[1], "EX", tonumber(ARGV[3]))
    return previousHash or ""
  `;
  await redisClient.eval(script, {
    keys: [pointerKey, key],
    arguments: [tokenHash, payload, String(PASSWORD_RESET_TTL_SECONDS), KEY_PREFIX],
  });
  return { raw, tokenHash };
}

export async function consumePasswordResetToken(rawToken) {
  if (!rawToken || typeof rawToken !== "string") return null;
  const tokenHash = hashToken(rawToken);
  const script = `
    local payload = redis.call("GET", KEYS[1])
    if not payload then return nil end
    redis.call("DEL", KEYS[1])
    local userId = string.match(payload, '"userId":"([^"]+)"')
    if not userId then return nil end
    local pointerKey = ARGV[2] .. userId
    if redis.call("GET", pointerKey) == ARGV[1] then redis.call("DEL", pointerKey) end
    return payload
  `;
  const payload = await redisClient.eval(script, {
    keys: [buildPasswordResetKey(tokenHash)],
    arguments: [tokenHash, USER_POINTER_PREFIX],
  });
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload);
    return parsed?.userId ? { userId: String(parsed.userId), createdAt: parsed.createdAt } : null;
  } catch {
    return null;
  }
}

export default {
  createPasswordResetToken,
  consumePasswordResetToken,
  hashToken,
  buildPasswordResetKey,
  buildUserPasswordResetPointer,
};
