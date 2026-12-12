import "server-only";
import { Types } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { addDays } from "@/lib/attendance/dates";
import {
  dayKey,
  groupRecords,
  MAX_ATTENDANCE_IMPORT_DAYS,
  normalizePersonId,
  planDays,
  type AttendanceImportPayload,
  type ExistingDay,
  type ImportPerson,
  type ImportPlan,
  type RecordIssue,
} from "@/lib/attendance/import";
import { connectDb } from "@/lib/db/connect";
import { AttendanceDay, AttendanceImport, Company, Employee, User } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";
import { loadShifts } from "./attendance";
import { fullName } from "./employee-queries";

// ASSUMPTION: like manual marking, importing into a month whose payroll is locked is allowed
// for now; Phase 3 will refuse it and turn corrections into arrears (CLAUDE.md §6 rule 7).

function assertCanImport(ctx: TenantContext) {
  if (!can(ctx.role, "employees:write")) throw new ForbiddenError();
}

async function loadPeople(ctx: TenantContext): Promise<ImportPerson[]> {
  const shifts = await loadShifts(ctx);
  const rows = await scoped(ctx)
    .find(Employee, {})
    .select("firstName lastName employeeCode biometricId dateOfJoining dateOfLeaving shiftId")
    .lean();
  return rows.map((e) => {
    const shift = (e.shiftId && shifts.byId.get(String(e.shiftId))) || shifts.fallback;
    return {
      id: String(e._id),
      name: fullName(e),
      code: e.employeeCode,
      biometricId: e.biometricId ?? null,
      dateOfJoining: e.dateOfJoining,
      dateOfLeaving: e.dateOfLeaving ?? null,
      shift: { startTime: shift.startTime, endTime: shift.endTime },
    };
  });
}

type Built = {
  plan: ImportPlan;
  from: string;
  to: string;
  people: number;
  unknown: { person: string; rows: number }[];
  issues: RecordIssue[];
};

async function build(
  ctx: TenantContext,
  payload: AttendanceImportPayload,
  now: Date,
): Promise<Built> {
  const grouped = groupRecords(payload.format, payload.records, await loadPeople(ctx), now);
  if (!grouped.from || !grouped.to) {
    return {
      plan: planDays(new Map(), new Map()),
      from: "",
      to: "",
      people: 0,
      unknown: grouped.unknown,
      issues: grouped.issues,
    };
  }
  if (grouped.to > addDays(grouped.from, MAX_ATTENDANCE_IMPORT_DAYS - 1)) {
    throw new DomainError(
      `One file can cover at most ${MAX_ATTENDANCE_IMPORT_DAYS} days. Split it by month.`,
    );
  }
  const ids = [...new Set([...grouped.days.values()].map((d) => new Types.ObjectId(d.employeeId)))];
  const docs = await scoped(ctx)
    .find(AttendanceDay, {
      employeeId: { $in: ids },
      date: { $gte: grouped.from, $lte: grouped.to },
    })
    .select("employeeId date override punches.source")
    .lean();
  const existing = new Map<string, ExistingDay>(
    docs.map((d) => [
      dayKey(String(d.employeeId), d.date),
      {
        override: Boolean(d.override),
        manual: d.punches.some((p) => p.source === "manual"),
        imported: d.punches.some((p) => p.source === "import"),
        web: d.punches.some((p) => p.source === "web"),
      },
    ]),
  );
  return {
    plan: planDays(grouped.days, existing),
    from: grouped.from,
    to: grouped.to,
    people: grouped.people,
    unknown: grouped.unknown,
    issues: grouped.issues,
  };
}

export type AttendanceImportPreview = {
  fileName: string;
  rows: number;
  from: string | null;
  to: string | null;
  people: number;
  stats: ImportPlan["stats"];
  unknown: { person: string; rows: number }[];
  issues: RecordIssue[];
  issueCount: number;
};

/** What the file would do. Nothing is saved. */
export async function previewAttendanceImport(
  ctx: TenantContext,
  payload: AttendanceImportPayload,
  now: Date,
): Promise<AttendanceImportPreview> {
  await connectDb();
  assertCanImport(ctx);
  const b = await build(ctx, payload, now);
  return {
    fileName: payload.fileName,
    rows: payload.records.length,
    from: b.from || null,
    to: b.to || null,
    people: b.people,
    stats: b.plan.stats,
    unknown: b.unknown.slice(0, 50),
    issues: b.issues.slice(0, 100),
    issueCount: b.issues.length,
  };
}

/** Saves the file's punches (one undoable import) and remembers its columns. */
export async function runAttendanceImport(
  ctx: TenantContext,
  payload: AttendanceImportPayload,
  now: Date,
): Promise<{ importId: string; stats: ImportPlan["stats"] }> {
  await connectDb();
  assertCanImport(ctx);
  const b = await build(ctx, payload, now);
  if (b.plan.write.length === 0) throw new DomainError("Nothing in this file can be imported.");
  const db = scoped(ctx);
  let importId: Types.ObjectId | null = null;
  const skipped = b.plan.stats.skippedMarked + b.plan.stats.skippedCorrected;

  await withTransaction(async (session) => {
    const record = await db.create(
      AttendanceImport,
      {
        fileName: payload.fileName,
        format: payload.format,
        from: b.from,
        to: b.to,
        rows: payload.records.length,
        people: b.people,
        days: b.plan.stats.days,
        punches: b.plan.stats.punches,
        skipped,
        unknownIds: b.unknown.slice(0, 50).map((u) => u.person),
      },
      { session },
    );
    const id = record._id;
    importId = id;
    const ops = b.plan.write.flatMap((d) => {
      const filter = { employeeId: new Types.ObjectId(d.employeeId), date: d.date };
      const punches = d.punches.map((p) => ({
        at: p.at,
        kind: p.kind,
        source: "import",
        location: null,
        ip: null,
        by: ctx.userId,
        importId: id,
      }));
      return [
        // An earlier import of this day is replaced; phone check-ins stay.
        { filter, update: { $pull: { punches: { source: "import" } } } },
        {
          filter,
          update: { $push: { punches: { $each: punches } }, $setOnInsert: { mode: "office" } },
          upsert: true,
        },
      ];
    });
    await db.bulkUpdate(AttendanceDay, ops, { session });
    await Company.updateOne(
      { _id: ctx.companyId },
      { $set: { attendanceImportColumns: payload.columns } },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "attendance.imported",
        entityType: "company",
        entityId: String(ctx.companyId),
        after: { ...b.plan.stats, from: b.from, to: b.to },
        meta: {
          importId: String(importId),
          fileName: payload.fileName,
          rows: payload.records.length,
        },
      },
      { session },
    );
  });
  return { importId: String(importId), stats: b.plan.stats };
}

