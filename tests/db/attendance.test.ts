import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AttendanceDay, AuditLog, Company, Employee, Membership } from "@/lib/db/models";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";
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
const emp = await import("@/server/services/employees");
const org = await import("@/server/services/org");

const job = { dateOfJoining: "2026-04-01", employmentType: "full_time", status: "active" } as const;
const OFFICE = { lat: 30.901, lng: 75.8573 };
/** Monday 7 Dec 2026. IST = UTC + 5:30, so 09:30 IST is 04:00Z. */
const MON = "2026-12-07";
const at = (hhmmIst: string, date = MON) => new Date(`${date}T${hhmmIst}:00+05:30`);
const near = { ...OFFICE, accuracyM: 12 };
const far = { lat: OFFICE.lat + 0.01, lng: OFFICE.lng, accuracyM: 12 }; // ~1.1 km north

let owner: TenantContext;
let branchId: string;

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
  ({ id: branchId } = await org.saveOrgItem(owner, "branch", {
    name: "Ludhiana",
    code: null,
    state: "PB",
    city: "Ludhiana",
    address: null,
    isHeadOffice: true,
  }));
  await setup.setBranchLocation(owner, branchId, { ...OFFICE, radiusM: 200, mode: "flag" });
});

/** An employee with their own login, in the Ludhiana branch. */
async function staff(
  firstName: string,
  role: TenantContext["role"] = "employee",
  extra: Record<string, unknown> = {},
): Promise<{ id: string; ctx: TenantContext }> {
  const { id } = await emp.createEmployee(owner, { ...job, firstName });
  const userId = new Types.ObjectId();
  await scoped(owner).updateOne(
    Employee,
    { _id: id },
    { $set: { userId, branchId: new Types.ObjectId(branchId), ...extra } },
  );
  return { id, ctx: { ...owner, userId, role } };
}

async function dayDoc(employeeId: string, date = MON) {
  return scoped(owner).findOne(AttendanceDay, { employeeId, date }).lean();
}

describe("check in / out", () => {
  it("inside the office: no review; a full day is Present", async () => {
    const { id, ctx } = await staff("Aman");
    const r = await att.punch(ctx, "in", near, "1.2.3.4", at("09:32"));
    expect(r).toMatchObject({ kind: "in", flagged: false, message: "Checked in" });

    const today = await att.myToday(ctx, at("12:00"));
    expect(today).toMatchObject({ date: MON, mode: "office", checkedIn: true, geofenced: true });
    expect(today!.day.status).toBe("in_progress");

    await att.punch(ctx, "out", near, null, at("18:35"));
    const month = await att.myMonth(ctx, "2026-12", at("20:00"));
    const d = month!.days.find((x) => x.date === MON)!;
    expect(d).toMatchObject({ status: "present", lop: 0, lateMinutes: 0 });
    const doc = await dayDoc(id);
    expect(doc!.punches[0]!.location).toMatchObject({ result: "inside", accuracyM: 12 });
    expect(doc!.review?.state ?? "none").toBe("none");
  });

  it("can't check in twice, or check out before checking in", async () => {
    const { ctx } = await staff("Aman");
    await expect(att.punch(ctx, "out", near, null, at("09:00"))).rejects.toThrow(DomainError);
    await att.punch(ctx, "in", near, null, at("09:30"));
    await expect(att.punch(ctx, "in", near, null, at("09:31"))).rejects.toThrow(
      /already checked in/,
    );
  });

  it("flag mode: 1 km away is recorded but sent for review; the manager approves it once", async () => {
    const { id, ctx } = await staff("Aman");
    const r = await att.punch(ctx, "in", far, null, at("09:30"));
    expect(r.flagged).toBe(true);
    expect(r.message).toMatch(/1\.1 km from Ludhiana.*review/);
    expect((await dayDoc(id))!.review!.state).toBe("pending");

    const reviews = await att.pendingReviews(owner);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({
      employeeId: id,
      date: MON,
      result: "outside",
      distance: "1.1 km",
    });

    await att.decideReview(owner, id, MON, true, null, at("11:00"));
    expect((await dayDoc(id))!.review!.state).toBe("approved");
    await expect(att.decideReview(owner, id, MON, false, null, at("11:01"))).rejects.toThrow(
      /Already decided/,
    );
    expect(await att.pendingReviews(owner)).toHaveLength(0);
  });

  it("a rejected outside check-in counts as absent with loss of pay", async () => {
    const { id, ctx } = await staff("Aman");
    await att.punch(ctx, "in", far, null, at("09:30"));
    await att.punch(ctx, "out", far, null, at("18:30"));
    await att.decideReview(owner, id, MON, false, "Was not at the showroom", at("20:00"));
    const d = (await att.myMonth(ctx, "2026-12", at("21:00")))!.days.find((x) => x.date === MON)!;
    expect(d).toMatchObject({ status: "absent", lop: 1 });
  });

  it("strict mode refuses a check-in from outside and stores nothing", async () => {
    await setup.setBranchLocation(owner, branchId, { ...OFFICE, radiusM: 200, mode: "strict" });
    const { id, ctx } = await staff("Aman");
    await expect(att.punch(ctx, "in", far, null, at("09:30"))).rejects.toThrow(
      /only allowed at the office/,
    );
    await expect(att.punch(ctx, "in", null, null, at("09:30"))).rejects.toThrow(/location/);
    expect(await dayDoc(id)).toBeNull();
  });

  it("a hybrid employee's WFH weekday stores no location, even if the phone sends one", async () => {
    const { id, ctx } = await staff("Ritu", "employee", { workMode: "hybrid", wfhDays: [1] });
    const r = await att.punch(ctx, "in", far, null, at("09:30"));
    expect(r.flagged).toBe(false);
    const doc = await dayDoc(id);
    expect(doc!.mode).toBe("wfh");
    expect(doc!.punches[0]!.location ?? null).toBeNull();
    expect((await att.myToday(ctx, at("10:00")))!.wantsLocation).toBe(false);
  });

  it("field staff: location is kept but never checked against the office", async () => {
    const { id, ctx } = await staff("Karan", "employee", { workMode: "field" });
    const r = await att.punch(ctx, "in", far, null, at("09:30"));
    expect(r.flagged).toBe(false);
    expect((await dayDoc(id))!.punches[0]!.location).toMatchObject({ result: "not_checked" });
  });
});

