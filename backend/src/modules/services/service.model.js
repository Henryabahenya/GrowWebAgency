import mongoose from "mongoose";

export const SERVICE_STATUSES = Object.freeze({ ACTIVE: "ACTIVE", INACTIVE: "INACTIVE" });

const serviceSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 140 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, required: true, trim: true, maxlength: 80 },
  priceFrom: { type: Number, min: 0, default: null },
  status: { type: String, enum: Object.values(SERVICE_STATUSES), default: SERVICE_STATUSES.ACTIVE, required: true },
}, { timestamps: true, strict: true, collection: "services" });
serviceSchema.index({ slug: 1 }, { unique: true, name: "ux_services_slug_unique" });
export default mongoose.model("Service", serviceSchema);
