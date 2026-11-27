import { SERVICE_STATUSES } from "./service.model.js";

function text(value, field, max) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required`);
  const result = value.trim();
  if (result.length > max) throw new Error(`${field} must not exceed ${max} characters`);
  return result;
}

export function toSlug(value) {
  return text(value, "name", 120).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

export function buildServicePayload(input = {}, { partial = false } = {}) {
  const allowed = ["name", "slug", "description", "category", "priceFrom", "status"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Unsupported service field");
  const payload = {};
  if (!partial || Object.hasOwn(input, "name")) payload.name = text(input.name, "name", 120);
  if (!partial || Object.hasOwn(input, "description")) payload.description = text(input.description, "description", 5000);
  if (!partial || Object.hasOwn(input, "category")) payload.category = text(input.category, "category", 80);
  if (Object.hasOwn(input, "priceFrom")) {
    if (input.priceFrom !== null && (!Number.isFinite(input.priceFrom) || input.priceFrom < 0)) throw new Error("priceFrom must be a non-negative number or null");
    payload.priceFrom = input.priceFrom;
  } else if (!partial) payload.priceFrom = null;
  if (Object.hasOwn(input, "status")) {
    if (!Object.values(SERVICE_STATUSES).includes(input.status)) throw new Error("Invalid service status");
    payload.status = input.status;
  } else if (!partial) payload.status = SERVICE_STATUSES.ACTIVE;
  if (payload.name) payload.slug = toSlug(input.slug || payload.name);
  if (!partial && !payload.slug) throw new Error("Invalid service name");
  return payload;
}
