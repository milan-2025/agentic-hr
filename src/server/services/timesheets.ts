import "server-only";
import { Types } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { addDays, fromMinutes, istDateOf, istMinutesOf } from "@/lib/attendance/dates";
import type { TimesheetMode } from "@/lib/attendance/schema";
import {
  canSubmitWeek,
  MAX_ENTRIES_PER_DAY,
  needsTimesheet,
  TIMESHEET_MAX_WEEKS_BACK,
  weekProblems,
  weekStartOf,
  type TimesheetEntryInput,
  type WeekProblem,
} from "@/lib/attendance/timesheet";
import { connectDb } from "@/lib/db/connect";
import { AttendanceRequest, Employee, TimesheetWeek } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";
import { assertCanManage, resolvedRange, selfExcluded, type ResolvedDay } from "./attendance";
import { applyRequestDecision } from "./attendance-requests";
import { getAttendanceSettings } from "./attendance-setup";
import { employeeScope, fullName, ownEmployeeId } from "./employee-queries";

type Status = "draft" | "submitted" | "approved" | "returned";

type WeekDoc = {
  _id: Types.ObjectId;
  employeeId: Types.ObjectId;
  weekStart: string;
  status: string;
  entries: {
    _id: Types.ObjectId;
    date: string;
    category: string;
    minutes: number;
    note?: string | null;
  }[];
  leftAt: { date: string; time: string }[];
  requestIds: Types.ObjectId[];
  comment?: string | null;
  submittedAt?: Date | null;
};

export type TimesheetEntry = { id: string; category: string; minutes: number; note: string | null };

export type TimesheetDay = {
  date: string;
  day: ResolvedDay;
  required: boolean;
  /** Checked in, never checked out: the timesheet asks when they left. */
  missingCheckOut: boolean;
  entries: TimesheetEntry[];
  loggedMinutes: number;
  leftAt: string | null;
};

export type MyTimesheetWeek = {
  mode: TimesheetMode;
  categories: string[];
  weekStart: string;
  status: Status;
  comment: string | null;
  /** The employee may still change it (draft or sent back, and not too old). */
  editable: boolean;
  /** Saturday has come and nothing is missing. */
  submittable: boolean;
  /** Saturday hasn't come yet. */
  tooEarly: boolean;
  problems: WeekProblem[];
  days: TimesheetDay[];
  totalMinutes: number;
};

const hhmm = (d: Date) => fromMinutes(istMinutesOf(d));

function editableWeek(status: Status, weekStart: string, today: string): boolean {
  const current = weekStartOf(today);
  return (
    (status === "draft" || status === "returned") &&
    weekStart <= current &&
    weekStart >= addDays(current, -7 * TIMESHEET_MAX_WEEKS_BACK)
  );
}

function buildDays(
  mode: TimesheetMode,
  resolved: ResolvedDay[],
  doc: WeekDoc | null,
  today: string,
): TimesheetDay[] {
  return resolved.map((day) => {
    const entries = (doc?.entries ?? [])
      .filter((e) => e.date === day.date)
      .map((e) => ({
        id: String(e._id),
        category: e.category,
        minutes: e.minutes,
        note: e.note ?? null,
      }));
    return {
      date: day.date,
      day,
      required: needsTimesheet(mode, day, today),
      missingCheckOut: day.status === "missing_punch",
      entries,
      loggedMinutes: entries.reduce((s, e) => s + e.minutes, 0),
      leftAt: doc?.leftAt.find((l) => l.date === day.date)?.time ?? null,
    };
  });
}

async function ownId(ctx: TenantContext): Promise<Types.ObjectId> {
  const id = await ownEmployeeId(ctx);
  if (!id) throw new DomainError("Your login isn't linked to an employee record yet. Ask HR.");
  return id;
}

/* ─────────────────────────── Employee ─────────────────────────── */

