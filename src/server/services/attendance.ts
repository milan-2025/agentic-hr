import "server-only";
import { Types } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { addMonths, datesOfMonth, istDateOf } from "@/lib/attendance/dates";
import {
  attendanceDateFor,
  expectedMode,
  isCheckedIn,
  resolveDay,
  type DayMode,
  type DayResult,
  type Punch,
  type ShiftTimes,
} from "@/lib/attendance/day-status";
import { checkLocation, formatDistance, type LocationReading } from "@/lib/attendance/geo";
import { dayKind, type DayKind } from "@/lib/attendance/schedule";
import { weeklyOffSchema, type WeeklyOff, type WorkMode } from "@/lib/attendance/schema";
import { connectDb } from "@/lib/db/connect";
import {
  AttendanceDay,
  AttendanceRequest,
  Branch,
  Employee,
  Holiday,
  Membership,
  Shift,
} from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";
import { ensureDefaultShift } from "./attendance-setup";
import { employeeScope, fullName, ownEmployeeId } from "./employee-queries";

/* ─────────────────────────── Loading context ─────────────────────────── */

type ShiftFull = ShiftTimes & { id: string; name: string; weeklyOffs: WeeklyOff[] };

export type EmpLite = {
  _id: Types.ObjectId;
  firstName: string;
  lastName?: string | null;
  employeeCode: string;
  branchId?: Types.ObjectId | null;
  shiftId?: Types.ObjectId | null;
  managerId?: Types.ObjectId | null;
  workMode?: string | null;
  wfhDays?: number[] | null;
  dateOfJoining: string;
  dateOfLeaving?: string | null;
  status: string;
};

const EMP_FIELDS =
  "firstName lastName employeeCode branchId shiftId managerId workMode wfhDays dateOfJoining dateOfLeaving status";

function oid(id: string, what = "Not found."): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new DomainError(what);
  return new Types.ObjectId(id);
}

export async function loadShifts(
  ctx: TenantContext,
): Promise<{ byId: Map<string, ShiftFull>; fallback: ShiftFull }> {
  const defaultId = await ensureDefaultShift(ctx);
  const rows = await scoped(ctx).find(Shift).lean();
  const byId = new Map<string, ShiftFull>();
  for (const s of rows) {
    byId.set(String(s._id), {
      id: String(s._id),
      name: s.name,
      startTime: s.startTime,
      endTime: s.endTime,
      graceMinutes: s.graceMinutes,
      fullDayMinutes: s.fullDayMinutes,
      halfDayMinutes: s.halfDayMinutes,
      weeklyOffs: (Array.isArray(s.weeklyOffs) ? s.weeklyOffs : []).flatMap((w) => {
        const p = weeklyOffSchema.safeParse(w);
        return p.success ? [p.data] : [];
      }),
    });
  }
  return { byId, fallback: byId.get(String(defaultId))! };
}

/** Paid (non-optional) holidays per branch for a date range. */
async function loadHolidays(
  ctx: TenantContext,
  from: string,
  to: string,
): Promise<(branchId: Types.ObjectId | null | undefined) => Set<string>> {
  const rows = await scoped(ctx)
    .find(Holiday, { date: { $gte: from, $lte: to }, optional: false })
    .lean();
  return (branchId) =>
    new Set(
      rows
        .filter(
          (h) =>
            h.branchIds.length === 0 ||
            (branchId != null && h.branchIds.some((b) => b.equals(branchId))),
        )
        .map((h) => h.date),
    );
}

type Approved = { wfh: Set<string>; onDuty: Set<string> };

async function loadApproved(
  ctx: TenantContext,
  employeeIds: Types.ObjectId[],
  from: string,
  to: string,
): Promise<Map<string, Approved>> {
  const rows = await scoped(ctx)
    .find(AttendanceRequest, {
      employeeId: { $in: employeeIds },
      status: "approved",
      kind: { $in: ["wfh", "on_duty"] },
      date: { $gte: from, $lte: to },
    })
    .lean();
  const out = new Map<string, Approved>();
  for (const r of rows) {
    const key = String(r.employeeId);
    const a = out.get(key) ?? { wfh: new Set<string>(), onDuty: new Set<string>() };
    (r.kind === "wfh" ? a.wfh : a.onDuty).add(r.date);
    out.set(key, a);
  }
  return out;
}

