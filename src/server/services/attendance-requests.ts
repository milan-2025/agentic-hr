import "server-only";
import { Types, type ClientSession } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { addDays, istDateOf, istInstant, toMinutes } from "@/lib/attendance/dates";
import {
  MODE_REQUEST_DAYS_AHEAD,
  MODE_REQUEST_DAYS_BACK,
  REGULARIZE_MAX_DAYS_BACK,
  type AttendanceRequestInput,
  type AttendanceRequestKind,
} from "@/lib/attendance/requests";
import { connectDb } from "@/lib/db/connect";
import { AttendanceDay, AttendanceRequest, Employee, TimesheetWeek } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";
import { assertCanManage, selfExcluded } from "./attendance";
import { employeeScope, fullName, ownEmployeeId } from "./employee-queries";

export type RequestRow = {
  id: string;
  employeeId: string;
  name: string;
  employeeCode: string;
  kind: AttendanceRequestKind;
  date: string;
  inTime: string | null;
  outTime: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decisionNote: string | null;
  createdAt: Date;
};

type RequestDoc = {
  _id: Types.ObjectId;
  employeeId: Types.ObjectId;
  kind: string;
  date: string;
  inTime?: string | null;
  outTime?: string | null;
  reason: string;
  status: string;
  decisionNote?: string | null;
  createdAt?: Date;
};

function toRow(
  r: RequestDoc,
  e: { firstName: string; lastName?: string | null; employeeCode: string },
): RequestRow {
  return {
    id: String(r._id),
    employeeId: String(r.employeeId),
    name: fullName(e),
    employeeCode: e.employeeCode,
    kind: r.kind as AttendanceRequestKind,
    date: r.date,
    inTime: r.inTime ?? null,
    outTime: r.outTime ?? null,
    reason: r.reason,
    status: r.status as RequestRow["status"],
    decisionNote: r.decisionNote ?? null,
    createdAt: r.createdAt as Date,
  };
}

/** The employee asks for a correction, a WFH day or a field day. */
export async function createRequest(
  ctx: TenantContext,
  input: AttendanceRequestInput,
  now: Date,
): Promise<{ id: string }> {
  await connectDb();
  if (!can(ctx.role, "self:write")) throw new ForbiddenError();
  const own = await ownEmployeeId(ctx);
  if (!own) throw new DomainError("Your login isn't linked to an employee record yet. Ask HR.");
  const db = scoped(ctx);
  const e = await db.findById(Employee, own).select("dateOfJoining dateOfLeaving status").lean();
  if (!e || e.status === "exited") throw new DomainError("You can't make requests any more.");
  if (input.date < e.dateOfJoining) {
    throw new DomainError("That's before your joining date.", "date");
  }

  const today = istDateOf(now);
  if (input.kind === "regularize") {
    if (input.date > today)
      throw new DomainError("You can only fix a day that has passed.", "date");
    if (input.date < addDays(today, -REGULARIZE_MAX_DAYS_BACK)) {
      throw new DomainError(
        `Corrections are allowed for the last ${REGULARIZE_MAX_DAYS_BACK} days. Ask HR for older days.`,
        "date",
      );
    }
  } else if (
    input.date < addDays(today, -MODE_REQUEST_DAYS_BACK) ||
    input.date > addDays(today, MODE_REQUEST_DAYS_AHEAD)
  ) {
    throw new DomainError(
      `Pick a date from ${MODE_REQUEST_DAYS_BACK} days ago up to ${MODE_REQUEST_DAYS_AHEAD} days ahead.`,
      "date",
    );
  }
  const clash = await db
    .findOne(AttendanceRequest, {
      employeeId: own,
      date: input.date,
      kind: input.kind,
      status: { $in: ["pending", "approved"] },
    })
    .lean();
  if (clash) {
    throw new DomainError(
      clash.status === "pending"
        ? "You've already asked for this day. Wait for your manager, or cancel it first."
        : "This is already approved for that day.",
      "date",
    );
  }
  const created = await db.create(AttendanceRequest, {
    employeeId: own,
    kind: input.kind,
    date: input.date,
    inTime: input.kind === "regularize" ? input.inTime : null,
    outTime: input.kind === "regularize" ? input.outTime : null,
    reason: input.reason,
    status: "pending",
  });
  return { id: String(created._id) };
}

export async function cancelMyRequest(ctx: TenantContext, id: string): Promise<void> {
  await connectDb();
  const own = await ownEmployeeId(ctx);
  if (!own || !Types.ObjectId.isValid(id)) throw new DomainError("Request not found.");
  const res = await scoped(ctx).updateOne(
    AttendanceRequest,
    { _id: new Types.ObjectId(id), employeeId: own, status: "pending" },
    { $set: { status: "cancelled" } },
  );
  if (res.modifiedCount === 0) throw new DomainError("Only a pending request can be cancelled.");
}

export async function listMyRequests(ctx: TenantContext): Promise<RequestRow[]> {
  await connectDb();
  const own = await ownEmployeeId(ctx);
  if (!own) return [];
  const db = scoped(ctx);
  const [e, rows] = [
    await db.findById(Employee, own).select("firstName lastName employeeCode").lean(),
    (await db
      .find(AttendanceRequest, { employeeId: own })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean()) as RequestDoc[],
  ];
  return e ? rows.map((r) => toRow(r, e)) : [];
}

