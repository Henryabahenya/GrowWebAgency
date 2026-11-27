import "../../backend/tests/test-environment.js";

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, test } from "node:test";
import app from "../../backend/src/app.js";
import { connectDatabase, disconnectDatabase } from "../../backend/src/config/database.js";
import { connectRedis, disconnectRedis } from "../../backend/src/config/redis.js";
import { revokeAllUserSessions } from "../../backend/src/modules/auth/session.service.js";
import { AuditEvent, FileRecord, Message } from "../../backend/src/modules/collaboration/collaboration.model.js";
import { Invoice, Payment, Quotation } from "../../backend/src/modules/billing/billing.model.js";
import Lead from "../../backend/src/modules/leads/lead.model.js";
import Assignment from "../../backend/src/modules/projects/assignment.model.js";
import Milestone from "../../backend/src/modules/projects/milestone.model.js";
import Project from "../../backend/src/modules/projects/project.model.js";
import User from "../../backend/src/modules/users/user.model.js";
import { hashPassword } from "../../backend/src/utils/password.js";

const chrome = process.env.CHROME_BIN || "google-chrome";
const hasChrome = spawnSync(chrome, ["--version"], { stdio: "ignore" }).status === 0;
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const accounts = {};
const projectIds = [];
let apiServer;
let viteServer;
let browser;
let browserSocket;
let browserProfile;
let backendOrigin;
let debugPort;

before(async () => {
  await connectDatabase();
  await connectRedis();
  const passwordHash = await hashPassword("Live-stack-test-password-928!");
  for (const [label, role, teamRole] of [
    ["admin", "ADMIN", null],
    ["client", "CLIENT", null],
    ["otherClient", "CLIENT", null],
    ["team", "TEAM_MEMBER", "WEB_DEVELOPER"],
    ["unassigned", "TEAM_MEMBER", "WEB_DEVELOPER"],
  ]) {
    accounts[label] = await User.create({
      name: { firstName: label === "otherClient" ? "Other" : label[0].toUpperCase() + label.slice(1), lastName: "LiveTest" },
      email: `live-${label}-${suffix}@example.test`,
      passwordHash,
      role,
      teamRole,
      status: "ACTIVE",
    });
  }

  apiServer = http.createServer(app);
  await new Promise((resolve, reject) => {
    apiServer.once("error", reject);
    apiServer.listen(0, "localhost", resolve);
  });
  backendOrigin = `http://localhost:${apiServer.address().port}`;
  viteServer = spawn(process.execPath, [
    new URL("../node_modules/vite/bin/vite.js", import.meta.url).pathname,
    "--host", "localhost", "--port", "5173", "--strictPort",
  ], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, GWA_BACKEND_ORIGIN: backendOrigin },
    stdio: "ignore",
  });
  await waitFor(async () => (await fetch("http://localhost:5173")).ok, "Vite frontend");

  browserProfile = await mkdtemp(join(tmpdir(), "gwa-live-stack-chrome-"));
  browser = spawn(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--remote-debugging-port=0", "--user-data-dir=" + browserProfile, "about:blank"], { stdio: "ignore" });
  const activePortFile = join(browserProfile, "DevToolsActivePort");
  await waitFor(async () => { try { return Boolean(await readFile(activePortFile, "utf8")); } catch { return false; } }, "Chrome DevTools endpoint");
  [debugPort] = (await readFile(activePortFile, "utf8")).trim().split("\n");
  const targets = await (await fetch("http://127.0.0.1:" + debugPort + "/json/list")).json();
  const page = targets.find((target) => target.type === "page");
  if (!page) throw new Error("Chrome did not create a page target");
  browserSocket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    browserSocket.addEventListener("open", resolve, { once: true });
    browserSocket.addEventListener("error", reject, { once: true });
  });
});

