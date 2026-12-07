import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog, Company } from "@/lib/db/models";
import type { Role } from "@/lib/auth/roles";
import type { TenantContext } from "@/lib/tenant";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString("base64");
});

const { createCompany } = await import("@/server/services/company");
const emp = await import("@/server/services/employees");
const q = await import("@/server/services/employee-queries");

const job = { dateOfJoining: "2026-04-01", employmentType: "full_time", status: "active" } as const;

let owner: TenantContext;
const as = (role: Role, userId = new Types.ObjectId()): TenantContext => ({
  ...owner,
  role,
  userId,
});

beforeEach(async () => {
  const userId = new Types.ObjectId();
  await createCompany({ id: userId }, { name: "Demo Motors", slug: "demo-motors", state: "PB" });
  const c = await Company.findOne({ slug: "demo-motors" }).lean();
  owner = {
    companyId: c!._id,
    companySlug: "demo-motors",
    companyName: "Demo Motors",
    userId,
    role: "owner",
  };
});

/** boss → manager → [a, b];  c reports to nobody. Manager has a login. */
async function team() {
  const managerUser = new Types.ObjectId();
  const boss = await emp.createEmployee(owner, { ...job, firstName: "Boss" });
  const manager = await emp.createEmployee(owner, {
    ...job,
    firstName: "Gurpreet",
    managerId: boss.id,
    userId: managerUser,
  });
  const a = await emp.createEmployee(owner, { ...job, firstName: "Aman", managerId: manager.id });
  const b = await emp.createEmployee(owner, { ...job, firstName: "Ritu", managerId: manager.id });
  const c = await emp.createEmployee(owner, { ...job, firstName: "Charan" });
  return { boss, manager, a, b, c, managerUser };
}

describe("directory scope", () => {
  it("HR sees everyone; a manager sees only their team", async () => {
    const t = await team();
    const hr = await q.listEmployees(as("hr_admin"), {});
    expect(hr.total).toBe(5);
    const mgr = await q.listEmployees(as("manager", t.managerUser), {});
    expect(mgr.rows.map((r) => r.name).sort()).toEqual(["Aman", "Ritu"]);
  });

  it("a manager can't open someone outside their team, and gets no personal/bank data", async () => {
    const t = await team();
    const ctx = as("manager", t.managerUser);
    expect(await q.getEmployeeProfile(ctx, t.c.id)).toBeNull();
    const aman = await q.getEmployeeProfile(ctx, t.a.id);
    expect(aman?.access).toBe("team");
    expect(aman?.bank).toBeNull();
    expect(aman?.personal).toBeNull();
  });

  it("employees see nobody here", async () => {
    await team();
    expect((await q.listEmployees(as("employee"), {})).total).toBe(0);
  });

  it("searches by every word across name and code", async () => {
    await team();
    expect((await q.listEmployees(owner, { q: "aman" })).rows.map((r) => r.name)).toEqual(["Aman"]);
    expect((await q.listEmployees(owner, { q: "DM-0003" })).rows.map((r) => r.name)).toEqual([
      "Aman",
    ]);
    // Regex characters are treated literally.
    expect((await q.listEmployees(owner, { q: ".*" })).total).toBe(0);
  });

  it("hides exited staff unless asked", async () => {
    const t = await team();
    await emp.updateEmployeeJob(owner, t.c.id, {
      ...job,
      firstName: "Charan",
      status: "exited",
      dateOfLeaving: "2026-06-30",
    });
    expect((await q.listEmployees(owner, {})).total).toBe(4);
    expect((await q.listEmployees(owner, { status: "all" })).total).toBe(5);
    expect((await q.listEmployees(owner, { status: "exited" })).total).toBe(1);
  });
});

