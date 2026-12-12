import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AttendanceDay, AttendanceImport, AuditLog, Company, Employee } from "@/lib/db/models";
import type { AttendanceImportPayload, ImportRecord } from "@/lib/attendance/import";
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
const att = await import("@/server/services/attendance");
const req = await import("@/server/services/attendance-requests");
const imp = await import("@/server/services/attendance-import");
const emp = await import("@/server/services/employees");

const job = { dateOfJoining: "2026-04-01", employmentType: "full_time", status: "active" } as const;
const at = (hhmm: string, date: string) => new Date(`${date}T${hhmm}:00+05:30`);
const MON = "2026-12-07";
const TUE = "2026-12-08";
const NOW = at("12:00", "2026-12-12");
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

async function staff(firstName: string, extra: Record<string, unknown> = {}) {
  const { id } = await emp.createEmployee(owner, { ...job, firstName });
  const userId = new Types.ObjectId();
  await scoped(owner).updateOne(Employee, { _id: id }, { $set: { userId, ...extra } });
  const e = await scoped(owner).findById(Employee, id).lean();
  const ctx: TenantContext = { ...owner, userId, role: "employee" };
  return { id, code: e!.employeeCode, ctx };
}

const payload = (records: ImportRecord[], fileName = "machine.csv"): AttendanceImportPayload => ({
  fileName,
  format: "punches",
  columns: { person: "AC-No", dateTime: "Time" },
  records,
});

async function day(id: string, date: string) {
  return scoped(owner)
    .findOne(AttendanceDay, { employeeId: new Types.ObjectId(id), date })
    .lean();
}
async function status(id: string, date: string) {
  const map = await att.resolvedRange(owner, [new Types.ObjectId(id)], date, date, NOW);
  return map.get(id)![0]!.status;
}

describe("preview and import", () => {
  it("matches by machine ID or code, previews without saving, then imports", async () => {
    const ritu = await staff("Ritu", { biometricId: "107" });
    const aman = await staff("Aman");
    const records: ImportRecord[] = [
      [2, "00107", MON, "09:31", ""],
      [3, "00107", MON, "09:32", ""], // pressed twice
      [4, "00107", MON, "18:40", ""],
      [5, aman.code, MON, "09:50", ""],
      [6, aman.code, MON, "18:05", ""],
      [7, "999", MON, "09:00", ""],
    ];

    const preview = await imp.previewAttendanceImport(owner, payload(records), NOW);
    expect(preview).toMatchObject({
      from: MON,
      to: MON,
      people: 2,
      unknown: [{ person: "999", rows: 1 }],
      stats: { days: 2, punches: 4, newDays: 2 },
    });
    expect(await scoped(owner).countDocuments(AttendanceDay, {})).toBe(0);

    const res = await imp.runAttendanceImport(owner, payload(records), NOW);
    expect(res.stats.days).toBe(2);
    const d = await day(ritu.id, MON);
    expect(d!.punches.map((p) => [p.kind, p.source])).toEqual([
      ["in", "import"],
      ["out", "import"],
    ]);
    expect(String(d!.punches[0]!.importId)).toBe(res.importId);
    expect(await status(ritu.id, MON)).toBe("present");
    expect(await status(aman.id, MON)).toBe("present");

    const record = await scoped(owner).findById(AttendanceImport, res.importId).lean();
    expect(record).toMatchObject({ fileName: "machine.csv", days: 2, punches: 4, people: 2 });
    expect(record!.unknownIds).toEqual(["999"]);
    expect(await imp.savedImportColumns(owner)).toEqual({ person: "AC-No", dateTime: "Time" });
    const audit = await scoped(owner).findOne(AuditLog, { action: "attendance.imported" }).lean();
    expect(audit).toBeTruthy();
  });

  it("a re-import replaces the earlier import and keeps phone check-ins", async () => {
    const ritu = await staff("Ritu", { biometricId: "107" });
    await att.punch(ritu.ctx, "in", null, null, at("09:20", TUE));
    await imp.runAttendanceImport(owner, payload([[2, "107", MON, "09:30", ""]], "first.csv"), NOW);

    const second = payload([
      [2, "107", MON, "09:45", ""],
      [3, "107", MON, "18:30", ""],
      [4, "107", TUE, "18:10", "out"],
    ]);
    const preview = await imp.previewAttendanceImport(owner, second, NOW);
    expect(preview.stats).toMatchObject({ days: 2, replacedDays: 1, mergedDays: 1, newDays: 0 });
    await imp.runAttendanceImport(owner, second, NOW);

    const mon = await day(ritu.id, MON);
    expect(mon!.punches.map((p) => p.at.toISOString())).toEqual([
      at("09:45", MON).toISOString(),
      at("18:30", MON).toISOString(),
    ]);
    const tue = await day(ritu.id, TUE);
    expect(tue!.punches.map((p) => [p.kind, p.source])).toEqual([
      ["in", "web"],
      ["out", "import"],
    ]);
    expect(await status(ritu.id, TUE)).toBe("present");
  });

  it("never touches a day a manager marked or a correction fixed", async () => {
    const ritu = await staff("Ritu", { biometricId: "107" });
    await att.markDay(owner, ritu.id, MON, "absent", "Was not at work", at("20:00", MON));
    await att.punch(ritu.ctx, "in", null, null, at("09:30", TUE));
    const { id: rid } = await req.createRequest(
      ritu.ctx,
      { kind: "regularize", date: TUE, inTime: "09:30", outTime: "18:30", reason: "Forgot" },
      at("10:00", "2026-12-09"),
    );
    await req.decideRequest(owner, rid, true, null, at("11:00", "2026-12-09"));

    const records: ImportRecord[] = [
      [2, "107", MON, "09:30", ""],
      [3, "107", MON, "18:30", ""],
      [4, "107", TUE, "10:00", ""],
      [5, "107", TUE, "17:00", ""],
    ];
    const preview = await imp.previewAttendanceImport(owner, payload(records), NOW);
    expect(preview.stats).toMatchObject({ days: 0, skippedMarked: 1, skippedCorrected: 1 });
    await expect(imp.runAttendanceImport(owner, payload(records), NOW)).rejects.toThrow(
      DomainError,
    );
    expect(await status(ritu.id, MON)).toBe("absent");
    expect((await day(ritu.id, TUE))!.punches.some((p) => p.source === "import")).toBe(false);
  });

  it("skips future punches and days before joining, as issues", async () => {
    await staff("Ritu", { biometricId: "107" });
    const preview = await imp.previewAttendanceImport(
      owner,
      payload([
        [2, "107", "2026-03-30", "09:30", ""],
        [3, "107", "2026-12-13", "09:30", ""],
        [4, "107", MON, "09:30", ""],
      ]),
      NOW,
    );
    expect(preview.issues.map((i) => i.row)).toEqual([2, 3]);
    expect(preview.stats.days).toBe(1);
  });
});

