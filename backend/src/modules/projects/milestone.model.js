import mongoose from "mongoose";
export const MILESTONE_STATUSES = Object.freeze({ TODO: "TODO", IN_PROGRESS: "IN_PROGRESS", COMPLETED: "COMPLETED" });
const milestoneSchema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true, immutable: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, default: null, trim: true, maxlength: 5000 },
  order: { type: Number, required: true, min: 1 },
  progress: { type: Number, required: true, min: 0, max: 100, default: 0 },
  status: { type: String, enum: Object.values(MILESTONE_STATUSES), default: MILESTONE_STATUSES.TODO, required: true },
  dueDate: { type: Date, default: null },
  completedAt: { type: Date, default: null },
}, { timestamps: true, strict: true, collection: "milestones" });
milestoneSchema.index({ project: 1, order: 1 }, { unique: true, name: "ux_project_milestone_order" });
export default mongoose.model("Milestone", milestoneSchema);
