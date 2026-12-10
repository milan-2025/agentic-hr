import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AttendanceRequest, AuditLog, Company, Employee, TimesheetWeek } from "@/lib/db/models";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@/lib/attendance/schema";
import { scoped, type TenantContext } from "@/lib/tenant";
import { ForbiddenError } from "@/server/errors";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString("base64");
});

const { createCompany } = await import("@/server/services/company");
const setup = await import("@/server/services/attendance-setup");
const att = await import("@/server/services/attendance");
const req = await import("@/server/services/attendance-requests");
const ts = await import("@/server/services/timesheets");
const emp = await import("@/server/services/employees");

const job = { dateOfJoining: "2026-04-01", employmentType: "full_time", status: "active" } as const;
// Week of Monday 7 Dec 2026. IST times.
const WEEK = "2026-12-07";
const at = (hhmm: string, date: string) => new Date(`${date}T${hhmm}:00+05:30`);
const THU = at("12:00", "2026-12-10");
const SAT = at("12:00", "2026-12-12");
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
});

async function staff(
  firstName: string,
  role: TenantContext["role"] = "employee",
  extra: Record<string, unknown> = {},
): Promise<{ id: string; ctx: TenantContext }> {
  const { id } = await emp.createEmployee(owner, { ...job, firstName });
  const userId = new Types.ObjectId();
  await scoped(owner).updateOne(Employee, { _id: id }, { $set: { userId, ...extra } });
  return { id, ctx: { ...owner, userId, role } };
}

/** Checks in (and out) on a day; no branch location, so no distance check. */
async function work(ctx: TenantContext, date: string, out = true) {
  await att.punch(ctx, "in", null, null, at("09:30", date));
  if (out) await att.punch(ctx, "out", null, null, at("18:30", date));
}

const entry = (date: string, minutes = 480) => ({
  date,
  category: "Customer visit",
  minutes,
  note: "Khanna dealers",
});

describe("which days, and when", () => {
  it("WFH & field setting: only the WFH day needs one; the week goes in from Saturday", async () => {
    const { ctx } = await staff("Ritu", "employee", { workMode: "hybrid", wfhDays: [1] });
    await work(ctx, "2026-12-07"); // Monday from home
    await work(ctx, "2026-12-08"); // Tuesday at the branch

    const week = await ts.myTimesheetWeek(ctx, "2026-12-09", THU);
    expect(week).toMatchObject({
      mode: "wfh_field",
      weekStart: WEEK,
      status: "draft",
      editable: true,
    });
    expect(week!.days.filter((d) => d.required).map((d) => d.date)).toEqual(["2026-12-07"]);
    expect(week!.problems).toEqual([{ date: "2026-12-07", message: "Add what you did" }]);

    await expect(ts.addTimesheetEntry(ctx, entry("2026-12-08"), THU)).rejects.toThrow(
      /doesn't need a timesheet/,
    );
    await expect(
      ts.addTimesheetEntry(ctx, { ...entry("2026-12-07"), category: "Golf" }, THU),
    ).rejects.toThrow(/listed activities/);
    await ts.addTimesheetEntry(ctx, entry("2026-12-07", 300), THU);
    await ts.addTimesheetEntry(ctx, { ...entry("2026-12-07", 180), category: "Paperwork" }, THU);

    await expect(ts.submitTimesheet(ctx, WEEK, THU)).rejects.toThrow(/from Saturday/);
    await ts.submitTimesheet(ctx, WEEK, SAT);
    const sent = await ts.myTimesheetWeek(ctx, WEEK, SAT);
    expect(sent).toMatchObject({ status: "submitted", editable: false, totalMinutes: 480 });
    await expect(ts.addTimesheetEntry(ctx, entry("2026-12-07"), SAT)).rejects.toThrow(
      /with your manager/,
    );
  });

  it("everyone: every worked day; an entry can be removed while it's a draft", async () => {
    await setup.saveAttendanceSettings(owner, {
      ...DEFAULT_ATTENDANCE_SETTINGS,
      timesheets: { mode: "everyone", categories: ["Customer visit"] },
    });
    const { ctx } = await staff("Aman");
    await work(ctx, "2026-12-08");
    await ts.addTimesheetEntry(ctx, entry("2026-12-08"), THU);
    let week = await ts.myTimesheetWeek(ctx, WEEK, THU);
    expect(week!.days.filter((d) => d.required).map((d) => d.date)).toEqual(["2026-12-08"]);
    const id = week!.days.find((d) => d.date === "2026-12-08")!.entries[0]!.id;
    await ts.removeTimesheetEntry(ctx, "2026-12-08", id, THU);
    week = await ts.myTimesheetWeek(ctx, WEEK, THU);
    expect(week!.totalMinutes).toBe(0);
  });

  it("switched off: nothing to fill", async () => {
    await setup.saveAttendanceSettings(owner, {
      ...DEFAULT_ATTENDANCE_SETTINGS,
      timesheets: { mode: "off", categories: ["Customer visit"] },
    });
    const { ctx } = await staff("Aman", "employee", { workMode: "remote" });
    await work(ctx, "2026-12-08");
    const week = await ts.myTimesheetWeek(ctx, WEEK, THU);
    expect(week!.days.some((d) => d.required)).toBe(false);
    await expect(ts.addTimesheetEntry(ctx, entry("2026-12-08"), THU)).rejects.toThrow(
      /switched off/,
    );
  });
});

