import "server-only";
import { Types, type ClientSession } from "mongoose";
import { writeAudit } from "@/lib/audit";
import {
  attendanceSettingsSchema,
  DEFAULT_ATTENDANCE_SETTINGS,
  weeklyOffSchema,
  type AttendanceSettings,
  type BranchGeoInput,
  type HolidayInput,
  type ShiftInput,
  type WeeklyOff,
  type WorkMode,
  type WorkSetupInput,
} from "@/lib/attendance/schema";
import { nationalHolidays } from "@/lib/attendance/schedule";
import { connectDb } from "@/lib/db/connect";
import { Branch, Company, Employee, Holiday, Shift } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";

export const DEFAULT_SHIFT: ShiftInput = {
  name: "General shift",
  startTime: "09:30",
  endTime: "18:30",
  graceMinutes: 10,
  fullDayMinutes: 480,
  halfDayMinutes: 240,
  weeklyOffs: [{ weekday: 0, weeks: "all" }],
};

function oid(id: string, what = "Not found."): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new DomainError(what);
  return new Types.ObjectId(id);
}

const isDuplicate = (err: unknown) => (err as { code?: number }).code === 11000;

/* ───────────────────────────── Shifts ───────────────────────────── */

export type ShiftRow = ShiftInput & {
  id: string;
  isDefault: boolean;
  archived: boolean;
  /** Current staff on this shift (default shift includes everyone without their own). */
  employeeCount: number;
};

function parseWeeklyOffs(raw: unknown): WeeklyOff[] {
  return Array.isArray(raw)
    ? raw.flatMap((r) => {
        const p = weeklyOffSchema.safeParse(r);
        return p.success ? [p.data] : [];
      })
    : [];
}

/**
 * Every company has exactly one default shift. Created with the company; for companies made
 * before Phase 2 it's created on first use. Safe to call concurrently (unique index).
 */
export async function ensureDefaultShift(
  ctx: TenantContext,
  session?: ClientSession,
): Promise<Types.ObjectId> {
  const db = scoped(ctx);
  const existing = await db.findOne(Shift, { isDefault: true }, { session }).select("_id").lean();
  if (existing) return existing._id;
  try {
    const created = await db.create(Shift, { ...DEFAULT_SHIFT, isDefault: true }, { session });
    return created._id;
  } catch (err) {
    if (!isDuplicate(err) || session) throw err;
    // Someone else created it at the same moment (or a shift already uses the name).
    const again = await db.findOne(Shift, { isDefault: true }).select("_id").lean();
    if (again) return again._id;
    const named = await db.findOne(Shift, { name: DEFAULT_SHIFT.name, archivedAt: null });
    if (!named) throw err;
    await db.updateOne(Shift, { _id: named._id }, { $set: { isDefault: true } });
    return named._id;
  }
}

export async function listShifts(ctx: TenantContext): Promise<ShiftRow[]> {
  await connectDb();
  const defaultId = await ensureDefaultShift(ctx);
  const db = scoped(ctx);
  const shifts = await db.find(Shift).sort({ isDefault: -1, name: 1 }).lean();
  const counts = await db.aggregate<
    typeof Employee extends import("mongoose").Model<infer T> ? T : never,
    { _id: Types.ObjectId | null; n: number }
  >(Employee, [
    { $match: { status: { $ne: "exited" } } },
    { $group: { _id: "$shiftId", n: { $sum: 1 } } },
  ]);
  const byShift = new Map(counts.map((c) => [String(c._id ?? defaultId), 0]));
  for (const c of counts) {
    const key = String(c._id ?? defaultId);
    byShift.set(key, (byShift.get(key) ?? 0) + c.n);
  }
  return shifts.map((s) => ({
    id: String(s._id),
    name: s.name,
    startTime: s.startTime,
    endTime: s.endTime,
    graceMinutes: s.graceMinutes,
    fullDayMinutes: s.fullDayMinutes,
    halfDayMinutes: s.halfDayMinutes,
    weeklyOffs: parseWeeklyOffs(s.weeklyOffs),
    isDefault: s.isDefault,
    archived: Boolean(s.archivedAt),
    employeeCount: byShift.get(String(s._id)) ?? 0,
  }));
}

