import { addDays, istDateOf, istInstant, istMinutesOf, toMinutes } from "./dates";
import type { DayKind } from "./schedule";
import type { WorkMode } from "./schema";

/**
 * PURE attendance engine for one employee-day. Same input → same output: no clock (pass
 * `now`), no database. The monthly summary (paid days / LOP) is built from these results.
 */

/** Where the day was worked. Hybrid staff are "office" or "wfh" depending on the day. */
export type DayMode = "office" | "wfh" | "field" | "remote";

export type Punch = { at: Date; kind: "in" | "out" };

export type ShiftTimes = {
  startTime: string;
  endTime: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
};

/** Set by a manager / HR; wins over punches. */
export type DayOverride = { status: "present" | "half_day" | "absent"; reason: string };

/** Approved leave on this day (Step 4 fills this in). */
export type DayLeave = { portion: "full" | "half"; paid: boolean };

export type DayStatus =
  | "present"
  | "half_day"
  | "absent"
  | "missing_punch"
  | "in_progress"
  | "leave"
  | "weekly_off"
  | "holiday"
  | "upcoming"
  | "not_employed";

export type DayInput = {
  date: string;
  /** What the calendar says: working day, weekly off or holiday (see dayKind). */
  kind: DayKind;
  shift: ShiftTimes;
  punches: readonly Punch[];
  override?: DayOverride | null;
  leave?: DayLeave | null;
  /** A check-in from outside the office that the manager rejected. */
  reviewRejected?: boolean;
  employment: { joined: string; left: string | null };
  /** The current moment (passed in; the engine never reads the clock). */
  now: Date;
};

export type DayResult = {
  status: DayStatus;
  workedMinutes: number;
  /** Minutes after shift start (0 when on time or within grace). */
  lateMinutes: number;
  /** Loss of pay for this day: 0, 0.5 or 1 (only ever on working days). */
  lop: number;
  /** Plain-language note for the person reviewing, e.g. "No check-out". */
  note: string | null;
};

/** Minutes worked: each "in" paired with the next "out". An open "in" runs until `until`. */
export function workedMinutes(punches: readonly Punch[], until: Date | null): number {
  const sorted = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  let total = 0;
  let openAt: Date | null = null;
  for (const p of sorted) {
    if (p.kind === "in") {
      openAt ??= p.at;
    } else if (openAt) {
      total += p.at.getTime() - openAt.getTime();
      openAt = null;
    }
  }
  if (openAt && until && until > openAt) total += until.getTime() - openAt.getTime();
  return Math.floor(total / 60_000);
}

/** True when the last punch is a check-in (they are checked in right now). */
export function isCheckedIn(punches: readonly Punch[]): boolean {
  const last = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime()).at(-1);
  return last?.kind === "in";
}

/**
 * Which attendance date a punch belongs to. Normally its India date; for a night shift
 * (e.g. 22:00–06:00), punches in the early morning belong to the shift that started the
 * evening before.
 */
export function attendanceDateFor(
  at: Date,
  shift: Pick<ShiftTimes, "startTime" | "endTime">,
): string {
  const date = istDateOf(at);
  const start = toMinutes(shift.startTime);
  const end = toMinutes(shift.endTime);
  const overnight = end <= start;
  // Up to 4 hours after the shift ends still counts as that shift (late check-outs).
  if (overnight && istMinutesOf(at) < Math.min(end + 240, start)) return addDays(date, -1);
  return date;
}

function lateBy(date: string, shift: ShiftTimes, firstIn: Date): number {
  const start = istInstant(date, shift.startTime);
  const minutes = Math.floor((firstIn.getTime() - start.getTime()) / 60_000);
  return minutes > shift.graceMinutes ? minutes : 0;
}