/** The employee's own week. Null when their login isn't linked to an employee. */
export async function myTimesheetWeek(
  ctx: TenantContext,
  anyDateInWeek: string,
  now: Date,
): Promise<MyTimesheetWeek | null> {
  await connectDb();
  const me = await ownEmployeeId(ctx);
  if (!me) return null;
  const settings = (await getAttendanceSettings(ctx)).timesheets;
  const weekStart = weekStartOf(anyDateInWeek);
  const today = istDateOf(now);
  const doc = (await scoped(ctx)
    .findOne(TimesheetWeek, { employeeId: me, weekStart })
    .lean()) as WeekDoc | null;
  const resolved =
    (await resolvedRange(ctx, [me], weekStart, addDays(weekStart, 6), now)).get(String(me)) ?? [];
  const days = buildDays(settings.mode, resolved, doc, today);
  const status = (doc?.status ?? "draft") as Status;
  const required = days.filter((d) => d.required);
  const problems = weekProblems(
    required.map((d) => ({ date: d.date, missingCheckOut: d.missingCheckOut })),
    doc?.entries ?? [],
    doc?.leftAt ?? [],
  );
  const editable = settings.mode !== "off" && editableWeek(status, weekStart, today);
  const tooEarly = !canSubmitWeek(weekStart, today);
  return {
    mode: settings.mode,
    categories: settings.categories,
    weekStart,
    status,
    comment: doc?.comment ?? null,
    editable,
    submittable: editable && !tooEarly && required.length > 0 && problems.length === 0,
    tooEarly,
    problems,
    days,
    totalMinutes: days.reduce((s, d) => s + d.loggedMinutes, 0),
  };
}

/** Loads the week for a change and refuses if it can't be changed or the day isn't needed. */
async function weekForChange(ctx: TenantContext, date: string, now: Date) {
  const week = await myTimesheetWeek(ctx, date, now);
  if (!week) throw new DomainError("Your login isn't linked to an employee record yet. Ask HR.");
  if (week.mode === "off") throw new DomainError("Timesheets are switched off.");
  if (!week.editable) {
    throw new DomainError(
      week.status === "submitted"
        ? "This week is with your manager. Wait for their answer."
        : week.status === "approved"
          ? "This week is already approved."
          : "This week is too old to change. Ask HR.",
    );
  }
  const day = week.days.find((d) => d.date === date);
  if (!day?.required) throw new DomainError("This day doesn't need a timesheet.", "date");
  return { week, day };
}

export async function addTimesheetEntry(
  ctx: TenantContext,
  input: TimesheetEntryInput,
  now: Date,
): Promise<void> {
  if (!can(ctx.role, "self:write")) throw new ForbiddenError();
  const { week, day } = await weekForChange(ctx, input.date, now);
  if (!week.categories.includes(input.category)) {
    throw new DomainError("Pick one of the listed activities.", "category");
  }
  if (day.entries.length >= MAX_ENTRIES_PER_DAY) {
    throw new DomainError(`At most ${MAX_ENTRIES_PER_DAY} entries a day.`);
  }
  await scoped(ctx).updateOne(
    TimesheetWeek,
    { employeeId: await ownId(ctx), weekStart: week.weekStart },
    {
      $setOnInsert: { status: "draft" },
      $push: {
        entries: {
          date: input.date,
          category: input.category,
          minutes: input.minutes,
          note: input.note,
        },
      },
    },
    { upsert: true },
  );
}

export async function removeTimesheetEntry(
  ctx: TenantContext,
  date: string,
  entryId: string,
  now: Date,
): Promise<void> {
  if (!can(ctx.role, "self:write")) throw new ForbiddenError();
  if (!Types.ObjectId.isValid(entryId)) throw new DomainError("Entry not found.");
  const { week } = await weekForChange(ctx, date, now);
  const res = await scoped(ctx).updateOne(
    TimesheetWeek,
    { employeeId: await ownId(ctx), weekStart: week.weekStart },
    { $pull: { entries: { _id: new Types.ObjectId(entryId) } } },
  );
  if (res.modifiedCount === 0) throw new DomainError("Entry not found.");
}

