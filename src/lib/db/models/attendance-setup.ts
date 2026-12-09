import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

/**
 * A working pattern: hours, grace, what counts as a full / half day, and weekly offs.
 * Archived, never deleted (past attendance was worked out with it).
 */
const shiftSchema = new Schema(
  {
    ...tenantFields,
    name: { type: String, required: true, trim: true, maxlength: 60 },
    /** "HH:MM" in India time; an end before the start runs past midnight. */
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    graceMinutes: { type: Number, required: true, min: 0, max: 120 },
    fullDayMinutes: { type: Number, required: true, min: 60 },
    halfDayMinutes: { type: Number, required: true, min: 30 },
    /** [{ weekday: 0, weeks: "all" }, { weekday: 6, weeks: [2, 4] }] */
    weeklyOffs: { type: [Schema.Types.Mixed], default: [] },
    /** The shift for everyone without one of their own. Exactly one per company. */
    isDefault: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
shiftSchema.plugin(tenantPlugin);
shiftSchema.index(
  { companyId: 1, name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);
shiftSchema.index(
  { companyId: 1, isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);
export type ShiftRaw = InferSchemaType<typeof shiftSchema>;

/** A paid holiday, for every branch (branchIds empty) or only some. */
const holidaySchema = new Schema(
  {
    ...tenantFields,
    /** "YYYY-MM-DD" (India date). */
    date: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    branchIds: { type: [Schema.Types.ObjectId], ref: "Branch", default: [] },
    /** Optional (restricted) holiday: employees pick a few a year. */
    optional: { type: Boolean, default: false },
  },
  { timestamps: true },
);
holidaySchema.plugin(tenantPlugin);
holidaySchema.index({ companyId: 1, date: 1, name: 1 }, { unique: true });

const makeShift = () => model("Shift", shiftSchema);
const makeHoliday = () => model("Holiday", holidaySchema);
export const Shift = reuseModel("Shift", shiftSchema, makeShift);
export const Holiday = reuseModel("Holiday", holidaySchema, makeHoliday);
