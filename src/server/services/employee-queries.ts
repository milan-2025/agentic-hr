import "server-only";
import { Types } from "mongoose";
import { can } from "@/lib/auth/rbac";
import type { WorkMode } from "@/lib/attendance/schema";
import { connectDb } from "@/lib/db/connect";
import {
  AuditLog,
  Branch,
  Company,
  Department,
  Designation,
  Employee,
  Shift,
  User,
} from "@/lib/db/models";
import { formatEmployeeCode } from "@/lib/employees/code";
import type { EmployeeRaw } from "@/lib/db/models/employee";
import type { EmployeeStatus, EmploymentType } from "@/lib/employees/constants";
import type { StateCode } from "@/lib/india/states";
import { scoped, type TenantContext } from "@/lib/tenant";

/**
 * Who can see which employees:
 * - employees:read (owner, HR, payroll) → everyone
 * - team:read (manager) → their reports, direct and indirect
 * - otherwise → nobody (employees use /me)
 */
export type EmployeeScope =
  { kind: "all" } | { kind: "team"; ids: Types.ObjectId[] } | { kind: "none" };

const MAX_DEPTH = 6;

export async function ownEmployeeId(ctx: TenantContext): Promise<Types.ObjectId | null> {
  const me = await scoped(ctx).findOne(Employee, { userId: ctx.userId }).select("_id").lean();
  return me?._id ?? null;
}

/** Direct and indirect reports of an employee (breadth-first, depth-limited, cycle-safe). */
export async function reportsOf(
  ctx: TenantContext,
  rootId: Types.ObjectId,
): Promise<Types.ObjectId[]> {
  const seen = new Set<string>([String(rootId)]);
  const out: Types.ObjectId[] = [];
  let frontier = [rootId];
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth++) {
    const rows = await scoped(ctx)
      .find(Employee, { managerId: { $in: frontier } })
      .select("_id")
      .lean();
    frontier = [];
    for (const r of rows) {
      if (seen.has(String(r._id))) continue;
      seen.add(String(r._id));
      out.push(r._id);
      frontier.push(r._id);
    }
  }
  return out;
}

export async function employeeScope(ctx: TenantContext): Promise<EmployeeScope> {
  if (can(ctx.role, "employees:read")) return { kind: "all" };
  if (!can(ctx.role, "team:read")) return { kind: "none" };
  const me = await ownEmployeeId(ctx);
  return { kind: "team", ids: me ? await reportsOf(ctx, me) : [] };
}

function scopeFilter(scope: EmployeeScope): Record<string, unknown> {
  if (scope.kind === "all") return {};
  if (scope.kind === "team") return { _id: { $in: scope.ids } };
  return { _id: { $in: [] } };
}

export type OrgOption = { id: string; name: string; archived: boolean };
export type OrgOptions = {
  branches: OrgOption[];
  departments: OrgOption[];
  designations: OrgOption[];
};

/** Pick-list data for forms and filters (archived items flagged, not hidden). */
export async function orgOptions(ctx: TenantContext): Promise<OrgOptions> {
  await connectDb();
  const db = scoped(ctx);
  const map = (rows: { _id: Types.ObjectId; name: string; archivedAt?: Date | null }[]) =>
    rows.map((r) => ({ id: String(r._id), name: r.name, archived: Boolean(r.archivedAt) }));
  const en = { locale: "en" };
  const [b, d, g] = await Promise.all([
    db.find(Branch).select("name archivedAt").sort({ name: 1 }).collation(en).lean(),
    db.find(Department).select("name archivedAt").sort({ name: 1 }).collation(en).lean(),
    db.find(Designation).select("name archivedAt").sort({ name: 1 }).collation(en).lean(),
  ]);
  return { branches: map(b), departments: map(d), designations: map(g) };
}

function nameMap(opts: OrgOption[]): Map<string, string> {
  return new Map(opts.map((o) => [o.id, o.name]));
}

export function fullName(e: { firstName: string; lastName?: string | null }): string {
  return `${e.firstName} ${e.lastName ?? ""}`.trim();
}

