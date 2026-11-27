import { readFileSync } from "node:fs";
import dotenv from "dotenv";

function fail(message) {
  throw new Error(`Unsafe integration-test configuration: ${message}`);
}

if (process.env.NODE_ENV !== "test") {
  fail("set NODE_ENV=test explicitly before loading integration tests");
}

if (process.env.GWA_AUTH_TEST_INFRA_CONFIRMED !== "I_CONFIRM_TEST_ONLY_INFRASTRUCTURE") {
  fail("set GWA_AUTH_TEST_INFRA_CONFIRMED only after verifying both services are test-only");
}

const testMongoUri = process.env.GWA_AUTH_TEST_MONGODB_URI?.trim();
const testRedisUrl = process.env.GWA_AUTH_TEST_REDIS_URL?.trim();
if (!testMongoUri || !testRedisUrl) {
  fail("GWA_AUTH_TEST_MONGODB_URI and GWA_AUTH_TEST_REDIS_URL are required");
}

let applicationEnv;
try {
  applicationEnv = dotenv.parse(readFileSync(new URL("../.env", import.meta.url)));
} catch {
  fail("the application .env must be readable so test targets can be checked for separation");
}

if (!applicationEnv.MONGODB_URI || !applicationEnv.REDIS_URL) {
  fail("application MongoDB and Redis settings must be present for isolation comparison");
}

function parseMongo(uri, label) {
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    fail(`${label} MongoDB URI is invalid`);
  }
  if (!/^mongodb(?:\+srv)?:$/.test(parsed.protocol)) {
    fail(`${label} MongoDB URI must use mongodb or mongodb+srv`);
  }
  return { uri, database: decodeURIComponent(parsed.pathname.replace(/^\/+/, "")) };
}

function parseRedis(uri, label) {
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    fail(`${label} Redis URL is invalid`);
  }
  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    fail(`${label} Redis URL must use redis or rediss`);
  }
  const databasePath = parsed.pathname.replace(/^\/+/, "");
  if (databasePath && !/^\d+$/.test(databasePath)) fail(`${label} Redis database index is invalid`);
  return {
    uri,
    host: parsed.hostname.toLowerCase(),
    port: parsed.port || (parsed.protocol === "rediss:" ? "6380" : "6379"),
    database: databasePath || "0",
  };
}

const appMongo = parseMongo(applicationEnv.MONGODB_URI, "application");
const testMongo = parseMongo(testMongoUri, "test");
if (!testMongo.database || !/(^|[_-])test($|[_-])/i.test(testMongo.database)) {
  fail("test MongoDB database name must visibly identify itself as a test database");
}
if (testMongo.uri === appMongo.uri || testMongo.database === appMongo.database) {
  fail("test MongoDB target must differ from the application database");
}

const appRedis = parseRedis(applicationEnv.REDIS_URL, "application");
const testRedis = parseRedis(testRedisUrl, "test");
if (testRedis.uri === appRedis.uri) fail("test Redis target must differ from the application target");
if (testRedis.host === appRedis.host && testRedis.port === appRedis.port && testRedis.database === appRedis.database) {
  fail("test Redis must use a different server or logical database from the application");
}

// Override dotenv-backed application settings before any application module loads.
process.env.MONGODB_URI = testMongo.uri;
process.env.REDIS_URL = testRedis.uri;
process.env.CORS_ORIGINS = "http://localhost:5173";
process.env.PORT = "0";

