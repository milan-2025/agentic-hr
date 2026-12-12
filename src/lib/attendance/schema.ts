import { z } from "zod";
import { isoDateSchema } from "@/lib/employees/schema";
import { toMinutes } from "./dates";

/** Empty form fields arrive as "": treat them as "not given". */
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const hhmmSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:30");

/**
 * A weekly off: a weekday, every week or only some weeks of the month
 * (e.g. Saturday, weeks [2, 4] = "2nd and 4th Saturday off").
 */
export const weeklyOffSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  weeks: z.union([z.literal("all"), z.array(z.number().int().min(1).max(5)).min(1).max(5)]),
});
export type WeeklyOff = z.infer<typeof weeklyOffSchema>;

const minutes = (label: string) =>
  z.coerce
    .number()
    .int(`${label} must be whole minutes`)
    .min(0)
    .max(24 * 60);

export const shiftInputSchema = z
  .object({
    name: z.string().trim().min(2, "At least 2 characters").max(60),
    startTime: hhmmSchema,
    endTime: hhmmSchema,
    graceMinutes: minutes("Grace").max(120, "At most 120 minutes"),
    /** Worked time needed for a full day / a half day. */
    fullDayMinutes: minutes("Full day").min(60, "At least 1 hour"),
    halfDayMinutes: minutes("Half day").min(30, "At least 30 minutes"),
    weeklyOffs: z.array(weeklyOffSchema).max(7),
  })
  .refine((s) => s.startTime !== s.endTime, {
    message: "Start and end can't be the same",
    path: ["endTime"],
  })
  .refine((s) => s.halfDayMinutes < s.fullDayMinutes, {
    message: "Must be less than a full day",
    path: ["halfDayMinutes"],
  })
  .refine((s) => s.fullDayMinutes <= shiftLengthMinutes(s.startTime, s.endTime), {
    message: "Can't be longer than the shift itself",
    path: ["fullDayMinutes"],
  })
  .refine((s) => new Set(s.weeklyOffs.map((w) => w.weekday)).size === s.weeklyOffs.length, {
    message: "Each weekday only once",
    path: ["weeklyOffs"],
  });
export type ShiftInput = z.infer<typeof shiftInputSchema>;

/** Length of a shift; an end before the start means it runs past midnight. */
export function shiftLengthMinutes(start: string, end: string): number {
  const d = toMinutes(end) - toMinutes(start);
  return d > 0 ? d : d + 24 * 60;
}

export const holidayInputSchema = z.object({
  date: isoDateSchema,
  name: z.string().trim().min(2, "At least 2 characters").max(80),
  /** Empty = every branch. */
  branchIds: z
    .array(z.string().regex(/^[a-f\d]{24}$/i))
    .max(200)
    .default([]),
  /** Optional (restricted) holiday: each employee picks a few of these a year. */
  optional: z.boolean().default(false),
});
export type HolidayInput = z.infer<typeof holidayInputSchema>;

export const PAID_DAYS_BASES = ["calendar", "fixed_30", "fixed_26"] as const;
export const PAID_DAYS_BASIS_LABELS: Record<(typeof PAID_DAYS_BASES)[number], string> = {
  calendar: "Calendar days (28–31, the month's real length)",
  fixed_30: "Always 30 days",
  fixed_26: "Always 26 days (working days only)",
};

export const TIMESHEET_MODES = ["off", "wfh_field", "everyone"] as const;
export type TimesheetMode = (typeof TIMESHEET_MODES)[number];
export const TIMESHEET_MODE_LABELS: Record<TimesheetMode, { label: string; hint: string }> = {
  off: { label: "Off", hint: "No timesheets. Check-ins are enough." },
  wfh_field: {
    label: "Work-from-home and field days",
    hint: "Proof of work on days nobody sees them at the branch.",
  },
  everyone: { label: "Every working day", hint: "Everyone fills one for each day they work." },
};
export const DEFAULT_TIMESHEET_CATEGORIES = [
  "Showroom floor",
  "Test drives",
  "Customer visit",
  "Paperwork",
  "Training",
  "Other",
];