export type EmployeeListFilters = {
  q?: string;
  branchId?: string;
  departmentId?: string;
  designationId?: string;
  status?: EmployeeStatus | "current" | "all";
  page?: number;
};

export type EmployeeListRow = {
  id: string;
  employeeCode: string;
  name: string;
  designation: string | null;
  branch: string | null;
  department: string | null;
  status: EmployeeStatus;
  phone: string | null;
  workEmail: string | null;
  dateOfJoining: string;
  hasLogin: boolean;
};

export const PAGE_SIZE = 25;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Every search word must match the name, code, phone or email (case-insensitive). */
function searchFilter(q: string | undefined): Record<string, unknown> {
  const words = (q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (words.length === 0) return {};
  return {
    $and: words.map((w) => {
      const re = new RegExp(escapeRegex(w.slice(0, 50)), "i");
      return {
        $or: [
          { firstName: re },
          { lastName: re },
          { employeeCode: re },
          { phone: re },
          { workEmail: re },
        ],
      };
    }),
  };
}

const oid = (id?: string) =>
  id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : undefined;

export async function listEmployees(
  ctx: TenantContext,
  filters: EmployeeListFilters,
): Promise<{ rows: EmployeeListRow[]; total: number; page: number; pages: number }> {
  await connectDb();
  const scope = await employeeScope(ctx);
  const status = filters.status ?? "current";
  const filter: Record<string, unknown> = {
    ...scopeFilter(scope),
    ...searchFilter(filters.q),
    ...(status === "current" ? { status: { $ne: "exited" } } : status === "all" ? {} : { status }),
  };
  const b = oid(filters.branchId);
  const d = oid(filters.departmentId);
  const g = oid(filters.designationId);
  if (b) filter.branchId = b;
  if (d) filter.departmentId = d;
  if (g) filter.designationId = g;

  const db = scoped(ctx);
  const total = await db.countDocuments(Employee, filter);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, filters.page ?? 1), pages);
  const [docs, opts] = await Promise.all([
    db
      .find(Employee, filter)
      .sort({ firstName: 1, lastName: 1 })
      .collation({ locale: "en" })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean(),
    orgOptions(ctx),
  ]);
  const branches = nameMap(opts.branches);
  const departments = nameMap(opts.departments);
  const designations = nameMap(opts.designations);
  return {
    total,
    page,
    pages,
    rows: docs.map((e) => ({
      id: String(e._id),
      employeeCode: e.employeeCode,
      name: fullName(e),
      designation: e.designationId ? (designations.get(String(e.designationId)) ?? null) : null,
      branch: e.branchId ? (branches.get(String(e.branchId)) ?? null) : null,
      department: e.departmentId ? (departments.get(String(e.departmentId)) ?? null) : null,
      status: e.status as EmployeeStatus,
      phone: e.phone ?? null,
      workEmail: e.workEmail ?? null,
      dateOfJoining: e.dateOfJoining,
      hasLogin: Boolean(e.userId),
    })),
  };
}

type Address = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: StateCode | null;
  pincode?: string | null;
} | null;

export type EmployeeProfile = {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  name: string;
  status: EmployeeStatus;
  employmentType: EmploymentType;
  dateOfJoining: string;
  dateOfLeaving: string | null;
  workEmail: string | null;
  phone: string | null;
  branch: { id: string; name: string } | null;
  department: { id: string; name: string } | null;
  designation: { id: string; name: string } | null;
  manager: { id: string; name: string; employeeCode: string } | null;
  directReports: { id: string; name: string; employeeCode: string }[];
  hasLogin: boolean;
  /** Attendance: where they work and their shift (the default shift unless they have one). */
  work: {
    mode: WorkMode;
    wfhDays: number[];
    shift: { id: string; name: string; startTime: string; endTime: string; isOwn: boolean } | null;
    biometricId: string | null;
  };
  /** Personal + statutory + bank are only filled for full access (not for managers). */
  personal: {
    dateOfBirth: string | null;
    gender: string | null;
    personalEmail: string | null;
    currentAddress: Address;
    permanentAddress: Address;
    emergencyContact: {
      name?: string | null;
      relation?: string | null;
      phone?: string | null;
    } | null;
  } | null;
  statutory: {
    uan: string | null;
    esiNumber: string | null;
    panLast4: string | null;
    aadhaarLast4: string | null;
    taxRegime: "new" | "old";
  } | null;
  bank: {
    holderName: string | null;
    ifsc: string | null;
    bankName: string | null;
    accountLast4: string | null;
    /** Other employees paid into the same account (a payroll red flag). */
    sharedWith: { id: string; name: string; employeeCode: string }[];
  } | null;
  onboardingState: string;
  /** full = HR/payroll/owner; team = a manager; self = the employee's own record. */
  access: "full" | "team" | "self";
};

