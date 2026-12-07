import { model, models, Schema } from "mongoose";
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

export const Branch = (models.Branch as ReturnType<typeof makeBranch> | undefined) ?? makeBranch();
export const Department =
  (models.Department as ReturnType<typeof makeDepartment> | undefined) ?? makeDepartment();
export const Designation =
  (models.Designation as ReturnType<typeof makeDesignation> | undefined) ?? makeDesignation();
