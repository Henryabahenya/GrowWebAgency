import Service, { SERVICE_STATUSES } from "./service.model.js";
import { buildServicePayload } from "./service.validation.js";

function error(res, status, message, code) { return res.status(status).json({ success: false, message, code }); }

export async function listServices(req, res) {
  try {
    const filter = req.user?.role === "ADMIN" ? {} : { status: SERVICE_STATUSES.ACTIVE };
    const services = await Service.find(filter).sort({ name: 1 }).lean();
    return res.status(200).json({ success: true, data: { services } });
  } catch { return error(res, 503, "Service catalog unavailable", "SERVICE_UNAVAILABLE"); }
}
export async function createService(req, res) {
  try { const service = await Service.create(buildServicePayload(req.body)); return res.status(201).json({ success: true, data: { service } }); }
  catch (e) { return error(res, e?.code === 11000 ? 409 : 400, e?.code === 11000 ? "A service with this slug already exists" : e.message, e?.code === 11000 ? "DUPLICATE_SERVICE" : "BAD_REQUEST"); }
}
export async function updateService(req, res) {
  try {
    const payload = buildServicePayload(req.body, { partial: true });
    if (!Object.keys(payload).length) return error(res, 400, "No service fields supplied", "BAD_REQUEST");
    const service = await Service.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    if (!service) return error(res, 404, "Service not found", "NOT_FOUND");
    return res.status(200).json({ success: true, data: { service } });
  } catch (e) { return error(res, e?.code === 11000 ? 409 : 400, e?.code === 11000 ? "A service with this slug already exists" : e.message, e?.code === 11000 ? "DUPLICATE_SERVICE" : "BAD_REQUEST"); }
}
export default { listServices, createService, updateService };
