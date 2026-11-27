import mongoose from "mongoose";

export const LEAD_STATUSES = Object.freeze({ NEW: "NEW", CONTACTED: "CONTACTED", QUALIFIED: "QUALIFIED", DECLINED: "DECLINED" });
const leadSchema = new mongoose.Schema({
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  service: { type: mongoose.Schema.Types.ObjectId, ref: "Service", default: null },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  budget: { type: Number, min: 0, default: null },
  desiredStartDate: { type: Date, default: null },
  status: { type: String, enum: Object.values(LEAD_STATUSES), default: LEAD_STATUSES.NEW, required: true },
  internalNotes: { type: String, default: null, trim: true, maxlength: 5000 },
}, { timestamps: true, strict: true, collection: "project_requests" });
leadSchema.index({ requestedBy: 1, createdAt: -1 });
export default mongoose.model("Lead", leadSchema);
