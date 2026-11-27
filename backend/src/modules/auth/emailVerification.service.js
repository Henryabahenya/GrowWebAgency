import crypto from "node:crypto";
import redisClient from "../../config/redis.js";

const KEY_PREFIX = "email_verification:";
const USER_POINTER_PREFIX = "email_verification_user:";
const TTL_SECONDS = 30 * 60; // 30 minutes

export function buildVerificationKey(tokenHash) {
  return `${KEY_PREFIX}${tokenHash}`;
}

export function buildUserVerificationPointer(userId) {
  return `${USER_POINTER_PREFIX}${userId}`;
}

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createVerificationToken(userId) {
  if (!userId || typeof userId !== "string") {
    throw new Error("userId is required");
  }

  const raw = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(raw);
  const key = buildVerificationKey(tokenHash);
  const pointerKey = buildUserVerificationPointer(userId);
  const payload = JSON.stringify({
    userId,
    createdAt: new Date().toISOString(),
  });

  const script = `
    local pointerKey = KEYS[1]
    local previousHash = redis.call("GET", pointerKey)
    if previousHash and previousHash ~= ARGV[1] then
      redis.call("DEL", ARGV[4] .. previousHash)
    end
    redis.call("SET", KEYS[2], ARGV[2], "EX", tonumber(ARGV[3]))
    redis.call("SET", pointerKey, ARGV[1], "EX", tonumber(ARGV[3]))
    return previousHash or ""
  `;

  await redisClient.eval(script, {
    keys: [pointerKey, key],
    arguments: [tokenHash, payload, String(TTL_SECONDS), KEY_PREFIX],
  });

  return { raw, tokenHash };
}

export async function consumeVerificationToken(rawToken) {
  if (!rawToken || typeof rawToken !== "string") {
    return null;
  }

  const tokenHash = hashToken(rawToken);
  const key = buildVerificationKey(tokenHash);
  const script = `
    local tokenKey = KEYS[1]
    local tokenHash = ARGV[1]
    
    -- GET the token payload
    local payload = redis.call("GET", tokenKey)
    
    -- If token does not exist, return nil
    if not payload then
      return nil
    end
    
    -- DELETE the token key
    redis.call("DEL", tokenKey)
    
    -- Parse payload to extract userId
    local userId = nil
    for match in string.gmatch(payload, '"userId":"([^"]+)"') do
      userId = match
      break
    end
    
    if not userId then
      return nil
    end
    
    -- Build pointer key and GET the current pointer
    local pointerKey = "email_verification_user:" .. userId
    local currentPointer = redis.call("GET", pointerKey)
    
    -- DELETE the pointer ONLY if it still equals the consumed token hash
    if currentPointer and currentPointer == tokenHash then
      redis.call("DEL", pointerKey)
    end
    
    -- Return the payload
    return payload
  `;

  let payload;
  try {
    payload = await redisClient.eval(script, {
      keys: [key],
      arguments: [tokenHash],
    });
  } catch {
    return null;
  }

  if (!payload) {
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }

  if (!parsed || !parsed.userId) {
    return null;
  }

  return {
    userId: String(parsed.userId),
    createdAt: parsed.createdAt,
  };
}

export default {
  createVerificationToken,
  consumeVerificationToken,
  hashToken,
  buildVerificationKey,
  buildUserVerificationPointer,
};
