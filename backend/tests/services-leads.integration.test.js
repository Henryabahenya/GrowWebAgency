import "./test-environment.js";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import serviceController from "../src/modules/services/service.controller.js";
import leadController from "../src/modules/leads/lead.controller.js";
import Service from "../src/modules/services/service.model.js";
import Lead from "../src/modules/leads/lead.model.js";
import User from "../src/modules/users/user.model.js";
import { AuditEvent } from "../src/modules/collaboration/collaboration.model.js";

function response() {
  return {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function uniqueSuffix() {
  return `${Date.now()}-${randomUUID()}`;
}

async function activeUser(label) {
  const suffix = uniqueSuffix();
  return User.create({
    name: { firstName: label, lastName: "User" },
    email: `${label}-${suffix}@example.com`,
    passwordHash: "not-exposed",
    role: "CLIENT",
    status: "ACTIVE",
  });
}

before(connectDatabase);
after(disconnectDatabase);

test("service catalog hides inactive services from non-admin reads", async () => {
  const suffix = uniqueSuffix();
  let active;
  let inactive;

  try {
    active = await Service.create({
      name: `Active ${suffix}`,
      slug: `active-${suffix}`,
      description: "Visible catalog service",
      category: "Web",
    });
    inactive = await Service.create({
      name: `Inactive ${suffix}`,
      slug: `inactive-${suffix}`,
      description: "Hidden catalog service",
      category: "Web",
      status: "INACTIVE",
    });

    const publicRes = response();
    await serviceController.listServices({}, publicRes);
    assert.equal(publicRes.statusCode, 200);
    assert.equal(publicRes.body.data.services.some((item) => String(item._id) === String(active._id)), true);
    assert.equal(publicRes.body.data.services.some((item) => String(item._id) === String(inactive._id)), false);

    const adminRes = response();
    await serviceController.listServices({ user: { role: "ADMIN" } }, adminRes);
    assert.equal(adminRes.body.data.services.some((item) => String(item._id) === String(inactive._id)), true);
  } finally {
    const ids = [active?._id, inactive?._id].filter(Boolean);
    if (ids.length) await Service.deleteMany({ _id: { $in: ids } });
  }
});

test("project requests are stored against the authenticated owner and mine query is isolated", async () => {
  let owner;
  let other;

  try {
    owner = await activeUser("lead-owner");
    other = await activeUser("lead-other");

    const created = response();
    await leadController.createLead(
      {
        user: { _id: owner._id },
        body: { title: "Agency website", description: "Need a new professional agency website", budget: 2500 },
      },
      created,
    );
    assert.equal(created.statusCode, 201);
    assert.equal(String(created.body.data.lead.requestedBy), String(owner._id));

    const mine = response();
    await leadController.listMyLeads({ user: { _id: other._id } }, mine);
    assert.equal(mine.statusCode, 200);
    assert.equal(mine.body.data.leads.length, 0);
  } finally {
    const userIds = [owner?._id, other?._id].filter(Boolean);
    if (userIds.length) {
      await Lead.deleteMany({ requestedBy: { $in: userIds } });
      await User.deleteMany({ _id: { $in: userIds } });
    }
  }
});

test("only review payload fields can change lead workflow state", async () => {
  let owner;
  let lead;

  try {
    owner = await activeUser("lead-review");
    lead = await Lead.create({
      requestedBy: owner._id,
      title: "SEO campaign",
      description: "Need an SEO growth campaign for our business",
    });

    const res = response();
    await leadController.reviewLead(
      {
        user: { _id: owner._id },
        params: { id: String(lead._id) },
        body: { status: "QUALIFIED", internalNotes: "Approved for quotation" },
      },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.lead.status, "QUALIFIED");
    assert.equal(res.body.data.lead.internalNotes, "Approved for quotation");
    assert.equal(await AuditEvent.countDocuments({ action: "PROJECT_REQUEST_REVIEWED", resourceId: String(lead._id) }), 1);
  } finally {
    if (lead?._id) {
      await AuditEvent.deleteMany({ resourceId: String(lead._id) });
      await Lead.deleteOne({ _id: lead._id });
    }
    if (owner?._id) await User.deleteOne({ _id: owner._id });
  }
});