after(async () => {
  browserSocket?.close();
  await stopChild(browser);
  await stopChild(viteServer);
  if (browserProfile) await rm(browserProfile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  const ids = Object.values(accounts).map((user) => user._id);
  for (const user of Object.values(accounts)) await revokeAllUserSessions(String(user._id)).catch(() => {});
  if (projectIds.length) {
    const invoices = await Invoice.find({ project: { $in: projectIds } }).select("_id").lean();
    await Promise.all([
      Assignment.deleteMany({ project: { $in: projectIds } }),
      Milestone.deleteMany({ project: { $in: projectIds } }),
      Message.deleteMany({ project: { $in: projectIds } }),
      FileRecord.deleteMany({ project: { $in: projectIds } }),
      AuditEvent.deleteMany({ actor: { $in: ids } }),
      Quotation.deleteMany({ project: { $in: projectIds } }),
      Payment.deleteMany({ invoice: { $in: invoices.map((invoice) => invoice._id) } }),
      Invoice.deleteMany({ _id: { $in: invoices.map((invoice) => invoice._id) } }),
      Lead.deleteMany({ requestedBy: { $in: ids } }),
    ]);
    await Project.deleteMany({ _id: { $in: projectIds } });
  }
  else if (ids.length) await AuditEvent.deleteMany({ actor: { $in: ids } });
  if (Object.keys(accounts).length) await User.deleteMany({ _id: { $in: ids } });
  if (apiServer?.listening) await new Promise((resolve) => apiServer.close(resolve));
  await disconnectRedis();
  await disconnectDatabase();
});

async function waitFor(check, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try { if (await check()) return; } catch {}
    await delay(150);
  }
  throw new Error("Timed out waiting for " + label);
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGTERM");
  await Promise.race([exited, delay(2500)]);
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
}

let nextCommand = 0;
const pendingCommands = new Map();
function sendCdp(method, params = {}) {
  const id = ++nextCommand;
  return new Promise((resolve, reject) => {
    pendingCommands.set(id, { resolve, reject });
    browserSocket.send(JSON.stringify({ id, method, params }));
  });
}