describe("manager corrections", () => {
  it("HR marks a missed day as present with a reason; it's audited and can be cleared", async () => {
    const { id, ctx } = await staff("Aman");
    await att.markDay(owner, id, MON, "present", "Biometric was down", at("20:00"));
    let d = (await att.myMonth(ctx, "2026-12", at("21:00")))!.days.find((x) => x.date === MON)!;
    expect(d).toMatchObject({ status: "present", overridden: true, lop: 0 });
    const log = await scoped(owner).findOne(AuditLog, { action: "attendance.marked" }).lean();
    expect(log!.meta).toMatchObject({ date: MON, reason: "Biometric was down" });

    await att.markDay(owner, id, MON, null, "Marked by mistake", at("20:05"));
    d = (await att.myMonth(ctx, "2026-12", at("09:00", "2026-12-08")))!.days.find(
      (x) => x.date === MON,
    )!;
    expect(d).toMatchObject({ status: "absent", overridden: false, lop: 1 });
  });

  it("refuses future days and days before joining", async () => {
    const { id } = await staff("Aman");
    await expect(
      att.markDay(owner, id, "2026-12-08", "present", "x x x", at("20:00")),
    ).rejects.toThrow(/hasn't happened/);
    await expect(
      att.markDay(owner, id, "2026-03-31", "present", "x x x", at("20:00")),
    ).rejects.toThrow(/weren't employed/);
  });

  it("a manager can correct their team, but not themselves or other teams; employees can't at all", async () => {
    const boss = await staff("Neha", "manager");
    const report = await staff("Aman", "employee", { managerId: new Types.ObjectId(boss.id) });
    const other = await staff("Ritu");
    await att.markDay(boss.ctx, report.id, MON, "half_day", "Left early, informed", at("20:00"));
    await expect(
      att.markDay(boss.ctx, boss.id, MON, "present", "self", at("20:00")),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      att.markDay(boss.ctx, other.id, MON, "present", "nope", at("20:00")),
    ).rejects.toThrow(/isn't in your team/);
    await expect(
      att.markDay(report.ctx, report.id, MON, "present", "self", at("20:00")),
    ).rejects.toThrow(ForbiddenError);
    const rows = await att.teamDay(boss.ctx, MON, at("21:00"));
    expect(rows.map((r) => r.name)).toEqual(["Aman"]);
    expect(rows[0]!.day.status).toBe("half_day");
  });
});

describe("owner's own attendance", () => {
  it("a lone owner may fix their own day; once there's an HR admin, HR does it", async () => {
    const { id } = await emp.createEmployee(owner, { ...job, firstName: "Rajesh" });
    await scoped(owner).updateOne(Employee, { _id: id }, { $set: { userId: owner.userId } });

    await att.markDay(owner, id, MON, "present", "Was at the bank all day", at("20:00"));
    const log = await scoped(owner).findOne(AuditLog, { action: "attendance.marked" }).lean();
    expect(String(log!.actorUserId)).toBe(String(owner.userId)); // self-approval is visible

    await scoped(owner).create(Membership, { userId: new Types.ObjectId(), role: "hr_admin" });
    await expect(
      att.markDay(owner, id, MON, "absent", "Changed my mind", at("20:05")),
    ).rejects.toThrow(/your own/);
  });
});

describe("requests", () => {
  it("forgot to check out: the approved correction replaces the day's punches", async () => {
    const { id, ctx } = await staff("Aman");
    await att.punch(ctx, "in", near, null, at("09:35"));
    const now = at("10:00", "2026-12-08");
    expect((await att.myMonth(ctx, "2026-12", now))!.days.find((x) => x.date === MON)!.status).toBe(
      "missing_punch",
    );

    const { id: rid } = await req.createRequest(
      ctx,
      {
        kind: "regularize",
        date: MON,
        inTime: "09:35",
        outTime: "18:40",
        reason: "Forgot to check out",
      },
      now,
    );
    await expect(
      req.createRequest(
        ctx,
        { kind: "regularize", date: MON, inTime: "09:35", outTime: "18:40", reason: "again" },
        now,
      ),
    ).rejects.toThrow(/already asked/);
    expect((await req.listPendingRequests(owner)).map((r) => r.id)).toEqual([rid]);

    await req.decideRequest(owner, rid, true, null, now);
    const doc = await dayDoc(id);
    expect(doc!.punches.map((p) => [p.kind, p.source])).toEqual([
      ["in", "manual"],
      ["out", "manual"],
    ]);
    expect((await att.myMonth(ctx, "2026-12", now))!.days.find((x) => x.date === MON)!.status).toBe(
      "present",
    );
    await expect(req.decideRequest(owner, rid, false, null, now)).rejects.toThrow(
      /already decided/,
    );
    expect(
      await scoped(owner).countDocuments(AuditLog, { action: "attendance.request_decided" }),
    ).toBe(1);
  });

  it("an approved WFH day skips the office location check", async () => {
    const { id, ctx } = await staff("Aman");
    const { id: rid } = await req.createRequest(
      ctx,
      { kind: "wfh", date: MON, reason: "Plumber visit at home" },
      at("09:00", "2026-12-05"),
    );
    await req.decideRequest(owner, rid, true, null, at("10:00", "2026-12-05"));
    const r = await att.punch(ctx, "in", far, null, at("09:30"));
    expect(r.flagged).toBe(false);
    expect((await dayDoc(id))!.mode).toBe("wfh");
  });

  it("date windows: no corrections for the future; WFH up to 60 days ahead only", async () => {
    const { ctx } = await staff("Aman");
    const now = at("10:00");
    await expect(
      req.createRequest(
        ctx,
        {
          kind: "regularize",
          date: "2026-12-08",
          inTime: "09:30",
          outTime: "18:30",
          reason: "xyz",
        },
        now,
      ),
    ).rejects.toThrow(/passed/);
    await expect(
      req.createRequest(ctx, { kind: "wfh", date: "2027-03-01", reason: "xyz" }, now),
    ).rejects.toThrow(/60 days ahead/);
  });

  it("the employee can cancel their own pending request; nobody decides their own", async () => {
    const boss = await staff("Neha", "manager");
    const { id: rid } = await req.createRequest(
      boss.ctx,
      { kind: "on_duty", date: MON, reason: "Customer visits in Khanna" },
      at("09:00"),
    );
    await expect(req.decideRequest(boss.ctx, rid, true, null, at("09:10"))).rejects.toThrow(
      /your own/,
    );
    await req.cancelMyRequest(boss.ctx, rid);
    expect((await req.listMyRequests(boss.ctx))[0]!.status).toBe("cancelled");
    await expect(req.cancelMyRequest(boss.ctx, rid)).rejects.toThrow(/pending/);
  });
});
