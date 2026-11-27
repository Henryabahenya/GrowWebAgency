import { revokeAllUserSessions } from "../auth/session.service.js";
import { USER_ROLES, USER_STATUSES } from "./user.constants.js";
import {
  deleteUnreferencedUser,
  findUserById,
  listAllUsers,
  sanitizeUser,
  setUserRole,
  setUserStatus,
  updateUserProfile,
  updateUserRoleAndStatus,
  UserDeletionConflictError,
} from "./user.service.js";

function badRequest(res, message) {
  return res.status(400).json({ success: false, message, code: "BAD_REQUEST" });
}

export async function getMyProfile(req, res) {
  return res.status(200).json({ success: true, data: { user: sanitizeUser(req.user) } });
}

export async function updateMyProfile(req, res) {
  try {
    const user = await updateUserProfile(String(req.user._id), req.body ?? {});
    return res.status(200).json({ success: true, data: { user: sanitizeUser(user) } });
  } catch (error) {
    return badRequest(res, error.message || "Invalid profile update");
  }
}

export async function listTeam(req, res) {
  try {
    const { default: User } = await import("./user.model.js");
    const users = await User.find({ role: USER_ROLES.TEAM_MEMBER }).lean();
    return res.status(200).json({ success: true, data: { users: users.map(sanitizeUser) } });
  } catch {
    return res.status(503).json({ success: false, message: "User service unavailable", code: "SERVICE_UNAVAILABLE" });
  }
}

export async function listClients(req, res) {
  try {
    const { default: User } = await import("./user.model.js");
    const users = await User.find({ role: USER_ROLES.CLIENT }).sort({ "name.firstName": 1, "name.lastName": 1 }).lean();
    return res.status(200).json({ success: true, data: { users: users.map(sanitizeUser) } });
  } catch {
    return res.status(503).json({ success: false, message: "User service unavailable", code: "SERVICE_UNAVAILABLE" });
  }
}

export async function listUsers(req, res) {
  try {
    const users = await listAllUsers();
    return res.status(200).json({ success: true, data: { users: users.map(sanitizeUser) } });
  } catch {
    return res.status(503).json({ success: false, message: "User service unavailable", code: "SERVICE_UNAVAILABLE" });
  }
}

export async function updateUserRole(req, res) {
  const body = req.body ?? {};
  const allowed = ["role", "teamRole", "status"];
  if (!body.role || Object.keys(body).some((key) => !allowed.includes(key))) {
    return badRequest(res, "role is required; only role, teamRole, and status may be updated");
  }
  try {
    const target = await findUserById(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: "User not found", code: "NOT_FOUND" });
    const nextStatus = body.status ?? target.status;
    const self = String(req.user._id) === String(target._id);
    if (self && target.role === USER_ROLES.ADMIN && target.status === USER_STATUSES.ACTIVE &&
      (body.role !== USER_ROLES.ADMIN || nextStatus !== USER_STATUSES.ACTIVE)) {
      return res.status(403).json({ success: false, message: "You cannot demote or suspend your own active administrator account", code: "SELF_ADMIN_LOCKOUT" });
    }
    const user = await updateUserRoleAndStatus(String(target._id), {
      role: body.role,
      teamRole: body.teamRole,
      status: body.status,
      actorId: req.user._id,
    });
    if (!user) return res.status(404).json({ success: false, message: "User not found", code: "NOT_FOUND" });
    if (user.status !== USER_STATUSES.ACTIVE) await revokeAllUserSessions(String(user._id));
    return res.status(200).json({ success: true, data: { user: sanitizeUser(user) } });
  } catch (error) {
    if (error?.message?.startsWith("teamRole") || error?.message?.startsWith("role must") || error?.message?.startsWith("status must")) {
      return badRequest(res, error.message);
    }
    return res.status(503).json({ success: false, message: "User service unavailable", code: "SERVICE_UNAVAILABLE" });
  }
}

export async function deleteUser(req, res) {
  if (String(req.user._id) === String(req.params.id)) {
    return res.status(403).json({ success: false, message: "You cannot delete your own administrator account", code: "SELF_DELETE_FORBIDDEN" });
  }
  try {
    const deleted = await deleteUnreferencedUser(String(req.params.id), req.user._id);
    if (!deleted) return res.status(404).json({ success: false, message: "User not found", code: "NOT_FOUND" });
    await revokeAllUserSessions(String(req.params.id));
    return res.status(204).send();
  } catch (error) {
    if (error instanceof UserDeletionConflictError) {
      return res.status(409).json({ success: false, message: error.message, code: error.code });
    }
    return res.status(503).json({ success: false, message: "User service unavailable", code: "SERVICE_UNAVAILABLE" });
  }
}

export async function getTeamMember(req, res) {
  try {
    const user = await findUserById(req.params.id);
    if (!user || user.role !== USER_ROLES.TEAM_MEMBER) return res.status(404).json({ success: false, message: "Team member not found", code: "NOT_FOUND" });
    return res.status(200).json({ success: true, data: { user: sanitizeUser(user) } });
  } catch {
    return res.status(503).json({ success: false, message: "User service unavailable", code: "SERVICE_UNAVAILABLE" });
  }
}

export async function updateTeamMember(req, res) {
  try {
    const target = await findUserById(req.params.id);
    if (!target || target.role !== USER_ROLES.TEAM_MEMBER) return res.status(404).json({ success: false, message: "Team member not found", code: "NOT_FOUND" });
    const body = req.body ?? {};
    if (!["teamRole", "status"].every((key) => Object.hasOwn(body, key))) {
      return badRequest(res, "teamRole and status are required");
    }
    const user = await setUserRole(String(target._id), USER_ROLES.TEAM_MEMBER, body.teamRole);
    const updated = await setUserStatus(String(user._id), body.status);
    if ([USER_STATUSES.SUSPENDED, USER_STATUSES.DEACTIVATED].includes(updated.status)) await revokeAllUserSessions(String(updated._id));
    return res.status(200).json({ success: true, data: { user: sanitizeUser(updated) } });
  } catch (error) {
    return badRequest(res, error.message || "Invalid team-member update");
  }
}

export async function updateUserAccess(req, res) {
  try {
    const body = req.body ?? {};
    const allowed = ["role", "teamRole", "status"];
    if (!Object.keys(body).length || Object.keys(body).some((key) => !allowed.includes(key))) return badRequest(res, "Only role, teamRole, and status may be updated");
    const target = await findUserById(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: "User not found", code: "NOT_FOUND" });
    const role = body.role ?? target.role;
    const user = await setUserRole(String(target._id), role, body.teamRole);
    const updated = body.status === undefined ? user : await setUserStatus(String(user._id), body.status);
    if (updated.status !== USER_STATUSES.ACTIVE) await revokeAllUserSessions(String(updated._id));
    return res.status(200).json({ success: true, data: { user: sanitizeUser(updated) } });
  } catch (error) { return badRequest(res, error.message || "Invalid access update"); }
}

export default { getMyProfile, updateMyProfile, listTeam, listClients, listUsers, updateUserRole, deleteUser, getTeamMember, updateTeamMember, updateUserAccess };