const NO_APPROVED: Approved = { wfh: new Set(), onDuty: new Set() };

function workOf(e: EmpLite): { workMode: WorkMode; wfhDays: number[] } {
  return { workMode: (e.workMode ?? "office") as WorkMode, wfhDays: e.wfhDays ?? [] };
}

type DayDoc = {
  employeeId: Types.ObjectId;
  date: string;
  mode?: string | null;
  punches: {
    at: Date;
    kind: string;
    location?: { distanceM?: number | null; result?: string | null } | null;
  }[];
  override?: { status: string; reason: string } | null;
  review?: { state?: string | null } | null;
};

function toPunches(doc: DayDoc | undefined): Punch[] {
  return (doc?.punches ?? []).map((p) => ({ at: p.at, kind: p.kind as Punch["kind"] }));
}

export type ResolvedDay = DayResult & {
  date: string;
  kind: DayKind;
  mode: DayMode;
  firstIn: Date | null;
  lastOut: Date | null;
  review: "none" | "pending" | "approved" | "rejected";
  overridden: boolean;
};

function resolve(
  e: EmpLite,
  date: string,
  shift: ShiftFull,
  holidays: Set<string>,
  doc: DayDoc | undefined,
  approved: Approved,
  now: Date,
): ResolvedDay {
  const kind = dayKind(date, { weeklyOffs: shift.weeklyOffs, holidays });
  const punches = toPunches(doc);
  const review = (doc?.review?.state ?? "none") as ResolvedDay["review"];
  const r = resolveDay({
    date,
    kind,
    shift,
    punches,
    override: doc?.override
      ? { status: doc.override.status as "present", reason: doc.override.reason }
      : null,
    reviewRejected: review === "rejected",
    employment: { joined: e.dateOfJoining, left: e.dateOfLeaving ?? null },
    now,
  });
  const sorted = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  return {
    ...r,
    note: r.note ?? (review === "pending" ? "Checked in outside the office: needs review" : null),
    date,
    kind,
    mode: (doc?.mode as DayMode | undefined) ?? expectedMode(workOf(e), date, approved),
    firstIn: sorted.find((p) => p.kind === "in")?.at ?? null,
    lastOut: [...sorted].reverse().find((p) => p.kind === "out")?.at ?? null,
    review,
    overridden: Boolean(doc?.override),
  };
}

/* ─────────────────────────── Check in / out ─────────────────────────── */

export type TodayView = {
  employeeId: string;
  date: string;
  shift: { name: string; startTime: string; endTime: string };
  mode: DayMode;
  kind: DayKind;
  checkedIn: boolean;
  /** Location is asked for on office and field days only. */
  wantsLocation: boolean;
  /** Office days where the branch location is set: distance is checked. */
  geofenced: boolean;
  day: ResolvedDay;
  punches: { at: Date; kind: "in" | "out"; note: string | null }[];
};

async function myEmployee(ctx: TenantContext): Promise<EmpLite> {
  const id = await ownEmployeeId(ctx);
  if (!id) throw new DomainError("Your login isn't linked to an employee record yet. Ask HR.");
  const e = (await scoped(ctx).findById(Employee, id).select(EMP_FIELDS).lean()) as EmpLite | null;
  if (!e) throw new DomainError("Employee not found.");
  return e;
}

