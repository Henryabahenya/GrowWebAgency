import mongoose from "mongoose";

export const PROJECT_STATUSES = Object.freeze({ PLANNING: "PLANNING", ACTIVE: "ACTIVE", ON_HOLD: "ON_HOLD", COMPLETED: "COMPLETED", CANCELLED: "CANCELLED" });
const projectSchema = new mongoose.Schema({
  client: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  sourceLead: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null, immutable: true },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  status: { type: String, enum: Object.values(PROJECT_STATUSES), default: PROJECT_STATUSES.PLANNING, required: true },
  startDate: { type: Date, default: null },
  targetDate: { type: Date, default: null },
  completedAt: { type: Date, default: null },
}, { timestamps: true, strict: true, collection: "projects" });
projectSchema.index({ client: 1, status: 1, createdAt: -1 });
projectSchema.index({ status: 1, targetDate: 1 });
export default mongoose.model("Project", projectSchema);
