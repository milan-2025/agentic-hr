import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decryptField, deriveFieldKeys } from "@/lib/crypto/field";
import { AuditLog, Company, Employee } from "@/lib/db/models";
import type { TenantContext } from "@/lib/tenant";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

const KEY_B64 = Buffer.alloc(32, 3).toString("base64");

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = KEY_B64;
});

const { createCompany } = await import("@/server/services/company");
const org = await import("@/server/services/org");
const emp = await import("@/server/services/employees");

async function newCompany(slug: string, name = "Demo Motors"): Promise<TenantContext> {
  const userId = new Types.ObjectId();
  await createCompany({ id: userId }, { name, slug, state: "PB" });
  const c = await Company.findOne({ slug }).lean();
  return { companyId: c!._id, companySlug: slug, companyName: name, userId, role: "owner" };
}

let ctx: TenantContext;
beforeEach(async () => {
  ctx = await newCompany("demo-motors");
});

describe("org structure", () => {
  it("creates branches and adds new states to the company", async () => {
    await org.saveOrgItem(ctx, "branch", {
      name: "Ludhiana",
      code: "LDH",
      state: "PB",
      city: "Ludhiana",
      address: null,
      isHeadOffice: true,
    });
    await org.saveOrgItem(ctx, "branch", {
      name: "Panchkula",
      code: null,
      state: "HR",
      city: null,
      address: null,
      isHeadOffice: false,
    });
    const data = await org.listOrg(ctx);
    expect(data.branches.map((b) => b.name)).toEqual(["Ludhiana", "Panchkula"]);
    const company = await Company.findById(ctx.companyId).lean();
    expect(company!.states.sort()).toEqual(["HR", "PB"]);
  });

  it("keeps only one head office", async () => {
    const base = { code: null, state: "PB" as const, city: null, address: null };
    await org.saveOrgItem(ctx, "branch", { ...base, name: "A", isHeadOffice: true });
    await org.saveOrgItem(ctx, "branch", { ...base, name: "B", isHeadOffice: true });
    const { branches } = await org.listOrg(ctx);
    expect(branches.filter((b) => b.isHeadOffice).map((b) => b.name)).toEqual(["B"]);
  });

  it("rejects duplicate names case-insensitively", async () => {
    await org.saveOrgItem(ctx, "department", { name: "Sales" });
    await expect(org.saveOrgItem(ctx, "department", { name: "sales" })).rejects.toThrow(
      /already exists/,
    );
  });

  it("points to the archived item when re-adding its name", async () => {
    const { id } = await org.saveOrgItem(ctx, "department", { name: "Service" });
    await org.setOrgArchived(ctx, "department", id, true);
    await expect(org.saveOrgItem(ctx, "department", { name: "SERVICE" })).rejects.toThrow(
      /Restore it/,
    );
  });

  it("archives and restores, with audit rows", async () => {
    const { id } = await org.saveOrgItem(ctx, "designation", {
      name: "Sales Executive",
      isSalesRole: true,
    });
    await org.setOrgArchived(ctx, "designation", id, true);
    expect((await org.listOrg(ctx)).designations[0]!.archived).toBe(true);
    await org.setOrgArchived(ctx, "designation", id, false);
    expect((await org.listOrg(ctx)).designations[0]!.archived).toBe(false);
    const actions = (await AuditLog.find({ companyId: ctx.companyId, entityId: id }).lean()).map(
      (a) => a.action,
    );
    expect(actions).toEqual(["org.created", "org.archived", "org.restored"]);
  });

  it("cannot touch another company's items", async () => {
    const other = await newCompany("other-co", "Other Co");
    const { id } = await org.saveOrgItem(other, "department", { name: "Accounts" });
    await expect(org.setOrgArchived(ctx, "department", id, true)).rejects.toThrow(/Not found/);
    await expect(org.saveOrgItem(ctx, "department", { name: "Hacked" }, id)).rejects.toThrow(
      /Not found/,
    );
  });
});

