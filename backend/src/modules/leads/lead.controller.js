import Lead from "./lead.model.js";
import Service, { SERVICE_STATUSES } from "../services/service.model.js";
import { buildLeadPayload, buildLeadReviewPayload } from "./lead.validation.js";
import { AuditEvent } from "../collaboration/collaboration.model.js";

function error(res, status, message, code) { return res.status(status).json({ success: false, message, code }); }
function clientLeadView(lead) {
  const data = lead?.toObject ? lead.toObject() : lead;
  if (!data) return data;
  const { internalNotes, ...visibleLead } = data;
  return visibleLead;
}
export async function createLead(req, res) {
  try {
    const payload = buildLeadPayload(req.body);
    if (payload.service && !(await Service.exists({ _id: payload.service, status: SERVICE_STATUSES.ACTIVE }))) return error(res, 400, "Selected service is unavailable", "BAD_REQUEST");
    const lead = await Lead.create({ ...payload, requestedBy: req.user._id });
    return res.status(201).json({ success: true, data: { lead: clientLeadView(lead) } });
  } catch (e) { return error(res, 400, e.message || "Invalid project request", "BAD_REQUEST"); }
}
export async function listMyLeads(req, res) {
  try { const leads = await Lead.find({ requestedBy: req.user._id }).sort({ createdAt: -1 }).lean(); return res.status(200).json({ success: true, data: { leads: leads.map(clientLeadView) } }); }
  catch { return error(res, 503, "Project-request service unavailable", "SERVICE_UNAVAILABLE"); }
}
export async function listLeads(req, res) {
  try { const leads = await Lead.find().populate("requestedBy", "name email").sort({ createdAt: -1 }).lean(); return res.status(200).json({ success: true, data: { leads } }); }
  catch { return error(res, 503, "Project-request service unavailable", "SERVICE_UNAVAILABLE"); }
}
export async function reviewLead(req, res) {
  try {
    const lead = await Lead.findByIdAndUpdate(req.params.id, buildLeadReviewPayload(req.body), { new: true, runValidators: true });
    if (!lead) return error(res, 404, "Project request not found", "NOT_FOUND");
    await AuditEvent.create({ actor: req.user._id, action: "PROJECT_REQUEST_REVIEWED", resourceType: "PROJECT_REQUEST", resourceId: String(lead._id), metadata: { status: lead.status } });
    return res.status(200).json({ success: true, data: { lead } });
  } catch (e) { return error(res, 400, e.message || "Invalid review", "BAD_REQUEST"); }
}
export default { createLead, listMyLeads, listLeads, reviewLead };