/** One employee, if the viewer may see them; sensitive parts only for full access. */
export async function getEmployeeProfile(
  ctx: TenantContext,
  id: string,
): Promise<EmployeeProfile | null> {
  await connectDb();
  const _id = oid(id);
  if (!_id) return null;
  const scope = await employeeScope(ctx);
  if (scope.kind === "none") return null;
  if (scope.kind === "team" && !scope.ids.some((x) => x.equals(_id))) return null;
  return buildProfile(ctx, _id, scope.kind === "all" ? "full" : "team");
}

/** The signed-in person's own employee record (any role), or null if not linked. */
export async function getMyProfile(ctx: TenantContext): Promise<EmployeeProfile | null> {
  await connectDb();
  const own = await ownEmployeeId(ctx);
  return own ? buildProfile(ctx, own, "self") : null;
}

async function buildProfile(
  ctx: TenantContext,
  _id: Types.ObjectId,
  access: EmployeeProfile["access"],
): Promise<EmployeeProfile | null> {
  const db = scoped(ctx);
  const e = (await db.findById(Employee, _id).lean()) as
    (EmployeeRaw & { _id: Types.ObjectId }) | null;
  if (!e) return null;

  const accountHash = e.bank?.account?.hash;
  const [opts, manager, reports, shared, shift] = await Promise.all([
    orgOptions(ctx),
    e.managerId
      ? db.findById(Employee, e.managerId).select("firstName lastName employeeCode").lean()
      : null,
    db
      .find(Employee, { managerId: _id, status: { $ne: "exited" } })
      .select("firstName lastName employeeCode")
      .sort({ firstName: 1 })
      .lean(),
    // Who else uses this account is an HR check: never shown to the employee themselves.
    access === "full" && accountHash
      ? db
          .find(Employee, { "bank.account.hash": accountHash, _id: { $ne: _id } })
          .select("firstName lastName employeeCode")
          .lean()
      : [],
    db
      .findOne(Shift, e.shiftId ? { _id: e.shiftId } : { isDefault: true })
      .select("name startTime endTime")
      .lean(),
  ]);
  const pick = (list: OrgOption[], ref: Types.ObjectId | null | undefined) => {
    const o = ref ? list.find((x) => x.id === String(ref)) : undefined;
    return o ? { id: o.id, name: o.name } : null;
  };
  const full = access !== "team";
  return {
    id: String(e._id),
    employeeCode: e.employeeCode,
    firstName: e.firstName,
    lastName: e.lastName ?? "",
    name: fullName(e),
    status: e.status as EmployeeStatus,
    employmentType: e.employmentType as EmploymentType,
    dateOfJoining: e.dateOfJoining,
    dateOfLeaving: e.dateOfLeaving ?? null,
    workEmail: e.workEmail ?? null,
    phone: e.phone ?? null,
    branch: pick(opts.branches, e.branchId),
    department: pick(opts.departments, e.departmentId),
    designation: pick(opts.designations, e.designationId),
    manager: manager
      ? { id: String(manager._id), name: fullName(manager), employeeCode: manager.employeeCode }
      : null,
    directReports: reports.map((r) => ({
      id: String(r._id),
      name: fullName(r),
      employeeCode: r.employeeCode,
    })),
    hasLogin: Boolean(e.userId),
    work: {
      mode: (e.workMode ?? "office") as WorkMode,
      wfhDays: e.wfhDays ?? [],
      biometricId: e.biometricId ?? null,
      shift: shift
        ? {
            id: String(shift._id),
            name: shift.name,
            startTime: shift.startTime,
            endTime: shift.endTime,
            isOwn: Boolean(e.shiftId),
          }
        : null,
    },
    personal: full
      ? {
          dateOfBirth: e.dateOfBirth ?? null,
          gender: e.gender ?? null,
          personalEmail: e.personalEmail ?? null,
          currentAddress: (e.currentAddress as Address) ?? null,
          permanentAddress: (e.permanentAddress as Address) ?? null,
          emergencyContact: e.emergencyContact ?? null,
        }
      : null,
    statutory: full
      ? {
          uan: e.statutory?.uan ?? null,
          esiNumber: e.statutory?.esiNumber ?? null,
          panLast4: e.statutory?.pan?.last4 ?? null,
          aadhaarLast4: e.statutory?.aadhaarLast4 ?? null,
          taxRegime: (e.statutory?.taxRegime as "new" | "old") ?? "new",
        }
      : null,
    bank: full
      ? {
          holderName: e.bank?.holderName ?? null,
          ifsc: e.bank?.ifsc ?? null,
          bankName: e.bank?.bankName ?? null,
          accountLast4: e.bank?.account?.last4 ?? null,
          sharedWith: shared.map((o) => ({
            id: String(o._id),
            name: fullName(o),
            employeeCode: o.employeeCode,
          })),
        }
      : null,
    onboardingState: e.onboarding?.state ?? "not_sent",
    access,
  };
}