export type ImportHistoryRow = {
  id: string;
  fileName: string;
  from: string;
  to: string;
  people: number;
  days: number;
  punches: number;
  skipped: number;
  by: string | null;
  at: Date;
  undoneAt: Date | null;
};

export async function listAttendanceImports(ctx: TenantContext): Promise<ImportHistoryRow[]> {
  await connectDb();
  assertCanImport(ctx);
  const rows = await scoped(ctx).find(AttendanceImport).sort({ createdAt: -1 }).limit(20).lean();
  const users = await User.find({ _id: { $in: rows.map((r) => r.createdBy).filter(Boolean) } })
    .select("name")
    .lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return rows.map((r) => ({
    id: String(r._id),
    fileName: r.fileName,
    from: r.from,
    to: r.to,
    people: r.people,
    days: r.days,
    punches: r.punches,
    skipped: r.skipped,
    by: r.createdBy ? (names.get(String(r.createdBy)) ?? null) : null,
    at: r.createdAt as Date,
    undoneAt: r.undoneAt ?? null,
  }));
}

/** Removes exactly the punches this import added. Days it replaced are not restored. */
export async function undoAttendanceImport(
  ctx: TenantContext,
  id: string,
  now: Date,
): Promise<{ days: number }> {
  await connectDb();
  assertCanImport(ctx);
  if (!Types.ObjectId.isValid(id)) throw new DomainError("Import not found.");
  const importId = new Types.ObjectId(id);
  const db = scoped(ctx);
  let days = 0;
  await withTransaction(async (session) => {
    const claimed = await db.updateOne(
      AttendanceImport,
      { _id: importId, undoneAt: null },
      { $set: { undoneAt: now, undoneBy: ctx.userId } },
      { session },
    );
    if (claimed.modifiedCount === 0) throw new DomainError("This import was already undone.");
    const res = await db.updateMany(
      AttendanceDay,
      { "punches.importId": importId },
      { $pull: { punches: { importId } } },
      { session },
    );
    days = res.modifiedCount;
    await writeAudit(
      ctx,
      {
        action: "attendance.import_undone",
        entityType: "company",
        entityId: String(ctx.companyId),
        meta: { importId: id, days },
      },
      { session },
    );
  });
  return { days };
}

/** Last time's header names, so the next file maps its columns by itself. */
export async function savedImportColumns(ctx: TenantContext): Promise<Record<string, string>> {
  await connectDb();
  const c = await Company.findById(ctx.companyId).select("attendanceImportColumns").lean();
  const cols = c?.attendanceImportColumns as
    Map<string, string> | Record<string, string> | undefined;
  if (!cols) return {};
  return cols instanceof Map ? Object.fromEntries(cols) : { ...cols };
}

/** Staff without a machine ID yet: who an unknown ID in the file can be linked to. */
export async function peopleWithoutMachineId(
  ctx: TenantContext,
): Promise<{ id: string; name: string; code: string }[]> {
  await connectDb();
  assertCanImport(ctx);
  const rows = await scoped(ctx)
    .find(Employee, { biometricId: null, status: { $ne: "exited" } })
    .select("firstName lastName employeeCode")
    .sort({ firstName: 1, lastName: 1 })
    .lean();
  return rows.map((e) => ({ id: String(e._id), name: fullName(e), code: e.employeeCode }));
}

/** Links a machine ID from the file to an employee, from the import preview. */
export async function linkMachineId(
  ctx: TenantContext,
  employeeId: string,
  machineId: string,
): Promise<void> {
  await connectDb();
  assertCanImport(ctx);
  if (!Types.ObjectId.isValid(employeeId)) throw new DomainError("Employee not found.");
  const biometricId = normalizePersonId(machineId);
  if (!/^[A-Z0-9-]{1,20}$/.test(biometricId))
    throw new DomainError("That machine ID can't be used.");
  const _id = new Types.ObjectId(employeeId);
  const db = scoped(ctx);
  const taken = await db
    .findOne(Employee, { biometricId, _id: { $ne: _id } })
    .select("_id")
    .lean();
  if (taken) throw new DomainError("Someone else already has this machine ID.");
  await withTransaction(async (session) => {
    const before = await db.findById(Employee, _id, { session }).select("biometricId").lean();
    if (!before) throw new DomainError("Employee not found.");
    await db.updateOne(Employee, { _id }, { $set: { biometricId } }, { session });
    await writeAudit(
      ctx,
      {
        action: "employee.updated",
        entityType: "employee",
        entityId: employeeId,
        before: { biometricId: before.biometricId ?? null },
        after: { biometricId },
        meta: { section: "work", via: "attendance import" },
      },
      { session },
    );
  });
}
