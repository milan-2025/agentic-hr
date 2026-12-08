import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";
import { ALLOWED_CONTENT_TYPES, DOCUMENT_TYPES } from "@/lib/documents/rules";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

/**
 * An employee document stored in R2. The row is created BEFORE the upload ("pending") with
 * the exact type and size we allow; it becomes "uploaded" only after the server has checked
 * the stored object matches. Deleting removes the object and soft-deletes the row.
 */
const documentSchema = new Schema(
  {
    ...tenantFields,
    employeeId: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    type: { type: String, required: true, enum: DOCUMENT_TYPES },
    fileName: { type: String, required: true, maxlength: 200 },
    contentType: { type: String, required: true, enum: Object.keys(ALLOWED_CONTENT_TYPES) },
    size: { type: Number, required: true, min: 1 },
    storageKey: { type: String, required: true, unique: true },
    status: { type: String, enum: ["pending", "uploaded"], default: "pending" },
    /** Who uploaded: HR in the app, or the employee through their onboarding link. */
    source: { type: String, enum: ["hr", "onboarding", "self"], required: true },
    uploadedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
documentSchema.plugin(tenantPlugin);
documentSchema.index({ companyId: 1, employeeId: 1, deletedAt: 1 });

export type DocumentRaw = InferSchemaType<typeof documentSchema>;

const make = () => model("Document", documentSchema);
export const EmployeeDocument = reuseModel("Document", documentSchema, make);
