/**
 * Session configuration constants
 * Centralized for easy modification without changing authentication logic
 */

// Absolute maximum session lifetime
export const ABSOLUTE_SESSION_LIFETIME = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds

// Idle session timeout
export const IDLE_SESSION_TIMEOUT = 24 * 60 * 60 * 1000; // 24 hours in milliseconds

// Session ID length (cryptographically secure random bytes)
export const SESSION_ID_BYTE_LENGTH = 32; // 256 bits

/**
 * Redis key patterns
 * Do not use these directly in code; use the functions that provide these keys
 */
export const SESSION_KEY_PREFIX = "session:";
export const USER_SESSIONS_KEY_PREFIX = "user_sessions:";

/**
 * Cookie configuration
 */
export const COOKIE_NAME = "gwa_session";
export const COOKIE_CONFIG = {
  httpOnly: true,
  sameSite: "strict",
  path: "/",
  // Secure flag is set based on NODE_ENV in auth service
};

export function getCookieOptions() {
  return {
    ...COOKIE_CONFIG,
    secure: process.env.NODE_ENV === "production",
  };
}

/**
 * Session validation constants
 */
export const SESSION_STATUS = {
  VALID: "valid",
  EXPIRED_ABSOLUTE: "expired_absolute",
  EXPIRED_IDLE: "expired_idle",
  NOT_FOUND: "not_found",
  INVALID: "invalid",
};