/** Possible managers: current employees, excluding the person and their own reports. */
export async function managerOptions(
  ctx: TenantContext,
  forEmployeeId?: string,
): Promise<{ id: string; label: string }[]> {
  await connectDb();
  const exclude: Types.ObjectId[] = [];
  const self = oid(forEmployeeId);
  if (self) exclude.push(self, ...(await reportsOf(ctx, self)));
  const rows = await scoped(ctx)
    .find(Employee, { status: { $ne: "exited" }, _id: { $nin: exclude } })
    .select("firstName lastName employeeCode")
    .sort({ firstName: 1 })
    .collation({ locale: "en" })
    .lean();
  return rows.map((r) => ({ id: String(r._id), label: `${fullName(r)} · ${r.employeeCode}` }));
}

export type ActivityRow = {
  id: string;
  action: string;
  actorName: string;
  at: Date;
  meta: Record<string, unknown> | null;
};

/** Audit trail for one employee (newest first). Full-access viewers only. */
export async function employeeActivity(ctx: TenantContext, id: string): Promise<ActivityRow[]> {
  await connectDb();
  if (!can(ctx.role, "employees:read")) return [];
  const rows = await scoped(ctx)
    .find(AuditLog, { entityType: "employee", entityId: id })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  // Null actor = done by the employee through their onboarding link (no login).
  const actorIds = [
    ...new Set(rows.flatMap((r) => (r.actorUserId ? [String(r.actorUserId)] : []))),
  ];
  const users = await User.find({ _id: { $in: actorIds } })
    .select("name")
    .lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return rows.map((r) => ({
    id: String(r._id),
    action: r.action,
    actorName: r.actorUserId
      ? (names.get(String(r.actorUserId)) ?? "Someone")
      : (r.meta as { via?: string } | null)?.via === "onboarding_link"
        ? "The employee"
        : "System",
    at: r.createdAt as Date,
    meta: (r.meta as Record<string, unknown> | null) ?? null,
  }));
}

/** What the next auto-generated code will look like (for form hints). */
export async function nextCodePreview(ctx: TenantContext): Promise<string> {
  await connectDb();
  const c = await Company.findById(ctx.companyId).select("employeeCode").lean();
  return formatEmployeeCode(c?.employeeCode?.prefix ?? "EMP", c?.employeeCode?.nextNumber ?? 1);
}
