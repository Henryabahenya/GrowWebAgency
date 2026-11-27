import "./test-environment.js";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import controller, { canAccessProject } from "../src/modules/projects/project.controller.js";
import Project from "../src/modules/projects/project.model.js";
import Milestone from "../src/modules/projects/milestone.model.js";
import Assignment from "../src/modules/projects/assignment.model.js";
import User from "../src/modules/users/user.model.js";
import { AuditEvent } from "../src/modules/collaboration/collaboration.model.js";
function res() { return { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, send() { return this; } }; }
async function user(label, role) { return User.create({ name: { firstName: label, lastName: "User" }, email: `${label}-${Date.now()}-${Math.random()}@example.com`, passwordHash: "hidden", role, status: "ACTIVE", teamRole: role === "TEAM_MEMBER" ? "WEB_DEVELOPER" : null }); }

test("project creation accepts only a client association", async () => {
  await connectDatabase(); const client = await user("project-client", "CLIENT"); const member = await user("project-member", "TEAM_MEMBER"); const admin = await user("project-create-admin", "ADMIN");
  const good = res(); await controller.createProject({ user: admin, body: { client: String(client._id), name: "Client portal", description: "A secure client portal application" } }, good);
  assert.equal(good.statusCode, 201); assert.equal(String(good.body.data.project.client), String(client._id));
  assert.equal(await AuditEvent.countDocuments({ action: "PROJECT_CREATED", resourceId: String(good.body.data.project._id) }), 1);
  const bad = res(); await controller.createProject({ body: { client: String(member._id), name: "No", description: "This must not become a team project" } }, bad);
  assert.equal(bad.statusCode, 400);
  await AuditEvent.deleteMany({ resourceId: String(good.body.data.project._id) });
  await Project.deleteMany({ client: client._id }); await User.deleteMany({ _id: { $in: [client._id, member._id, admin._id] } });
});
test("team access is granted only by a project assignment", async () => {
  await connectDatabase(); const client = await user("owner-client", "CLIENT"); const member = await user("assigned-team", "TEAM_MEMBER"); const other = await user("other-team", "TEAM_MEMBER"); const admin = await user("project-admin", "ADMIN");
  const project = await Project.create({ client: client._id, name: "Restricted project", description: "Only assigned team members may access it" });
  await Assignment.create({ project: project._id, teamMember: member._id, assignedBy: admin._id });
  assert.equal(await canAccessProject({ _id: member._id, role: "TEAM_MEMBER" }, project), true); assert.equal(await canAccessProject({ _id: other._id, role: "TEAM_MEMBER" }, project), false); assert.equal(await canAccessProject({ _id: client._id, role: "CLIENT" }, project), true);
  await Assignment.deleteMany({ project: project._id }); await Project.deleteOne({ _id: project._id }); await User.deleteMany({ _id: { $in: [client._id, member._id, other._id, admin._id] } });
});
test("completion of every milestone completes the project and progress is durable", async () => {
  await connectDatabase(); const client = await user("milestone-client", "CLIENT"); const member = await user("milestone-team", "TEAM_MEMBER"); const admin = await user("milestone-admin", "ADMIN"); const project = await Project.create({ client: client._id, name: "Milestone project", description: "Project with ordered delivery milestones", status: "ACTIVE" }); await Assignment.create({ project: project._id, teamMember: member._id, assignedBy: admin._id });
  const first = await Milestone.create({ project: project._id, title: "Build", order: 1 }); const second = await Milestone.create({ project: project._id, title: "Launch", order: 2 });
  for (const milestone of [first, second]) { const response = res(); await controller.updateMilestoneProgress({ params: { id: String(milestone._id) }, user: { _id: member._id, role: "TEAM_MEMBER" }, body: { progress: 100 } }, response); assert.equal(response.statusCode, 200); }
  const done = await Project.findById(project._id).lean(); assert.equal(done.status, "COMPLETED"); assert.ok(done.completedAt);
  assert.equal(await AuditEvent.countDocuments({ action: "MILESTONE_PROGRESS_UPDATED", resourceId: String(project._id) }), 2);
  await AuditEvent.deleteMany({ resourceId: String(project._id) });
  await Milestone.deleteMany({ project: project._id }); await Assignment.deleteMany({ project: project._id }); await Project.deleteOne({ _id: project._id }); await User.deleteMany({ _id: { $in: [client._id, member._id, admin._id] } });
});
after(disconnectDatabase);