/** "What time did you leave?" on a day with a check-in but no check-out (null clears it). */
export async function setLeftAt(
  ctx: TenantContext,
  date: string,
  time: string | null,
  now: Date,
): Promise<void> {
  if (!can(ctx.role, "self:write")) throw new ForbiddenError();
  const { week, day } = await weekForChange(ctx, date, now);
  if (!day.missingCheckOut) throw new DomainError("You checked out on this day.", "date");
  const db = scoped(ctx);
  const filter = { employeeId: await ownId(ctx), weekStart: week.weekStart };
  await db.updateOne(
    TimesheetWeek,
    filter,
    { $setOnInsert: { status: "draft" }, $pull: { leftAt: { date } } },
    { upsert: true },
  );
  if (time) await db.updateOne(TimesheetWeek, filter, { $push: { leftAt: { date, time } } });
}

/**
 * Sends the week to the manager. Each forgotten check-out becomes a correction request
 * (in at the real check-in time, out at the time given), decided together with the week.
 */
export async function submitTimesheet(
  ctx: TenantContext,
  weekStart: string,
  now: Date,
): Promise<void> {
  if (!can(ctx.role, "self:write")) throw new ForbiddenError();
  const week = await myTimesheetWeek(ctx, weekStart, now);
  if (!week || week.mode === "off") throw new DomainError("Timesheets are switched off.");
  if (!week.editable) throw new DomainError("This week can't be sent again.");
  if (week.tooEarly) throw new DomainError("You can send the week from Saturday.");
  if (!week.days.some((d) => d.required)) {
    throw new DomainError("No day this week needs a timesheet.");
  }
  if (week.problems.length > 0) throw new DomainError("Fill in the days marked in red first.");
  const me = await ownId(ctx);
  const db = scoped(ctx);

  await withTransaction(async (session) => {
    const requestIds: Types.ObjectId[] = [];
    for (const d of week.days.filter((x) => x.required && x.missingCheckOut && x.leftAt)) {
      const existing = await db
        .findOne(
          AttendanceRequest,
          {
            employeeId: me,
            date: d.date,
            kind: "regularize",
            status: { $in: ["pending", "approved"] },
          },
          { session },
        )
        .lean();
      if (existing?.status === "approved") continue;
      if (existing) {
        requestIds.push(existing._id);
        continue;
      }
      const [created] = await db.insertMany(
        AttendanceRequest,
        [
          {
            employeeId: me,
            kind: "regularize",
            date: d.date,
            inTime: d.day.firstIn ? hhmm(d.day.firstIn) : null,
            outTime: d.leftAt,
            reason: "From timesheet: forgot to check out",
            status: "pending",
          },
        ],
        { session },
      );
      requestIds.push(created!._id);
    }
    const res = await db.updateOne(
      TimesheetWeek,
      { employeeId: me, weekStart: week.weekStart, status: { $in: ["draft", "returned"] } },
      { $set: { status: "submitted", requestIds, submittedAt: now, comment: null } },
      { session },
    );
    if (res.modifiedCount === 0) throw new DomainError("This week was already sent.");
  });
}

/* ─────────────────────────── Manager ─────────────────────────── */

export type PendingTimesheet = {
  id: string;
  employeeId: string;
  name: string;
  employeeCode: string;
  weekStart: string;
  totalMinutes: number;
  days: (TimesheetDay & { workedMinutes: number })[];
  submittedAt: Date | null;
};