/** Pending requests from people this viewer may decide for (never their own). */
export async function listPendingRequests(ctx: TenantContext): Promise<RequestRow[]> {
  await connectDb();
  if (!can(ctx.role, "attendance:approve")) return [];
  const scope = await employeeScope(ctx);
  if (scope.kind === "none") return [];
  const own = await selfExcluded(ctx);
  const filter: Record<string, unknown> = { status: "pending" };
  if (scope.kind === "team") filter.employeeId = { $in: scope.ids };
  const db = scoped(ctx);
  // Check-out fixes sent with a timesheet are decided together with the week.
  const inTimesheets = new Set(
    (
      await db
        .find(TimesheetWeek, { status: "submitted", "requestIds.0": { $exists: true } })
        .select("requestIds")
        .lean()
    ).flatMap((t) => t.requestIds.map(String)),
  );
  const rows = (
    (await db.find(AttendanceRequest, filter).sort({ date: 1 }).limit(200).lean()) as RequestDoc[]
  ).filter((r) => !own?.equals(r.employeeId) && !inTimesheets.has(String(r._id)));
  const emps = await db
    .find(Employee, { _id: { $in: rows.map((r) => r.employeeId) } })
    .select("firstName lastName employeeCode")
    .lean();
  const by = new Map(emps.map((x) => [String(x._id), x]));
  return rows.flatMap((r) => {
    const e = by.get(String(r.employeeId));
    return e ? [toRow(r, e)] : [];
  });
}

/**
 * Manager / HR approves or rejects. Approving a correction replaces that day's punches with
 * the requested times (the old ones stay in the audit log); approving WFH / field changes
 * where the day counts as worked.
 */
export async function decideRequest(
  ctx: TenantContext,
  id: string,
  approve: boolean,
  note: string | null,
  now: Date,
): Promise<void> {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) throw new DomainError("Request not found.");
  const db = scoped(ctx);
  const r = (await db
    .findById(AttendanceRequest, new Types.ObjectId(id))
    .lean()) as RequestDoc | null;
  if (!r || r.status !== "pending") throw new DomainError("This request was already decided.");
  await assertCanManage(ctx, r.employeeId);

  await withTransaction(async (session) => {
    await applyRequestDecision(ctx, r, approve, note, now, session);
  });
}

/**
 * Claims a pending request and applies it, inside the caller's transaction (a request on
 * its own, or the "left at" fixes of a timesheet decided together with the week).
 */
export async function applyRequestDecision(
  ctx: TenantContext,
  r: RequestDoc,
  approve: boolean,
  note: string | null,
  now: Date,
  session: ClientSession,
): Promise<void> {
  const db = scoped(ctx);
  const claimed = await db.updateOne(
    AttendanceRequest,
    { _id: r._id, status: "pending" },
    {
      $set: {
        status: approve ? "approved" : "rejected",
        decidedBy: ctx.userId,
        decidedAt: now,
        decisionNote: note,
      },
    },
    { session },
  );
  if (claimed.modifiedCount === 0) throw new DomainError("This request was already decided.");

  let before: unknown = null;
  if (approve) {
    const day = await db
      .findOne(AttendanceDay, { employeeId: r.employeeId, date: r.date }, { session })
      .lean();
    before = day
      ? { punches: day.punches.map((p) => ({ at: p.at, kind: p.kind })), mode: day.mode }
      : null;
    if (r.kind === "regularize" && r.inTime && r.outTime) {
      const inAt = istInstant(r.date, r.inTime);
      // An out time earlier than the in time is the next morning (night shifts).
      const outDate = toMinutes(r.outTime) <= toMinutes(r.inTime) ? addDays(r.date, 1) : r.date;
      const outAt = istInstant(outDate, r.outTime);
      const manual = (at: Date, kind: "in" | "out") => ({
        at,
        kind,
        source: "manual",
        location: null,
        ip: null,
        by: ctx.userId,
      });
      await db.findOneAndUpdate(
        AttendanceDay,
        { employeeId: r.employeeId, date: r.date },
        {
          $set: {
            punches: [manual(inAt, "in"), manual(outAt, "out")],
            // The corrected times replace an outside-office check-in too.
            ...(day?.review?.state === "pending"
              ? {
                  review: {
                    state: "approved",
                    reason: "Corrected times approved",
                    by: ctx.userId,
                    at: now,
                  },
                }
              : {}),
          },
          $setOnInsert: { mode: "office" },
        },
        { upsert: true, session },
      );
    } else if (r.kind === "wfh" || r.kind === "on_duty") {
      const mode = r.kind === "wfh" ? "wfh" : "field";
      await db.updateOne(
        AttendanceDay,
        { employeeId: r.employeeId, date: r.date },
        {
          $set: {
            mode,
            ...(day?.review?.state === "pending"
              ? {
                  review: {
                    state: "approved",
                    reason: `${mode === "wfh" ? "WFH" : "Field day"} approved`,
                    by: ctx.userId,
                    at: now,
                  },
                }
              : {}),
          },
        },
        { session },
      );
    }
  }
  await writeAudit(
    ctx,
    {
      action: "attendance.request_decided",
      entityType: "employee",
      entityId: String(r.employeeId),
      before,
      after: {
        approved: approve,
        kind: r.kind,
        date: r.date,
        inTime: r.inTime,
        outTime: r.outTime,
      },
      meta: { requestId: String(r._id), note },
    },
    { session },
  );
}
