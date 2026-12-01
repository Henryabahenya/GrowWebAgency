import mongoose from "mongoose";
import User from "./user.model.js";
import { USER_ROLES, USER_STATUSES } from "./user.constants.js";
import Project from "../projects/project.model.js";
import Assignment from "../projects/assignment.model.js";
import Lead from "../leads/lead.model.js";
import { Invoice, Payment, Quotation } from "../billing/billing.model.js";
import {
  AuditEvent,
  FileRecord,
  Message,
} from "../collaboration/collaboration.model.js";
import {
  buildInternalUserPayload,
  buildPublicUserPayload,
  buildUserProfilePayload,
  normalizeEmail,
  validateRole,
  validateStatus,
  validateTeamRoleCombination,
} from "./user.validation.js";

const PUBLIC_USER_FIELDS = [
  "id",
  "name",
  "email",
  "phone",
  "role",
  "teamRole",
  "status",
  "emailVerifiedAt",
  "avatar",
  "lastLoginAt",
  "createdAt",
  "updatedAt",
];

export async function findUserById(userId) {
  if (!userId) {
    return null;
  }

  return User.findById(userId).lean();
}

export async function findUserByEmail(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return null;
  }

  return User.findOne({ email: normalizedEmail }).lean();
}

// Credentials are deliberately fetched through a separate function so ordinary
// user reads cannot accidentally expose the password hash.
export async function findUserByEmailWithPassword(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return null;
  }

  return User.findOne({ email: normalizedEmail })
    .select("+passwordHash")
    .lean();
}

export async function findUserByIdWithPassword(userId) {
  if (!userId) {
    return null;
  }

  return User.findById(userId).select("+passwordHash").lean();
}

export async function createClientUser(input = {}) {
  const payload = buildPublicUserPayload(input);

  if (!payload.name) {
    throw new Error("name.firstName and name.lastName are required.");
  }

  if (!payload.email) {
    throw new Error("email is required.");
  }

  if (!payload.passwordHash) {
    throw new Error("passwordHash is required.");
  }

  payload.role = USER_ROLES.CLIENT;
  payload.status = USER_STATUSES.PENDING;
  payload.teamRole = null;
  payload.emailVerifiedAt = null;

  return User.create(payload);
}

const REGISTRATION_GATE_ID = "user-registration";

// Serialize registration transactions through one MongoDB document so two
// concurrent first signups cannot both observe an empty administrator set.
async function ensureRegistrationGate() {
  const collection = mongoose.connection.collection("registration_gates");
  try {
    await collection.updateOne(
      { _id: REGISTRATION_GATE_ID },
      { $setOnInsert: { sequence: 0 } },
      { upsert: true },
    );
  } catch (error) {
    // Concurrent first-time upserts can race on the collection's _id index.
    if (error?.code !== 11000) throw error;
  }
}