export async function myToday(ctx: TenantContext, now: Date): Promise<TodayView | null> {
  await connectDb();
  const id = await ownEmployeeId(ctx);
  if (!id) return null;
  const e = await myEmployee(ctx);
  const shifts = await loadShifts(ctx);
  const shift = (e.shiftId && shifts.byId.get(String(e.shiftId))) || shifts.fallback;
  const date = attendanceDateFor(now, shift);
  const db = scoped(ctx);
  const [doc, holidaysFor, approved, branch] = [
    (await db.findOne(AttendanceDay, { employeeId: e._id, date }).lean()) as DayDoc | null,
    await loadHolidays(ctx, date, date),
    await loadApproved(ctx, [e._id], date, date),
    e.branchId ? await db.findById(Branch, e.branchId).select("geo").lean() : null,
  ];
  const day = resolve(
    e,
    date,
    shift,
    holidaysFor(e.branchId),
    doc ?? undefined,
    approved.get(String(e._id)) ?? NO_APPROVED,
    now,
  );
  const punches = (doc?.punches ?? []).map((p) => ({
    at: p.at,
    kind: p.kind as "in" | "out",
    note:
      p.location?.result === "outside" && p.location.distanceM != null
        ? `${formatDistance(p.location.distanceM)} from the office`
        : null,
  }));
  return {
    employeeId: String(e._id),
    date,
    shift: { name: shift.name, startTime: shift.startTime, endTime: shift.endTime },
    mode: day.mode,
    kind: day.kind,
    checkedIn: isCheckedIn(toPunches(doc ?? undefined)),
    wantsLocation: day.mode === "office" || day.mode === "field",
    geofenced: day.mode === "office" && Boolean(branch?.geo),
    day,
    punches,
  };
}

export type PunchResult = {
  kind: "in" | "out";
  at: Date;
  /** Shown to the employee, e.g. "Checked in · 1.2 km from the office: sent to your manager". */
  message: string;
  flagged: boolean;
};

/**
 * The employee checks in or out. Where they are is decided here, never on the phone:
 * office days are matched to the branch location; WFH days store no location at all.
 */
export async function punch(
  ctx: TenantContext,
  kind: "in" | "out",
  reading: LocationReading | null,
  ip: string | null,
  now: Date,
): Promise<PunchResult> {
  await connectDb();
  if (!can(ctx.role, "self:write")) throw new ForbiddenError();
  const e = await myEmployee(ctx);
  if (e.status === "exited")
    throw new DomainError("You've left the company, so you can't check in.");
  const shifts = await loadShifts(ctx);
  const shift = (e.shiftId && shifts.byId.get(String(e.shiftId))) || shifts.fallback;
  const date = attendanceDateFor(now, shift);
  if (date < e.dateOfJoining) throw new DomainError("You can check in from your joining date.");

  const db = scoped(ctx);
  const approved = (await loadApproved(ctx, [e._id], date, date)).get(String(e._id)) ?? NO_APPROVED;
  const existing = (await db.findOne(AttendanceDay, { employeeId: e._id, date }).lean()) as
    (DayDoc & { _id: Types.ObjectId }) | null;
  const punches = toPunches(existing ?? undefined);
  if (kind === "in" && isCheckedIn(punches)) throw new DomainError("You're already checked in.");
  if (kind === "out" && !isCheckedIn(punches)) throw new DomainError("You haven't checked in yet.");

  const mode: DayMode =
    (existing?.mode as DayMode | undefined) ?? expectedMode(workOf(e), date, approved);
  let location: Record<string, unknown> | null = null;
  let flagged = false;
  let message = kind === "in" ? "Checked in" : "Checked out";

  if (mode === "office") {
    const branch = e.branchId
      ? await db.findById(Branch, e.branchId).select("geo name").lean()
      : null;
    const geo = branch?.geo;
    if (!geo) {
      location = reading ? { ...reading, distanceM: null, result: "not_checked" } : null;
    } else {
      const check = checkLocation(geo, reading);
      const distanceM = "distanceM" in check ? check.distanceM : null;
      location = reading
        ? { ...reading, distanceM, result: check.result }
        : { result: "no_location", distanceM: null };
      if (check.result !== "inside") {
        const why =
          check.result === "outside"
            ? `You're ${formatDistance(check.distanceM)} from ${branch.name}.`
            : check.result === "too_rough"
              ? `Your location is too rough (±${formatDistance(check.accuracyM)}). Switch on GPS and try again.`
              : "We couldn't get your location. Allow location access and try again.";
        if (kind === "in" && geo.mode === "strict") {
          throw new DomainError(`${why} Check-in is only allowed at the office.`);
        }
        // Flag: recorded, and the manager reviews the check-in (check-outs are only noted).
        if (kind === "in") {
          flagged = true;
          message = `Checked in · ${why} Your manager will review it.`;
        }
      }
    }
  } else if (mode === "field") {
    location = reading ? { ...reading, distanceM: null, result: "not_checked" } : null;
  }
  // wfh / remote: no location stored, whatever the phone sent.

  const entry = { at: now, kind, source: "web", location, ip, by: ctx.userId };
  await db.findOneAndUpdate(
    AttendanceDay,
    { employeeId: e._id, date },
    {
      $setOnInsert: { mode },
      $push: { punches: entry },
      ...(flagged
        ? { $set: { review: { state: "pending", reason: null, by: null, at: null } } }
        : {}),
    },
    { upsert: true },
  );
  return { kind, at: now, message, flagged };
}

