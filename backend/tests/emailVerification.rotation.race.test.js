import "./test-environment.js";
import test from "node:test";
import assert from "node:assert/strict";

import { connectRedis, disconnectRedis } from "../src/config/redis.js";
import emailVerification from "../src/modules/auth/emailVerification.service.js";
import redisClient from "../src/config/redis.js";

async function cleanupUserTokens(userId) {
  const pointerKey = emailVerification.buildUserVerificationPointer(userId);
  const pointerHash = await redisClient.get(pointerKey);
  if (pointerHash) {
    await redisClient.del(
      pointerKey,
      emailVerification.buildVerificationKey(pointerHash),
    );
  }
  const keys = await redisClient.keys("email_verification:*");
  for (const key of keys) {
    const value = await redisClient.get(key);
    if (value) {
      try {
        const parsed = JSON.parse(value);
        if (parsed && parsed.userId === userId) {
          await redisClient.del(key);
        }
      } catch {
        // ignore malformed values
      }
    }
  }
}

test("diagnostic: concurrent createVerificationToken calls should leave only the final pointer token valid", async () => {
  await connectRedis();
  const userId = `rotation-race-${Date.now()}`;

  const pointerKey = emailVerification.buildUserVerificationPointer(userId);
  const initialPointer = await redisClient.get(pointerKey);
  assert.strictEqual(initialPointer, null);

  const calls = Array.from({ length: 12 }, () =>
    emailVerification.createVerificationToken(userId),
  );

  const results = await Promise.all(calls);
  const rawTokens = results.map((result) => result.raw);
  const finalPointerHash = await redisClient.get(pointerKey);
  const finalPointerToken = rawTokens.find(
    (token) => emailVerification.hashToken(token) === finalPointerHash,
  );

  assert.ok(finalPointerHash);
  assert.ok(
    finalPointerToken,
    "final pointer hash must match one of the generated tokens",
  );

  const validTokens = [];
  for (const token of rawTokens) {
    const record = await emailVerification.consumeVerificationToken(token);
    if (record && String(record.userId) === userId) {
      validTokens.push(token);
    }
  }

  assert.deepEqual(validTokens, [finalPointerToken]);

  await cleanupUserTokens(userId);
  await disconnectRedis();
});