export async function createRegisteredUser(input = {}) {
  const payload = buildPublicUserPayload(input);
  if (!payload.name || !payload.email || !payload.passwordHash) {
    throw new Error("name, email, and passwordHash are required.");
  }
  await ensureRegistrationGate();
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      await mongoose.connection
        .collection("registration_gates")
        .updateOne(
          { _id: REGISTRATION_GATE_ID },
          { $inc: { sequence: 1 } },
          { session },
        );
      const hasAdmin = await User.exists({ role: USER_ROLES.ADMIN }).session(
        session,
      );
      const isBootstrapAdmin = !hasAdmin;
      const now = new Date();
      const autoActivate = process.env.AUTO_ACTIVATE_USERS === "true";
      const shouldActivate = isBootstrapAdmin || autoActivate;
      const [user] = await User.create(
        [
          {
            ...payload,
            role: isBootstrapAdmin ? USER_ROLES.ADMIN : USER_ROLES.CLIENT,
            status: shouldActivate
              ? USER_STATUSES.ACTIVE
              : USER_STATUSES.PENDING,
            teamRole: null,
            emailVerifiedAt: shouldActivate ? now : null,
          },
        ],
        { session },
      );
      result = { user, isBootstrapAdmin };
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function listAllUsers() {
  return User.find({})
    .select("name email role teamRole status emailVerifiedAt createdAt")
    .sort({ createdAt: -1, _id: -1 })
    .lean();
}

export async function updateUserRoleAndStatus(
  userId,
  { role, teamRole, status, actorId },
) {
  const validatedRole = validateRole(role);
  const validatedStatus =
    status === undefined ? undefined : validateStatus(status);
  if (validatedRole === USER_ROLES.TEAM_MEMBER && !teamRole) {
    throw new Error("teamRole is required when role is TEAM_MEMBER.");
  }
  const validatedTeamRole =
    validatedRole === USER_ROLES.TEAM_MEMBER
      ? validateTeamRoleCombination(validatedRole, teamRole)
      : null;
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const before = await User.findById(userId).session(session);
      if (!before) return;
      before.role = validatedRole;
      before.teamRole = validatedTeamRole;
      if (validatedStatus !== undefined) before.status = validatedStatus;
      updated = await before.save({ session });
      await AuditEvent.create(
        [
          {
            actor: actorId,
            action: "USER_ACCESS_UPDATED",
            resourceType: "USER",
            resourceId: String(userId),
            metadata: {
              before: {
                role: before.role,
                teamRole: before.teamRole,
                status: before.status,
              },
              after: {
                role: updated.role,
                teamRole: updated.teamRole,
                status: updated.status,
              },
            },
          },
        ],
        { session },
      );
    });
    return updated;
  } finally {
    await session.endSession();
  }
}

export class UserDeletionConflictError extends Error {
  constructor() {
    super(
      "This account is linked to project or historical records. Suspend the account instead of deleting it.",
    );
    this.name = "UserDeletionConflictError";
    this.statusCode = 409;
    this.code = "USER_HAS_LINKED_RECORDS";
  }
}

export async function deleteUnreferencedUser(userId, actorId) {
  const session = await mongoose.startSession();
  let deleted = false;
  try {
    await session.withTransaction(async () => {
      const target = await User.findById(userId).session(session);
      if (!target) return;
      const invoices = await Invoice.find({ client: userId })
        .select("_id")
        .session(session)
        .lean();
      const invoiceIds = invoices.map((invoice) => invoice._id);
      const linkedChecks = await Promise.all([
        Project.exists({ client: userId }).session(session),
        Assignment.exists({
          $or: [{ teamMember: userId }, { assignedBy: userId }],
        }).session(session),
        Lead.exists({ requestedBy: userId }).session(session),
        Quotation.exists({ client: userId }).session(session),
        Invoice.exists({ client: userId }).session(session),
        Payment.exists({
          $or: [{ recordedBy: userId }, { invoice: { $in: invoiceIds } }],
        }).session(session),
        Message.exists({ author: userId }).session(session),
        FileRecord.exists({ uploadedBy: userId }).session(session),
        AuditEvent.exists({ actor: userId }).session(session),
      ]);
      if (linkedChecks.some(Boolean)) throw new UserDeletionConflictError();
      const result = await User.deleteOne({ _id: userId }, { session });
      if (!result.deletedCount) return;
      await AuditEvent.create(
        [
          {
            actor: actorId,
            action: "USER_DELETED",
            resourceType: "USER",
            resourceId: String(userId),
            metadata: { email: target.email, role: target.role },
          },
        ],
        { session },
      );
      deleted = true;
    });
    return deleted;
  } finally {
    await session.endSession();
  }
}

export async function createUserInternal(input = {}) {
  const payload = buildInternalUserPayload(input);

  if (!payload.name) {
    throw new Error("name.firstName and name.lastName are required.");
  }

  if (!payload.email) {
    throw new Error("email is required.");
  }

  if (!payload.role) {
    payload.role = USER_ROLES.CLIENT;
  }

  if (!payload.status) {
    payload.status = USER_STATUSES.PENDING;
  }

  if (payload.role !== USER_ROLES.TEAM_MEMBER) {
    payload.teamRole = null;
  } else if (payload.teamRole === undefined) {
    payload.teamRole = null;
  }

  return User.create(payload);
}

