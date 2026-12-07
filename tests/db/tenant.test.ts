import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { writeAudit } from "@/lib/audit";
import { AuditLog, Company, Membership, User } from "@/lib/db/models";
import { AuditLogImmutableError } from "@/lib/db/models/audit-log";
import { TenantGuardError } from "@/lib/db/plugins/tenant";
import { scoped, type TenantContext } from "@/lib/tenant";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

async function makeTenant(slug: string): Promise<TenantContext> {
  const user = await User.create({ email: `${slug}@example.com`, name: slug });
  const company = await Company.create({ name: slug, slug, state: "PB", createdBy: user._id });
  return {
    companyId: company._id,
    companySlug: slug,
    companyName: slug,
    userId: user._id,
    role: "owner",
  };
}

describe("tenant guard (defence in depth)", () => {
  it("throws when a tenant query has no companyId", async () => {
    await expect(Membership.find({ role: "owner" })).rejects.toBeInstanceOf(TenantGuardError);
    await expect(Membership.updateMany({}, { role: "employee" })).rejects.toBeInstanceOf(
      TenantGuardError,
    );
    await expect(Membership.deleteMany({})).rejects.toBeInstanceOf(TenantGuardError);
  });

  it("throws on aggregate without a leading companyId $match", async () => {
    await expect(Membership.aggregate([{ $match: {} }])).rejects.toBeInstanceOf(TenantGuardError);
  });

  it("allows explicit system lookups with skipTenantGuard", async () => {
    await expect(
      Membership.find({ userId: new Types.ObjectId() }).setOptions({ skipTenantGuard: true }),
    ).resolves.toEqual([]);
  });

  it("rejects documents without companyId", async () => {
    await expect(
      Membership.create({ userId: new Types.ObjectId(), role: "owner" }),
    ).rejects.toThrow(/companyId/);
  });
});

describe("scoped() helpers", () => {
  it("only ever returns the current company's documents", async () => {
    const a = await makeTenant("acme-motors");
    const b = await makeTenant("bharat-autos");
    await scoped(a).create(Membership, { userId: a.userId, role: "owner" });
    await scoped(b).create(Membership, { userId: b.userId, role: "owner" });

    const rows = await scoped(a).find(Membership).lean();
    expect(rows).toHaveLength(1);
    expect(String(rows[0]?.companyId)).toBe(String(a.companyId));
  });

  it("ignores a companyId smuggled into the filter", async () => {
    const a = await makeTenant("acme-motors");
    const b = await makeTenant("bharat-autos");
    await scoped(b).create(Membership, { userId: b.userId, role: "owner" });

    const rows = await scoped(a).find(Membership, { companyId: b.companyId }).lean();
    expect(rows).toHaveLength(0);
  });

  it("forces companyId and createdBy on create, even if the caller passes others", async () => {
    const a = await makeTenant("acme-motors");
    const b = await makeTenant("bharat-autos");
    const evil = { userId: a.userId, role: "owner", companyId: b.companyId } as unknown as {
      userId: Types.ObjectId;
      role: "owner";
    };
    const doc = await scoped(a).create(Membership, evil);
    expect(String(doc.companyId)).toBe(String(a.companyId));
    expect(String(doc.createdBy)).toBe(String(a.userId));
  });

  it("cannot update or delete another company's document", async () => {
    const a = await makeTenant("acme-motors");
    const b = await makeTenant("bharat-autos");
    const bRow = await scoped(b).create(Membership, { userId: b.userId, role: "owner" });

    const upd = await scoped(a).updateOne(Membership, { _id: bRow._id }, { role: "employee" });
    expect(upd.matchedCount).toBe(0);
    const del = await scoped(a).deleteOne(Membership, { _id: bRow._id });
    expect(del.deletedCount).toBe(0);
    expect(await scoped(a).findById(Membership, bRow._id)).toBeNull();
  });

  it("strips companyId from updates so a document can't be moved to another tenant", async () => {
    const a = await makeTenant("acme-motors");
    const b = await makeTenant("bharat-autos");
    const row = await scoped(a).create(Membership, { userId: a.userId, role: "owner" });
    await scoped(a).updateOne(
      Membership,
      { _id: row._id },
      { $set: { companyId: b.companyId, role: "hr_admin" } },
    );
    const after = await scoped(a).findById(Membership, row._id).lean();
    expect(String(after?.companyId)).toBe(String(a.companyId));
    expect(after?.role).toBe("hr_admin");
  });

  it("scopes aggregate pipelines", async () => {
    const a = await makeTenant("acme-motors");
    const b = await makeTenant("bharat-autos");
    await scoped(a).create(Membership, { userId: a.userId, role: "owner" });
    await scoped(b).create(Membership, { userId: b.userId, role: "owner" });
    const res = await scoped(a).aggregate<{ companyId: Types.ObjectId }, { n: number }>(
      Membership,
      [{ $count: "n" }],
    );
    expect(res).toEqual([{ n: 1 }]);
  });
});

describe("audit log", () => {
  it("writes an audit row scoped to the company", async () => {
    const a = await makeTenant("acme-motors");
    await writeAudit(a, { action: "company.created", entityType: "company" });
    const logs = await scoped(a).find(AuditLog).lean();
    expect(logs).toHaveLength(1);
    expect(logs[0]?.action).toBe("company.created");
    expect(String(logs[0]?.actorUserId)).toBe(String(a.userId));
  });

  it("is append-only", async () => {
    const a = await makeTenant("acme-motors");
    await writeAudit(a, { action: "company.created", entityType: "company" });
    await expect(
      scoped(a).updateOne(AuditLog, {}, { action: "member.removed" }),
    ).rejects.toBeInstanceOf(AuditLogImmutableError);
    await expect(scoped(a).deleteOne(AuditLog, {})).rejects.toBeInstanceOf(AuditLogImmutableError);
  });

  it("rolls back with the transaction it was written in", async () => {
    const a = await makeTenant("acme-motors");
    await expect(
      mongoose.connection.transaction(async (session) => {
        await writeAudit(a, { action: "payroll.locked", entityType: "payrollRun" }, { session });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await scoped(a).countDocuments(AuditLog)).toBe(0);
  });
});
