import "./test-environment.js";

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import app from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { connectRedis, disconnectRedis } from "../src/config/redis.js";
import { createSession, revokeAllUserSessions } from "../src/modules/auth/session.service.js";
import { Invoice, Payment, Quotation } from "../src/modules/billing/billing.model.js";
import { AuditEvent, FileRecord, Message } from "../src/modules/collaboration/collaboration.model.js";
import Lead from "../src/modules/leads/lead.model.js";
import Assignment from "../src/modules/projects/assignment.model.js";
import Milestone from "../src/modules/projects/milestone.model.js";
import Project from "../src/modules/projects/project.model.js";
import User from "../src/modules/users/user.model.js";

let server;
let baseUrl;
const users = {};
const sessions = {};
const projects = [];
const leads = [];
const quotes = [];
const invoices = [];

async function createUser(label, role) {
  const user = await User.create({
    name: { firstName: label, lastName: "Authorization" },
    email: `authz-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`,
    role,
    status: "ACTIVE",
    teamRole: role === "TEAM_MEMBER" ? "WEB_DEVELOPER" : null,
  });
  users[label] = user;
  const { sessionId } = await createSession(String(user._id));
  sessions[label] = `gwa_session=${sessionId}`;
  return user;
}

async function call(path, { method = "GET", as, body, origin } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(as ? { cookie: sessions[as] } : {}),
      ...(origin ? { origin } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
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
  const userIds = Object.values(users).map((user) => user._id);
  const projectIds = projects.map((project) => project._id);
  for (const userId of userIds) {
    try { await revokeAllUserSessions(String(userId)); } catch {}
  }
  if (projectIds.length) {
    const projectFilter = { project: { $in: projectIds } };
    const resourceIds = [...projectIds, ...leads.map((lead) => lead._id), ...quotes.map((quote) => quote._id), ...invoices.map((invoice) => invoice._id)].map(String);
    try { await Promise.all([Assignment.deleteMany(projectFilter), Milestone.deleteMany(projectFilter), Message.deleteMany(projectFilter), FileRecord.deleteMany(projectFilter), AuditEvent.deleteMany({ resourceId: { $in: resourceIds } })]); } catch {}
  }
  if (leads.length) try { await Lead.deleteMany({ _id: { $in: leads.map((lead) => lead._id) } }); } catch {}
  if (quotes.length) try { await Quotation.deleteMany({ _id: { $in: quotes.map((quote) => quote._id) } }); } catch {}
  if (invoices.length) {
    try {
      await Payment.deleteMany({ invoice: { $in: invoices.map((invoice) => invoice._id) } });
      await Invoice.deleteMany({ _id: { $in: invoices.map((invoice) => invoice._id) } });
    } catch {}
  }
  if (projectIds.length) try { await Project.deleteMany({ _id: { $in: projectIds } }); } catch {}
  if (userIds.length) try { await User.deleteMany({ _id: { $in: userIds } }); } catch {}
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await disconnectRedis();
  await disconnectDatabase();
});

