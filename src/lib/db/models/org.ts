import { model, Schema } from "mongoose";
import { reuseModel } from "../reuse-model";
import { GEOFENCE_MODES } from "@/lib/attendance/schema";
import { STATE_CODES } from "@/lib/india/states";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

/**
 * Company structure. Rows are archived, never deleted, because employees and (later)
 * locked payslips point at them.
 */
const branchSchema = new Schema(
  {
    ...tenantFields,
    name: { type: String, required: true, trim: true, maxlength: 80 },
    code: { type: String, trim: true, uppercase: true, maxlength: 12, default: null },
    /** Drives Professional Tax / LWF for employees working here. */
    state: { type: String, required: true, enum: STATE_CODES },
    city: { type: String, trim: true, maxlength: 80, default: null },
    address: { type: String, trim: true, maxlength: 300, default: null },
    isHeadOffice: { type: Boolean, default: false },
    /** Office location for check-in. Null = not set (no distance check possible). */
    geo: {
      type: new Schema(
        {
          lat: { type: Number, required: true },
          lng: { type: Number, required: true },
          radiusM: { type: Number, required: true, min: 50, max: 2000 },
          mode: { type: String, enum: GEOFENCE_MODES, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
branchSchema.plugin(tenantPlugin);
branchSchema.index(
  { companyId: 1, name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);

const departmentSchema = new Schema(
  {
    ...tenantFields,
    name: { type: String, required: true, trim: true, maxlength: 80 },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
departmentSchema.plugin(tenantPlugin);
departmentSchema.index(
  { companyId: 1, name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);

const designationSchema = new Schema(
  {
    ...tenantFields,
    name: { type: String, required: true, trim: true, maxlength: 80 },
    /** Sales roles are eligible for commission rules (Phase 4). */
    isSalesRole: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
designationSchema.plugin(tenantPlugin);
designationSchema.index(
  { companyId: 1, name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);

const makeBranch = () => model("Branch", branchSchema);
const makeDepartment = () => model("Department", departmentSchema);
const makeDesignation = () => model("Designation", designationSchema);

export const Branch = reuseModel("Branch", branchSchema, makeBranch);
export const Department = reuseModel("Department", departmentSchema, makeDepartment);
export const Designation = reuseModel("Designation", designationSchema, makeDesignation);