export async function saveShift(
  ctx: TenantContext,
  input: ShiftInput,
  id?: string,
): Promise<{ id: string }> {
  await connectDb();
  await ensureDefaultShift(ctx);
  const db = scoped(ctx);
  try {
    return await withTransaction(async (session) => {
      if (id) {
        const _id = oid(id);
        const before = await db.findById(Shift, _id, { session }).lean();
        if (!before) throw new DomainError("Shift not found.");
        await db.updateOne(Shift, { _id }, { $set: input }, { session });
        await writeAudit(
          ctx,
          {
            action: "shift.updated",
            entityType: "shift",
            entityId: id,
            before: {
              name: before.name,
              startTime: before.startTime,
              endTime: before.endTime,
              graceMinutes: before.graceMinutes,
              fullDayMinutes: before.fullDayMinutes,
              halfDayMinutes: before.halfDayMinutes,
              weeklyOffs: before.weeklyOffs,
            },
            after: input,
          },
          { session },
        );
        return { id };
      }
      const created = await db.create(Shift, { ...input, isDefault: false }, { session });
      await writeAudit(
        ctx,
        {
          action: "shift.created",
          entityType: "shift",
          entityId: String(created._id),
          after: input,
        },
        { session },
      );
      return { id: String(created._id) };
    });
  } catch (err) {
    if (isDuplicate(err)) throw new DomainError("A shift with that name already exists.", "name");
    throw err;
  }
}

/** The default shift applies to everyone without a shift of their own. */
export async function setDefaultShift(ctx: TenantContext, id: string): Promise<void> {
  await connectDb();
  const _id = oid(id);
  const db = scoped(ctx);
  await withTransaction(async (session) => {
    const target = await db.findById(Shift, _id, { session }).lean();
    if (!target || target.archivedAt) throw new DomainError("Shift not found.");
    if (target.isDefault) return;
    await db.updateMany(Shift, { isDefault: true }, { $set: { isDefault: false } }, { session });
    await db.updateOne(Shift, { _id }, { $set: { isDefault: true } }, { session });
    await writeAudit(
      ctx,
      { action: "shift.default_changed", entityType: "shift", entityId: id },
      { session },
    );
  });
}

export async function setShiftArchived(
  ctx: TenantContext,
  id: string,
  archived: boolean,
): Promise<void> {
  await connectDb();
  const _id = oid(id);
  const db = scoped(ctx);
  const shift = await db.findById(Shift, _id).lean();
  if (!shift) throw new DomainError("Shift not found.");
  if (archived) {
    if (shift.isDefault) {
      throw new DomainError("Make another shift the default before archiving this one.");
    }
    const onIt = await db.countDocuments(Employee, { shiftId: _id, status: { $ne: "exited" } });
    if (onIt > 0) {
      throw new DomainError(
        `${onIt} ${onIt === 1 ? "person is" : "people are"} on this shift. Move them to another shift first.`,
      );
    }
  }
  await withTransaction(async (session) => {
    await db.updateOne(
      Shift,
      { _id },
      { $set: { archivedAt: archived ? new Date() : null } },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: archived ? "shift.archived" : "shift.restored",
        entityType: "shift",
        entityId: id,
      },
      { session },
    );
  });
}

/* ──────────────────────────── Holidays ──────────────────────────── */

export type HolidayRow = {
  id: string;
  date: string;
  name: string;
  optional: boolean;
  /** Empty = every branch. */
  branches: { id: string; name: string }[];
};

export async function listHolidays(ctx: TenantContext, year: number): Promise<HolidayRow[]> {
  await connectDb();
  const db = scoped(ctx);
  const rows = await db
    .find(Holiday, { date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } })
    .sort({ date: 1, name: 1 })
    .lean();
  const ids = [...new Set(rows.flatMap((r) => r.branchIds.map(String)))];
  const branches = ids.length
    ? await db.find(Branch, { _id: { $in: ids.map((i) => new Types.ObjectId(i)) } }).lean()
    : [];
  const nameOf = new Map(branches.map((b) => [String(b._id), b.name]));
  return rows.map((r) => ({
    id: String(r._id),
    date: r.date,
    name: r.name,
    optional: r.optional,
    branches: r.branchIds.map((b) => ({
      id: String(b),
      name: nameOf.get(String(b)) ?? "Removed branch",
    })),
  }));
}

