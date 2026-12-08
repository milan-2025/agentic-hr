import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";
import { STATE_CODES } from "@/lib/india/states";

export const ROUNDING_MODES = ["nearest_rupee_half_up", "none"] as const;

/** The tenant root. Every tenant document points here via `companyId`. */
const companySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    /** Primary state of operation (drives default PT/LWF). */
    state: { type: String, required: true, enum: STATE_CODES },
    /** All states with branches/employees. */
    states: { type: [String], enum: STATE_CODES, default: [] },
    pfRegistered: { type: Boolean, default: false },
    esiRegistered: { type: Boolean, default: false },
    payrollSettings: {
      rounding: { type: String, enum: ROUNDING_MODES, default: "nearest_rupee_half_up" },
      payDay: { type: Number, min: 1, max: 31, default: 1 },
      cycle: { type: String, enum: ["monthly"], default: "monthly" },
    },
    /** Employee codes: `${prefix}-${zero-padded number}`, e.g. DM-0001. */
    employeeCode: {
      prefix: { type: String, trim: true, uppercase: true, maxlength: 6, default: "EMP" },
      nextNumber: { type: Number, min: 1, default: 1 },
    },
    plan: {
      tier: { type: String, enum: ["trial", "starter", "growth", "enterprise"], default: "trial" },
      trialEndsAt: { type: Date, default: null },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

export type CompanyRaw = InferSchemaType<typeof companySchema>;

const make = () => model("Company", companySchema);
export const Company = reuseModel("Company", companySchema, make);