test("live frontend and backend cover cookie auth, RBAC, projects, billing, collaboration, CORS and errors", { skip: !hasChrome }, async () => {
  browserSocket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Page.javascriptDialogOpening") {
      sendCdp("Page.handleJavaScriptDialog", { accept: true, promptText: "Internal live E2E review note" }).catch(() => {});
    }
    if (message.id && pendingCommands.has(message.id)) {
      const { resolve, reject } = pendingCommands.get(message.id);
      pendingCommands.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    }
  });
  async function evaluate(expression) {
    const result = await sendCdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  }
  async function fill(selector, value) {
    const result = await evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) return false; const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto,"value").set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true})); return true; })()`);
    assert.equal(result, true, "Expected form control " + selector);
  }
  async function clickText(selector, text) {
    const result = await evaluate(`(() => { const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find((item)=>item.innerText.trim().includes(${JSON.stringify(text)})); if(!el) return false; el.click(); return true; })()`);
    assert.equal(result, true, "Expected control " + text);
  }
  async function waitText(text) {
    try { await waitFor(async () => (await evaluate("document.body.innerText.includes(" + JSON.stringify(text) + ")")) === true, "UI text " + text); }
    catch (error) { const body = await evaluate("document.body.innerText"); throw new Error(error.message + ". UI text: " + String(body).slice(-800)); }
  }
  async function apiCall(path, method = "GET", body) {
    return evaluate(`(async()=>{const response=await fetch(${JSON.stringify(backendOrigin + "/api/v1" + path)},{method:${JSON.stringify(method)},credentials:"include",headers:${body ? "{\"content-type\":\"application/json\"}" : "{}"},body:${body ? JSON.stringify(JSON.stringify(body)) : "undefined"}});return {status:response.status,headers:{allowOrigin:response.headers.get("access-control-allow-origin"),allowCredentials:response.headers.get("access-control-allow-credentials")},body:await response.json().catch(()=>null)}})()`);
  }
  async function login(account) {
    await clickText(".site-header .nav-login", "Sign in");
    await waitText("Welcome back.");
    await fill('input[name="email"]', accounts[account].email);
    await fill('input[name="password"]', "Live-stack-test-password-928!");
    await clickText(".auth-panel button.button", "Sign in");
    const heading = accounts[account].role === "TEAM_MEMBER"
      ? "Your work, in one place."
      : (accounts[account].role === "CLIENT" ? "Good to see you, " : "Welcome back, ") + accounts[account].name.firstName + ".";
    await waitText(heading);
  }
  async function signOutHere() {
    const accountPanelVisible = await evaluate('document.querySelector(".session-card")!==null');
    if (!accountPanelVisible) {
      await clickText(".side-nav button", "Account");
      await waitText("Profile and security");
    }
    await clickText(".session-card button", "Sign out here");
    await waitText("Good work.");
  }
  await sendCdp("Page.enable");
  await sendCdp("Runtime.enable");
  await sendCdp("Page.navigate", { url: "http://localhost:5173/" });
  await waitText("Good work.");

  await login("admin");
  await clickText(".side-nav button", "Projects");
  await waitText("Create project");
  await fill('select[name="client"]', String(accounts.client._id));
  await fill('form.request-form input[name="name"]', "Live stack project");
  await fill('form.request-form textarea[name="description"]', "Project created through the real frontend and API.");
  await clickText("form.request-form button", "Create project");
  await waitFor(async () => (await Project.exists({ name: "Live stack project" })) !== null, "persisted project");
  const project = await Project.findOne({ name: "Live stack project" }).lean();
  projectIds.push(project._id);
  await clickText("form.inline-form button", "Add milestone");
  await fill('input[name="title"]', "Discovery");
  await clickText("form.inline-form button", "Add milestone");
  await waitFor(async () => (await Milestone.exists({ project: project._id, title: "Discovery" })) !== null, "persisted milestone");
  await fill('select[name="status"]', "ACTIVE");
  await clickText("form.inline-form button", "Update project");
  await waitFor(async () => (await Project.findById(project._id).lean()).status === "ACTIVE", "project status update");
  await waitFor(() => evaluate('document.querySelector(".assignment-list input[type=checkbox]")!==null'), "team assignment control");
  await evaluate('document.querySelector(".assignment-list input[type=checkbox]").click()');
  await waitFor(async () => (await Assignment.exists({ project: project._id, teamMember: accounts.team._id })) !== null, "team assignment");

  await clickText(".side-nav button", "Billing");
  await waitText("Create billing records");
  await fill('.account-grid .request-form select[name="project"]', String(project._id));
  await fill('.account-grid .request-form input[name="description"]', "Design delivery");
  await fill('.account-grid .request-form input[name="unitPrice"]', "100");
  await clickText('.account-grid .request-form button', "Create quotation");
  await waitFor(async () => (await Quotation.exists({ project: project._id })) !== null, "persisted quotation");
  await fill('.account-grid > form.request-form:nth-of-type(2) select[name="project"]', String(project._id));
  await fill('.account-grid > form.request-form:nth-of-type(2) input[name="description"]', "Build delivery");
  await fill('.account-grid > form.request-form:nth-of-type(2) input[name="unitPrice"]', "250");
  await clickText('.account-grid .request-form button', "Create invoice");
  await waitFor(async () => (await Invoice.exists({ project: project._id })) !== null, "persisted invoice");
  let quote = await Quotation.findOne({ project: project._id }).lean();
  let invoice = await Invoice.findOne({ project: project._id }).lean();
  await clickText(".data-table button", "Send to client");
  await waitFor(async () => (await Quotation.findById(quote._id).lean()).status === "SENT", "quotation send transition");
  await fill('.payment-record input[name="amount"]', "50");
  await fill('.payment-record input[name="provider"]', "manual");
  await fill('.payment-record input[name="reference"]', "live-reference-" + suffix);
  await clickText(".payment-record button", "Record payment");
  await waitFor(async () => (await Invoice.findById(invoice._id).lean()).amountPaid === 50, "payment recording");

  await clickText(".side-nav button", "Account");
  await waitText("Profile and security");
  await fill('.account-grid form.request-form input:not([disabled])', "UpdatedAdmin");
  await clickText('.account-grid form.request-form button', "Save profile");
  await waitFor(async () => (await User.findById(accounts.admin._id).lean()).name.firstName === "UpdatedAdmin", "profile update");
  accounts.admin.name.firstName = "UpdatedAdmin";
  const allowedOrigin = await fetch(backendOrigin + "/api/v1/health", { headers: { origin: "http://localhost:5173" } });
  assert.equal(allowedOrigin.status, 200);
  assert.equal(allowedOrigin.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.equal(allowedOrigin.headers.get("access-control-allow-credentials"), "true");
  const deniedOrigin = await fetch(backendOrigin + "/api/v1/health", { headers: { origin: "https://unapproved.example" } });
  assert.equal(deniedOrigin.status, 200);
  assert.equal(deniedOrigin.headers.get("access-control-allow-origin"), null);
  const missingRoute = await apiCall("/route-that-does-not-exist");
  assert.equal(missingRoute.status, 404);
  assert.equal(missingRoute.body.code, "NOT_FOUND");

  await signOutHere();
  await login("team");
  const forbiddenBilling = await apiCall("/invoices");
  assert.equal(forbiddenBilling.status, 403);
  assert.equal((await apiCall(`/projects/${project._id}`)).status, 200);
  await signOutHere();
  await login("unassigned");
  assert.equal((await apiCall(`/projects/${project._id}`)).status, 403);
  await signOutHere();
  await login("team");
  await clickText(".side-nav button", "Projects");
  await waitText("Assigned projects");
  await clickText(".project-expand", "Live stack project");
  await waitText("Discovery");
  await fill('input[aria-label="Progress Discovery"]', "40");
  await clickText("button.save-progress", "Save");
  await waitFor(async () => (await Milestone.findOne({ project: project._id }).lean()).progress === 40, "team milestone progress");
  await fill('.message-panel input', "Team update from live UI");
  await clickText(".message-panel button", "Send");
  await waitFor(async () => (await Message.exists({ project: project._id, body: "Team update from live UI" })) !== null, "collaboration message");
  const fileResult = await apiCall(`/projects/${project._id}/files`, "POST", { name: "brief.pdf", mimeType: "application/pdf", size: 128 });
  assert.equal(fileResult.status, 201);
  assert.equal(Object.hasOwn(fileResult.body.data.file, "storageKey"), false);

  await signOutHere();
  await login("client");
  const foreignProject = await apiCall(`/projects/${project._id}`);
  assert.equal(foreignProject.status, 200);
  await signOutHere();
  await login("otherClient");
  assert.equal((await apiCall(`/projects/${project._id}`)).status, 403);
  await signOutHere();
  await waitText("Good work.");
  await login("client");
  await clickText(".side-nav button", "Billing");
  await waitText("Quotations");
  await clickText(".data-table button", "Accept");
  await waitFor(async () => (await Quotation.findById(quote._id).lean()).status === "ACCEPTED", "client quotation acceptance");
  await clickText(".side-nav button", "Projects");
  await waitText("Live stack project");
  await clickText(".project-expand", "Live stack project");
  await fill('.message-panel input', "Client update from live UI");
  await clickText(".message-panel button", "Send");
  await waitFor(async () => (await Message.exists({ project: project._id, body: "Client update from live UI" })) !== null, "client collaboration message");
  await clickText("button", "+ New project request");
  await waitText("Your requests");
  await fill('input[name="title"]', "Follow-up request");
  await fill('textarea[name="description"]', "Created from the live client workspace.");
  await clickText("form.request-form button", "Send request");
  await waitFor(async () => (await Lead.exists({ requestedBy: accounts.client._id, title: "Follow-up request" })) !== null, "client project request");

  await signOutHere();
  await waitText("Good work.");
  await login("admin");
  await clickText(".side-nav button", "Requests");
  await waitText("Follow-up request");
  await clickText(".row-actions button", "Qualify");
  await waitFor(async () => (await Lead.findOne({ requestedBy: accounts.client._id, title: "Follow-up request" }).lean()).status === "QUALIFIED", "admin lead review");
  await waitFor(async () => (await Lead.findOne({ requestedBy: accounts.client._id, title: "Follow-up request" }).lean()).internalNotes === "Internal live E2E review note", "admin-only review note");
  await clickText(".side-nav button", "Account");
  await waitText("Profile and security");
  await clickText(".session-card button", "Sign out all sessions");
  await waitFor(async () => (await evaluate('fetch("/api/v1/auth/me",{credentials:"include"}).then((r)=>r.status)')) === 401, "logout-all session revocation");
});
