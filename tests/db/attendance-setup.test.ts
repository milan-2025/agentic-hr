import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog, Company, Employee, Shift } from "@/lib/db/models";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString("base64");
});

const { createCompany } = await import("@/server/services/company");
const setup = await import("@/server/services/attendance-setup");
const emp = await import("@/server/services/employees");
const org = await import("@/server/services/org");

const job = { dateOfJoining: "2026-04-01", employmentType: "full_time", status: "active" } as const;
const night = {
  name: "Night",
  startTime: "22:00",
  endTime: "06:00",
  graceMinutes: 15,
  fullDayMinutes: 420,
  halfDayMinutes: 210,
  weeklyOffs: [{ weekday: 1, weeks: "all" as const }],
};
let ctx: TenantContext;

beforeEach(async () => {
  const userId = new Types.ObjectId();
  await createCompany({ id: userId }, { name: "Demo Motors", slug: "demo-motors", state: "PB" });
  const c = await Company.findOne({ slug: "demo-motors" }).lean();
  ctx = {
    companyId: c!._id,
    companySlug: "demo-motors",
    companyName: "Demo Motors",
    userId,
    role: "owner",
  };
});

describe("shifts", () => {
  it("a new company starts with one default shift: 09:30–18:30, Sundays off", async () => {
    const shifts = await setup.listShifts(ctx);
    expect(shifts).toHaveLength(1);
    expect(shifts[0]).toMatchObject({
      name: "General shift",
      startTime: "09:30",
      endTime: "18:30",
      isDefault: true,
      weeklyOffs: [{ weekday: 0, weeks: "all" }],
    });
  });

  it("companies from before Phase 2 get their default shift on first use, only once", async () => {
    await scoped(ctx).deleteOne(Shift, { isDefault: true });
    await Promise.all([setup.ensureDefaultShift(ctx), setup.ensureDefaultShift(ctx)]);
    expect(await scoped(ctx).countDocuments(Shift, { isDefault: true })).toBe(1);
  });

  it("counts staff per shift; people without their own shift are on the default", async () => {
    const { id: nightId } = await setup.saveShift(ctx, night);
    const a = await emp.createEmployee(ctx, { ...job, firstName: "Aman" });
    await emp.createEmployee(ctx, { ...job, firstName: "Ritu" });
    await setup.updateEmployeeWorkSetup(ctx, a.id, {
      workMode: "office",
      wfhDays: [],
      shiftId: nightId,
    });
    const counts = Object.fromEntries(
      (await setup.listShifts(ctx)).map((s) => [s.name, s.employeeCount]),
    );
    expect(counts).toEqual({ "General shift": 1, Night: 1 });
  });

  it("switching the default moves everyone on it; the old default can then be archived", async () => {
    const { id: nightId } = await setup.saveShift(ctx, night);
    await emp.createEmployee(ctx, { ...job, firstName: "Aman" });
    const general = (await setup.listShifts(ctx)).find((s) => s.isDefault)!;
    await expect(setup.setShiftArchived(ctx, general.id, true)).rejects.toThrow(
      "Make another shift the default",
    );
    await setup.setDefaultShift(ctx, nightId);
    const after = await setup.listShifts(ctx);
    expect(after.find((s) => s.isDefault)).toMatchObject({ name: "Night", employeeCount: 1 });
    await setup.setShiftArchived(ctx, general.id, true);
  });

  it("won't archive a shift people are on, or save a duplicate name", async () => {
    const { id } = await setup.saveShift(ctx, night);
    const a = await emp.createEmployee(ctx, { ...job, firstName: "Aman" });
    await setup.updateEmployeeWorkSetup(ctx, a.id, {
      workMode: "office",
      wfhDays: [],
      shiftId: id,
    });
    await expect(setup.setShiftArchived(ctx, id, true)).rejects.toThrow("1 person is on");
    await expect(setup.saveShift(ctx, { ...night, name: "night" })).rejects.toMatchObject({
      field: "name",
    });
  });

  it("picking the default shift for someone stores 'no own shift'", async () => {
    const general = (await setup.listShifts(ctx))[0]!;
    const a = await emp.createEmployee(ctx, { ...job, firstName: "Aman" });
    await setup.updateEmployeeWorkSetup(ctx, a.id, {
      workMode: "hybrid",
      wfhDays: [4, 5],
      shiftId: general.id,
    });
    const saved = await scoped(ctx).findById(Employee, a.id).lean();
    expect(saved).toMatchObject({ workMode: "hybrid", wfhDays: [4, 5], shiftId: null });
  });
});

