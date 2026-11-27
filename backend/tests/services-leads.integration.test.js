import "./test-environment.js";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import serviceController from "../src/modules/services/service.controller.js";
import leadController from "../src/modules/leads/lead.controller.js";
import Service from "../src/modules/services/service.model.js";
import Lead from "../src/modules/leads/lead.model.js";
import User from "../src/modules/users/user.model.js";
import { AuditEvent } from "../src/modules/collaboration/collaboration.model.js";

function response() { return { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }
async function activeUser(label) { return User.create({ name: { firstName: label, lastName: "User" }, email: `${label}-${Date.now()}-${Math.random()}@example.com`, passwordHash: "not-exposed", role: "CLIENT", status: "ACTIVE" }); }

test("service catalog hides inactive services from non-admin reads", async () => {
  await connectDatabase();
  const active = await Service.create({ name: `Active ${Date.now()}`, slug: `active-${Date.now()}`, description: "Visible catalog service", category: "Web" });
  const inactive = await Service.create({ name: `Inactive ${Date.now()}`, slug: `inactive-${Date.now()}`, description: "Hidden catalog service", category: "Web", status: "INACTIVE" });
  const publicRes = response(); await serviceController.listServices({}, publicRes);
  assert.equal(publicRes.statusCode, 200); assert.equal(publicRes.body.data.services.some((item) => String(item._id) === String(active._id)), true); assert.equal(publicRes.body.data.services.some((item) => String(item._id) === String(inactive._id)), false);
  const adminRes = response(); await serviceController.listServices({ user: { role: "ADMIN" } }, adminRes);
  assert.equal(adminRes.body.data.services.some((item) => String(item._id) === String(inactive._id)), true);
  await Service.deleteMany({ _id: { $in: [active._id, inactive._id] } });
});

test("project requests are stored against the authenticated owner and mine query is isolated", async () => {
  await connectDatabase();
  const owner = await activeUser("lead-owner"); const other = await activeUser("lead-other");
  const created = response();
  await leadController.createLead({ user: { _id: owner._id }, body: { title: "Agency website", description: "Need a new professional agency website", budget: 2500 } }, created);
  assert.equal(created.statusCode, 201); assert.equal(String(created.body.data.lead.requestedBy), String(owner._id));
  const mine = response(); await leadController.listMyLeads({ user: { _id: other._id } }, mine);
  assert.equal(mine.statusCode, 200); assert.equal(mine.body.data.leads.length, 0);
  await Lead.deleteMany({ requestedBy: { $in: [owner._id, other._id] } }); await User.deleteMany({ _id: { $in: [owner._id, other._id] } });
});

test("only review payload fields can change lead workflow state", async () => {
  await connectDatabase(); const owner = await activeUser("lead-review");
  const lead = await Lead.create({ requestedBy: owner._id, title: "SEO campaign", description: "Need an SEO growth campaign for our business" });
  const res = response(); await leadController.reviewLead({ user: { _id: owner._id }, params: { id: String(lead._id) }, body: { status: "QUALIFIED", internalNotes: "Approved for quotation" } }, res);
  assert.equal(res.statusCode, 200); assert.equal(res.body.data.lead.status, "QUALIFIED"); assert.equal(res.body.data.lead.internalNotes, "Approved for quotation");
  assert.equal(await AuditEvent.countDocuments({ action: "PROJECT_REQUEST_REVIEWED", resourceId: String(lead._id) }), 1);
  await AuditEvent.deleteMany({ resourceId: String(lead._id) }); await Lead.deleteOne({ _id: lead._id }); await User.deleteOne({ _id: owner._id });
});

after(disconnectDatabase);
