import test from "node:test";
import assert from "node:assert/strict";
import { buildServicePayload, toSlug } from "../src/modules/services/service.validation.js";
import { buildLeadPayload, buildLeadReviewPayload } from "../src/modules/leads/lead.validation.js";
import { requireRoles } from "../src/modules/auth/authorization.middleware.js";

test("service validation normalizes a safe slug and rejects invalid pricing", () => {
  const payload = buildServicePayload({ name: "Website Design!", description: "A complete website design service", category: "Design", priceFrom: 100 });
  assert.equal(payload.slug, "website-design");
  assert.equal(toSlug("SEO & Content"), "seo-content");
  assert.throws(() => buildServicePayload({ name: "A", description: "B", category: "C", priceFrom: -1 }));
});

test("lead validation accepts only client-editable request fields", () => {
  const payload = buildLeadPayload({ title: "New site", description: "We need a modern agency site", budget: 1000 });
  assert.equal(payload.title, "New site");
  assert.equal(payload.status, undefined);
  assert.throws(() => buildLeadPayload({ title: "", description: "x" }));
  assert.deepEqual(buildLeadReviewPayload({ status: "QUALIFIED", internalNotes: "Ready" }), { status: "QUALIFIED", internalNotes: "Ready" });
  assert.throws(() => buildLeadReviewPayload({ status: "INJECTED" }));
});

test("role authorization fails closed when role is absent or unauthorized", () => {
  const guard = requireRoles("ADMIN");
  for (const role of [undefined, "CLIENT"]) {
    const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    let nextCalled = false;
    guard({ user: role ? { role } : null }, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false); assert.equal(res.statusCode, 403); assert.equal(res.body.code, "FORBIDDEN");
  }
});

test("role authorization allows an explicitly authorized role", () => {
  const guard = requireRoles("ADMIN"); let nextCalled = false;
  guard({ user: { role: "ADMIN" } }, {}, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});