describe("undo", () => {
  it("removes only that import's punches, once", async () => {
    const ritu = await staff("Ritu", { biometricId: "107" });
    await att.punch(ritu.ctx, "in", null, null, at("09:20", TUE));
    const { importId } = await imp.runAttendanceImport(
      owner,
      payload([
        [2, "107", MON, "09:30", ""],
        [3, "107", MON, "18:30", ""],
        [4, "107", TUE, "18:10", "out"],
      ]),
      NOW,
    );

    expect(await imp.undoAttendanceImport(owner, importId, NOW)).toEqual({ days: 2 });
    expect((await day(ritu.id, MON))!.punches).toHaveLength(0);
    expect((await day(ritu.id, TUE))!.punches.map((p) => p.source)).toEqual(["web"]);
    await expect(imp.undoAttendanceImport(owner, importId, NOW)).rejects.toThrow("already undone");

    const [row] = await imp.listAttendanceImports(owner);
    expect(row!.undoneAt).toEqual(NOW);
    expect(
      await scoped(owner).countDocuments(AuditLog, { action: "attendance.import_undone" }),
    ).toBe(1);
  });
});

describe("machine IDs and permissions", () => {
  it("links an unknown ID to an employee, once per ID", async () => {
    const ritu = await staff("Ritu");
    const aman = await staff("Aman");
    expect((await imp.peopleWithoutMachineId(owner)).map((p) => p.name)).toEqual(["Aman", "Ritu"]);

    await imp.linkMachineId(owner, ritu.id, "00107");
    expect((await scoped(owner).findById(Employee, ritu.id).lean())!.biometricId).toBe("107");
    await expect(imp.linkMachineId(owner, aman.id, "107")).rejects.toThrow("already has");

    const preview = await imp.previewAttendanceImport(
      owner,
      payload([[2, "107", MON, "09:30", ""]]),
      NOW,
    );
    expect(preview.unknown).toEqual([]);
    expect(preview.stats.days).toBe(1);
  });

  it("only HR and the owner can import", async () => {
    const ritu = await staff("Ritu", { biometricId: "107" });
    const p = payload([[2, "107", MON, "09:30", ""]]);
    for (const role of ["employee", "manager", "payroll_admin"] as const) {
      const ctx = { ...ritu.ctx, role };
      await expect(imp.previewAttendanceImport(ctx, p, NOW)).rejects.toThrow(ForbiddenError);
      await expect(imp.runAttendanceImport(ctx, p, NOW)).rejects.toThrow(ForbiddenError);
    }
    const hr = { ...owner, userId: new Types.ObjectId(), role: "hr_admin" as const };
    expect((await imp.runAttendanceImport(hr, p, NOW)).stats.days).toBe(1);
  });
});