/** Weeks waiting for this viewer (HR: everyone; a manager: their team; never their own). */
export async function listPendingTimesheets(
  ctx: TenantContext,
  now: Date,
): Promise<PendingTimesheet[]> {
  await connectDb();
  if (!can(ctx.role, "attendance:approve")) return [];
  const scope = await employeeScope(ctx);
  if (scope.kind === "none") return [];
  const own = await selfExcluded(ctx);
  const filter: Record<string, unknown> = { status: "submitted" };
  if (scope.kind === "team") filter.employeeId = { $in: scope.ids };
  const db = scoped(ctx);
  const docs = (
    (await db.find(TimesheetWeek, filter).sort({ submittedAt: 1 }).limit(100).lean()) as WeekDoc[]
  ).filter((d) => !own?.equals(d.employeeId));
  if (docs.length === 0) return [];

  const settings = (await getAttendanceSettings(ctx)).timesheets;
  const today = istDateOf(now);
  const ids = [...new Map(docs.map((d) => [String(d.employeeId), d.employeeId])).values()];
  const from = docs.map((d) => d.weekStart).sort()[0]!;
  const to = addDays(
    docs
      .map((d) => d.weekStart)
      .sort()
      .at(-1)!,
    6,
  );
  const resolved = await resolvedRange(ctx, ids, from, to, now);
  const emps = await db
    .find(Employee, { _id: { $in: ids } })
    .select("firstName lastName employeeCode")
    .lean();
  const by = new Map(emps.map((e) => [String(e._id), e]));

  return docs.flatMap((doc) => {
    const e = by.get(String(doc.employeeId));
    if (!e) return [];
    const end = addDays(doc.weekStart, 6);
    const week = (resolved.get(String(doc.employeeId)) ?? []).filter(
      (d) => d.date >= doc.weekStart && d.date <= end,
    );
    const days = buildDays(settings.mode, week, doc, today)
      .filter((d) => d.entries.length > 0 || d.leftAt)
      .map((d) => ({ ...d, workedMinutes: d.day.workedMinutes }));
    return [
      {
        id: String(doc._id),
        employeeId: String(doc.employeeId),
        name: fullName(e),
        employeeCode: e.employeeCode,
        weekStart: doc.weekStart,
        totalMinutes: doc.entries.reduce((s, x) => s + x.minutes, 0),
        days,
        submittedAt: doc.submittedAt ?? null,
      },
    ];
  });
}

/**
 * Approve the week (and its check-out fixes, so those days stop counting as loss of pay),
 * or send it back with a comment (its fixes are cancelled; resubmitting creates them again).
 */
export async function decideTimesheet(
  ctx: TenantContext,
  id: string,
  approve: boolean,
  comment: string | null,
  now: Date,
): Promise<void> {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) throw new DomainError("Timesheet not found.");
  const db = scoped(ctx);
  const doc = (await db.findById(TimesheetWeek, id).lean()) as WeekDoc | null;
  if (!doc || doc.status !== "submitted") throw new DomainError("This week was already decided.");
  await assertCanManage(ctx, doc.employeeId);
  if (!approve && (!comment || comment.length < 3)) {
    throw new DomainError("Tell them what to fix.", "comment");
  }

  await withTransaction(async (session) => {
    const claimed = await db.updateOne(
      TimesheetWeek,
      { _id: doc._id, status: "submitted" },
      {
        $set: {
          status: approve ? "approved" : "returned",
          decidedBy: ctx.userId,
          decidedAt: now,
          comment,
        },
      },
      { session },
    );
    if (claimed.modifiedCount === 0) throw new DomainError("This week was already decided.");

    let fixes = 0;
    for (const rid of doc.requestIds) {
      const r = await db
        .findOne(AttendanceRequest, { _id: rid, status: "pending" }, { session })
        .lean();
      if (!r) continue; // already decided on its own
      fixes++;
      if (approve) {
        await applyRequestDecision(ctx, r, true, "Approved with the timesheet", now, session);
      } else {
        await db.updateOne(
          AttendanceRequest,
          { _id: rid, status: "pending" },
          {
            $set: {
              status: "cancelled",
              decidedBy: ctx.userId,
              decidedAt: now,
              decisionNote: "Timesheet sent back",
            },
          },
          { session },
        );
      }
    }
    await writeAudit(
      ctx,
      {
        action: "timesheet.decided",
        entityType: "employee",
        entityId: String(doc.employeeId),
        after: { approved: approve },
        meta: { weekStart: doc.weekStart, timesheetId: id, comment, checkOutFixes: fixes },
      },
      { session },
    );
  });
}

/** For the home screen nudge: worked days this week still without a timesheet entry. */
export async function myTimesheetNudge(
  ctx: TenantContext,
  now: Date,
): Promise<{ missingDays: number; returned: boolean } | null> {
  const week = await myTimesheetWeek(ctx, istDateOf(now), now);
  if (!week || week.mode === "off") return null;
  const missingDays = week.days.filter(
    (d) => d.required && d.date < istDateOf(now) && d.entries.length === 0,
  ).length;
  return { missingDays, returned: week.status === "returned" };
}
