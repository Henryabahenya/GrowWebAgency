import dotenv from "dotenv";

dotenv.config();

const requiredVars = ["NODE_ENV", "PORT", "MONGODB_URI", "REDIS_URL"];
if (process.env.NODE_ENV === "production") requiredVars.push("SESSION_SECRET");
const missing = requiredVars.filter(
  (v) => !process.env[v] || !String(process.env[v]).trim(),
);
const corsOrigins = String(process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
if (process.env.NODE_ENV === "production" && corsOrigins.length === 0) {
  throw new Error(
    "CORS_ORIGINS must contain the approved frontend origin(s) in production",
  );
}
for (const origin of corsOrigins) {
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error("CORS_ORIGINS must contain valid origins");
  }
  if (
    parsed.origin !== origin ||
    (process.env.NODE_ENV === "production" && parsed.protocol !== "https:")
  ) {
    throw new Error(
      "CORS_ORIGINS entries must be bare HTTPS origins in production",
    );
  }
}
const trustProxyHops = process.env.TRUST_PROXY_HOPS
  ? Number(process.env.TRUST_PROXY_HOPS)
  : 0;
if (
  !Number.isInteger(trustProxyHops) ||
  trustProxyHops < 0 ||
  trustProxyHops > 5
) {
  throw new Error("TRUST_PROXY_HOPS must be an integer from 0 to 5");
}
if (missing.length) {
  throw new Error(
    `Missing required environment variables: ${missing.join(", ")}`,
  );
}
const config = {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  MONGODB_URI: process.env.MONGODB_URI,
  REDIS_URL: process.env.REDIS_URL,
  CORS_ORIGINS: corsOrigins,
  TRUST_PROXY_HOPS: trustProxyHops,
  SERVE_FRONTEND:
    String(process.env.SERVE_FRONTEND || "")
      .trim()
      .toLowerCase() === "true",
};

export default config;
