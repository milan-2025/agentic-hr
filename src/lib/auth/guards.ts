import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { connectDb } from "@/lib/db/connect";
import { Company, Membership } from "@/lib/db/models";
import type { TenantContext } from "@/lib/tenant";
import { ForbiddenError } from "@/server/errors";
import { can, type Permission } from "./rbac";
import { roleSchema } from "./roles";
import { requireUser } from "./session";

/**
 * Resolves the TenantContext for /<slug>/... from the SESSION (never from client input):
 * signed-in user + active membership in that company. Non-members get a 404 so company
 * slugs can't be probed. Memoised per request.
 */
export const requireMember = cache(async (slug: string): Promise<TenantContext> => {
  const user = await requireUser(`/${slug}/dashboard`);
  await connectDb();
  const company = await Company.findOne({ slug: slug.toLowerCase() }).lean();
  if (!company) notFound();
  const membership = await Membership.findOne({
    companyId: company._id,
    userId: user.id,
    status: "active",
  }).lean();
  if (!membership) notFound();
  return {
    companyId: company._id,
    companySlug: company.slug,
    companyName: company.name,
    userId: user.id,
    role: roleSchema.parse(membership.role),
  };
});

export function assertCan(ctx: TenantContext, permission: Permission): void {
  if (!can(ctx.role, permission)) throw new ForbiddenError();
}
