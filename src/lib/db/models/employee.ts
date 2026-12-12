import { WORK_MODES } from "@/lib/attendance/schema";
import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";
import {
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  GENDERS,
  ONBOARDING_STATES,
  TAX_REGIMES,
} from "@/lib/employees/constants";
import { STATE_CODES } from "@/lib/india/states";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

/**
 * An encrypted sensitive value (CLAUDE.md §6 rule 12). `enc` is never selected by default;
 * `last4` is for display; `hash` is a keyed blind index for duplicate checks.
 */
const sealedSchema = new Schema(
  {
    enc: { type: String, select: false },
    last4: { type: String },
    hash: { type: String },
  },
  { _id: false },
);

const addressSchema = new Schema(
  {
    line1: { type: String, trim: true, maxlength: 200 },
    line2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, trim: true, maxlength: 80 },
    state: { type: String, enum: [...STATE_CODES, null] },
    pincode: { type: String, trim: true, maxlength: 6 },
  },
  { _id: false },
);

/**
 * A person on the payroll. Separate from `users`: many staff never log in. `userId` links
 * the record to a login once they accept an app invite.
 *
 * Calendar dates (joining, birth, leaving) are stored as "YYYY-MM-DD" strings, not Date,
 * so they never shift across time zones; the payroll engine works with these directly.
 */
const employeeSchema = new Schema(
  {
    ...tenantFields,
    employeeCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },

    firstName: { type: String, required: true, trim: true, maxlength: 60 },
    lastName: { type: String, trim: true, maxlength: 60, default: "" },
    workEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: null },
    personalEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: null },
    phone: { type: String, trim: true, maxlength: 10, default: null },
    dateOfBirth: { type: String, default: null },
    gender: { type: String, enum: [...GENDERS, null], default: null },

    dateOfJoining: { type: String, required: true },
    dateOfLeaving: { type: String, default: null },
    status: { type: String, enum: EMPLOYEE_STATUSES, default: "active" },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: "full_time" },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", default: null },
    departmentId: { type: Schema.Types.ObjectId, ref: "Department", default: null },
    designationId: { type: Schema.Types.ObjectId, ref: "Designation", default: null },
    managerId: { type: Schema.Types.ObjectId, ref: "Employee", default: null },
    /** Attendance: where they work and on which shift (null = company default). */
    workMode: { type: String, enum: WORK_MODES, default: "office" },
    /** Hybrid only: weekdays worked from home (0 = Sunday). */
    wfhDays: { type: [Number], default: [] },
    shiftId: { type: Schema.Types.ObjectId, ref: "Shift", default: null },
    /** The number the biometric machine knows them by (e.g. "107"), for attendance import. */
    biometricId: { type: String, trim: true, maxlength: 20, default: null },

    currentAddress: { type: addressSchema, default: null },
    permanentAddress: { type: addressSchema, default: null },
    emergencyContact: {
      type: new Schema(
        {
          name: { type: String, trim: true, maxlength: 80 },
          relation: { type: String, trim: true, maxlength: 40 },
          phone: { type: String, trim: true, maxlength: 10 },
        },
        { _id: false },
      ),
      default: null,
    },

    statutory: {
      uan: { type: String, default: null },
      esiNumber: { type: String, default: null },
      pan: { type: sealedSchema, default: null },
      /** Never the full Aadhaar number. */
      aadhaarLast4: { type: String, default: null },
      taxRegime: { type: String, enum: TAX_REGIMES, default: "new" },
    },
    bank: {
      holderName: { type: String, trim: true, maxlength: 120, default: null },
      ifsc: { type: String, default: null },
      bankName: { type: String, trim: true, maxlength: 120, default: null },
      account: { type: sealedSchema, default: null },
    },

    /** DPDP consent shown at onboarding (CLAUDE.md §6 rule 14). */
    consent: {
      version: { type: String, default: null },
      acceptedAt: { type: Date, default: null },
    },
    onboarding: {
      state: { type: String, enum: ONBOARDING_STATES, default: "not_sent" },
      submittedAt: { type: Date, default: null },
      verifiedAt: { type: Date, default: null },
      verifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    },
  },
  { timestamps: true },
);
employeeSchema.plugin(tenantPlugin);
employeeSchema.index({ companyId: 1, employeeCode: 1 }, { unique: true });
employeeSchema.index(
  { companyId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: "objectId" } } },
);
employeeSchema.index(
  { companyId: 1, biometricId: 1 },
  { unique: true, partialFilterExpression: { biometricId: { $type: "string" } } },
);
employeeSchema.index({ companyId: 1, status: 1, firstName: 1 });
employeeSchema.index({ companyId: 1, managerId: 1 });
employeeSchema.index({ companyId: 1, "bank.account.hash": 1 });
employeeSchema.index({ companyId: 1, "statutory.pan.hash": 1 });

export type EmployeeRaw = InferSchemaType<typeof employeeSchema>;

const make = () => model("Employee", employeeSchema);
export const Employee = reuseModel("Employee", employeeSchema, make);