/* ─────────────────────────── Employee month ─────────────────────────── */

export type MonthView = {
  month: string;
  days: ResolvedDay[];
  totals: {
    present: number;
    halfDay: number;
    absent: number;
    leave: number;
    late: number;
    lop: number;
  };
};

function totalsOf(days: ResolvedDay[]): MonthView["totals"] {
  return {
    present: days.filter((d) => d.status === "present").length,
    halfDay: days.filter((d) => d.status === "half_day").length,
    absent: days.filter((d) => d.status === "absent" || d.status === "missing_punch").length,
    leave: days.filter((d) => d.status === "leave").length,
    late: days.filter((d) => d.lateMinutes > 0).length,
    lop: days.reduce((s, d) => s + d.lop, 0),
  };
}

async function monthFor(
  ctx: TenantContext,
  employees: EmpLite[],
  month: string,
  now: Date,
): Promise<Map<string, ResolvedDay[]>> {
  const dates = datesOfMonth(month);
  const from = dates[0]!;
  const to = dates.at(-1)!;
  const ids = employees.map((e) => e._id);
  const [shifts, holidaysFor, approved, docs] = [
    await loadShifts(ctx),
    await loadHolidays(ctx, from, to),
    await loadApproved(ctx, ids, from, to),
    (await scoped(ctx)
      .find(AttendanceDay, { employeeId: { $in: ids }, date: { $gte: from, $lte: to } })
      .lean()) as DayDoc[],
  ];
  const docBy = new Map(docs.map((d) => [`${d.employeeId}:${d.date}`, d]));
  const out = new Map<string, ResolvedDay[]>();
  for (const e of employees) {
    const shift = (e.shiftId && shifts.byId.get(String(e.shiftId))) || shifts.fallback;
    const holidays = holidaysFor(e.branchId);
    const a = approved.get(String(e._id)) ?? NO_APPROVED;
    out.set(
      String(e._id),
      dates.map((date) => resolve(e, date, shift, holidays, docBy.get(`${e._id}:${date}`), a, now)),
    );
  }
  return out;
}

export async function myMonth(
  ctx: TenantContext,
  month: string,
  now: Date,
): Promise<MonthView | null> {
  await connectDb();
  if (!(await ownEmployeeId(ctx))) return null;
  const e = await myEmployee(ctx);
  const days = (await monthFor(ctx, [e], month, now)).get(String(e._id))!;
  return { month, days, totals: totalsOf(days) };
}

/**
 * Resolved days for some employees over any date range (a week can span two months).
 * Keyed by employee id; days in date order.
 */
export async function resolvedRange(
  ctx: TenantContext,
  employeeIds: Types.ObjectId[],
  from: string,
  to: string,
  now: Date,
): Promise<Map<string, ResolvedDay[]>> {
  await connectDb();
  const employees = (await scoped(ctx)
    .find(Employee, { _id: { $in: employeeIds } })
    .select(EMP_FIELDS)
    .lean()) as EmpLite[];
  const out = new Map<string, ResolvedDay[]>(employees.map((e) => [String(e._id), []]));
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = addMonths(month, 1)) {
    const days = await monthFor(ctx, employees, month, now);
    for (const [id, list] of days) {
      out.get(id)!.push(...list.filter((d) => d.date >= from && d.date <= to));
    }
  }
  return out;
}

/* ─────────────────────────── Team views ─────────────────────────── */

