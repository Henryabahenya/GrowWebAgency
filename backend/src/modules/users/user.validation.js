import {
  TEAM_ROLE_VALUES,
  USER_ROLES,
  USER_ROLE_VALUES,
  USER_STATUS_VALUES,
} from "./user.constants.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().toLowerCase();
}

export function validateFirstName(value) {
  if (typeof value !== "string") {
    throw new Error("firstName is required.");
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("firstName is required.");
  }

  if (trimmed.length > 100) {
    throw new Error("firstName must not exceed 100 characters.");
  }

  return trimmed;
}

export function validateLastName(value) {
  if (typeof value !== "string") {
    throw new Error("lastName is required.");
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("lastName is required.");
  }

  if (trimmed.length > 100) {
    throw new Error("lastName must not exceed 100 characters.");
  }

  return trimmed;
}

export function validateEmail(value) {
  const normalized = normalizeEmail(value);
  if (!normalized) {
    throw new Error("email is required.");
  }

  if (!EMAIL_REGEX.test(normalized)) {
    throw new Error("Please provide a valid email address.");
  }

  return normalized;
}

export function validatePhone(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error("phone must be a string when provided.");
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  return trimmed;
}

export function validateRole(value) {
  if (!USER_ROLE_VALUES.includes(value)) {
    throw new Error(`role must be one of: ${USER_ROLE_VALUES.join(", ")}`);
  }

  return value;
}

export function validateStatus(value) {
  if (!USER_STATUS_VALUES.includes(value)) {
    throw new Error(`status must be one of: ${USER_STATUS_VALUES.join(", ")}`);
  }

  return value;
}

export function validateTeamRole(value, role) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (!TEAM_ROLE_VALUES.includes(value)) {
    throw new Error(`teamRole must be one of: ${TEAM_ROLE_VALUES.join(", ")}`);
  }

  if (role !== USER_ROLES.TEAM_MEMBER) {
    throw new Error("teamRole is only valid when role is TEAM_MEMBER.");
  }

  return value;
}

export function validateTeamRoleCombination(role, teamRole) {
  const resolvedRole = validateRole(role);
  const resolvedTeamRole =
    teamRole === undefined || teamRole === null || teamRole === ""
      ? null
      : teamRole;

  if (resolvedTeamRole === null) {
    return null;
  }

  if (!TEAM_ROLE_VALUES.includes(resolvedTeamRole)) {
    throw new Error(`teamRole must be one of: ${TEAM_ROLE_VALUES.join(", ")}`);
  }

  if (resolvedRole !== USER_ROLES.TEAM_MEMBER) {
    throw new Error("teamRole is only valid when role is TEAM_MEMBER.");
  }

  return resolvedTeamRole;
}

export function buildUserName(data = {}) {
  const firstName = validateFirstName(data.firstName ?? data.name?.firstName);
  const lastName = validateLastName(data.lastName ?? data.name?.lastName);

  return { firstName, lastName };
}

export function buildPublicUserPayload(data = {}) {
  const payload = {};

  const nameFields = data.name ?? data;
  if (
    Object.prototype.hasOwnProperty.call(data, "name") ||
    Object.prototype.hasOwnProperty.call(data, "firstName") ||
    Object.prototype.hasOwnProperty.call(data, "lastName")
  ) {
    const { firstName, lastName } = buildUserName(nameFields);
    payload.name = { firstName, lastName };
  }

  if (Object.prototype.hasOwnProperty.call(data, "email")) {
    payload.email = validateEmail(data.email);
  }

  if (Object.prototype.hasOwnProperty.call(data, "phone")) {
    payload.phone = validatePhone(data.phone);
  }

  if (Object.prototype.hasOwnProperty.call(data, "passwordHash")) {
    payload.passwordHash = data.passwordHash;
  }

  payload.role = USER_ROLES.CLIENT;
  payload.status = USER_STATUS_VALUES.PENDING;
  payload.teamRole = null;
  payload.emailVerifiedAt = null;

  return payload;
}

export function buildInternalUserPayload(data = {}) {
  const payload = {};

  if (
    Object.prototype.hasOwnProperty.call(data, "name") ||
    Object.prototype.hasOwnProperty.call(data, "firstName") ||
    Object.prototype.hasOwnProperty.call(data, "lastName")
  ) {
    const { firstName, lastName } = buildUserName(data);
    payload.name = { firstName, lastName };
  }

  if (Object.prototype.hasOwnProperty.call(data, "email")) {
    payload.email = validateEmail(data.email);
  }

  if (Object.prototype.hasOwnProperty.call(data, "phone")) {
    payload.phone = validatePhone(data.phone);
  }

  if (Object.prototype.hasOwnProperty.call(data, "passwordHash")) {
    payload.passwordHash = data.passwordHash;
  }

  if (Object.prototype.hasOwnProperty.call(data, "role")) {
    payload.role = validateRole(data.role);
  }

  if (Object.prototype.hasOwnProperty.call(data, "teamRole")) {
    payload.teamRole = validateTeamRoleCombination(
      payload.role ?? data.role,
      data.teamRole,
    );
  }

  if (Object.prototype.hasOwnProperty.call(data, "status")) {
    payload.status = validateStatus(data.status);
  }

  if (Object.prototype.hasOwnProperty.call(data, "emailVerifiedAt")) {
    payload.emailVerifiedAt = data.emailVerifiedAt ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(data, "avatar")) {
    payload.avatar =
      data.avatar === null || data.avatar === undefined
        ? null
        : String(data.avatar).trim();
  }

  if (Object.prototype.hasOwnProperty.call(data, "lastLoginAt")) {
    payload.lastLoginAt = data.lastLoginAt ?? null;
  }

  if (payload.role !== USER_ROLES.TEAM_MEMBER) {
    payload.teamRole = null;
  }

  return payload;
}

export function buildUserProfilePayload(data = {}) {
  const payload = {};

  if (
    Object.prototype.hasOwnProperty.call(data, "firstName") ||
    Object.prototype.hasOwnProperty.call(data, "lastName") ||
    Object.prototype.hasOwnProperty.call(data, "name")
  ) {
    const { firstName, lastName } = buildUserName(data);
    payload.name = { firstName, lastName };
  }

  if (Object.prototype.hasOwnProperty.call(data, "phone")) {
    payload.phone = validatePhone(data.phone);
  }

  if (Object.prototype.hasOwnProperty.call(data, "avatar")) {
    payload.avatar =
      data.avatar === null || data.avatar === undefined
        ? null
        : String(data.avatar).trim();
  }

  return payload;
}