describe("employees", () => {
  const job = {
    dateOfJoining: "2026-04-01",
    employmentType: "full_time",
    status: "active",
  } as const;

  it("auto-generates codes from the company prefix", async () => {
    const a = await emp.createEmployee(ctx, { ...job, firstName: "Aman" });
    const b = await emp.createEmployee(ctx, { ...job, firstName: "Ritu" });
    expect([a.employeeCode, b.employeeCode]).toEqual(["DM-0001", "DM-0002"]);
  });

  it("skips codes already typed in by hand", async () => {
    await emp.createEmployee(ctx, { ...job, firstName: "X", employeeCode: "DM-0001" });
    const next = await emp.createEmployee(ctx, { ...job, firstName: "Y" });
    expect(next.employeeCode).toBe("DM-0002");
  });

  it("rejects a duplicate code", async () => {
    await emp.createEmployee(ctx, { ...job, firstName: "X", employeeCode: "S-1" });
    await expect(
      emp.createEmployee(ctx, { ...job, firstName: "Y", employeeCode: "S-1" }),
    ).rejects.toThrow(/already in use/);
  });

  it("encrypts PAN and bank account; stores only last 4 + index", async () => {
    const { id } = await emp.createEmployee(ctx, {
      ...job,
      firstName: "Aman",
      statutory: { pan: "ABCPE1234F", taxRegime: "new", aadhaarLast4: "4321" },
      bank: { holderName: "Aman Gill", ifsc: "HDFC0001234", accountNumber: "123456789012" },
    });
    const raw = await Employee.findOne({ companyId: ctx.companyId, _id: id })
      .select("+statutory.pan.enc +bank.account.enc")
      .lean();
    const json = JSON.stringify(raw);
    expect(json).not.toContain("ABCPE1234F");
    expect(json).not.toContain("123456789012");
    expect(raw!.bank?.account?.last4).toBe("9012");
    expect(raw!.statutory?.aadhaarLast4).toBe("4321");
    const keys = deriveFieldKeys(Buffer.from(KEY_B64, "base64"));
    expect(decryptField(keys, raw!.statutory?.pan?.enc ?? "")).toBe("ABCPE1234F");

    // Ciphertext is not returned by normal queries.
    const plain = await Employee.findOne({ companyId: ctx.companyId, _id: id }).lean();
    expect(plain!.bank?.account?.enc).toBeUndefined();

    // The audit log never holds the full numbers.
    const audit = await AuditLog.find({ companyId: ctx.companyId, entityId: id }).lean();
    expect(JSON.stringify(audit)).not.toContain("123456789012");
    expect(JSON.stringify(audit)).not.toContain("ABCPE1234F");
  });

  it("gives the same account number the same index (duplicate detection)", async () => {
    const bank = { holderName: "A", ifsc: "HDFC0001234", accountNumber: "123456789012" };
    const a = await emp.createEmployee(ctx, { ...job, firstName: "A", bank });
    const b = await emp.createEmployee(ctx, { ...job, firstName: "B", bank });
    const rows = await Employee.find({
      companyId: ctx.companyId,
      _id: { $in: [a.id, b.id] },
    }).lean();
    expect(rows[0]!.bank?.account?.hash).toBe(rows[1]!.bank?.account?.hash);
  });

  it("rejects branches/managers from another company", async () => {
    const other = await newCompany("other-co", "Other Co");
    const { id: foreignBranch } = await org.saveOrgItem(other, "branch", {
      name: "Elsewhere",
      code: null,
      state: "PB",
      city: null,
      address: null,
      isHeadOffice: false,
    });
    const foreignEmp = await emp.createEmployee(other, { ...job, firstName: "Z" });
    await expect(
      emp.createEmployee(ctx, { ...job, firstName: "A", branchId: foreignBranch }),
    ).rejects.toThrow(/Pick an option/);
    await expect(
      emp.createEmployee(ctx, { ...job, firstName: "A", managerId: foreignEmp.id }),
    ).rejects.toThrow(/Pick an option/);
  });

  it("counts active employees per branch", async () => {
    const { id: branchId } = await org.saveOrgItem(ctx, "branch", {
      name: "Ludhiana",
      code: null,
      state: "PB",
      city: null,
      address: null,
      isHeadOffice: false,
    });
    await emp.createEmployee(ctx, { ...job, firstName: "A", branchId });
    await emp.createEmployee(ctx, { ...job, firstName: "B", branchId, status: "exited" });
    expect((await org.listOrg(ctx)).branches[0]!.employeeCount).toBe(1);
  });
});
