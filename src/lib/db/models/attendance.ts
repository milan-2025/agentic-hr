import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

export const PUNCH_SOURCES = ["web", "manual", "import"] as const;
export const DAY_MODES = ["office", "wfh", "field", "remote"] as const;
export const LOCATION_RESULTS = [
  "inside",
  "outside",
  "too_rough",
  "no_location",
  "not_checked",
] as const;
export const REVIEW_STATES = ["none", "pending", "approved", "rejected"] as const;

const punchSchema = new Schema(
  {
    at: { type: Date, required: true },
    kind: { type: String, enum: ["in", "out"], required: true },
    source: { type: String, enum: PUNCH_SOURCES, required: true },
    /**
     * Only for office / field days, and only at the moment of the punch: never on WFH days
     * (a home address isn't needed for payroll: DPDP data minimisation).
     */
    location: {
      type: new Schema(
        {
          lat: Number,
          lng: Number,
          accuracyM: Number,
          distanceM: { type: Number, default: null },
          result: { type: String, enum: LOCATION_RESULTS },
        },
        { _id: false },
      ),
      default: null,
    },
    ip: { type: String, default: null },
    by: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { _id: false },
);

/** One employee, one attendance date ("YYYY-MM-DD", India time). */
const attendanceDaySchema = new Schema(
  {
    ...tenantFields,
    employeeId: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    date: { type: String, required: true },
    mode: { type: String, enum: DAY_MODES, default: "office" },
    punches: { type: [punchSchema], default: [] },
    /** Manager / HR decision; wins over punches. */
    override: {
      type: new Schema(
        {
          status: { type: String, enum: ["present", "half_day", "absent"], required: true },
          reason: { type: String, required: true, maxlength: 300 },
          by: { type: Schema.Types.ObjectId, ref: "User", required: true },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    /** A check-in from outside the office waiting for (or after) the manager's decision. */
    review: {
      state: { type: String, enum: REVIEW_STATES, default: "none" },
      reason: { type: String, default: null },
      by: { type: Schema.Types.ObjectId, ref: "User", default: null },
      at: { type: Date, default: null },
    },
  },
  { timestamps: true },
);
attendanceDaySchema.plugin(tenantPlugin);
attendanceDaySchema.index({ companyId: 1, employeeId: 1, date: 1 }, { unique: true });
attendanceDaySchema.index({ companyId: 1, date: 1 });
attendanceDaySchema.index({ companyId: 1, "review.state": 1 });
export type AttendanceDayRaw = InferSchemaType<typeof attendanceDaySchema>;

export const REQUEST_KINDS = ["regularize", "wfh", "on_duty"] as const;
export const REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;

/**
 * Employee asks; manager (or HR) decides.
 *   regularize: "I forgot to check out", with the correct in/out times
 *   wfh:        work from home on a day that's normally an office day
 *   on_duty:    out on the field (customer visits, test drives) instead of the branch
 */
const attendanceRequestSchema = new Schema(
  {
    ...tenantFields,
    employeeId: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    kind: { type: String, enum: REQUEST_KINDS, required: true },
    date: { type: String, required: true },
    /** regularize only: "HH:MM" India time. */
    inTime: { type: String, default: null },
    outTime: { type: String, default: null },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
    status: { type: String, enum: REQUEST_STATUSES, default: "pending" },
    decidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: null, maxlength: 300 },
  },
  { timestamps: true },
);
attendanceRequestSchema.plugin(tenantPlugin);
attendanceRequestSchema.index({ companyId: 1, status: 1, createdAt: -1 });
attendanceRequestSchema.index({ companyId: 1, employeeId: 1, date: 1 });
export type AttendanceRequestRaw = InferSchemaType<typeof attendanceRequestSchema>;

const makeDay = () => model("AttendanceDay", attendanceDaySchema);
const makeRequest = () => model("AttendanceRequest", attendanceRequestSchema);
export const AttendanceDay = reuseModel("AttendanceDay", attendanceDaySchema, makeDay);
export const AttendanceRequest = reuseModel(
  "AttendanceRequest",
  attendanceRequestSchema,
  makeRequest,
);
