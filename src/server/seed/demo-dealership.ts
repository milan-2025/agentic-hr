import "server-only";
import mongoose from "mongoose";
import { writeAudit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth/password";
import { Company, Membership, User } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { storage } from "@/lib/storage";
import { scoped, type TenantContext } from "@/lib/tenant";
import { istDateOf } from "@/lib/attendance/dates";
import {
  addNationalHolidays,
  saveHoliday,
  saveShift,
  setBranchLocation,
  updateEmployeeWorkSetup,
} from "@/server/services/attendance-setup";
import { createCompany } from "@/server/services/company";
import { linkMachineId } from "@/server/services/attendance-import";
import { createEmployee } from "@/server/services/employees";
import { saveOrgItem } from "@/server/services/org";
import {
  DEMO_BRANCH_GEO,
  DEMO_BRANCHES,
  DEMO_COMPANY,
  DEMO_DEPARTMENTS,
  DEMO_DESIGNATIONS,
  DEMO_EMAIL_DOMAIN,
  DEMO_EXTRA_SHIFT,
  DEMO_FESTIVALS,
  DEMO_PEOPLE,
  DEMO_WORK,
  demoDepartment,
  demoEmail,
  demoJoiningDate,
  type DemoPerson,
} from "./demo-data";

export type SeedResult =
  | { status: "exists"; slug: string }
  | { status: "created"; slug: string; logins: { email: string; role: string; name: string }[] };

/** Every tenant collection that can hold demo-company data (extend as models land). */
const TENANT_COLLECTIONS = [
  "memberships",
  "invites",
  "auditlogs",
  "branches",
  "departments",
  "designations",
  "employees",
  "documents",
  "onboardinglinks",
  "shifts",
  "holidays",
  "attendancedays",
  "attendancerequests",
  "timesheetweeks",
  "attendanceimports",
] as const;

/**
 * Deletes the demo company and everything scoped to it, plus the demo users.
 * Raw collection deletes on purpose: this bypasses the append-only audit hook, which is
 * acceptable ONLY for throwaway demo data, never for real tenants.
 */
async function resetDemo(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Not connected");
  const company = await Company.findOne({ slug: DEMO_COMPANY.slug }).lean();
  if (company) {
    // Uploaded files first (R2 or ./.uploads), so a reset leaves no orphaned objects.
    const files = await db
      .collection("documents")
      .find({ companyId: company._id }, { projection: { storageKey: 1 } })
      .toArray();
    for (const f of files) await storage().remove(String(f.storageKey));
    for (const c of TENANT_COLLECTIONS) {
      await db.collection(c).deleteMany({ companyId: company._id });
    }
    await db.collection("companies").deleteOne({ _id: company._id });
  }
  const domain = DEMO_EMAIL_DOMAIN.replace(/\./g, "\\.");
  const users = await db
    .collection("users")
    .find({ email: { $regex: `@${domain}$` } }, { projection: { _id: 1 } })
    .toArray();
  const ids = users.map((u) => u._id);
  await db.collection("authtokens").deleteMany({ userId: { $in: ids } });
  await db.collection("accounts").deleteMany({ userId: { $in: ids } });
  await db.collection("memberships").deleteMany({ userId: { $in: ids } });
  await db.collection("users").deleteMany({ _id: { $in: ids } });
}

/**
 * Branches, departments, designations, then one employee record per demo person, linked to
 * their login. Managers first, so salespeople can report to their branch manager.
 */
async function seedOrgAndEmployees(
  ctx: TenantContext,
  users: Map<string, mongoose.Types.ObjectId>,
): Promise<{ branchIds: Map<string, string>; employeeIds: Map<string, string> }> {
  const branchIds = new Map<string, string>();
  for (const b of DEMO_BRANCHES) {
    const { id } = await saveOrgItem(ctx, "branch", {
      ...b,
      state: DEMO_COMPANY.state,
      address: null,
    });
    branchIds.set(b.name, id);
  }
  const departmentIds = new Map<string, string>();
  for (const name of DEMO_DEPARTMENTS) {
    departmentIds.set(name, (await saveOrgItem(ctx, "department", { name })).id);
  }
  const designationIds = new Map<string, string>();
  for (const d of DEMO_DESIGNATIONS) {
    designationIds.set(d.name, (await saveOrgItem(ctx, "designation", d)).id);
  }

  const order = (p: DemoPerson) => (p.role === "owner" ? 0 : p.role === "employee" ? 2 : 1);
  const people = DEMO_PEOPLE.map((p, i) => ({ p, i })).sort((a, b) => order(a.p) - order(b.p));
  const employeeIds = new Map<string, string>();
  const ownerHandle = DEMO_PEOPLE.find((p) => p.role === "owner")!.handle;
  const branchManager = new Map(
    DEMO_PEOPLE.filter((p) => p.role === "manager").map((p) => [p.branch, p.handle]),
  );

  for (const { p, i } of people) {
    const managerHandle =
      p.role === "owner" ? null : p.role === "employee" ? branchManager.get(p.branch) : ownerHandle;
    const [firstName, ...rest] = p.name.split(" ");
    const { id } = await createEmployee(ctx, {
      firstName: firstName!,
      lastName: rest.join(" "),
      workEmail: demoEmail(p),
      dateOfJoining: demoJoiningDate(i),
      employmentType: p.designation === "Sales Trainee" ? "probation" : "full_time",
      status: "active",
      branchId: branchIds.get(p.branch),
      departmentId: departmentIds.get(demoDepartment(p)),
      designationId: designationIds.get(p.designation),
      managerId: managerHandle ? employeeIds.get(managerHandle) : undefined,
      userId: users.get(p.handle),
    });
    employeeIds.set(p.handle, id);
  }
  return { branchIds, employeeIds };
}

/** Phase 2: a second shift, holidays, office locations and a few hybrid / field staff. */
async function seedAttendanceSetup(
  ctx: TenantContext,
  ids: { branchIds: Map<string, string>; employeeIds: Map<string, string> },
  now: Date,
): Promise<void> {
  for (const [name, id] of ids.branchIds) {
    const geo = DEMO_BRANCH_GEO[name as keyof typeof DEMO_BRANCH_GEO];
    if (geo) await setBranchLocation(ctx, id, { ...geo, radiusM: 200, mode: "flag" });
  }
  const { id: lateShiftId } = await saveShift(ctx, DEMO_EXTRA_SHIFT);
  for (const [handle, w] of Object.entries(DEMO_WORK)) {
    const employeeId = ids.employeeIds.get(handle);
    if (!employeeId) continue;
    await updateEmployeeWorkSetup(ctx, employeeId, {
      workMode: w.workMode,
      wfhDays: w.wfhDays ?? [],
      shiftId: w.lateShift ? lateShiftId : undefined,
    });
  }
  // Biometric machine IDs 101, 102, ... The last two staff have none, so an import can show
  // the "Who are these IDs?" linking step.
  for (const [i, p] of DEMO_PEOPLE.entries()) {
    const employeeId = ids.employeeIds.get(p.handle);
    if (employeeId && i < DEMO_PEOPLE.length - 2) {
      await linkMachineId(ctx, employeeId, String(101 + i));
    }
  }
  const year = Number(istDateOf(now).slice(0, 4));
  await addNationalHolidays(ctx, year);
  await addNationalHolidays(ctx, year + 1);
  for (const f of DEMO_FESTIVALS) await saveHoliday(ctx, { ...f, branchIds: [] });
}

export async function seedDemoDealership(opts: {
  password: string;
  reset?: boolean;
}): Promise<SeedResult> {
  if (opts.reset) await resetDemo();
  if (await Company.exists({ slug: DEMO_COMPANY.slug })) {
    return { status: "exists", slug: DEMO_COMPANY.slug };
  }

  const passwordHash = await hashPassword(opts.password);
  const now = new Date();
  const users = new Map<string, mongoose.Types.ObjectId>();
  for (const p of DEMO_PEOPLE) {
    const email = demoEmail(p);
    const u = await User.findOneAndUpdate(
      { email },
      {
        $set: { name: p.name, passwordHash, emailVerifiedAt: now, disabledAt: null },
        $setOnInsert: { email },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (!u) throw new Error(`Could not upsert ${email}`);
    users.set(p.handle, u._id);
  }

  const owner = DEMO_PEOPLE.find((p) => p.role === "owner");
  if (!owner) throw new Error("Demo data needs an owner");
  const ownerId = users.get(owner.handle)!;
  await createCompany({ id: ownerId }, DEMO_COMPANY);
  const company = await Company.findOne({ slug: DEMO_COMPANY.slug }).lean();
  if (!company) throw new Error("Demo company not created");

  const ctx: TenantContext = {
    companyId: company._id,
    companySlug: company.slug,
    companyName: company.name,
    userId: ownerId,
    role: "owner",
  };
  const ids = await seedOrgAndEmployees(ctx, users);
  await seedAttendanceSetup(ctx, ids, now);

  await withTransaction(async (session) => {
    const db = scoped(ctx);
    for (const p of DEMO_PEOPLE) {
      if (p.role === "owner") continue;
      const userId = users.get(p.handle)!;
      await db.create(Membership, { userId, role: p.role }, { session });
      await writeAudit(
        ctx,
        {
          action: "member.joined",
          entityType: "membership",
          entityId: String(userId),
          after: { role: p.role },
          meta: { source: "seed" },
        },
        { session },
      );
    }
  });

  return {
    status: "created",
    slug: company.slug,
    logins: DEMO_PEOPLE.map((p) => ({ email: demoEmail(p), role: p.role, name: p.name })),
  };
}
