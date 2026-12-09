import "server-only";
import type { Types } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { roleSchema, type Role } from "@/lib/auth/roles";
import { connectDb } from "@/lib/db/connect";
import { Company, Membership } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { ensureDefaultShift } from "./attendance-setup";
import type { StateCode } from "@/lib/india/states";
import { scoped, type TenantContext } from "@/lib/tenant";
import { defaultCodePrefix } from "@/lib/employees/code";
import { slugify } from "@/lib/tenant/slug";
import { DomainError } from "@/server/errors";

export type CreateCompanyInput = { name: string; slug: string; state: StateCode };

const TRIAL_DAYS = 14;

/** Creates a company and makes the creator its owner, atomically, with an audit entry. */
export async function createCompany(
  user: { id: Types.ObjectId },
  input: CreateCompanyInput,
  now: Date = new Date(),
): Promise<{ slug: string }> {
  await connectDb();
  if (await Company.exists({ slug: input.slug })) {
    throw new DomainError("That web address is taken. Try another.", "slug");
  }
  try {
    return await withTransaction(async (session) => {
      const [company] = await Company.create(
        [
          {
            name: input.name,
            slug: input.slug,
            state: input.state,
            states: [input.state],
            createdBy: user.id,
            employeeCode: { prefix: defaultCodePrefix(input.name), nextNumber: 1 },
            plan: {
              tier: "trial",
              trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000),
            },
          },
        ],
        { session },
      );
      if (!company) throw new Error("Company not created");
      const ctx: TenantContext = {
        companyId: company._id,
        companySlug: company.slug,
        companyName: company.name,
        userId: user.id,
        role: "owner",
      };
      await scoped(ctx).create(Membership, { userId: user.id, role: "owner" }, { session });
      await ensureDefaultShift(ctx, session);
      await writeAudit(
        ctx,
        {
          action: "company.created",
          entityType: "company",
          entityId: String(company._id),
          after: { name: company.name, slug: company.slug, state: company.state },
        },
        { session },
      );
      return { slug: company.slug };
    });
  } catch (err) {
    // Lost a race for the slug (unique index).
    if ((err as { code?: number }).code === 11000) {
      throw new DomainError("That web address is taken. Try another.", "slug");
    }
    throw err;
  }
}

/** First free slug based on the company name: sharma-motors, sharma-motors-2, ... */
export async function suggestSlug(name: string): Promise<string> {
  await connectDb();
  const base = slugify(name) || "company";
  const padded = base.length < 3 ? `${base}-co` : base;
  for (let i = 1; i < 50; i++) {
    const candidate = i === 1 ? padded : `${padded.slice(0, 36)}-${i}`;
    if (!(await Company.exists({ slug: candidate }))) return candidate;
  }
  return `${padded.slice(0, 30)}-${Date.now().toString(36)}`;
}

export type MyCompany = { slug: string; name: string; role: Role };

/** Companies the user belongs to (system lookup by user, across tenants). */
export async function listMyCompanies(userId: Types.ObjectId): Promise<MyCompany[]> {
  await connectDb();
  const memberships = await Membership.find({ userId, status: "active" })
    .setOptions({ skipTenantGuard: true })
    .lean();
  if (memberships.length === 0) return [];
  const companies = await Company.find({ _id: { $in: memberships.map((m) => m.companyId) } })
    .sort({ name: 1 })
    .lean();
  const roleBy = new Map(memberships.map((m) => [String(m.companyId), m.role]));
  return companies.map((c) => ({
    slug: c.slug,
    name: c.name,
    role: roleSchema.parse(roleBy.get(String(c._id))),
  }));
}