test("authorization policies block cross-owner access and keep internal notes admin-only", async () => {
  const client = await createUser("client-a", "CLIENT");
  const otherClient = await createUser("client-b", "CLIENT");
  const admin = await createUser("admin", "ADMIN");
  const assignedMember = await createUser("team-a", "TEAM_MEMBER");
  const otherMember = await createUser("team-b", "TEAM_MEMBER");

  const ownLead = await Lead.create({
    requestedBy: client._id,
    title: "Private project request",
    description: "Request with staff-only evaluation notes",
    internalNotes: "ADMIN_ONLY_REVIEW_NOTE",
  });
  leads.push(ownLead);

  const createdLead = await call("/api/v1/project-requests", {
    method: "POST",
    as: "client-a",
    body: { title: "New request", description: "A client-submitted request" },
  });
  assert.equal(createdLead.status, 201);
  leads.push(createdLead.body.data.lead);
  assert.equal("internalNotes" in createdLead.body.data.lead, false);
  assert.equal((await call("/api/v1/project-requests", { method: "POST", as: "team-a", body: { title: "Team request", description: "Must be denied" } })).status, 403);
  assert.equal((await call("/api/v1/project-requests", { method: "POST", as: "admin", body: { title: "Admin request", description: "Must use project administration" } })).status, 403);
  assert.equal((await call("/api/v1/project-requests/mine", { as: "team-a" })).status, 403);
  assert.equal((await call("/api/v1/project-requests/mine", { as: "admin" })).status, 403);

  const clientLeads = await call("/api/v1/project-requests/mine", { as: "client-a" });
  assert.equal(clientLeads.status, 200);
  assert.ok(clientLeads.body.data.leads.some((lead) => String(lead._id) === String(ownLead._id)));
  assert.ok(clientLeads.body.data.leads.every((lead) => !Object.hasOwn(lead, "internalNotes")));
  const adminLeads = await call("/api/v1/project-requests", { as: "admin" });
  assert.equal(adminLeads.status, 200);
  assert.equal(adminLeads.body.data.leads.find((lead) => String(lead._id) === String(ownLead._id)).internalNotes, "ADMIN_ONLY_REVIEW_NOTE");
  assert.equal((await call("/api/v1/project-requests/" + ownLead._id, { method: "PATCH", as: "admin", body: { status: "CONTACTED", internalNotes: "Follow up with client" } })).status, 200);
  assert.equal(await AuditEvent.countDocuments({ action: "PROJECT_REQUEST_REVIEWED", resourceId: String(ownLead._id) }), 1);

  const projectA = await Project.create({ client: client._id, name: "Client A project", description: "Private project A" });
  const projectB = await Project.create({ client: otherClient._id, name: "Client B project", description: "Private project B" });
  projects.push(projectA, projectB);
  await Assignment.create({ project: projectA._id, teamMember: assignedMember._id, assignedBy: admin._id });
  const milestone = await Milestone.create({ project: projectA._id, title: "Assigned milestone", order: 1 });

  assert.equal((await call(`/api/v1/projects/${projectA._id}`, { as: "client-b" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}`, { as: "team-b" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}`, { as: "client-a" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${projectA._id}`, { as: "team-a" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${projectA._id}`, { as: "admin" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/milestones`, { as: "client-b" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/milestones`, { as: "team-b" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/milestones`, { as: "team-a" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/milestones`, { as: "admin" })).status, 200);
  assert.equal((await call(`/api/v1/projects/milestones/${milestone._id}/progress`, { method: "PATCH", as: "client-a", body: { progress: 25 } })).status, 403);
  assert.equal((await call(`/api/v1/projects/milestones/${milestone._id}/progress`, { method: "PATCH", as: "team-b", body: { progress: 25 } })).status, 403);
  assert.equal((await call(`/api/v1/projects/milestones/${milestone._id}/progress`, { method: "PATCH", as: "team-a", body: { progress: 25 } })).status, 200);
  assert.equal((await call(`/api/v1/projects/milestones/${milestone._id}/progress`, { method: "PATCH", as: "admin", body: { progress: 50 } })).status, 200);

  assert.equal(await AuditEvent.countDocuments({ action: "MILESTONE_PROGRESS_UPDATED", resourceId: String(projectA._id) }), 2);
  const quoteA = await Quotation.create({ project: projectA._id, client: client._id, items: [{ description: "Design", quantity: 1, unitPrice: 100, total: 100 }], subtotal: 100, tax: 0, total: 100, status: "SENT" });
  const quoteB = await Quotation.create({ project: projectB._id, client: otherClient._id, items: [{ description: "Build", quantity: 1, unitPrice: 200, total: 200 }], subtotal: 200, tax: 0, total: 200, status: "SENT" });
  const draftQuote = await Quotation.create({ project: projectA._id, client: client._id, items: [{ description: "Consultation", quantity: 1, unitPrice: 50, total: 50 }], subtotal: 50, tax: 0, total: 50 });
  quotes.push(quoteA, quoteB, draftQuote);
  const invoiceA = await Invoice.create({ project: projectA._id, client: client._id, items: [{ description: "Design", quantity: 1, unitPrice: 100, total: 100 }], subtotal: 100, tax: 0, total: 100, status: "ISSUED" });
  const invoiceB = await Invoice.create({ project: projectB._id, client: otherClient._id, items: [{ description: "Build", quantity: 1, unitPrice: 200, total: 200 }], subtotal: 200, tax: 0, total: 200, status: "ISSUED" });
  invoices.push(invoiceA, invoiceB);

  const clientQuotes = await call("/api/v1/quotations", { as: "client-a" });
  assert.deepEqual(new Set(clientQuotes.body.data.quotations.map((quote) => String(quote._id))), new Set([String(quoteA._id), String(draftQuote._id)]));
  assert.equal((await call("/api/v1/quotations", { as: "team-a" })).status, 403);
  const adminQuotes = await call("/api/v1/quotations", { as: "admin" });
  assert.deepEqual(new Set(adminQuotes.body.data.quotations.map((quote) => String(quote._id))), new Set([String(quoteA._id), String(quoteB._id), String(draftQuote._id)]));
  assert.equal((await call(`/api/v1/quotations/${quoteA._id}/accept`, { method: "POST", as: "client-b" })).status, 403);
  assert.equal((await call(`/api/v1/quotations/${draftQuote._id}/send`, { method: "PATCH", as: "client-a" })).status, 403);
  const sentQuote = await call(`/api/v1/quotations/${draftQuote._id}/send`, { method: "PATCH", as: "admin" });
  assert.equal(sentQuote.status, 200);
  assert.equal(sentQuote.body.data.quotation.status, "SENT");
  assert.equal((await call(`/api/v1/quotations/${draftQuote._id}/send`, { method: "PATCH", as: "admin" })).status, 409);
  assert.equal((await call(`/api/v1/quotations/${quoteB._id}/decline`, { method: "POST", as: "client-a" })).status, 403);
  assert.equal((await call(`/api/v1/quotations/${quoteB._id}/decline`, { method: "POST", as: "client-b" })).body.data.quotation.status, "DECLINED");
  assert.equal((await call(`/api/v1/quotations/${quoteA._id}/accept`, { method: "POST", as: "client-a" })).status, 200);
  assert.equal(await AuditEvent.countDocuments({ action: "QUOTATION_SENT", resourceId: String(draftQuote._id) }), 1);
  assert.equal(await AuditEvent.countDocuments({ action: "QUOTATION_DECLINED", resourceId: String(quoteB._id) }), 1);
  assert.equal(await AuditEvent.countDocuments({ action: "QUOTATION_ACCEPTED", resourceId: String(quoteA._id) }), 1);
  const clientInvoices = await call("/api/v1/invoices", { as: "client-a" });
  assert.deepEqual(clientInvoices.body.data.invoices.map((invoice) => String(invoice._id)), [String(invoiceA._id)]);
  assert.equal((await call("/api/v1/invoices", { as: "team-a" })).status, 403);
  const adminInvoices = await call("/api/v1/invoices", { as: "admin" });
  assert.deepEqual(new Set(adminInvoices.body.data.invoices.map((invoice) => String(invoice._id))), new Set([String(invoiceA._id), String(invoiceB._id)]));
  assert.equal((await call(`/api/v1/invoices/${invoiceA._id}/payments`, { method: "POST", as: "client-a", body: { amount: 100 } })).status, 403);
  const recordedPayment = await call(`/api/v1/invoices/${invoiceA._id}/payments`, {
    method: "POST",
    as: "admin",
    body: { amount: 100, provider: "manual", reference: `authz-${Date.now()}` },
  });
  assert.equal(recordedPayment.status, 201);

  await Message.create({ project: projectA._id, author: client._id, body: "Project A discussion" });
  assert.equal((await call(`/api/v1/projects/${projectA._id}/messages`, { as: "client-b" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/messages`, { as: "team-b" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/messages`, { as: "client-a" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/messages`, { as: "team-a" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/messages`, { as: "admin" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/messages`, { method: "POST", as: "client-b", body: { body: "IDOR attempt" } })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/messages`, { method: "POST", as: "team-a", body: { body: "Assigned team update" } })).status, 201);

  const fileMetadata = { name: "brief.pdf", mimeType: "application/pdf", size: 512 };
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files`, { method: "POST", as: "client-b", body: fileMetadata })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files`, { method: "POST", as: "team-b", body: fileMetadata })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files`, { method: "POST", as: "team-a", body: fileMetadata })).status, 201);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files`, { method: "POST", as: "client-a", body: fileMetadata })).status, 201);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files`, { method: "POST", as: "admin", body: fileMetadata })).status, 201);
  const projectFiles = await call(`/api/v1/projects/${projectA._id}/files`, { as: "client-a" });
  assert.equal(projectFiles.status, 200);
  assert.equal(projectFiles.body.data.files.length, 3);
  assert.ok(projectFiles.body.data.files.every((file) => !Object.hasOwn(file, "storageKey")));
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files`, { as: "client-b" })).status, 403);
  const teamUploadedFile = projectFiles.body.data.files.find((file) => String(file.uploadedBy) === String(assignedMember._id));
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files/${teamUploadedFile._id}`, { method: "DELETE", as: "client-a" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${projectA._id}/files/${teamUploadedFile._id}`, { method: "DELETE", as: "team-a" })).status, 204);
  assert.equal(await AuditEvent.countDocuments({ action: "FILE_DELETED", resourceId: String(projectA._id) }), 1);
  assert.equal(await AuditEvent.countDocuments({ action: "QUOTATION_SENT", resourceId: String(draftQuote._id) }), 1);

  const originalFindById = Project.findById;
  const originalConsoleError = console.error;
  try {
    Project.findById = () => ({ lean: () => Promise.reject(new Error("forced project lookup failure")) });
    console.error = () => {};
    const forwardedError = await call(`/api/v1/projects/${projectA._id}/messages`, { as: "client-a" });
    assert.equal(forwardedError.status, 500);
    assert.equal(forwardedError.body.code, "INTERNAL_SERVER_ERROR");
  } finally {
    Project.findById = originalFindById;
    console.error = originalConsoleError;
  }
});

