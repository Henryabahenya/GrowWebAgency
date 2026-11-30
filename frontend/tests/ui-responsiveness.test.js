import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../src/main.jsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/style.css", import.meta.url), "utf8");

test("API requests include the cookie session and role workspaces use scoped endpoints", () => {
  assert.match(source, /credentials:\s*["']include["']/);
  assert.match(source, /user\.role === "CLIENT"/);
  assert.match(source, /user\.role === "TEAM_MEMBER"/);
  assert.match(source, /user\.role === "ADMIN"/);
  assert.match(source, /api\("\/projects\/mine"\)/);
  assert.match(source, /api\("\/projects\/assigned"\)/);
  assert.match(source, /api\("\/project-requests",\s*\{\s*method:\s*"POST"/);
  assert.match(source, /"\/users\/clients"/);
  assert.match(source, /"\/projects\/" \+ project\._id \+ "\/assignments"/);
  assert.ok(source.includes("projectId") && source.includes("kind === \"quotation\""));
  assert.match(source, /"\/invoices\/" \+ invoice\._id \+ "\/payments"/);
});

test("registration duplicate-account handling preserves the clear 409 message", () => {
  assert.match(source, /e2\.status === 409/);
  assert.match(source, /ACCOUNT_ALREADY_EXISTS/);
  assert.match(source, /That account already exists in the database\./);
});

test("public project request and portfolio views describe available functionality honestly", () => {
  assert.match(source, /page === "project-request"/);
  assert.match(source, /page === "portfolio"/);
  assert.match(source, /not published client case studies/);
  assert.match(source, /Downloads will be available once file storage is connected/);
});

test("responsive rules adapt public, workspace, and project detail layouts", () => {
  assert.match(styles, /@media\s*\(max-width:\s*950px\)/);
  assert.match(styles, /@media\s*\(max-width:\s*700px\)/);
  assert.match(styles, /\.workspace\s*\{\s*display:\s*block;/);
  assert.match(styles, /\.side-nav\s*\{\s*display:\s*flex;\s*overflow-x:\s*auto;/);
  assert.match(styles, /\.detail-grid\s*\{\s*grid-template-columns:\s*1fr;/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
});

test("account and billing controls call profile and session APIs with honest payment messaging", () => {
  assert.match(source, /api\("\/users\/me",\s*\{\s*method:\s*"PATCH"/);
  assert.match(source, /api\("\/auth\/change-password"/);
  assert.match(source, /api\("\/auth\/logout-all"/);
  assert.match(source, /Online checkout is not available yet/);
  assert.match(source, /payment-provider processing are not implemented/);
});

test("admin user management lists accounts, sends role changes, and protects the current account from deletion", () => {
  assert.match(source, /api\("\/users\/" \+ idOf\(user\) \+ "\/role"/);
  assert.match(source, /api\("\/users\/" \+ idOf\(user\), \{ method: "DELETE" \}\)/);
  assert.match(source, /window\.confirm\(/);
  assert.match(source, /disabled=\{self\}/);
  assert.match(source, /teamRoles\.map/);
  assert.match(styles, /\.user-management-row/);
});