async function checkBranches(ctx: TenantContext, ids: string[]): Promise<Types.ObjectId[]> {
  if (ids.length === 0) return [];
  const objectIds = [...new Set(ids)].map((i) => oid(i, "Branch not found."));
  const found = await scoped(ctx).countDocuments(Branch, { _id: { $in: objectIds } });
  if (found !== objectIds.length) throw new DomainError("Pick branches from the list.");
  return objectIds;
}

export async function saveHoliday(
  ctx: TenantContext,
  input: HolidayInput,
  id?: string,
): Promise<{ id: string }> {
  await connectDb();
  const branchIds = await checkBranches(ctx, input.branchIds);
  const doc = { date: input.date, name: input.name, optional: input.optional, branchIds };
  const db = scoped(ctx);
  try {
    return await withTransaction(async (session) => {
      if (id) {
        const _id = oid(id);
        const before = await db.findById(Holiday, _id, { session }).lean();
        if (!before) throw new DomainError("Holiday not found.");
        await db.updateOne(Holiday, { _id }, { $set: doc }, { session });
        await writeAudit(
          ctx,
          {
            action: "holiday.updated",
            entityType: "holiday",
            entityId: id,
            before: { date: before.date, name: before.name, optional: before.optional },
            after: { date: doc.date, name: doc.name, optional: doc.optional },
          },
          { session },
        );
        return { id };
      }
      const created = await db.create(Holiday, doc, { session });
      await writeAudit(
        ctx,
        {
          action: "holiday.created",
          entityType: "holiday",
          entityId: String(created._id),
          after: { date: doc.date, name: doc.name, optional: doc.optional },
        },
        { session },
      );
      return { id: String(created._id) };
    });
  } catch (err) {
    if (isDuplicate(err)) {
      throw new DomainError("There's already a holiday with this name on that date.", "name");
    }
    throw err;
  }
}

// ASSUMPTION: holidays in a month whose payroll is already locked can still be edited here;
// Phase 3 will refuse that (locked months are immutable, CLAUDE.md §6 rule 7).
export async function deleteHoliday(ctx: TenantContext, id: string): Promise<void> {
  await connectDb();
  const _id = oid(id);
  const db = scoped(ctx);
  await withTransaction(async (session) => {
    const before = await db.findById(Holiday, _id, { session }).lean();
    if (!before) throw new DomainError("Holiday not found.");
    await db.deleteOne(Holiday, { _id }, { session });
    await writeAudit(
      ctx,
      {
        action: "holiday.deleted",
        entityType: "holiday",
        entityId: id,
        before: { date: before.date, name: before.name },
      },
      { session },
    );
  });
}

/** Adds the fixed-date national holidays for a year, skipping any already there. */
export async function addNationalHolidays(ctx: TenantContext, year: number): Promise<number> {
  await connectDb();
  const db = scoped(ctx);
  let added = 0;
  for (const h of nationalHolidays(year)) {
    const exists = await db.findOne(Holiday, { date: h.date }).lean();
    if (exists) continue;
    await saveHoliday(ctx, { ...h, branchIds: [], optional: false });
    added++;
  }
  return added;
}

/* ──────────────────────────── Settings ──────────────────────────── */

export async function getAttendanceSettings(ctx: TenantContext): Promise<AttendanceSettings> {
  await connectDb();
  const c = await Company.findById(ctx.companyId).select("attendanceSettings").lean();
  const raw = (c?.attendanceSettings ?? {}) as Partial<AttendanceSettings>;
  const merged = {
    ...DEFAULT_ATTENDANCE_SETTINGS,
    ...raw,
    lateMarks: { ...DEFAULT_ATTENDANCE_SETTINGS.lateMarks, ...(raw.lateMarks ?? {}) },
    timesheets: {
      mode: raw.timesheets?.mode ?? DEFAULT_ATTENDANCE_SETTINGS.timesheets.mode,
      categories: raw.timesheets?.categories?.length
        ? raw.timesheets.categories
        : DEFAULT_ATTENDANCE_SETTINGS.timesheets.categories,
    },
  };
  return attendanceSettingsSchema.parse(merged);
}

