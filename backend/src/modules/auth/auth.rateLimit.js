import crypto from "node:crypto";

import redisClient from "../../config/redis.js";

function keyPart(value) {
  return crypto.createHash("sha256").update(String(value || "unknown")).digest("hex");
}

export function authRateLimit({ limit, windowSeconds, scope }) {
  return async (req, res, next) => {
    const subject = `${req.ip || req.socket?.remoteAddress || "unknown"}:${req.body?.email || ""}`;
    const key = `auth_rate_limit:${scope}:${keyPart(subject)}`;
    try {
      const count = await redisClient.eval(
        `local count = redis.call("INCR", KEYS[1])
         if count == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end
         return count`,
        { keys: [key], arguments: [String(windowSeconds)] },
      );
      if (count > limit) {
        return res.status(429).json({ success: false, message: "Too many requests. Please try again later.", code: "RATE_LIMITED" });
      }
      return next();
    } catch {
      return res.status(503).json({ success: false, message: "Authentication service unavailable", code: "SERVICE_UNAVAILABLE" });
    }
  };
}
