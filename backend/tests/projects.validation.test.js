import test from "node:test";
import assert from "node:assert/strict";
import { buildMilestonePayload, buildProgressPayload, buildProjectPayload } from "../src/modules/projects/project.validation.js";

test("project validation requires immutable client association and rejects unsupported updates", () => {
  const project = buildProjectPayload({ client: "client-id", name: "Website rebuild", description: "A complete rebuild of the marketing website" });
  assert.equal(project.client, "client-id");
  assert.throws(() => buildProjectPayload({ name: "x", description: "y" }));
  assert.throws(() => buildProjectPayload({ client: "x", name: "x", description: "y", owner: "injected" }));
  assert.throws(() => buildProjectPayload({ client: "other" }, { partial: true }));
});
test("milestone ordering and progress have strict safe bounds", () => {
  assert.deepEqual(buildMilestonePayload({ title: "Discovery", order: 1 }), { title: "Discovery", description: null, order: 1, dueDate: null });
  assert.throws(() => buildMilestonePayload({ title: "Bad", order: 0 }));
  assert.equal(buildProgressPayload({ progress: 0 }).status, "TODO");
  assert.equal(buildProgressPayload({ progress: 50 }).status, "IN_PROGRESS");
  assert.equal(buildProgressPayload({ progress: 100 }).status, "COMPLETED");
  assert.throws(() => buildProgressPayload({ progress: 101 }));
});