test("quotation transitions enforce role, ownership, allowed state, and audit events", async () => {
  const client = await createUser("quote-policy-client", "CLIENT");
  const otherClient = await createUser("quote-policy-other", "CLIENT");
  const admin = await createUser("quote-policy-admin", "ADMIN");
  const project = await Project.create({ client: client._id, name: "Quotation policy project", description: "Quote transition fixture" });
  projects.push(project);
  const draftQuote = await Quotation.create({ project: project._id, client: client._id, items: [{ description: "Strategy", quantity: 1, unitPrice: 100, total: 100 }], subtotal: 100, tax: 0, total: 100, status: "DRAFT" });
  const acceptQuote = await Quotation.create({ project: project._id, client: client._id, items: [{ description: "Design", quantity: 1, unitPrice: 200, total: 200 }], subtotal: 200, tax: 0, total: 200, status: "SENT" });
  const declineQuote = await Quotation.create({ project: project._id, client: client._id, items: [{ description: "Build", quantity: 1, unitPrice: 300, total: 300 }], subtotal: 300, tax: 0, total: 300, status: "SENT" });
  quotes.push(draftQuote, acceptQuote, declineQuote);

  assert.equal((await call("/api/v1/quotations/" + draftQuote._id + "/send", { method: "PATCH", as: "quote-policy-client" })).status, 403);
  const sent = await call("/api/v1/quotations/" + draftQuote._id + "/send", { method: "PATCH", as: "quote-policy-admin" });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.data.quotation.status, "SENT");
  assert.equal((await call("/api/v1/quotations/" + draftQuote._id + "/send", { method: "PATCH", as: "quote-policy-admin" })).status, 409);

  assert.equal((await call("/api/v1/quotations/" + acceptQuote._id + "/accept", { method: "POST", as: "quote-policy-other" })).status, 403);
  const accepted = await call("/api/v1/quotations/" + acceptQuote._id + "/accept", { method: "POST", as: "quote-policy-client" });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.data.quotation.status, "ACCEPTED");
  assert.equal((await call("/api/v1/quotations/" + acceptQuote._id + "/decline", { method: "POST", as: "quote-policy-client" })).status, 409);

  const declined = await call("/api/v1/quotations/" + declineQuote._id + "/decline", { method: "POST", as: "quote-policy-client" });
  assert.equal(declined.status, 200);
  assert.equal(declined.body.data.quotation.status, "DECLINED");
  assert.equal(await AuditEvent.countDocuments({ action: "QUOTATION_SENT", resourceId: String(draftQuote._id), actor: admin._id }), 1);
  assert.equal(await AuditEvent.countDocuments({ action: "QUOTATION_ACCEPTED", resourceId: String(acceptQuote._id), actor: client._id }), 1);
  assert.equal(await AuditEvent.countDocuments({ action: "QUOTATION_DECLINED", resourceId: String(declineQuote._id), actor: client._id }), 1);
});