export const timesheetSettingsSchema = z.object({
  mode: z.enum(TIMESHEET_MODES),
  /** What employees pick from for each entry. */
  categories: z
    .array(z.string().trim().min(1).max(40, "Keep each under 40 characters"))
    .min(1, "Add at least one")
    .max(15, "At most 15")
    .transform((list) => [...new Set(list)]),
});
export type TimesheetSettings = z.infer<typeof timesheetSettingsSchema>;

export const attendanceSettingsSchema = z.object({
  paidDaysBasis: z.enum(PAID_DAYS_BASES),
  lateMarks: z.object({
    enabled: z.boolean(),
    /** This many late marks in a month cost half a day. */
    perHalfDay: z.coerce.number().int().min(1).max(10),
  }),
  /** Weekly off / holiday between two leave days counts as leave. */
  sandwichRule: z.boolean(),
  /** Hybrid staff: WFH days a month before HR is alerted. Empty = no limit. */
  wfhLimitPerMonth: z.preprocess(
    blank,
    z.coerce.number().int().min(0).max(31).nullable().default(null),
  ),
  /** Optional holidays each employee may take a year. */
  optionalHolidayQuota: z.coerce.number().int().min(0).max(10),
  timesheets: timesheetSettingsSchema,
});
export type AttendanceSettings = z.infer<typeof attendanceSettingsSchema>;

export const DEFAULT_ATTENDANCE_SETTINGS: AttendanceSettings = {
  paidDaysBasis: "calendar",
  lateMarks: { enabled: false, perHalfDay: 3 },
  sandwichRule: false,
  wfhLimitPerMonth: null,
  optionalHolidayQuota: 2,
  timesheets: { mode: "wfh_field", categories: DEFAULT_TIMESHEET_CATEGORIES },
};

export const GEOFENCE_MODES = ["flag", "strict"] as const;
export const GEOFENCE_MODE_LABELS: Record<(typeof GEOFENCE_MODES)[number], string> = {
  flag: "Allow, but flag for the manager to review",
  strict: "Don't allow the check-in",
};

export const latitudeSchema = z.coerce.number().min(6).max(38); // India's mainland + islands
export const longitudeSchema = z.coerce.number().min(68).max(98);

export const branchGeoInputSchema = z.object({
  lat: latitudeSchema,
  lng: longitudeSchema,
  radiusM: z.coerce.number().int().min(50, "At least 50 m").max(2000, "At most 2 km"),
  mode: z.enum(GEOFENCE_MODES),
});
export type BranchGeoInput = z.infer<typeof branchGeoInputSchema>;

export const WORK_MODES = ["office", "hybrid", "remote", "field"] as const;
export const workModeSchema = z.enum(WORK_MODES);
export type WorkMode = z.infer<typeof workModeSchema>;
export const WORK_MODE_LABELS: Record<WorkMode, { label: string; hint: string }> = {
  office: { label: "Office", hint: "Checks in at their branch every working day." },
  hybrid: { label: "Hybrid", hint: "Office on some weekdays, home on others." },
  remote: { label: "Remote", hint: "Works from home; no location check." },
  field: {
    label: "Field",
    hint: "Out with customers; location is recorded but not checked against the branch.",
  },
};

export const workSetupSchema = z
  .object({
    workMode: workModeSchema,
    /** Hybrid only: weekdays worked from home (0 = Sunday). */
    wfhDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    /** Machine number for attendance import ("107"); empty = none. */
    biometricId: z.preprocess(
      blank,
      z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9-]{1,20}$/, "Letters, numbers and - only (as the machine shows it)")
        .transform((v) => (/^\d+$/.test(v) ? String(Number.parseInt(v, 10)) : v.toUpperCase()))
        .nullable()
        .default(null),
    ),
    /** Empty = the company's default shift. */
    shiftId: z.preprocess(
      blank,
      z
        .string()
        .regex(/^[a-f\d]{24}$/i)
        .optional(),
    ),
  })
  .refine((v) => v.workMode !== "hybrid" || v.wfhDays.length > 0, {
    message: "Pick at least one work-from-home day",
    path: ["wfhDays"],
  })
  .transform((v) => ({
    ...v,
    wfhDays: v.workMode === "hybrid" ? [...new Set(v.wfhDays)].sort() : [],
  }));
export type WorkSetupInput = z.infer<typeof workSetupSchema>;
