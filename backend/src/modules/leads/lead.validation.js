import { LEAD_STATUSES } from "./lead.model.js";

function requiredText(value, field, max) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required`);
  const result = value.trim();
  if (result.length > max) throw new Error(`${field} must not exceed ${max} characters`);
  return result;
}
export function buildLeadPayload(input = {}) {
  const allowed = ["service", "title", "description", "budget", "desiredStartDate"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Unsupported project-request field");
  const payload = {
    title: requiredText(input.title, "title", 160),
    description: requiredText(input.description, "description", 5000),
  };
  if (input.service !== undefined && input.service !== null && input.service !== "") payload.service = String(input.service);
  if (input.budget !== undefined && input.budget !== null) {
    if (!Number.isFinite(input.budget) || input.budget < 0) throw new Error("budget must be a non-negative number");
    payload.budget = input.budget;
  }
  if (input.desiredStartDate) {
    const date = new Date(input.desiredStartDate);
    if (!Number.isFinite(date.getTime())) throw new Error("desiredStartDate must be a valid date");
    payload.desiredStartDate = date;
  }
  return payload;
}
export function buildLeadReviewPayload(input = {}) {
  const allowed = ["status", "internalNotes"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Unsupported review field");
  const payload = {};
  if (Object.hasOwn(input, "status")) {
    if (!Object.values(LEAD_STATUSES).includes(input.status)) throw new Error("Invalid lead status");
    payload.status = input.status;
  }
  if (Object.hasOwn(input, "internalNotes")) payload.internalNotes = input.internalNotes === null ? null : requiredText(input.internalNotes, "internalNotes", 5000);
  if (!Object.keys(payload).length) throw new Error("No review fields supplied");
  return payload;
}
