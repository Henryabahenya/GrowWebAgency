import argon2 from "argon2";

/**
 * Argon2id password hashing parameters
 * Centralized for easy tuning without changing authentication logic
 *
 * - memoryCost: 2^19 = 524,288 KiB = 512 MiB (allocated per hash operation)
 * - timeCost: 2 iterations - balance between security and performance
 * - parallelism: 1 - single thread appropriate for Node.js event-driven model
 * - type: Argon2id hybrid (Argon2i resistance + Argon2d speed)
 */
const ARGON2_CONFIG = {
  memoryCost: Math.pow(2, 19), // 524,288 KiB = 512 MiB
  timeCost: 2,
  parallelism: 1,
  type: argon2.argon2id,
};

/**
 * Password policy constraints
 * Do not add arbitrary complexity requirements (uppercase, lowercase, numbers, symbols)
 */
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 128;

/**
 * Validates password against security policy
 *
 * - Accepts only strings
 * - Rejects empty values
 * - Rejects values outside [12, 128] character range
 * - Does NOT trim or modify the password
 * - Never logs the password
 *
 * @param {*} password - The password to validate
 * @returns {string} The validated password string, or throws an error if invalid
 * @throws {Error} If password does not meet policy requirements
 */
export function validatePassword(password) {
  // Reject non-string
  if (typeof password !== "string") {
    throw new Error("Password must be a string");
  }

  // Reject empty
  if (password.length === 0) {
    throw new Error("Password cannot be empty");
  }

  // Reject too short
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
    );
  }

  // Reject too long
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(
      `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`,
    );
  }

  return password;
}

/**
 * Hashes a password using Argon2id
 *
 * - Validates password input
 * - Uses centralized Argon2id configuration
 * - Returns only the encoded hash (never plaintext)
 * - Never logs the password or hash
 * - Does not store in Redis or MongoDB
 * - Contains no business logic
 *
 * @param {string} password - The plaintext password to hash
 * @returns {Promise<string>} The Argon2id encoded password hash
 * @throws {Error} If password does not meet policy requirements
 */
export async function hashPassword(password) {
  // Validate password first
  const validatedPassword = validatePassword(password);

  // Hash with Argon2id
  const hash = await argon2.hash(validatedPassword, ARGON2_CONFIG);

  return hash;
}

/**
 * Verifies a password against an Argon2id hash
 *
 * - Validates the supplied password input
 * - Returns true if password matches
 * - Returns false if password does not match
 * - Does not throw on incorrect password
 * - Never logs password, hash, or comparison result
 * - Provides no information about which part failed
 *
 * @param {string} password - The plaintext password to verify
 * @param {string} passwordHash - The Argon2id encoded hash to verify against
 * @returns {Promise<boolean>} True if password matches hash, false otherwise
 */
export async function verifyPassword(password, passwordHash) {
  try {
    // Validate password input
    validatePassword(password);

    // Verify against hash
    const isValid = await argon2.verify(passwordHash, password);

    return isValid;
  } catch (error) {
    // Do not throw on verification failure
    // Do not reveal which part of the password failed
    // Do not log password or hash
    return false;
  }
}
