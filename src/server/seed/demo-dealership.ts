import "server-only";
import mongoose from "mongoose";
import { writeAudit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth/password";
import { Company, Membership, User } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { scoped, type TenantContext } from "@/lib/tenant";
import { createCompany } from "@/server/services/company";
import { DEMO_COMPANY, DEMO_EMAIL_DOMAIN, DEMO_PEOPLE, demoEmail } from "./demo-data";

export type SeedResult =
  | { status: "exists"; slug: string }
  | { status: "created"; slug: string; logins: { email: string; role: string; name: string }[] };

/** Every tenant collection that can hold demo-company data (extend as models land). */
const TENANT_COLLECTIONS = ["memberships", "invites", "auditlogs"] as const;

/**
 * Deletes the demo company and everything scoped to it, plus the demo users.
 * Raw collection deletes on purpose: this bypasses the append-only audit hook, which is
 * acceptable ONLY for throwaway demo data, never for real tenants.
 */
async function resetDemo(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Not connected");
  const company = await Company.findOne({ slug: DEMO_COMPANY.slug }).lean();
  if (company) {
    for (const c of TENANT_COLLECTIONS) {
      await db.collection(c).deleteMany({ companyId: company._id });
    }
    await db.collection("companies").deleteOne({ _id: company._id });
  }
  const domain = DEMO_EMAIL_DOMAIN.replace(/\./g, "\\.");
  const users = await db
    .collection("users")
    .find({ email: { $regex: `@${domain}$` } }, { projection: { _id: 1 } })
    .toArray();
  const ids = users.map((u) => u._id);
  await db.collection("authtokens").deleteMany({ userId: { $in: ids } });
  await db.collection("accounts").deleteMany({ userId: { $in: ids } });
  await db.collection("memberships").deleteMany({ userId: { $in: ids } });
  await db.collection("users").deleteMany({ _id: { $in: ids } });
}

export async function seedDemoDealership(opts: {
  password: string;
  reset?: boolean;
}): Promise<SeedResult> {
  if (opts.reset) await resetDemo();
  if (await Company.exists({ slug: DEMO_COMPANY.slug })) {
    return { status: "exists", slug: DEMO_COMPANY.slug };
  }

  const passwordHash = await hashPassword(opts.password);
  const now = new Date();
  const users = new Map<string, mongoose.Types.ObjectId>();
  for (const p of DEMO_PEOPLE) {
    const email = demoEmail(p);
    const u = await User.findOneAndUpdate(
      { email },
      {
        $set: { name: p.name, passwordHash, emailVerifiedAt: now, disabledAt: null },
        $setOnInsert: { email },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (!u) throw new Error(`Could not upsert ${email}`);
    users.set(p.handle, u._id);
  }

  const owner = DEMO_PEOPLE.find((p) => p.role === "owner");
  if (!owner) throw new Error("Demo data needs an owner");
  const ownerId = users.get(owner.handle)!;
  await createCompany({ id: ownerId }, DEMO_COMPANY);
  const company = await Company.findOne({ slug: DEMO_COMPANY.slug }).lean();
  if (!company) throw new Error("Demo company not created");

  const ctx: TenantContext = {
    companyId: company._id,
    companySlug: company.slug,
    companyName: company.name,
    userId: ownerId,
    role: "owner",
  };
  await withTransaction(async (session) => {
    const db = scoped(ctx);
    for (const p of DEMO_PEOPLE) {
      if (p.role === "owner") continue;
      const userId = users.get(p.handle)!;
      await db.create(Membership, { userId, role: p.role }, { session });
      await writeAudit(
        ctx,
        {
          action: "member.joined",
          entityType: "membership",
          entityId: String(userId),
          after: { role: p.role },
          meta: { source: "seed" },
        },
        { session },
      );
    }
  });

  return {
    status: "created",
    slug: company.slug,
    logins: DEMO_PEOPLE.map((p) => ({ email: demoEmail(p), role: p.role, name: p.name })),
  };
}
