import test from "node:test";
import assert from "node:assert/strict";

import User from "../src/modules/users/user.model.js";
import {
  TEAM_ROLES,
  USER_ROLES,
  USER_STATUSES,
} from "../src/modules/users/user.constants.js";
import {
  buildPublicUserPayload,
  validateRole,
  validateStatus,
  validateTeamRoleCombination,
} from "../src/modules/users/user.validation.js";
import {
  createClientUser,
  createUserInternal,
  sanitizeUser,
  setUserRole,
  updateUserProfile,
} from "../src/modules/users/user.service.js";

const originalCreate = User.create;
const originalFindById = User.findById;
const originalFindByIdAndUpdate = User.findByIdAndUpdate;

function resetUserStubs() {
  User.create = originalCreate;
  User.findById = originalFindById;
  User.findByIdAndUpdate = originalFindByIdAndUpdate;
}

test("createClientUser enforces client defaults and blocks privileged override", async () => {
  User.create = async (data) => ({ _id: "client-1", ...data });

  const created = await createClientUser({
    firstName: "John",
    lastName: "Doe",
    email: "JOHN@example.com",
    passwordHash: "hash-123",
    role: "ADMIN",
    status: "ACTIVE",
    teamRole: "WEB_DEVELOPER",
    emailVerifiedAt: new Date("2024-01-01T00:00:00.000Z"),
    phone: "555-1234",
  });

  assert.equal(created.email, "john@example.com");
  assert.equal(created.role, USER_ROLES.CLIENT);
  assert.equal(created.status, USER_STATUSES.PENDING);
  assert.equal(created.teamRole, null);
  assert.equal(created.emailVerifiedAt, null);
  assert.equal(created.phone, "555-1234");

  resetUserStubs();
});

test("createUserInternal accepts valid TEAM_MEMBER combinations and rejects invalid role/teamRole combinations", async () => {
  User.create = async (data) => ({ _id: "user-1", ...data });

  const teamDeveloper = await createUserInternal({
    firstName: "Jane",
    lastName: "Smith",
    email: "jane@example.com",
    passwordHash: "hash-456",
    role: USER_ROLES.TEAM_MEMBER,
    teamRole: TEAM_ROLES.WEB_DEVELOPER,
  });
  assert.equal(teamDeveloper.role, USER_ROLES.TEAM_MEMBER);
  assert.equal(teamDeveloper.teamRole, TEAM_ROLES.WEB_DEVELOPER);

  const teamDesigner = await createUserInternal({
    firstName: "Sam",
    lastName: "Taylor",
    email: "sam@example.com",
    passwordHash: "hash-789",
    role: USER_ROLES.TEAM_MEMBER,
    teamRole: TEAM_ROLES.GRAPHIC_DESIGNER,
  });
  assert.equal(teamDesigner.role, USER_ROLES.TEAM_MEMBER);
  assert.equal(teamDesigner.teamRole, TEAM_ROLES.GRAPHIC_DESIGNER);

  await assert.rejects(
    () =>
      createUserInternal({
        firstName: "Bad",
        lastName: "Role",
        email: "bad@example.com",
        passwordHash: "hash",
        role: USER_ROLES.CLIENT,
        teamRole: TEAM_ROLES.WEB_DEVELOPER,
      }),
    /teamRole is only valid when role is TEAM_MEMBER/i,
  );

  await assert.rejects(
    () =>
      createUserInternal({
        firstName: "Bad",
        lastName: "Admin",
        email: "admin@example.com",
        passwordHash: "hash",
        role: USER_ROLES.ADMIN,
        teamRole: TEAM_ROLES.WEB_DEVELOPER,
      }),
    /teamRole is only valid when role is TEAM_MEMBER/i,
  );

  const teamWithoutRole = await createUserInternal({
    firstName: "No",
    lastName: "Role",
    email: "norole@example.com",
    passwordHash: "hash",
    role: USER_ROLES.TEAM_MEMBER,
  });
  assert.equal(teamWithoutRole.role, USER_ROLES.TEAM_MEMBER);
  assert.equal(teamWithoutRole.teamRole, null);

  await assert.rejects(
    () =>
      createUserInternal({
        firstName: "Client",
        lastName: "Only",
        email: "client@example.com",
        passwordHash: "hash",
        role: USER_ROLES.CLIENT,
        teamRole: TEAM_ROLES.WEB_DEVELOPER,
      }),
    /teamRole is only valid when role is TEAM_MEMBER/i,
  );

  resetUserStubs();
});

