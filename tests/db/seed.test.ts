import { beforeAll, describe, expect, it } from "vitest";
import { AuditLog, Branch, Company, Employee, Membership, User } from "@/lib/db/models";
import { DEMO_COMPANY, DEMO_PEOPLE, demoEmail } from "@/server/seed/demo-data";
import { seedDemoDealership } from "@/server/seed/demo-dealership";
import { checkCredentials } from "@/server/services/auth";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
});

describe("demo data", () => {
  it("has 25 people with unique emails and every role", () => {
    expect(DEMO_PEOPLE).toHaveLength(25);
    expect(new Set(DEMO_PEOPLE.map(demoEmail)).size).toBe(25);
    expect(new Set(DEMO_PEOPLE.map((p) => p.role))).toEqual(
      new Set(["owner", "hr_admin", "payroll_admin", "manager", "employee"]),
    );
    expect(DEMO_PEOPLE.filter((p) => p.role === "owner")).toHaveLength(1);
  });

  it("only uses the reserved .test domain", () => {
    expect(DEMO_PEOPLE.every((p) => demoEmail(p).endsWith(".test"))).toBe(true);
  });
});

describe("seedDemoDealership", () => {
  it("creates the company with 25 active members and working logins", async () => {
    const res = await seedDemoDealership({ password: "pw-123456" });
    expect(res.status).toBe("created");
    const company = await Company.findOne({ slug: DEMO_COMPANY.slug }).lean();
    expect(company).toBeTruthy();
    const members = await Membership.find({ companyId: company!._id }).lean();
    expect(members).toHaveLength(25);
    expect(members.filter((m) => m.role === "owner")).toHaveLength(1);
    // company.created + 24 member.joined + 13 org items + 25 employee.created
    // + attendance setup: 2 branch locations, 1 extra shift, 5 work setups,
    //   6 national holidays (this year + next) and 2 festival holidays,
    //   23 biometric machine IDs (the last two staff have none)
    expect(await AuditLog.countDocuments({ companyId: company!._id })).toBe(
      1 + 24 + 13 + 25 + (2 + 1 + 5 + 6 + 2 + 23),
    );
    expect((await checkCredentials("hr@demo-motors.test", "pw-123456")).ok).toBe(true);
  });

  it("creates an employee record per person, linked to their login, with managers", async () => {
    await seedDemoDealership({ password: "pw-123456" });
    const company = await Company.findOne({ slug: DEMO_COMPANY.slug }).lean();
    const companyId = company!._id;
    expect(await Branch.countDocuments({ companyId })).toBe(2);
    const employees = await Employee.find({ companyId }).lean();
    expect(employees).toHaveLength(25);
    expect(employees.every((e) => e.userId)).toBe(true);
    expect(new Set(employees.map((e) => e.employeeCode)).size).toBe(25);
    expect(employees.map((e) => e.employeeCode)).toContain("DM-0001");

    const byEmail = new Map(employees.map((e) => [e.workEmail, e]));
    const aman = byEmail.get("aman@demo-motors.test")!; // Ludhiana salesperson
    const gurpreet = byEmail.get("gurpreet@demo-motors.test")!; // Ludhiana manager
    const owner = byEmail.get("owner@demo-motors.test")!;
    expect(String(aman.managerId)).toBe(String(gurpreet._id));
    expect(String(gurpreet.managerId)).toBe(String(owner._id));
    expect(owner.managerId).toBeNull();
  });

  it("is a no-op when the demo company already exists", async () => {
    await seedDemoDealership({ password: "pw-123456" });
    const again = await seedDemoDealership({ password: "other-pass" });
    expect(again.status).toBe("exists");
    expect(await Company.countDocuments({ slug: DEMO_COMPANY.slug })).toBe(1);
    // Password unchanged because nothing was re-seeded.
    expect((await checkCredentials("owner@demo-motors.test", "pw-123456")).ok).toBe(true);
  });

  it("--reset recreates only demo data", async () => {
    const real = await User.create({
      email: "real@customer.in",
      name: "Real",
      emailVerifiedAt: new Date(),
    });
    await seedDemoDealership({ password: "pw-123456" });
    const res = await seedDemoDealership({ password: "new-pass-123", reset: true });
    expect(res.status).toBe("created");
    expect(await Company.countDocuments({ slug: DEMO_COMPANY.slug })).toBe(1);
    expect(await User.countDocuments({ email: /@demo-motors\.test$/ })).toBe(25);
    expect((await checkCredentials("owner@demo-motors.test", "new-pass-123")).ok).toBe(true);
    expect(await User.exists({ _id: real._id })).toBeTruthy();
  });
});
