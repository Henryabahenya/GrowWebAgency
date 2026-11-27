import mongoose from "mongoose";
const assignmentSchema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true, immutable: true, index: true },
  teamMember: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
}, { timestamps: true, strict: true, collection: "project_assignments" });
assignmentSchema.index({ project: 1, teamMember: 1 }, { unique: true, name: "ux_project_team_member" });
assignmentSchema.index({ teamMember: 1, project: 1 });
export default mongoose.model("ProjectAssignment", assignmentSchema);