export async function updateUserProfile(userId, input = {}) {
  if (!userId) {
    throw new Error("userId is required.");
  }

  const forbiddenKeys = [
    "role",
    "status",
    "teamRole",
    "passwordHash",
    "emailVerifiedAt",
    "lastLoginAt",
    "email",
  ];
  const forbidden = Object.keys(input).filter((key) =>
    forbiddenKeys.includes(key),
  );
  if (forbidden.length) {
    throw new Error(`Profile update cannot modify: ${forbidden.join(", ")}`);
  }

  const payload = buildUserProfilePayload(input);
  if (!Object.keys(payload).length) {
    return findUserById(userId);
  }

  return User.findByIdAndUpdate(userId, payload, {
    new: true,
    runValidators: true,
  });
}

export async function setUserStatus(userId, status) {
  if (!userId) {
    throw new Error("userId is required.");
  }

  const validatedStatus = validateStatus(status);

  return User.findByIdAndUpdate(
    userId,
    { status: validatedStatus },
    { new: true, runValidators: true },
  );
}

export async function setUserRole(userId, role, teamRole) {
  if (!userId) {
    throw new Error("userId is required.");
  }

  const currentUserDocument = await User.findById(userId);
  if (!currentUserDocument) {
    return null;
  }

  const currentUser = currentUserDocument.select
    ? currentUserDocument
    : {
        role: currentUserDocument.role,
        teamRole: currentUserDocument.teamRole,
      };

  const effectiveRole = validateRole(role ?? currentUser.role);

  let effectiveTeamRole;

  if (teamRole === undefined) {
    if (
      effectiveRole === USER_ROLES.TEAM_MEMBER &&
      currentUser.role === USER_ROLES.TEAM_MEMBER
    ) {
      effectiveTeamRole = currentUser.teamRole ?? null;
    } else {
      effectiveTeamRole = null;
    }
  } else if (teamRole === null) {
    effectiveTeamRole = null;
  } else {
    effectiveTeamRole = validateTeamRoleCombination(effectiveRole, teamRole);
  }

  return User.findByIdAndUpdate(
    userId,
    {
      role: effectiveRole,
      teamRole: effectiveTeamRole,
    },
    { new: true, runValidators: true },
  );
}

export async function setEmailVerifiedAt(userId, date) {
  if (!userId) {
    throw new Error("userId is required.");
  }

  return User.findByIdAndUpdate(
    userId,
    { emailVerifiedAt: date ?? null },
    { new: true, runValidators: true },
  );
}

export async function setLastLoginAt(userId, date) {
  if (!userId) {
    throw new Error("userId is required.");
  }

  return User.findByIdAndUpdate(
    userId,
    { lastLoginAt: date ?? null },
    { new: true, runValidators: true },
  );
}

export async function setPasswordHash(userId, passwordHash) {
  if (!userId) {
    throw new Error("userId is required.");
  }

  if (!passwordHash) {
    throw new Error("passwordHash is required.");
  }

  return User.findByIdAndUpdate(
    userId,
    { passwordHash },
    { new: true, runValidators: true },
  );
}

export function sanitizeUser(user) {
  if (!user) {
    return null;
  }

  const data = user.toObject ? user.toObject() : { ...user };

  const sanitized = {};
  for (const field of PUBLIC_USER_FIELDS) {
    if (field === "id") {
      sanitized.id = data._id ? String(data._id) : undefined;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(data, field)) {
      sanitized[field] = data[field];
    }
  }

  return sanitized;
}

export default {
  findUserById,
  findUserByEmail,
  findUserByEmailWithPassword,
  findUserByIdWithPassword,
  createClientUser,
  createRegisteredUser,
  listAllUsers,
  updateUserRoleAndStatus,
  deleteUnreferencedUser,
  createUserInternal,
  updateUserProfile,
  setUserStatus,
  setUserRole,
  setEmailVerifiedAt,
  setLastLoginAt,
  setPasswordHash,
  sanitizeUser,
};