export async function saveAttendanceSettings(
  ctx: TenantContext,
  input: AttendanceSettings,
): Promise<void> {
  await connectDb();
  const before = await getAttendanceSettings(ctx);
  await withTransaction(async (session) => {
    await Company.updateOne(
      { _id: ctx.companyId },
      { $set: { attendanceSettings: input } },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "attendance.settings_updated",
        entityType: "company",
        entityId: String(ctx.companyId),
        before,
        after: input,
      },
      { session },
    );
  });
}

/* ───────────────────────── Branch locations ───────────────────────── */

export type BranchLocationRow = {
  id: string;
  name: string;
  city: string | null;
  geo: BranchGeoInput | null;
};

export async function listBranchLocations(ctx: TenantContext): Promise<BranchLocationRow[]> {
  await connectDb();
  const rows = await scoped(ctx)
    .find(Branch, { archivedAt: null })
    .sort({ name: 1 })
    .collation({ locale: "en" })
    .lean();
  return rows.map((b) => ({
    id: String(b._id),
    name: b.name,
    city: b.city ?? null,
    geo: b.geo
      ? {
          lat: b.geo.lat,
          lng: b.geo.lng,
          radiusM: b.geo.radiusM,
          mode: b.geo.mode as BranchGeoInput["mode"],
        }
      : null,
  }));
}

/** Sets (or, with null, removes) a branch's office location for check-in. */
export async function setBranchLocation(
  ctx: TenantContext,
  branchId: string,
  geo: BranchGeoInput | null,
): Promise<void> {
  await connectDb();
  const _id = oid(branchId, "Branch not found.");
  const db = scoped(ctx);
  await withTransaction(async (session) => {
    const before = await db.findById(Branch, _id, { session }).lean();
    if (!before) throw new DomainError("Branch not found.");
    await db.updateOne(Branch, { _id }, { $set: { geo } }, { session });
    await writeAudit(
      ctx,
      {
        action: "branch.location_updated",
        entityType: "branch",
        entityId: branchId,
        before: before.geo ?? null,
        after: geo,
      },
      { session },
    );
  });
}

/* ─────────────────────── Employee work setup ─────────────────────── */

export type WorkSetup = { workMode: WorkMode; wfhDays: number[]; shiftId: string | null };

export async function updateEmployeeWorkSetup(
  ctx: TenantContext,
  employeeId: string,
  /** `biometricId` left out keeps the current one. */
  input: Omit<WorkSetupInput, "biometricId"> & { biometricId?: string | null },
): Promise<void> {
  await connectDb();
  const _id = oid(employeeId, "Employee not found.");
  const db = scoped(ctx);
  let shiftId: Types.ObjectId | null = null;
  if (input.shiftId) {
    shiftId = oid(input.shiftId, "Shift not found.");
    const shift = await db.findById(Shift, shiftId).lean();
    if (!shift || shift.archivedAt) throw new DomainError("Pick a shift from the list.", "shiftId");
    // The default shift is stored as "none", so changing the default moves them too.
    if (shift.isDefault) shiftId = null;
  }
  const next = {
    workMode: input.workMode,
    wfhDays: input.wfhDays,
    shiftId,
    ...(input.biometricId !== undefined ? { biometricId: input.biometricId } : {}),
  };
  if (next.biometricId) {
    const taken = await db
      .findOne(Employee, { biometricId: next.biometricId, _id: { $ne: _id } })
      .select("firstName lastName")
      .lean();
    if (taken) {
      throw new DomainError(
        `${[taken.firstName, taken.lastName].filter(Boolean).join(" ")} already has this machine ID.`,
        "biometricId",
      );
    }
  }
  await withTransaction(async (session) => {
    const before = await db.findById(Employee, _id, { session }).lean();
    if (!before) throw new DomainError("Employee not found.");
    await db.updateOne(Employee, { _id }, { $set: next }, { session });
    await writeAudit(
      ctx,
      {
        action: "employee.updated",
        entityType: "employee",
        entityId: employeeId,
        before: {
          workMode: before.workMode,
          wfhDays: before.wfhDays,
          shiftId: before.shiftId ? String(before.shiftId) : null,
          biometricId: before.biometricId ?? null,
        },
        after: { ...next, shiftId: shiftId ? String(shiftId) : null },
        meta: { section: "work" },
      },
      { session },
    );
  });
}