describe("updates", () => {
  it("prevents reporting loops", async () => {
    const t = await team();
    await expect(
      emp.updateEmployeeJob(owner, t.boss.id, { ...job, firstName: "Boss", managerId: t.a.id }),
    ).rejects.toThrow(/reports to this employee/);
    await expect(
      emp.updateEmployeeJob(owner, t.a.id, { ...job, firstName: "Aman", managerId: t.a.id }),
    ).rejects.toThrow(/own manager/);
  });

  it("audits only the job fields that changed", async () => {
    const t = await team();
    await emp.updateEmployeeJob(owner, t.a.id, {
      ...job,
      firstName: "Aman",
      managerId: t.manager.id,
      phone: "9876543210",
    });
    const log = await AuditLog.findOne({
      companyId: owner.companyId,
      entityId: t.a.id,
      action: "employee.updated",
    }).lean();
    expect(log?.after).toEqual({ phone: "9876543210" });
  });

  it("does not write an audit row when nothing changed", async () => {
    const t = await team();
    await emp.updateEmployeeJob(owner, t.c.id, { ...job, firstName: "Charan" });
    expect(
      await AuditLog.countDocuments({ companyId: owner.companyId, action: "employee.updated" }),
    ).toBe(0);
  });

  it("logs which personal fields changed, never their values", async () => {
    const t = await team();
    await emp.updateEmployeePersonal(owner, t.a.id, {
      dateOfBirth: "1995-08-15",
      currentAddress: { line1: "12 Model Town", city: "Ludhiana", state: "PB", pincode: "141002" },
      permanentSameAsCurrent: true,
      permanentAddress: {},
      emergencyContact: {},
    });
    const profile = await q.getEmployeeProfile(owner, t.a.id);
    expect(profile?.personal?.permanentAddress?.city).toBe("Ludhiana");
    const log = await AuditLog.findOne({
      companyId: owner.companyId,
      entityId: t.a.id,
      action: "employee.updated",
    }).lean();
    expect(JSON.stringify(log)).not.toContain("Model Town");
    expect((log?.meta as { fields: string[] }).fields).toContain("dateOfBirth");
  });

  it("blocks the same PAN on two people; a blank PAN keeps the saved one", async () => {
    const t = await team();
    await emp.updateEmployeeStatutory(owner, t.a.id, { pan: "ABCPE1234F", taxRegime: "new" });
    await expect(
      emp.updateEmployeeStatutory(owner, t.b.id, {
        pan: "abcpe1234f".toUpperCase(),
        taxRegime: "new",
      }),
    ).rejects.toThrow(/already on Aman/);
    await emp.updateEmployeeStatutory(owner, t.a.id, { taxRegime: "old", uan: "101234567890" });
    const p = await q.getEmployeeProfile(owner, t.a.id);
    expect(p?.statutory).toMatchObject({ panLast4: "234F", taxRegime: "old", uan: "101234567890" });
  });

  it("warns (not blocks) when two people share a bank account", async () => {
    const t = await team();
    const bank = { holderName: "X", ifsc: "HDFC0001234", accountNumber: "123456789012" };
    expect((await emp.updateEmployeeBank(owner, t.a.id, bank)).sharedWith).toEqual([]);
    expect((await emp.updateEmployeeBank(owner, t.b.id, bank)).sharedWith).toEqual([
      "Aman (DM-0003)",
    ]);
    const p = await q.getEmployeeProfile(owner, t.a.id);
    expect(p?.bank?.sharedWith.map((s) => s.name)).toEqual(["Ritu"]);
  });
});

describe("reveal", () => {
  it("decrypts on demand and audits every view", async () => {
    const t = await team();
    await emp.updateEmployeeBank(owner, t.a.id, {
      holderName: "Aman",
      ifsc: "HDFC0001234",
      accountNumber: "000123456789",
    });
    expect(await emp.revealSensitive(owner, t.a.id, "bankAccount")).toBe("000123456789");
    expect(await emp.revealSensitive(owner, t.a.id, "pan")).toBeNull();
    const views = await AuditLog.find({
      companyId: owner.companyId,
      action: "employee.sensitive_viewed",
    }).lean();
    // Nothing to reveal for the missing PAN, so nothing is logged for it.
    expect(views.map((v) => (v.meta as { field: string }).field)).toEqual(["bankAccount"]);
  });

  it("can't reveal another company's employee", async () => {
    const t = await team();
    const otherUser = new Types.ObjectId();
    await createCompany({ id: otherUser }, { name: "Other", slug: "other-co", state: "PB" });
    const other = await Company.findOne({ slug: "other-co" }).lean();
    const otherCtx: TenantContext = {
      companyId: other!._id,
      companySlug: "other-co",
      companyName: "Other",
      userId: otherUser,
      role: "owner",
    };
    await expect(emp.revealSensitive(otherCtx, t.a.id, "bankAccount")).rejects.toThrow(/not found/);
  });
});