test("file metadata retrieval and deletion are project-scoped and audited", async () => {
  const client = await createUser("file-policy-client", "CLIENT");
  const otherClient = await createUser("file-policy-other", "CLIENT");
  const admin = await createUser("file-policy-admin", "ADMIN");
  const team = await createUser("file-policy-team", "TEAM_MEMBER");
  const project = await Project.create({ client: client._id, name: "File policy project", description: "File metadata authorization fixture" });
  projects.push(project);
  await Assignment.create({ project: project._id, teamMember: team._id, assignedBy: admin._id });

  const metadata = { name: "project-brief.pdf", mimeType: "application/pdf", size: 2048 };
  const teamUpload = await call("/api/v1/projects/" + project._id + "/files", { method: "POST", as: "file-policy-team", body: metadata });
  const clientUpload = await call("/api/v1/projects/" + project._id + "/files", { method: "POST", as: "file-policy-client", body: metadata });
  assert.equal(teamUpload.status, 201);
  assert.equal(clientUpload.status, 201);
  assert.equal(Object.hasOwn(teamUpload.body.data.file, "storageKey"), false);

  const listing = await call("/api/v1/projects/" + project._id + "/files", { as: "file-policy-client" });
  assert.equal(listing.status, 200);
  assert.equal(listing.body.data.files.length, 2);
  assert.ok(listing.body.data.files.every((file) => !Object.hasOwn(file, "storageKey")));
  assert.equal((await call("/api/v1/projects/" + project._id + "/files", { as: "file-policy-other" })).status, 403);
  assert.equal((await call("/api/v1/projects/" + project._id + "/files/" + teamUpload.body.data.file._id, { method: "DELETE", as: "file-policy-client" })).status, 403);
  assert.equal((await call("/api/v1/projects/" + project._id + "/files/" + teamUpload.body.data.file._id, { method: "DELETE", as: "file-policy-team" })).status, 204);
  assert.equal((await call("/api/v1/projects/" + project._id + "/files/" + clientUpload.body.data.file._id, { method: "DELETE", as: "file-policy-admin" })).status, 204);

  const registered = await AuditEvent.find({ action: "FILE_REGISTERED", resourceId: String(project._id) }).lean();
  const deleted = await AuditEvent.find({ action: "FILE_DELETED", resourceId: String(project._id) }).lean();
  assert.equal(registered.length, 2);
  assert.deepEqual(new Set(registered.map((event) => String(event.actor))), new Set([String(client._id), String(team._id)]));
  assert.equal(deleted.length, 2);
  assert.deepEqual(new Set(deleted.map((event) => String(event.actor))), new Set([String(admin._id), String(team._id)]));
  assert.ok(deleted.every((event) => event.metadata.fileId && event.metadata.name === metadata.name));
});

