import "./test-environment.js";

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import app from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { connectRedis, disconnectRedis } from "../src/config/redis.js";
import { AuditEvent } from "../src/modules/collaboration/collaboration.model.js";
import { Invoice, Payment, Quotation } from "../src/modules/billing/billing.model.js";
import Lead from "../src/modules/leads/lead.model.js";
import Project from "../src/modules/projects/project.model.js";
import User from "../src/modules/users/user.model.js";
import { createSession, getSession, revokeAllUserSessions } from "../src/modules/auth/session.service.js";

let server;
let baseUrl;
const accounts = {};
const sessions = {};
let project;
let lead;
let quotation;
let invoice;

async function createUser(label, role, status = "ACTIVE") {
  const user = await User.create({
    name: { firstName: label, lastName: "Management" },
    email: `user-management-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`,
    passwordHash: "test-only-hash",
    role,
    status,
    teamRole: role === "TEAM_MEMBER" ? "WEB_DEVELOPER" : null,
  });
  accounts[label] = user;
  const session = await createSession(String(user._id));
  sessions[label] = `gwa_session=${session.sessionId}`;
  return user;
}

async function call(path, { method = "GET", as, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(as ? { cookie: sessions[as] } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

before(async () => {
  await connectDatabase();
  await connectRedis();
  server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  for (const user of Object.values(accounts)) {
    try { await revokeAllUserSessions(String(user._id)); } catch {}
  }
  if (invoice) await Payment.deleteMany({ invoice: invoice._id });
  if (project) {
    await Promise.all([
      AuditEvent.deleteMany({ resourceId: { $in: Object.values(accounts).map((user) => String(user._id)) } }),
      AuditEvent.deleteMany({ resourceId: String(accounts.client?._id) }),
      Project.deleteOne({ _id: project._id }),
      Quotation.deleteOne({ _id: quotation?._id }),
      Invoice.deleteOne({ _id: invoice?._id }),
    ]);
  }
  if (lead) await Lead.deleteOne({ _id: lead._id });
  await AuditEvent.deleteMany({ actor: { $in: Object.values(accounts).map((user) => user._id) } });
  if (Object.keys(accounts).length) await User.deleteMany({ _id: { $in: Object.values(accounts).map((user) => user._id) } });
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await disconnectRedis();
  await disconnectDatabase();
});

test("admin user listing, role changes, safe deletion, linked-record protection, and role guards", async () => {
  const admin = await createUser("admin", "ADMIN");
  const client = await createUser("client", "CLIENT");
  const spam = await createUser("spam", "CLIENT", "PENDING");
  const linkedClient = await createUser("linked", "CLIENT");
  const team = await createUser("team", "TEAM_MEMBER");

  assert.equal((await call("/api/v1/users")).status, 401);
  assert.equal((await call(`/api/v1/users/${client._id}/role`, { method: "PATCH", as: "client", body: { role: "TEAM_MEMBER", teamRole: "WEB_DEVELOPER" } })).status, 403);
  assert.equal((await call(`/api/v1/users/${spam._id}`, { method: "DELETE", as: "client" })).status, 403);
  assert.equal((await call("/api/v1/users", { as: "team" })).status, 403);
  assert.equal((await call(`/api/v1/users/${spam._id}`, { method: "DELETE" })).status, 401);

  const listing = await call("/api/v1/users", { as: "admin" });
  assert.equal(listing.status, 200);
  const listedClient = listing.body.data.users.find((user) => user.id === String(client._id));
  assert.ok(listedClient);
  assert.deepEqual(Object.keys(listedClient), ["id", "name", "email", "role", "teamRole", "status", "emailVerifiedAt", "createdAt"]);
  assert.ok(listing.body.data.users.every((user) => !Object.hasOwn(user, "passwordHash")));
  const dates = listing.body.data.users.map((user) => new Date(user.createdAt).getTime());
  assert.deepEqual(dates, [...dates].sort((a, b) => b - a));

  const promoted = await call(`/api/v1/users/${client._id}/role`, {
    method: "PATCH", as: "admin", body: { role: "TEAM_MEMBER", teamRole: "UI_UX_DESIGNER", status: "ACTIVE" },
  });
  assert.equal(promoted.status, 200, JSON.stringify(promoted.body));
  assert.equal(promoted.body.data.user.role, "TEAM_MEMBER");
  assert.equal(promoted.body.data.user.teamRole, "UI_UX_DESIGNER");
  assert.equal(await AuditEvent.countDocuments({ action: "USER_ACCESS_UPDATED", resourceId: String(client._id), actor: admin._id }), 1);

  assert.equal((await call(`/api/v1/users/${client._id}/role`, { method: "PATCH", as: "admin", body: { role: "TEAM_MEMBER" } })).status, 400);
  assert.equal((await call(`/api/v1/users/${client._id}/role`, { method: "PATCH", as: "admin", body: { role: "SUPERADMIN" } })).status, 400);
  assert.equal((await call(`/api/v1/users/${admin._id}/role`, { method: "PATCH", as: "admin", body: { role: "CLIENT", status: "ACTIVE" } })).status, 403);
  assert.equal((await call(`/api/v1/users/${admin._id}/role`, { method: "PATCH", as: "admin", body: { role: "ADMIN", status: "SUSPENDED" } })).status, 403);
  assert.equal((await call(`/api/v1/users/${admin._id}/access`, { method: "PATCH", as: "admin", body: { role: "CLIENT" } })).status, 403);
  assert.equal((await call(`/api/v1/users/${admin._id}`, { method: "DELETE", as: "admin" })).status, 403);

  const deleted = await call(`/api/v1/users/${spam._id}`, { method: "DELETE", as: "admin" });
  assert.equal(deleted.status, 204);
  assert.equal(await User.exists({ _id: spam._id }), null);
  assert.equal(await getSession(sessions.spam.split("=")[1]), null);
  assert.equal(await AuditEvent.countDocuments({ action: "USER_DELETED", resourceId: String(spam._id), actor: admin._id }), 1);

  project = await Project.create({ client: linkedClient._id, name: "Linked account project", description: "Historical link" });
  lead = await Lead.create({ requestedBy: linkedClient._id, title: "Linked lead", description: "Historical link" });
  quotation = await Quotation.create({ project: project._id, client: linkedClient._id, items: [{ description: "Work", quantity: 1, unitPrice: 10, total: 10 }], subtotal: 10, tax: 0, total: 10 });
  invoice = await Invoice.create({ project: project._id, client: linkedClient._id, quotation: quotation._id, items: [{ description: "Work", quantity: 1, unitPrice: 10, total: 10 }], subtotal: 10, tax: 0, total: 10, status: "ISSUED" });
  await Payment.create({ invoice: invoice._id, amount: 1, provider: "manual", providerReference: `user-delete-${Date.now()}`, recordedBy: admin._id });
  const conflict = await call(`/api/v1/users/${linkedClient._id}`, { method: "DELETE", as: "admin" });
  assert.equal(conflict.status, 409);
  assert.match(conflict.body.message, /suspend/i);
  assert.ok(await User.exists({ _id: linkedClient._id }));
});