describe("holidays", () => {
  it("adds national holidays once, lists by year, and holidays can be branch-specific", async () => {
    expect(await setup.addNationalHolidays(ctx, 2027)).toBe(3);
    expect(await setup.addNationalHolidays(ctx, 2027)).toBe(0);
    const { id: branchId } = await org.saveOrgItem(ctx, "branch", {
      name: "Ludhiana",
      code: null,
      state: "PB",
      city: "Ludhiana",
      address: null,
      isHeadOffice: true,
    });
    await setup.saveHoliday(ctx, {
      date: "2027-11-08",
      name: "Diwali",
      branchIds: [branchId],
      optional: false,
    });
    const list = await setup.listHolidays(ctx, 2027);
    expect(list.map((h) => h.name)).toEqual([
      "Republic Day",
      "Independence Day",
      "Gandhi Jayanti",
      "Diwali",
    ]);
    expect(list[3]!.branches).toEqual([{ id: branchId, name: "Ludhiana" }]);
    expect(await setup.listHolidays(ctx, 2026)).toEqual([]);
  });

  it("refuses unknown branches and same-day duplicates; deletes are audited", async () => {
    await expect(
      setup.saveHoliday(ctx, {
        date: "2027-03-22",
        name: "Holi",
        branchIds: [new Types.ObjectId().toHexString()],
        optional: false,
      }),
    ).rejects.toThrow(DomainError);
    const { id } = await setup.saveHoliday(ctx, {
      date: "2027-03-22",
      name: "Holi",
      branchIds: [],
      optional: false,
    });
    await expect(
      setup.saveHoliday(ctx, { date: "2027-03-22", name: "Holi", branchIds: [], optional: true }),
    ).rejects.toMatchObject({ field: "name" });
    await setup.deleteHoliday(ctx, id);
    const actions = (await scoped(ctx).find(AuditLog, { entityType: "holiday" }).lean()).map(
      (a) => a.action,
    );
    expect(actions.sort()).toEqual(["holiday.created", "holiday.deleted"]);
  });
});

describe("settings and branch locations", () => {
  it("defaults until saved, then the saved values", async () => {
    expect(await setup.getAttendanceSettings(ctx)).toEqual({
      paidDaysBasis: "calendar",
      lateMarks: { enabled: false, perHalfDay: 3 },
      sandwichRule: false,
      wfhLimitPerMonth: null,
      optionalHolidayQuota: 2,
      timesheets: { mode: "wfh_field", categories: expect.arrayContaining(["Test drives"]) },
    });
    const next = {
      paidDaysBasis: "fixed_26" as const,
      lateMarks: { enabled: true, perHalfDay: 3 },
      sandwichRule: true,
      wfhLimitPerMonth: 8,
      optionalHolidayQuota: 2,
      timesheets: { mode: "everyone" as const, categories: ["Showroom", "Calls"] },
    };
    await setup.saveAttendanceSettings(ctx, next);
    expect(await setup.getAttendanceSettings(ctx)).toEqual(next);
  });

  it("sets and clears a branch's office location", async () => {
    const { id } = await org.saveOrgItem(ctx, "branch", {
      name: "Ludhiana",
      code: null,
      state: "PB",
      city: "Ludhiana",
      address: null,
      isHeadOffice: true,
    });
    const geo = { lat: 30.901, lng: 75.8573, radiusM: 200, mode: "flag" as const };
    await setup.setBranchLocation(ctx, id, geo);
    expect((await setup.listBranchLocations(ctx))[0]!.geo).toEqual(geo);
    await setup.setBranchLocation(ctx, id, null);
    expect((await setup.listBranchLocations(ctx))[0]!.geo).toBeNull();
  });
});
