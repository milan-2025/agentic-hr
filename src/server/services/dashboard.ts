import "server-only";
import { connectDb } from "@/lib/db/connect";
import { Company, Invite, Membership } from "@/lib/db/models";
import { scoped, type TenantContext } from "@/lib/tenant";

export type DashboardStats = {
  members: number;
  pendingInvites: number;
  /** Whole days left in the trial (null if not on trial). */
  trialDaysLeft: number | null;
};

export async function getDashboardStats(
  ctx: TenantContext,
  now: Date = new Date(),
): Promise<DashboardStats> {
  await connectDb();
  const db = scoped(ctx);
  const [members, pendingInvites, company] = await Promise.all([
    db.countDocuments(Membership, { status: "active" }),
    db.countDocuments(Invite, { acceptedAt: null, revokedAt: null, expiresAt: { $gt: now } }),
    Company.findById(ctx.companyId).lean(),
  ]);
  const trialEndsAt = company?.plan?.tier === "trial" ? company.plan.trialEndsAt : null;
  const trialDaysLeft = trialEndsAt
    ? Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / 86_400_000))
    : null;
  return { members, pendingInvites, trialDaysLeft };
}
