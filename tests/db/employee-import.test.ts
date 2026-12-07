import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog, Company, Employee } from "@/lib/db/models";
import type { ImportFieldKey, ImportPayload } from "@/lib/employees/import";
import type { TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
});

const { createCompany } = await import("@/server/services/company");
const emp = await import("@/server/services/employees");
const org = await import("@/server/services/org");
const imp = await import("@/server/services/employee-import");

let owner: TenantContext;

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
  await org.saveOrgItem(owner, "branch", {
    name: "Ludhiana",
    code: "LDH",
    state: "PB",
    isHeadOffice: true,
    city: null,
    address: null,
  });
  await org.saveOrgItem(owner, "designation", { name: "Sales Executive", isSalesRole: true });
  await org.saveOrgItem(owner, "department", { name: "Sales" });
});

const payload = (...rows: Partial<Record<ImportFieldKey, string>>[]): ImportPayload => ({
  fileName: "staff.xlsx",
  rows: rows.map((values, i) => ({ rowNumber: i + 2, values })),
});
const person = (name: string, extra: Partial<Record<ImportFieldKey, string>> = {}) => ({
  fullName: name,
  dateOfJoining: "01/04/2026",
  ...extra,
});
const issuesOf = (plan: Awaited<ReturnType<typeof imp.previewImport>>, row: number) =>
  plan.rows.find((r) => r.rowNumber === row)!.issues.map((i) => `${i.field}: ${i.message}`);

describe("previewImport", () => {
  it("resolves branch (name or code), designation, and a manager defined in the same file", async () => {
    const plan = await imp.previewImport(
      owner,
      payload(
        person("Gurpreet Singh", {
          employeeCode: "LDH-M1",
          branch: "ldh",
          designation: "sales executive",
        }),
        person("Aman Gill", { branch: "Ludhiana", manager: "LDH-M1" }),
        person("Ritu Arora", { manager: "gurpreet singh" }),
      ),
    );
    expect(plan.withIssues).toBe(0);
    expect(plan.ready).toBe(3);
  });

  it("flags unknown org items, duplicates in the file and in the company, and bad managers", async () => {
    await emp.createEmployee(owner, {
      firstName: "Existing",
      employeeCode: "DM-0500",
      workEmail: "taken@demo.in",
      dateOfJoining: "2025-01-01",
      employmentType: "full_time",
      status: "active",
      statutory: { pan: "ABCDE1234F", taxRegime: "new" },
    });
    const plan = await imp.previewImport(
      owner,
      payload(
        person("A One", { branch: "Mumbai" }), // row 2
        person("B Two", { employeeCode: "X-1" }), // row 3
        person("C Three", { employeeCode: "x-1" }), // row 4: same code as row 3
        person("D Four", { employeeCode: "DM-0500", workEmail: "TAKEN@demo.in" }), // row 5
        person("E Five", { pan: "abcde1234f" }), // row 6: PAN of Existing
        person("F Six", { manager: "Nobody" }), // row 7
        person("G Seven", { employeeCode: "G7", manager: "H8" }), // row 8 ↔ row 9 loop
        person("H Eight", { employeeCode: "H8", manager: "G7" }),
      ),
    );
    expect(issuesOf(plan, 2)).toEqual([
      "branch: Branch “Mumbai” not found. Add it in Settings → Organisation first.",
    ]);
    expect(issuesOf(plan, 3)).toEqual([]);
    expect(issuesOf(plan, 4)).toEqual(["employeeCode: Same employee code as row 3"]);
    expect(issuesOf(plan, 5)).toEqual([
      "employeeCode: Already used by DM-0500 Existing",
      "workEmail: Already used by DM-0500 Existing",
    ]);
    expect(issuesOf(plan, 6)).toEqual(["pan: Same PAN as DM-0500 Existing"]);
    expect(issuesOf(plan, 7)[0]).toContain("No employee “Nobody” found");
    expect(issuesOf(plan, 8)[0]).toContain("Reporting loop");
    expect(issuesOf(plan, 9)[0]).toContain("Reporting loop");
    expect(plan.withIssues).toBe(7);
  });

  it("reports a clash with an existing code even when the row has other problems", async () => {
    await emp.createEmployee(owner, {
      firstName: "Existing",
      employeeCode: "DM-0500",
      dateOfJoining: "2025-01-01",
      employmentType: "full_time",
      status: "active",
    });
    const plan = await imp.previewImport(
      owner,
      payload(person("Bad Date", { employeeCode: "dm-0500", dateOfJoining: "31/02/2026" })),
    );
    expect(issuesOf(plan, 2).sort()).toEqual(
      [
        "dateOfJoining: Date not understood. Use DD/MM/YYYY",
        "employeeCode: Already used by DM-0500 Existing",
      ].sort(),
    );
  });

  it("asks for a code when a manager's name is ambiguous", async () => {
    const plan = await imp.previewImport(
      owner,
      payload(
        person("Raj Kumar"),
        person("Raj Kumar"),
        person("Someone", { manager: "Raj Kumar" }),
      ),
    );
    expect(issuesOf(plan, 4)[0]).toContain("More than one person is called");
  });

  it("warns (doesn't block) on a shared bank account or mobile", async () => {
    const bank = { bankAccount: "50100123456789", ifsc: "HDFC0001234" };
    await emp.createEmployee(owner, {
      firstName: "Existing",
      dateOfJoining: "2025-01-01",
      employmentType: "full_time",
      status: "active",
      phone: "9876543210",
      bank: { holderName: "Existing", ifsc: "HDFC0001234", accountNumber: "50100123456789" },
    });
    const plan = await imp.previewImport(
      owner,
      payload(person("New One", { ...bank, phone: "9876543210" })),
    );
    expect(plan.withIssues).toBe(0);
    expect(plan.rows[0]!.warnings).toHaveLength(2);
    expect(JSON.stringify(plan)).not.toContain("50100123456789"); // never echoed back
  });
});