test("setUserRole resolves teamRole semantics correctly for valid transitions and null/undefined distinctions", async () => {
  const buildFindById = (role, teamRole) => async () => ({
    _id: "u-1",
    role,
    teamRole,
  });

  const buildFindByIdAndUpdate = () => async (id, update) => ({
    _id: id,
    ...update,
  });

  User.findById = buildFindById(
    USER_ROLES.TEAM_MEMBER,
    TEAM_ROLES.WEB_DEVELOPER,
  );
  User.findByIdAndUpdate = buildFindByIdAndUpdate();
  const first = await setUserRole(
    "u-1",
    USER_ROLES.TEAM_MEMBER,
    TEAM_ROLES.UI_UX_DESIGNER,
  );
  assert.equal(first.role, USER_ROLES.TEAM_MEMBER);
  assert.equal(first.teamRole, TEAM_ROLES.UI_UX_DESIGNER);

  User.findById = buildFindById(
    USER_ROLES.TEAM_MEMBER,
    TEAM_ROLES.WEB_DEVELOPER,
  );
  const second = await setUserRole("u-1", USER_ROLES.TEAM_MEMBER, null);
  assert.equal(second.role, USER_ROLES.TEAM_MEMBER);
  assert.equal(second.teamRole, null);

  User.findById = buildFindById(
    USER_ROLES.TEAM_MEMBER,
    TEAM_ROLES.WEB_DEVELOPER,
  );
  const third = await setUserRole("u-1", USER_ROLES.CLIENT);
  assert.equal(third.role, USER_ROLES.CLIENT);
  assert.equal(third.teamRole, null);

  User.findById = buildFindById(USER_ROLES.CLIENT, null);
  const fourth = await setUserRole("u-1", USER_ROLES.TEAM_MEMBER);
  assert.equal(fourth.role, USER_ROLES.TEAM_MEMBER);
  assert.equal(fourth.teamRole, null);

  User.findById = buildFindById(USER_ROLES.CLIENT, null);
  const fifth = await setUserRole(
    "u-1",
    USER_ROLES.TEAM_MEMBER,
    TEAM_ROLES.SEO_SPECIALIST,
  );
  assert.equal(fifth.role, USER_ROLES.TEAM_MEMBER);
  assert.equal(fifth.teamRole, TEAM_ROLES.SEO_SPECIALIST);

  User.findById = buildFindById(USER_ROLES.CLIENT, null);
  await assert.rejects(
    () => setUserRole("u-1", USER_ROLES.CLIENT, TEAM_ROLES.WEB_DEVELOPER),
    /teamRole is only valid when role is TEAM_MEMBER/i,
  );

  User.findById = buildFindById(
    USER_ROLES.TEAM_MEMBER,
    TEAM_ROLES.WEB_DEVELOPER,
  );
  const sixth = await setUserRole("u-1", USER_ROLES.ADMIN);
  assert.equal(sixth.role, USER_ROLES.ADMIN);
  assert.equal(sixth.teamRole, null);

  User.findById = buildFindById(
    USER_ROLES.TEAM_MEMBER,
    TEAM_ROLES.WEB_DEVELOPER,
  );
  const seventh = await setUserRole("u-1", USER_ROLES.CLIENT, null);
  assert.equal(seventh.role, USER_ROLES.CLIENT);
  assert.equal(seventh.teamRole, null);

  resetUserStubs();
});

test("updateUserProfile allows only profile fields and rejects privileged fields", async () => {
  User.findByIdAndUpdate = async (id, update) => ({ _id: id, ...update });

  const allowed = await updateUserProfile("u-1", {
    firstName: "Alice",
    lastName: "Jones",
    phone: "123456",
    avatar: "https://avatar.example/a.png",
  });

  assert.equal(allowed.name.firstName, "Alice");
  assert.equal(allowed.phone, "123456");
  assert.equal(allowed.avatar, "https://avatar.example/a.png");

  await assert.rejects(
    () =>
      updateUserProfile("u-1", {
        email: "changed@example.com",
      }),
    /Profile update cannot modify/i,
  );

  await assert.rejects(
    () =>
      updateUserProfile("u-1", {
        role: USER_ROLES.ADMIN,
      }),
    /Profile update cannot modify/i,
  );

  resetUserStubs();
});

test("sanitizeUser excludes sensitive fields and keeps public user data", () => {
  const sanitized = sanitizeUser({
    _id: "abc123",
    name: { firstName: "Jane", lastName: "Doe" },
    email: "jane@example.com",
    phone: "555",
    role: USER_ROLES.CLIENT,
    teamRole: null,
    status: USER_STATUSES.PENDING,
    emailVerifiedAt: null,
    avatar: "avatar.png",
    lastLoginAt: null,
    createdAt: "2024-01-01",
    updatedAt: "2024-01-02",
    passwordHash: "super-secret",
  });

  assert.equal(sanitized.email, "jane@example.com");
  assert.equal(sanitized.role, USER_ROLES.CLIENT);
  assert.equal(sanitized.id, "abc123");
  assert.equal(sanitized.passwordHash, undefined);
  assert.equal(sanitized.password, undefined);
});

test("validation rejects invalid roles, statuses, and teamRole combinations", () => {
  assert.throws(() => validateRole("NOT_REAL"), /role must be one of/i);

  assert.throws(() => validateStatus("NOT_REAL"), /status must be one of/i);

  assert.throws(
    () =>
      validateTeamRoleCombination(USER_ROLES.CLIENT, TEAM_ROLES.WEB_DEVELOPER),
    /teamRole is only valid when role is TEAM_MEMBER/i,
  );

  assert.throws(
    () => validateTeamRoleCombination("INVALID", TEAM_ROLES.WEB_DEVELOPER),
    /role must be one of/i,
  );

  assert.throws(
    () =>
      validateTeamRoleCombination(USER_ROLES.TEAM_MEMBER, "INVALID_TEAM_ROLE"),
    /teamRole must be one of/i,
  );

  assert.throws(
    () =>
      buildPublicUserPayload({
        firstName: "",
        lastName: "Doe",
        email: "john@example.com",
        passwordHash: "hash",
      }),
    /firstName is required/i,
  );

  assert.throws(
    () =>
      buildPublicUserPayload({
        firstName: "John",
        lastName: "",
        email: "john@example.com",
        passwordHash: "hash",
      }),
    /lastName is required/i,
  );

  assert.throws(
    () =>
      buildPublicUserPayload({
        firstName: "John",
        lastName: "Doe",
        email: "invalid",
        passwordHash: "hash",
      }),
    /valid email/i,
  );
});

resetUserStubs();
