import "./test-environment.js";

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import app from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { connectRedis, disconnectRedis } from "../src/config/redis.js";
import { createSession, revokeAllUserSessions } from "../src/modules/auth/session.service.js";
import { Invoice, Payment } from "../src/modules/billing/billing.model.js";
import { AuditEvent } from "../src/modules/collaboration/collaboration.model.js";
import Project from "../src/modules/projects/project.model.js";
import User from "../src/modules/users/user.model.js";

let server;
let baseUrl;
let admin;
let client;
const cookies = {};
const projects = [];
const invoices = [];

async function createInvoice(total = 100) {
  const project = await Project.create({ client: client._id, name: "Payment test project", description: "Isolated payment integration fixture" });
  projects.push(project);
  const invoice = await Invoice.create({
    project: project._id,
    client: client._id,
    items: [{ description: "Test service", quantity: 1, unitPrice: total, total }],
    subtotal: total,
    tax: 0,
    total,
    amountPaid: 0,
    status: "ISSUED",
  });
  invoices.push(invoice);
  return invoice;
}

async function call(invoiceId, { as = "admin", body } = {}) {
  const response = await fetch(`${baseUrl}/api/v1/invoices/${invoiceId}/payments`, {
    method: "POST",
    headers: {
      cookie: cookies[as],
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  await connectDatabase();
  await connectRedis();
  admin = await User.create({ name: { firstName: "Payment", lastName: "Admin" }, email: `payment-admin-${Date.now()}@example.test`, role: "ADMIN", status: "ACTIVE" });
  client = await User.create({ name: { firstName: "Payment", lastName: "Client" }, email: `payment-client-${Date.now()}@example.test`, role: "CLIENT", status: "ACTIVE" });
  for (const [role, user] of [["admin", admin], ["client", client]]) {
    const { sessionId } = await createSession(String(user._id));
    cookies[role] = `gwa_session=${sessionId}`;
  }
  server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  const userIds = [admin?._id, client?._id].filter(Boolean);
  for (const userId of userIds) {
    try { await revokeAllUserSessions(String(userId)); } catch {}
  }
  if (invoices.length) {
    await AuditEvent.deleteMany({ resourceId: { $in: invoices.map((invoice) => String(invoice._id)) } });
    await Payment.deleteMany({ invoice: { $in: invoices.map((invoice) => invoice._id) } });
    await Invoice.deleteMany({ _id: { $in: invoices.map((invoice) => invoice._id) } });
  }
  if (projects.length) await Project.deleteMany({ _id: { $in: projects.map((project) => project._id) } });
  if (userIds.length) await User.deleteMany({ _id: { $in: userIds } });
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await disconnectRedis();
  await disconnectDatabase();
});

test("payment recording enforces admin authorization and strict validated payloads", async () => {
  const invoice = await createInvoice();
  assert.equal((await call(invoice._id, { as: "client", body: { amount: 50, provider: "manual", reference: "client-forbidden" } })).status, 403);
  assert.equal((await call(invoice._id, { body: { amount: "50", provider: "manual", reference: "string-amount" } })).status, 400);
  assert.equal((await call(invoice._id, { body: { amount: 50, provider: "manual", reference: "forged-total", total: 50 } })).status, 400);
  assert.equal((await Payment.countDocuments({ invoice: invoice._id })), 0);
});

test("payment recording rejects overpayments without persisting a payment", async () => {
  const invoice = await createInvoice(100);
  const response = await call(invoice._id, { body: { amount: 100.01, provider: "manual", reference: `overpay-${Date.now()}` } });
  assert.equal(response.status, 409);
  assert.equal(response.body.code, "OVERPAYMENT");
  assert.equal(await Payment.countDocuments({ invoice: invoice._id }), 0);
  assert.equal((await Invoice.findById(invoice._id)).amountPaid, 0);
});

test("payment provider reference is idempotent and cannot be reused with different details", async () => {
  const invoice = await createInvoice(100);
  const payload = { amount: 40, provider: "manual", reference: `idempotent-${Date.now()}` };
  const first = await call(invoice._id, { body: payload });
  assert.equal(first.status, 201);
  assert.equal(first.body.data.invoice.amountPaid, 40);

  const replay = await call(invoice._id, { body: payload });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.idempotent, true);
  assert.equal(replay.body.data.invoice.amountPaid, 40);
  assert.equal(await Payment.countDocuments({ invoice: invoice._id }), 1);

  const conflict = await call(invoice._id, { body: { ...payload, amount: 50 } });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, "IDEMPOTENCY_CONFLICT");
  assert.equal((await Invoice.findById(invoice._id)).amountPaid, 40);
});

test("a valid payment updates invoice balance and status using server-side totals", async () => {
  const invoice = await createInvoice(75);
  const response = await call(invoice._id, { body: { amount: 75, provider: "manual", reference: `paid-${Date.now()}` } });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.invoice.amountPaid, 75);
  assert.equal(response.body.data.invoice.status, "PAID");
  assert.equal(response.body.data.payment.recordedBy, String(admin._id));
  assert.equal(await AuditEvent.countDocuments({ action: "PAYMENT_RECORDED", resourceId: String(invoice._id) }), 1);
});