describe("forgotten check-out", () => {
  it("the timesheet asks when they left; approving the week fixes the day", async () => {
    const boss = await staff("Neha", "manager");
    const aman = await staff("Aman", "employee", { managerId: new Types.ObjectId(boss.id) });
    await work(aman.ctx, "2026-12-08", false); // Tuesday: in, never out

    let week = await ts.myTimesheetWeek(aman.ctx, WEEK, SAT);
    const tue = week!.days.find((d) => d.date === "2026-12-08")!;
    expect(tue).toMatchObject({ required: true, missingCheckOut: true, leftAt: null });
    await ts.addTimesheetEntry(
      aman.ctx,
      { ...entry("2026-12-08"), category: "Showroom floor" },
      SAT,
    );
    await expect(ts.submitTimesheet(aman.ctx, WEEK, SAT)).rejects.toThrow(/marked in red/);

    await ts.setLeftAt(aman.ctx, "2026-12-08", "18:45", SAT);
    await ts.submitTimesheet(aman.ctx, WEEK, SAT);
    const fix = await scoped(owner).findOne(AttendanceRequest, { date: "2026-12-08" }).lean();
    expect(fix).toMatchObject({
      kind: "regularize",
      inTime: "09:30",
      outTime: "18:45",
      status: "pending",
    });

    // Shown once: inside the timesheet, not again as a separate request.
    expect(await req.listPendingRequests(boss.ctx)).toEqual([]);
    const pending = await ts.listPendingTimesheets(boss.ctx, SAT);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.days[0]).toMatchObject({ date: "2026-12-08", leftAt: "18:45" });

    await ts.decideTimesheet(boss.ctx, pending[0]!.id, true, null, SAT);
    week = await ts.myTimesheetWeek(aman.ctx, WEEK, SAT);
    expect(week!.status).toBe("approved");
    expect(week!.days.find((d) => d.date === "2026-12-08")!.day).toMatchObject({
      status: "present",
      lop: 0,
    });
    const audit = await scoped(owner).findOne(AuditLog, { action: "timesheet.decided" }).lean();
    expect(audit!.meta).toMatchObject({ weekStart: WEEK, checkOutFixes: 1 });
  });

  it("sent back: needs a comment, cancels the fix, and the employee can resend", async () => {
    const aman = await staff("Aman");
    await work(aman.ctx, "2026-12-08", false);
    await ts.addTimesheetEntry(aman.ctx, { ...entry("2026-12-08"), category: "Paperwork" }, SAT);
    await ts.setLeftAt(aman.ctx, "2026-12-08", "18:30", SAT);
    await ts.submitTimesheet(aman.ctx, WEEK, SAT);
    const [row] = await ts.listPendingTimesheets(owner, SAT);

    await expect(ts.decideTimesheet(owner, row!.id, false, null, SAT)).rejects.toThrow(
      /what to fix/,
    );
    await ts.decideTimesheet(owner, row!.id, false, "You left at 17:00, not 18:30", SAT);
    expect(
      await scoped(owner).findOne(AttendanceRequest, { date: "2026-12-08" }).lean(),
    ).toMatchObject({
      status: "cancelled",
    });
    let week = await ts.myTimesheetWeek(aman.ctx, WEEK, SAT);
    expect(week).toMatchObject({
      status: "returned",
      editable: true,
      comment: "You left at 17:00, not 18:30",
    });
    expect(week!.days.find((d) => d.date === "2026-12-08")!.day.status).toBe("missing_punch");

    await ts.setLeftAt(aman.ctx, "2026-12-08", "17:00", SAT);
    await ts.submitTimesheet(aman.ctx, WEEK, SAT);
    week = await ts.myTimesheetWeek(aman.ctx, WEEK, SAT);
    expect(week).toMatchObject({ status: "submitted", comment: null });
    const fixes = await scoped(owner)
      .find(AttendanceRequest, { date: "2026-12-08" })
      .sort({ createdAt: 1 })
      .lean();
    expect(fixes.map((f) => [f.status, f.outTime])).toEqual([
      ["cancelled", "18:30"],
      ["pending", "17:00"],
    ]);
  });
});

describe("who decides", () => {
  it("not the employee, not themselves, and only for their own team", async () => {
    const boss = await staff("Neha", "manager", { workMode: "remote" });
    const other = await staff("Ritu", "employee", { workMode: "remote" });
    for (const p of [boss, other]) {
      await work(p.ctx, "2026-12-08");
      await ts.addTimesheetEntry(p.ctx, entry("2026-12-08"), SAT);
      await ts.submitTimesheet(p.ctx, WEEK, SAT);
    }
    const all = await ts.listPendingTimesheets(owner, SAT);
    const own = all.find((x) => x.employeeId === boss.id)!;
    const theirs = all.find((x) => x.employeeId === other.id)!;
    expect(await ts.listPendingTimesheets(boss.ctx, SAT)).toEqual([]);
    await expect(ts.decideTimesheet(boss.ctx, own.id, true, null, SAT)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(ts.decideTimesheet(boss.ctx, theirs.id, true, null, SAT)).rejects.toThrow(
      /isn't in your team/,
    );
    await expect(ts.decideTimesheet(other.ctx, own.id, true, null, SAT)).rejects.toThrow(
      ForbiddenError,
    );
    await ts.decideTimesheet(owner, own.id, true, null, SAT);
    await expect(ts.decideTimesheet(owner, own.id, true, null, SAT)).rejects.toThrow(
      /already decided/,
    );
    expect(await scoped(owner).countDocuments(TimesheetWeek, { status: "approved" })).toBe(1);
  });
});