/** Current staff the viewer may see (HR: everyone; a manager: their reports). */
async function teamEmployees(ctx: TenantContext, from: string, to: string): Promise<EmpLite[]> {
  const scope = await employeeScope(ctx);
  if (scope.kind === "none") return [];
  const filter: Record<string, unknown> = {
    dateOfJoining: { $lte: to },
    $or: [{ dateOfLeaving: null }, { dateOfLeaving: { $gte: from } }],
  };
  if (scope.kind === "team") filter._id = { $in: scope.ids };
  return (await scoped(ctx)
    .find(Employee, filter)
    .select(EMP_FIELDS)
    .sort({ firstName: 1, lastName: 1 })
    .lean()) as EmpLite[];
}

export type TeamDayRow = {
  employeeId: string;
  name: string;
  employeeCode: string;
  day: ResolvedDay;
};

export async function teamDay(ctx: TenantContext, date: string, now: Date): Promise<TeamDayRow[]> {
  await connectDb();
  const employees = await teamEmployees(ctx, date, date);
  if (employees.length === 0) return [];
  const month = date.slice(0, 7);
  // One month load keeps this simple; a day is ~1/30 of it.
  const days = await monthFor(ctx, employees, month, now);
  const index = Number(date.slice(8, 10)) - 1;
  return employees.map((e) => ({
    employeeId: String(e._id),
    name: fullName(e),
    employeeCode: e.employeeCode,
    day: days.get(String(e._id))![index]!,
  }));
}

export type TeamMonthRow = {
  employeeId: string;
  name: string;
  employeeCode: string;
  days: ResolvedDay[];
  totals: MonthView["totals"];
};

export async function teamMonth(
  ctx: TenantContext,
  month: string,
  now: Date,
): Promise<TeamMonthRow[]> {
  await connectDb();
  const dates = datesOfMonth(month);
  const employees = await teamEmployees(ctx, dates[0]!, dates.at(-1)!);
  if (employees.length === 0) return [];
  const days = await monthFor(ctx, employees, month, now);
  return employees.map((e) => {
    const d = days.get(String(e._id))!;
    return {
      employeeId: String(e._id),
      name: fullName(e),
      employeeCode: e.employeeCode,
      days: d,
      totals: totalsOf(d),
    };
  });
}

/* ─────────────────────────── Manager actions ─────────────────────────── */

/**
 * Nobody decides their own attendance, except an owner when the company has no other
 * owner or HR admin to do it (small companies). Those decisions are audited like any other.
 */
export async function ownerMaySelfApprove(ctx: TenantContext): Promise<boolean> {
  if (ctx.role !== "owner") return false;
  const others = await scoped(ctx).countDocuments(Membership, {
    status: "active",
    role: { $in: ["owner", "hr_admin"] },
    userId: { $ne: ctx.userId },
  });
  return others === 0;
}

/** The viewer's own employee id when their own records must be left to someone else. */
export async function selfExcluded(ctx: TenantContext): Promise<Types.ObjectId | null> {
  const own = await ownEmployeeId(ctx);
  if (!own) return null;
  return (await ownerMaySelfApprove(ctx)) ? null : own;
}

/** May this viewer decide for this employee? HR: anyone; a manager: their reports. Never themselves. */
export async function assertCanManage(
  ctx: TenantContext,
  employeeId: Types.ObjectId,
): Promise<void> {
  if (!can(ctx.role, "attendance:approve")) throw new ForbiddenError();
  const own = await selfExcluded(ctx);
  if (own?.equals(employeeId)) {
    throw new ForbiddenError("You can't approve or change your own attendance.");
  }
  const scope = await employeeScope(ctx);
  if (scope.kind === "all") return;
  if (scope.kind === "team" && scope.ids.some((x) => x.equals(employeeId))) return;
  throw new ForbiddenError("This person isn't in your team.");
}

/**
 * Mark (or clear, with status null) a day for someone. Wins over punches; the reason is
 * required and audited.
 */
