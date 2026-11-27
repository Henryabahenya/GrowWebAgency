import "./test-environment.js";
import test, { after } from "node:test";
import assert from "node:assert/strict";

import { connectRedis, disconnectRedis } from "../src/config/redis.js";
import { authRateLimit } from "../src/modules/auth/auth.rateLimit.js";

function response() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("authentication rate limit blocks requests after the configured threshold", async () => {
  await connectRedis();
  const middleware = authRateLimit({ scope: `test-${Date.now()}`, limit: 2, windowSeconds: 60 });
  const request = { ip: "203.0.113.42", body: { email: "rate@example.com" } };
  let passed = 0;
  await middleware(request, response(), () => { passed += 1; });
  await middleware(request, response(), () => { passed += 1; });
  const blocked = response();
  await middleware(request, blocked, () => { passed += 1; });
  assert.equal(passed, 2);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.body.code, "RATE_LIMITED");
});

after(disconnectRedis);
