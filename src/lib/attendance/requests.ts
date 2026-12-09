import { z } from "zod";
import { isoDateSchema } from "@/lib/employees/schema";
import { hhmmSchema } from "./schema";

export const ATTENDANCE_REQUEST_KINDS = ["regularize", "wfh", "on_duty"] as const;
export type AttendanceRequestKind = (typeof ATTENDANCE_REQUEST_KINDS)[number];

export const REQUEST_KIND_LABELS: Record<AttendanceRequestKind, { label: string; hint: string }> = {
  regularize: {
    label: "Fix my check-in / check-out",
    hint: "Forgot to check in or out, or the app didn't work.",
  },
  wfh: { label: "Work from home", hint: "Working from home on a normal office day." },
  on_duty: {
    label: "On field / on duty",
    hint: "Out with customers, test drives or at another site instead of the branch.",
  },
};

/** How far back an employee may ask for a correction. */
export const REGULARIZE_MAX_DAYS_BACK = 45;
/** WFH / field-day requests: from a week ago up to 60 days ahead. */
export const MODE_REQUEST_DAYS_BACK = 7;
export const MODE_REQUEST_DAYS_AHEAD = 60;

export const attendanceRequestInputSchema = z
  .object({
    kind: z.enum(ATTENDANCE_REQUEST_KINDS),
    date: isoDateSchema,
    inTime: z.preprocess((v) => (v === "" ? undefined : v), hhmmSchema.optional()),
    outTime: z.preprocess((v) => (v === "" ? undefined : v), hhmmSchema.optional()),
    reason: z.string().trim().min(3, "Tell your manager why (a few words)").max(300),
  })
  .refine((v) => v.kind !== "regularize" || (v.inTime && v.outTime), {
    message: "Enter both times",
    path: ["outTime"],
  });
export type AttendanceRequestInput = z.infer<typeof attendanceRequestInputSchema>;