/** PURE. The status of one employee-day. */
export function resolveDay(input: DayInput): DayResult {
  const { date, kind, shift, punches, now } = input;
  const result = (
    status: DayStatus,
    extra: Partial<Omit<DayResult, "status">> = {},
  ): DayResult => ({ status, workedMinutes: 0, lateMinutes: 0, lop: 0, note: null, ...extra });

  if (date < input.employment.joined || (input.employment.left && date > input.employment.left)) {
    return result("not_employed");
  }

  const today = istDateOf(now);
  const checkedIn = isCheckedIn(punches);
  const worked = workedMinutes(punches, date === today && checkedIn ? now : null);
  const firstIn = [...punches]
    .filter((p) => p.kind === "in")
    .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
  const late = kind === "working" && firstIn ? lateBy(date, shift, firstIn.at) : 0;

  // A manager's / HR's decision wins over everything the punches say.
  if (input.override) {
    const s = input.override.status;
    return result(s, {
      workedMinutes: worked,
      lateMinutes: s === "absent" ? 0 : late,
      lop: kind !== "working" ? 0 : s === "absent" ? 1 : s === "half_day" ? 0.5 : 0,
      note: `Marked by manager/HR: ${input.override.reason}`,
    });
  }

  // Weekly offs and holidays are paid days off, even if someone came in.
  if (kind === "weekly_off" || kind === "holiday") {
    return result(kind, {
      workedMinutes: worked,
      note:
        worked > 0
          ? `Worked ${worked} min on a ${kind === "holiday" ? "holiday" : "weekly off"}`
          : null,
    });
  }

  if (input.leave?.portion === "full") {
    return result("leave", { lop: input.leave.paid ? 0 : 1 });
  }
  // Half-day leave: the other half must be worked.
  const halfLeave = input.leave?.portion === "half" ? input.leave : null;
  const leaveLop = halfLeave && !halfLeave.paid ? 0.5 : 0;

  if (date > today) return result("upcoming");
  if (date === today && punches.length === 0) return result("upcoming");
  if (date === today && checkedIn) {
    return result("in_progress", { workedMinutes: worked, lateMinutes: late });
  }

  if (input.reviewRejected) {
    return result("absent", {
      workedMinutes: worked,
      lop: 1 - (halfLeave ? 0.5 : 0) + leaveLop,
      note: "Check-in from outside the office was rejected",
    });
  }

  if (punches.length === 0) {
    return halfLeave
      ? result("half_day", { lop: 0.5 + leaveLop, note: "Half-day leave; other half absent" })
      : result("absent", { lop: 1 });
  }

  // ASSUMPTION: a past day with a check-in but no check-out counts as absent (LOP) until a
  // correction is approved, so a forgotten check-out is fixed before payroll, not guessed.
  if (checkedIn) {
    return result("missing_punch", {
      workedMinutes: worked,
      lateMinutes: late,
      lop: 1 - (halfLeave ? 0.5 : 0) + leaveLop,
      note: "No check-out: ask for a correction",
    });
  }

  const needed = halfLeave ? shift.halfDayMinutes : shift.fullDayMinutes;
  if (worked >= needed) {
    return result("present", { workedMinutes: worked, lateMinutes: late, lop: leaveLop });
  }
  if (!halfLeave && worked >= shift.halfDayMinutes) {
    return result("half_day", { workedMinutes: worked, lateMinutes: late, lop: 0.5 });
  }
  return result("absent", {
    workedMinutes: worked,
    lateMinutes: late,
    lop: 1 - (halfLeave ? 0.5 : 0) + leaveLop,
    note: `Only ${worked} min worked`,
  });
}

/** PURE. Where someone is expected to work on a date. Approved requests win over the pattern. */
export function expectedMode(
  employee: { workMode: WorkMode; wfhDays: readonly number[] },
  date: string,
  approved: { wfh: ReadonlySet<string>; onDuty: ReadonlySet<string> },
): DayMode {
  if (approved.onDuty.has(date)) return "field";
  if (approved.wfh.has(date)) return "wfh";
  if (employee.workMode === "remote") return "remote";
  if (employee.workMode === "field") return "field";
  if (employee.workMode === "hybrid") {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (employee.wfhDays.includes(weekday)) return "wfh";
  }
  return "office";
}

export const DAY_STATUS_LABELS: Record<DayStatus, string> = {
  present: "Present",
  half_day: "Half day",
  absent: "Absent",
  missing_punch: "No check-out",
  in_progress: "Checked in",
  leave: "On leave",
  weekly_off: "Weekly off",
  holiday: "Holiday",
  upcoming: "—",
  not_employed: "—",
};

/** One-or-two-letter code for the month grid. */
export const DAY_STATUS_CODES: Record<DayStatus, string> = {
  present: "P",
  half_day: "½",
  absent: "A",
  missing_punch: "?",
  in_progress: "•",
  leave: "L",
  weekly_off: "WO",
  holiday: "H",
  upcoming: "",
  not_employed: "",
};

export const DAY_MODE_LABELS: Record<DayMode, string> = {
  office: "Office",
  wfh: "Work from home",
  field: "On field",
  remote: "Remote",
};
