import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";
import { PAID_DAYS_BASES, TIMESHEET_MODES } from "@/lib/attendance/schema";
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
    /** Attendance rules (see attendanceSettingsSchema). Missing fields mean the defaults. */
    attendanceSettings: {
      paidDaysBasis: { type: String, enum: PAID_DAYS_BASES, default: "calendar" },
      lateMarks: {
        enabled: { type: Boolean, default: false },
        perHalfDay: { type: Number, min: 1, max: 10, default: 3 },
      },
      sandwichRule: { type: Boolean, default: false },
      wfhLimitPerMonth: { type: Number, min: 0, max: 31, default: null },
      optionalHolidayQuota: { type: Number, min: 0, max: 10, default: 2 },
      timesheets: {
        mode: { type: String, enum: TIMESHEET_MODES, default: "wfh_field" },
        categories: { type: [String], default: undefined },
      },
    },
    /** Column names of the last attendance import, so the next file maps itself. */
    attendanceImportColumns: { type: Map, of: String, default: undefined },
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