describe("importEmployees", () => {
  it("creates everyone in one go: codes continue the counter, managers link, PAN/bank sealed, audited", async () => {
    await emp.createEmployee(owner, {
      firstName: "Owner",
      dateOfJoining: "2025-01-01",
      employmentType: "full_time",
      status: "active",
    }); // takes DM-0001
    // Someone typed DM-0003 by hand earlier: the import must skip it.
    await emp.createEmployee(owner, {
      firstName: "Manual",
      employeeCode: "DM-0003",
      dateOfJoining: "2025-01-01",
      employmentType: "full_time",
      status: "active",
    });

    const res = await imp.importEmployees(
      owner,
      payload(
        person("Aman Gill", {
          manager: "Gurpreet Singh",
          pan: "ABCDE1234F",
          bankAccount: "50100123456789",
          ifsc: "HDFC0001234",
          branch: "LDH",
          dateOfBirth: "15/03/1997",
          gender: "Male",
        }),
        person("Gurpreet Singh", { designation: "Sales Executive" }),
        person("Ritu Arora", { employeeCode: "SPECIAL-1" }),
      ),
    );
    expect(res.created).toBe(3);

    const all = await Employee.find({ companyId: owner.companyId })
      .select("+statutory.pan.enc")
      .sort({ employeeCode: 1 })
      .lean();
    const by = (first: string) => all.find((e) => e.firstName === first)!;
    expect(by("Aman").employeeCode).toBe("DM-0002");
    expect(by("Gurpreet").employeeCode).toBe("DM-0004"); // DM-0003 was taken
    expect(by("Ritu").employeeCode).toBe("SPECIAL-1");
    expect(String(by("Aman").managerId)).toBe(String(by("Gurpreet")._id));
    expect(by("Aman").dateOfBirth).toBe("1997-03-15");
    expect(by("Aman").gender).toBe("male");
    expect(by("Aman").statutory?.pan?.last4).toBe("234F");
    expect(by("Aman").statutory?.pan?.enc).not.toContain("ABCDE1234F");
    expect(by("Aman").bank?.account?.last4).toBe("6789");
    expect(by("Aman").bank?.holderName).toBe("Aman Gill");

    // The counter moved on: the next manual add gets DM-0005.
    const next = await emp.createEmployee(owner, {
      firstName: "Later",
      dateOfJoining: "2026-05-01",
      employmentType: "full_time",
      status: "active",
    });
    expect(next.employeeCode).toBe("DM-0005");

    const audit = await AuditLog.find({ companyId: owner.companyId }).lean();
    const created = audit.filter(
      (a) => a.action === "employee.created" && (a.meta as { via?: string })?.via === "import",
    );
    expect(created).toHaveLength(3);
    expect(audit.filter((a) => a.action === "employee.imported")).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain("ABCDE1234F");
    expect(JSON.stringify(audit)).not.toContain("50100123456789");
  });

  it("imports nothing if any row has a problem", async () => {
    await expect(
      imp.importEmployees(
        owner,
        payload(person("Fine Person"), person("Bad Branch", { branch: "Nowhere" })),
      ),
    ).rejects.toThrow(DomainError);
    expect(await Employee.countDocuments({ companyId: owner.companyId })).toBe(0);
    const c = await Company.findById(owner.companyId).lean();
    expect(c!.employeeCode?.nextNumber).toBe(1); // counter untouched
  });
});
