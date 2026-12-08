import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Company, EmployeeDocument } from "@/lib/db/models";
import type { TenantContext } from "@/lib/tenant";
import type { DocActor } from "@/server/services/documents";
import { setupTestDb } from "../helpers/mongo";
import { vi } from "vitest";

setupTestDb();

const objects = vi.hoisted(() => new Map<string, { size: number; contentType: string }>());
vi.mock("@/lib/storage", () => ({
  storage: () => ({
    kind: "local",
    presignUpload: async (key: string, contentType: string) => ({
      url: `https://uploads.test/${key}`,
      method: "PUT",
      headers: { "content-type": contentType },
    }),
    presignDownload: async (key: string) => `https://uploads.test/${key}?signed`,
    head: async (key: string) => objects.get(key) ?? null,
    remove: async (key: string) => void objects.delete(key),
  }),
}));

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString("base64");
});

const { createCompany } = await import("@/server/services/company");
const emp = await import("@/server/services/employees");
const q = await import("@/server/services/employee-queries");
const docs = await import("@/server/services/documents");

const job = { dateOfJoining: "2026-04-01", employmentType: "full_time", status: "active" } as const;
const bank = { holderName: "X", ifsc: "HDFC0001234", accountNumber: "50100123456789" };
let owner: TenantContext;

beforeEach(async () => {
  objects.clear();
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

const asEmployee = (userId: Types.ObjectId): TenantContext => ({
  ...owner,
  userId,
  role: "employee",
});

async function upload(actor: DocActor, employeeId: string, type = "photo") {
  const { documentId } = await docs.requestUpload(actor, employeeId, {
    type: type as "photo",
    fileName: `${type}.jpg`,
    contentType: "image/jpeg",
    size: 1000,
  });
  const row = await EmployeeDocument.findOne({ companyId: actor.companyId, _id: documentId });
  objects.set(row!.storageKey, { size: 1000, contentType: "image/jpeg" });
  await docs.confirmUpload(actor, employeeId, documentId);
  return documentId;
}

describe("getMyProfile", () => {
  it("returns the signed-in person's own record, in full, for any role", async () => {
    const userId = new Types.ObjectId();
    const me = await emp.createEmployee(owner, {
      ...job,
      firstName: "Aman",
      userId,
      statutory: { pan: "ABCDE1234F", taxRegime: "new" },
      bank,
    });
    const profile = await q.getMyProfile(asEmployee(userId));
    expect(profile).toMatchObject({ id: me.id, access: "self" });
    expect(profile!.statutory?.panLast4).toBe("234F");
    expect(profile!.bank?.accountLast4).toBe("6789");
  });

  it("never tells an employee who else shares their bank account (that's an HR check)", async () => {
    const userId = new Types.ObjectId();
    await emp.createEmployee(owner, { ...job, firstName: "Aman", userId, bank });
    const other = await emp.createEmployee(owner, { ...job, firstName: "Ritu", bank });
    expect((await q.getMyProfile(asEmployee(userId)))!.bank!.sharedWith).toEqual([]);
    // HR does see it.
    const hrView = await q.getEmployeeProfile(owner, other.id);
    expect(hrView!.bank!.sharedWith.map((s) => s.name)).toEqual(["Aman"]);
  });

  it("is null when the login isn't linked to an employee", async () => {
    expect(await q.getMyProfile(asEmployee(new Types.ObjectId()))).toBeNull();
  });

  it("an employee still can't open anyone else's profile", async () => {
    const userId = new Types.ObjectId();
    await emp.createEmployee(owner, { ...job, firstName: "Aman", userId });
    const other = await emp.createEmployee(owner, { ...job, firstName: "Ritu" });
    expect(await q.getEmployeeProfile(asEmployee(userId), other.id)).toBeNull();
  });
});

describe("self-service documents", () => {
  it("an employee uploads to their own record and may remove only their own uploads", async () => {
    const userId = new Types.ObjectId();
    const me = await emp.createEmployee(owner, { ...job, firstName: "Aman", userId });
    const self: DocActor = { kind: "self", companyId: owner.companyId, userId };
    const hr: DocActor = { kind: "member", companyId: owner.companyId, userId: owner.userId };

    const mine = await upload(self, me.id, "photo");
    const fromHr = await upload(hr, me.id, "offer_letter");
    const list = await docs.listDocuments(owner.companyId, me.id);
    expect(list.map((d) => [d.type, d.source]).sort()).toEqual(
      [
        ["offer_letter", "hr"],
        ["photo", "self"],
      ].sort(),
    );

    await expect(docs.deleteDocument(self, me.id, fromHr)).rejects.toThrow("Only HR");
    await docs.deleteDocument(self, me.id, mine);
    expect((await docs.listDocuments(owner.companyId, me.id)).map((d) => d.id)).toEqual([fromHr]);
  });

  it("an employee edits their own personal details (audited as them)", async () => {
    const userId = new Types.ObjectId();
    const me = await emp.createEmployee(owner, { ...job, firstName: "Aman", userId });
    const ctx = asEmployee(userId);
    await emp.updateEmployeePersonal(ctx, me.id, {
      dateOfBirth: "1997-03-15",
      currentAddress: { line1: "12 Model Town", city: "Ludhiana", state: "PB", pincode: "141002" },
      permanentSameAsCurrent: true,
      permanentAddress: {},
      emergencyContact: { name: "Raj", relation: "Father", phone: "9876543210" },
    });
    const profile = await q.getMyProfile(ctx);
    expect(profile!.personal!.permanentAddress?.city).toBe("Ludhiana");
    const activity = await q.employeeActivity(owner, me.id);
    expect(activity[0]).toMatchObject({ action: "employee.updated" });
  });
});