export async function markDay(
  ctx: TenantContext,
  employeeId: string,
  date: string,
  status: "present" | "half_day" | "absent" | null,
  reason: string,
  now: Date,
): Promise<void> {
  await connectDb();
  const _id = oid(employeeId, "Employee not found.");
  await assertCanManage(ctx, _id);
  if (date > istDateOf(now))
    throw new DomainError("You can't mark a day that hasn't happened yet.");
  const db = scoped(ctx);
  const e = await db.findById(Employee, _id).select("dateOfJoining dateOfLeaving").lean();
  if (!e) throw new DomainError("Employee not found.");
  if (date < e.dateOfJoining || (e.dateOfLeaving && date > e.dateOfLeaving)) {
    throw new DomainError("They weren't employed on that day.");
  }
  // ASSUMPTION: days in a month whose payroll is locked can still be changed here; Phase 3
  // will refuse that and turn corrections into arrears (CLAUDE.md §6 rule 7).
  await withTransaction(async (session) => {
    const before = await db.findOne(AttendanceDay, { employeeId: _id, date }, { session }).lean();
    const override = status ? { status, reason, by: ctx.userId, at: now } : null;
    await db.findOneAndUpdate(
      AttendanceDay,
      { employeeId: _id, date },
      { $set: { override }, $setOnInsert: { mode: "office", punches: [] } },
      { upsert: true, session },
    );
    await writeAudit(
      ctx,
      {
        action: "attendance.marked",
        entityType: "employee",
        entityId: employeeId,
        before: before?.override ? { status: before.override.status } : null,
        after: status ? { status } : null,
        meta: { date, reason },
      },
      { session },
    );
  });
}

export type ReviewRow = {
  employeeId: string;
  name: string;
  employeeCode: string;
  date: string;
  at: Date;
  distance: string | null;
  result: string;
};

/** Outside-office check-ins waiting for a decision, for people this viewer manages. */
export async function pendingReviews(ctx: TenantContext): Promise<ReviewRow[]> {
  await connectDb();
  if (!can(ctx.role, "attendance:approve")) return [];
  const scope = await employeeScope(ctx);
  const own = await selfExcluded(ctx);
  const filter: Record<string, unknown> = { "review.state": "pending" };
  if (scope.kind === "team") filter.employeeId = { $in: scope.ids };
  if (scope.kind === "none") return [];
  const docs = await scoped(ctx).find(AttendanceDay, filter).sort({ date: -1 }).limit(200).lean();
  const mine = docs.filter((d) => !own?.equals(d.employeeId));
  const emps = await scoped(ctx)
    .find(Employee, { _id: { $in: mine.map((d) => d.employeeId) } })
    .select("firstName lastName employeeCode")
    .lean();
  const by = new Map(emps.map((x) => [String(x._id), x]));
  return mine.flatMap((d) => {
    const e = by.get(String(d.employeeId));
    const first = d.punches.find((p) => p.kind === "in" && p.location?.result !== "inside");
    if (!e || !first) return [];
    return [
      {
        employeeId: String(d.employeeId),
        name: fullName(e),
        employeeCode: e.employeeCode,
        date: d.date,
        at: first.at,
        distance:
          first.location?.distanceM != null ? formatDistance(first.location.distanceM) : null,
        result: first.location?.result ?? "no_location",
      },
    ];
  });
}

export async function decideReview(
  ctx: TenantContext,
  employeeId: string,
  date: string,
  approve: boolean,
  note: string | null,
  now: Date,
): Promise<void> {
  await connectDb();
  const _id = oid(employeeId, "Employee not found.");
  await assertCanManage(ctx, _id);
  const db = scoped(ctx);
  await withTransaction(async (session) => {
    const res = await db.updateOne(
      AttendanceDay,
      { employeeId: _id, date, "review.state": "pending" },
      {
        $set: {
          review: {
            state: approve ? "approved" : "rejected",
            reason: note,
            by: ctx.userId,
            at: now,
          },
        },
      },
      { session },
    );
    if (res.modifiedCount === 0) throw new DomainError("Already decided.");
    await writeAudit(
      ctx,
      {
        action: "attendance.review_decided",
        entityType: "employee",
        entityId: employeeId,
        after: { approved: approve },
        meta: { date, note },
      },
      { session },
    );
  });
}
