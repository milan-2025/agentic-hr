import { z } from "zod";
import { isoDateSchema } from "@/lib/employees/schema";
import { addDays, weekdayOf } from "./dates";
import type { DayMode, DayStatus } from "./day-status";
import { hhmmSchema, type TimesheetMode } from "./schema";

/** Timesheets cover a Monday-to-Sunday week. "2026-12-10" (Thu) → "2026-12-07". */
export function weekStartOf(date: string): string {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/**
 * A week can be submitted from its Saturday (most showrooms work six days), or any time
 * after it has ended.
 */
export function canSubmitWeek(weekStart: string, today: string): boolean {
  return today >= addDays(weekStart, 5);
}

/** Weeks this far back can still be filled and submitted. */
export const TIMESHEET_MAX_WEEKS_BACK = 6;

/** Statuses of a worked day. Absent, leave, offs and future days need no timesheet. */
const WORKED: DayStatus[] = ["present", "half_day", "in_progress", "missing_punch"];

/**
 * Does this day need a timesheet? A day with a check-in but no check-out always does
 * (when timesheets are on): the timesheet is where the employee says when they left.
 */
export function needsTimesheet(
  mode: TimesheetMode,
  day: { date: string; status: DayStatus; mode: DayMode },
  today: string,
): boolean {
  if (mode === "off" || day.date > today || !WORKED.includes(day.status)) return false;
  if (day.status === "missing_punch") return true;
  return mode === "everyone" || day.mode !== "office";
}

/** 15 min to 12 h, in 15-minute steps: what the duration picker offers. */
export const DURATION_CHOICES = Array.from({ length: 48 }, (_, i) => (i + 1) * 15);

export const MAX_ENTRIES_PER_DAY = 20;
const DAY_MINUTES = 24 * 60;

export const timesheetEntryInputSchema = z.object({
  date: isoDateSchema,
  category: z.string().trim().min(1, "Pick what you did").max(40),
  minutes: z.coerce
    .number()
    .int()
    .min(15, "Pick how long")
    .max(720, "At most 12 hours in one entry"),
  note: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(200).nullable().default(null),
  ),
});
export type TimesheetEntryInput = z.infer<typeof timesheetEntryInputSchema>;

export const leftAtInputSchema = z.object({
  date: isoDateSchema,
  time: z.preprocess((v) => (v === "" ? null : v), hhmmSchema.nullable()),
});

export type WeekProblem = { date: string; message: string };

/**
 * What still stops the week from being submitted. Pure: the caller passes the days that
 * need a timesheet (see needsTimesheet), the entries and the "left at" times.
 */
export function weekProblems(
  required: { date: string; missingCheckOut: boolean }[],
  entries: { date: string; minutes: number }[],
  leftAt: { date: string }[],
): WeekProblem[] {
  const problems: WeekProblem[] = [];
  for (const day of required) {
    const mins = entries.filter((e) => e.date === day.date).reduce((s, e) => s + e.minutes, 0);
    if (mins === 0) problems.push({ date: day.date, message: "Add what you did" });
    if (mins > DAY_MINUTES) problems.push({ date: day.date, message: "More than 24 hours logged" });
    if (day.missingCheckOut && !leftAt.some((l) => l.date === day.date)) {
      problems.push({ date: day.date, message: "Say what time you left" });
    }
  }
  return problems;
}