test("unassigned team members and anonymous callers cannot reach project collaboration or billing data", async () => {
  const client = await createUser("scope-client", "CLIENT");
  const assigned = await createUser("scope-assigned", "TEAM_MEMBER");
  await createUser("scope-unassigned", "TEAM_MEMBER");
  const admin = await createUser("scope-admin", "ADMIN");
  const project = await Project.create({ client: client._id, name: "Assignment scope project", description: "Access boundary fixture" });
  projects.push(project);
  await Assignment.create({ project: project._id, teamMember: assigned._id, assignedBy: admin._id });
  const milestone = await Milestone.create({ project: project._id, title: "Scoped milestone", order: 1 });
  await Message.create({ project: project._id, author: client._id, body: "Private project update" });

  assert.equal((await call(`/api/v1/projects/${project._id}/messages`)).status, 401);
  assert.equal((await call(`/api/v1/projects/${project._id}/files`)).status, 401);
  assert.equal((await call("/api/v1/quotations")).status, 401);
  assert.equal((await call("/api/v1/invoices")).status, 401);
  assert.equal((await call(`/api/v1/projects/${project._id}/messages`, { as: "scope-unassigned" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${project._id}/files`, { as: "scope-unassigned" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${project._id}/messages`, { method: "POST", as: "scope-unassigned", body: { body: "Unauthorized message" } })).status, 403);
  assert.equal((await call(`/api/v1/projects/${project._id}/files`, { method: "POST", as: "scope-unassigned", body: { name: "unauthorized.pdf", mimeType: "application/pdf", size: 12 } })).status, 403);
  assert.equal((await call(`/api/v1/projects/milestones/${milestone._id}/progress`, { method: "PATCH", as: "scope-unassigned", body: { progress: 20 } })).status, 403);
  assert.equal((await call("/api/v1/quotations", { as: "scope-unassigned" })).status, 403);
  assert.equal((await call("/api/v1/invoices", { as: "scope-unassigned" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${project._id}/messages`, { as: "scope-assigned" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${project._id}/milestones`, { as: "scope-assigned" })).status, 200);
  assert.equal((await call(`/api/v1/projects/${project._id}/assignments`, { as: "scope-client" })).status, 403);
  assert.equal((await call(`/api/v1/projects/${project._id}/assignments`, { as: "scope-assigned" })).status, 403);
  const assignments = await call(`/api/v1/projects/${project._id}/assignments`, { as: "scope-admin" });
  assert.equal(assignments.status, 200);
  assert.equal(assignments.body.data.assignments[0].teamMember.email, assigned.email);
  assert.equal("passwordHash" in assignments.body.data.assignments[0].teamMember, false);
  assert.equal((await call("/api/v1/users/clients", { as: "scope-client" })).status, 403);
  assert.equal((await call("/api/v1/users/clients", { as: "scope-unassigned" })).status, 403);
  const clients = await call("/api/v1/users/clients", { as: "scope-admin" });
  assert.equal(clients.status, 200);
  assert.ok(clients.body.data.users.some((user) => String(user.id) === String(client._id)));
  assert.ok(clients.body.data.users.every((user) => !Object.hasOwn(user, "passwordHash")));

  const profile = await call("/api/v1/users/me", { as: "scope-client" });
  assert.equal(profile.status, 200);
  const profileUpdate = await call("/api/v1/users/me", { method: "PATCH", as: "scope-client", body: { firstName: "Updated", lastName: "Client", phone: "+254700000000" } });
  assert.equal(profileUpdate.status, 200);
  assert.equal(profileUpdate.body.data.user.name.firstName, "Updated");
  assert.equal("passwordHash" in profileUpdate.body.data.user, false);
  assert.equal((await call("/api/v1/users/me", { method: "PATCH", as: "scope-client", body: { role: "ADMIN" } })).status, 400);

  const createdProject = await call("/api/v1/projects", { method: "POST", as: "scope-admin", body: { client: String(client._id), name: "Created over HTTP", description: "Project setup workflow" } });
  assert.equal(createdProject.status, 201);
  projects.push(createdProject.body.data.project);
  const createdMilestone = await call(`/api/v1/projects/${createdProject.body.data.project._id}/milestones`, { method: "POST", as: "scope-admin", body: { title: "Kickoff", order: 1 } });
  assert.equal(createdMilestone.status, 201);
  assert.equal(createdMilestone.body.data.milestone.title, "Kickoff");
  const createdQuote = await call(`/api/v1/projects/${project._id}/quotations`, { method: "POST", as: "scope-admin", body: { items: [{ description: "Design", quantity: 2, unitPrice: 50 }], tax: 5 } });
  assert.equal(createdQuote.status, 201);
  assert.equal(createdQuote.body.data.quotation.total, 105);
  quotes.push(createdQuote.body.data.quotation);
  const createdInvoice = await call(`/api/v1/projects/${project._id}/invoices`, { method: "POST", as: "scope-admin", body: { items: [{ description: "Build", quantity: 1, unitPrice: 200 }], tax: 10 } });
  assert.equal(createdInvoice.status, 201);
  assert.equal(createdInvoice.body.data.invoice.total, 210);
  invoices.push(createdInvoice.body.data.invoice);
  assert.equal((await call(`/api/v1/projects/${project._id}/quotations`, { method: "POST", as: "scope-unassigned", body: { items: [{ description: "No access", quantity: 1, unitPrice: 1 }] } })).status, 403);

  const assignmentCreate = await call(`/api/v1/projects/${project._id}/assignments`, { method: "POST", as: "scope-admin", body: { teamMember: String(users["scope-unassigned"]._id) } });
  assert.equal(assignmentCreate.status, 201);
  const assignmentRemove = await call(`/api/v1/projects/${project._id}/assignments/${users["scope-unassigned"]._id}`, { method: "DELETE", as: "scope-admin" });
  assert.equal(assignmentRemove.status, 204);

  const allowedOrigin = await call("/api/v1/health", { origin: "http://localhost:5173" });
  assert.equal(allowedOrigin.status, 200);
  assert.equal(allowedOrigin.body.success, true);
  assert.equal(allowedOrigin.headers?.get("access-control-allow-origin"), "http://localhost:5173");
  assert.equal(allowedOrigin.headers?.get("access-control-allow-credentials"), "true");
  const deniedOrigin = await call("/api/v1/health", { origin: "https://unapproved.example" });
  assert.equal(deniedOrigin.headers?.get("access-control-allow-origin"), null);
});

