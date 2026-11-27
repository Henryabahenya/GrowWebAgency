import test from "node:test";
import assert from "node:assert/strict";
import {
  validatePassword,
  hashPassword,
  verifyPassword,
} from "../src/utils/password.js";

test("validatePassword - valid 12-character password is accepted", async () => {
  const password = "123456789012"; // exactly 12 chars
  const result = validatePassword(password);
  assert.strictEqual(result, password);
});

test("validatePassword - valid 128-character password is accepted", async () => {
  const password = "a".repeat(128);
  const result = validatePassword(password);
  assert.strictEqual(result, password);
});

test("validatePassword - 11-character password is rejected", async () => {
  const password = "12345678901"; // 11 chars
  assert.throws(
    () => validatePassword(password),
    /must be at least 12 characters/i,
  );
});

test("validatePassword - 129-character password is rejected", async () => {
  const password = "a".repeat(129);
  assert.throws(
    () => validatePassword(password),
    /must not exceed 128 characters/i,
  );
});

test("validatePassword - non-string password is rejected", async () => {
  assert.throws(() => validatePassword(123456789012), /must be a string/i);
});

test("validatePassword - null password is rejected", async () => {
  assert.throws(() => validatePassword(null), /must be a string/i);
});

test("validatePassword - undefined password is rejected", async () => {
  assert.throws(() => validatePassword(undefined), /must be a string/i);
});

test("validatePassword - object password is rejected", async () => {
  assert.throws(() => validatePassword({}), /must be a string/i);
});

test("validatePassword - array password is rejected", async () => {
  assert.throws(() => validatePassword([]), /must be a string/i);
});

test("validatePassword - empty string is rejected", async () => {
  assert.throws(() => validatePassword(""), /cannot be empty/i);
});

test("validatePassword - password with spaces is not trimmed or modified", async () => {
  const password = "  valid.pass  "; // 14 chars with spaces
  const result = validatePassword(password);
  assert.strictEqual(result, password);
  assert.strictEqual(result.length, 14);
});

test("hashPassword - valid password can be hashed", async () => {
  const password = "validpassword12";
  const hash = await hashPassword(password);
  assert.ok(hash);
  assert.ok(typeof hash === "string");
});

test("hashPassword - hash is different from plaintext password", async () => {
  const password = "validpassword12";
  const hash = await hashPassword(password);
  assert.notStrictEqual(hash, password);
});

test("hashPassword - resulting hash identifies/uses Argon2id", async () => {
  const password = "validpassword12";
  const hash = await hashPassword(password);
  // Argon2id hashes start with this prefix
  assert.ok(hash.startsWith("$argon2id$"));
});

test("hashPassword - rejects invalid password (too short)", async () => {
  const password = "short";
  await assert.rejects(
    () => hashPassword(password),
    /must be at least 12 characters/i,
  );
});

test("hashPassword - rejects invalid password (too long)", async () => {
  const password = "a".repeat(129);
  await assert.rejects(
    () => hashPassword(password),
    /must not exceed 128 characters/i,
  );
});

test("hashPassword - rejects non-string password", async () => {
  await assert.rejects(() => hashPassword(12345678901234), /must be a string/i);
});

test("verifyPassword - correct password verifies successfully", async () => {
  const password = "validpassword12";
  const hash = await hashPassword(password);
  const isValid = await verifyPassword(password, hash);
  assert.strictEqual(isValid, true);
});

test("verifyPassword - incorrect password returns false", async () => {
  const password = "validpassword12";
  const hash = await hashPassword(password);
  const wrongPassword = "wrongpassword12";
  const isValid = await verifyPassword(wrongPassword, hash);
  assert.strictEqual(isValid, false);
});

test("verifyPassword - does not throw on verification failure", async () => {
  const password = "validpassword12";
  const hash = await hashPassword(password);
  const wrongPassword = "wrongpassword12";
  // Should not throw, just return false
  const isValid = await verifyPassword(wrongPassword, hash);
  assert.strictEqual(isValid, false);
});

test("verifyPassword - does not throw on invalid hash format", async () => {
  const password = "validpassword12";
  const badHash = "notarealargon2hash";
  // Should not throw, just return false
  const isValid = await verifyPassword(password, badHash);
  assert.strictEqual(isValid, false);
});

test("verifyPassword - validates supplied password input", async () => {
  const hash = await hashPassword("validpassword12");
  const tooShort = "short";
  // Should not throw, but return false due to validation failure
  const isValid = await verifyPassword(tooShort, hash);
  assert.strictEqual(isValid, false);
});

test("verifyPassword - returns false for non-string password", async () => {
  const hash = await hashPassword("validpassword12");
  const isValid = await verifyPassword(123456789012, hash);
  assert.strictEqual(isValid, false);
});

test("hashPassword - two hashes from same password should differ due to unique salts", async () => {
  const password = "validpassword12";
  const hash1 = await hashPassword(password);
  const hash2 = await hashPassword(password);
  // Hashes should be different because Argon2 uses random salts
  assert.notStrictEqual(hash1, hash2);
});

test("verifyPassword - both generated hashes can be verified independently", async () => {
  const password = "validpassword12";
  const hash1 = await hashPassword(password);
  const hash2 = await hashPassword(password);

  const verify1 = await verifyPassword(password, hash1);
  const verify2 = await verifyPassword(password, hash2);

  assert.strictEqual(verify1, true);
  assert.strictEqual(verify2, true);
});

test("verifyPassword - correct password verifies against multiple hashes", async () => {
  const password = "correctpassword12";
  const hash = await hashPassword(password);

  // Verify multiple times to ensure consistency
  for (let i = 0; i < 5; i++) {
    const isValid = await verifyPassword(password, hash);
    assert.strictEqual(isValid, true);
  }
});

test("hashPassword - does not truncate or modify password before hashing", async () => {
  const password = "  pass  123  "; // 13 chars with leading/trailing spaces
  const hash = await hashPassword(password);

  // Verify that the exact password (with spaces) matches
  const isValid = await verifyPassword(password, hash);
  assert.strictEqual(isValid, true);

  // Verify that trimmed version does NOT match
  const trimmedPassword = password.trim();
  const isValidTrimmed = await verifyPassword(trimmedPassword, hash);
  assert.strictEqual(isValidTrimmed, false);
});

test("password utility - demonstrates complete workflow", async () => {
  const userPassword = "secure.password.123";

  // 1. Validate
  const validatedPassword = validatePassword(userPassword);
  assert.strictEqual(validatedPassword, userPassword);

  // 2. Hash
  const storedHash = await hashPassword(userPassword);
  assert.ok(storedHash.startsWith("$argon2id$"));

  // 3. Verify on login
  const loginAttempt = "secure.password.123";
  const isAuthenticated = await verifyPassword(loginAttempt, storedHash);
  assert.strictEqual(isAuthenticated, true);

  // 4. Verify wrong password fails
  const wrongAttempt = "secure.password.456";
  const isFailed = await verifyPassword(wrongAttempt, storedHash);
  assert.strictEqual(isFailed, false);
});
