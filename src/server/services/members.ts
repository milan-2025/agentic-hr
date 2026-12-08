import "server-only";
import { Types } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { assignableRoles, can, canChangeRole } from "@/lib/auth/rbac";
import { ROLE_LABELS, roleSchema, type Role } from "@/lib/auth/roles";
import { generateToken, hashToken, INVITE_TTL_MS } from "@/lib/auth/tokens";
import { connectDb } from "@/lib/db/connect";
import { Company, Invite, Membership, User } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { sendEmail } from "@/lib/email/send";
import { inviteMessage } from "@/lib/email/templates";
import { env } from "@/lib/env";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";
import { linkLoginToEmployee } from "./portal-access";

export { INVITE_TTL_MS };

export type MemberRow = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  isYou: boolean;
  joinedAt: Date;
};

export type InviteRow = {
  inviteId: string;
  email: string;
  role: Role;
  expiresAt: Date;
  expired: boolean;
};

export async function listMembers(ctx: TenantContext): Promise<MemberRow[]> {
  await connectDb();
  const db = scoped(ctx);
  const memberships = await db.find(Membership, { status: "active" }).lean();
  const users = await User.find({ _id: { $in: memberships.map((m) => m.userId) } }).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const order: Record<Role, number> = {
    owner: 0,
    hr_admin: 1,
    payroll_admin: 2,
    manager: 3,
    employee: 4,
  };
  return memberships
    .map((m) => {
      const u = byId.get(String(m.userId));
      return {
        membershipId: String(m._id),
        userId: String(m.userId),
        name: u?.name ?? "Unknown user",
        email: u?.email ?? "",
        role: roleSchema.parse(m.role),
        isYou: String(m.userId) === String(ctx.userId),
        joinedAt: m.createdAt,
      };
    })
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
}

export async function listPendingInvites(
  ctx: TenantContext,
  now: Date = new Date(),
): Promise<InviteRow[]> {
  await connectDb();
  const rows = await scoped(ctx)
    .find(Invite, { acceptedAt: null, revokedAt: null })
    .sort({ createdAt: -1 })
    .lean();
  return rows.map((i) => ({
    inviteId: String(i._id),
    email: i.email,
    role: roleSchema.parse(i.role),
    expiresAt: i.expiresAt,
    expired: i.expiresAt <= now,
  }));
}

/** Creates (or re-sends) an invite. Returns the raw token (only ever emailed). */
export async function inviteMember(
  ctx: TenantContext,
  input: { email: string; role: Role },
  now: Date = new Date(),
): Promise<string> {
  if (!can(ctx.role, "members:invite")) throw new ForbiddenError();
  if (!assignableRoles(ctx.role).includes(input.role)) {
    throw new ForbiddenError(`You can't invite someone as ${ROLE_LABELS[input.role]}.`);
  }
  await connectDb();
  const email = input.email.toLowerCase();
  const db = scoped(ctx);

  const existingUser = await User.findOne({ email }).lean();
  if (existingUser) {
    const member = await db.findOne(Membership, { userId: existingUser._id, status: "active" });
    if (member) throw new DomainError("This person is already a member.", "email");
  }

  const raw = generateToken();
  await withTransaction(async (session) => {
    // Only one live invite per email: revoke older pending ones.
    await db.updateMany(
      Invite,
      { email, acceptedAt: null, revokedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    const invite = await db.create(
      Invite,
      {
        email,
        role: input.role,
        tokenHash: hashToken(raw),
        expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
      },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "member.invited",
        entityType: "invite",
        entityId: String(invite._id),
        after: { email, role: input.role },
      },
      { session },
    );
  });

  const inviter = await User.findById(ctx.userId).lean();
  await sendEmail(
    inviteMessage(
      email,
      inviter?.name ?? "Your admin",
      ctx.companyName,
      ROLE_LABELS[input.role],
      new URL(`/invite/${raw}`, env().NEXTAUTH_URL).toString(),
    ),
  );
  return raw;
}

export async function revokeInvite(
  ctx: TenantContext,
  inviteId: string,
  now: Date = new Date(),
): Promise<void> {
  if (!can(ctx.role, "members:invite")) throw new ForbiddenError();
  if (!Types.ObjectId.isValid(inviteId)) throw new DomainError("Invite not found.");
  await connectDb();
  await withTransaction(async (session) => {
    const res = await scoped(ctx).updateOne(
      Invite,
      { _id: inviteId, acceptedAt: null, revokedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    if (res.modifiedCount === 0) throw new DomainError("Invite not found or already used.");
    await writeAudit(
      ctx,
      { action: "member.invite_revoked", entityType: "invite", entityId: inviteId },
      { session },
    );
  });
}

export type InvitePreview =
  | {
      status: "valid";
      companyName: string;
      companySlug: string;
      email: string;
      role: Role;
    }
  | { status: "invalid" | "expired" | "used" };

type InviteDoc = NonNullable<Awaited<ReturnType<typeof findInviteDoc>>>;

/** System lookup (the visitor isn't a member yet). */
function findInviteDoc(filter: { tokenHash: string } | { _id: Types.ObjectId }) {
  return Invite.findOne(filter).setOptions({ skipTenantGuard: true });
}

async function describeInvite(invite: InviteDoc | null, now: Date): Promise<InvitePreview> {
  if (!invite || invite.revokedAt) return { status: "invalid" };
  if (invite.acceptedAt) return { status: "used" };
  if (invite.expiresAt <= now) return { status: "expired" };
  const company = await Company.findById(invite.companyId).lean();
  if (!company) return { status: "invalid" };
  return {
    status: "valid",
    companyName: company.name,
    companySlug: company.slug,
    email: invite.email,
    role: roleSchema.parse(invite.role),
  };
}

/** Looks up an invite by the raw token from the emailed link. */
export async function previewInvite(raw: string, now: Date = new Date()): Promise<InvitePreview> {
  if (!raw || raw.length > 100) return { status: "invalid" };
  await connectDb();
  return describeInvite(await findInviteDoc({ tokenHash: hashToken(raw) }), now);
}

export type PendingInviteForUser = {
  inviteId: string;
  companyName: string;
  role: Role;
};

/**
 * Live invites addressed to this (verified) email, so someone who signed up without the
 * link, or with Google, still sees their invite on /home.
 */
export async function listInvitesForEmail(
  email: string,
  now: Date = new Date(),
): Promise<PendingInviteForUser[]> {
  await connectDb();
  const invites = await Invite.find({
    email: email.toLowerCase(),
    acceptedAt: null,
    revokedAt: null,
    expiresAt: { $gt: now },
  })
    .setOptions({ skipTenantGuard: true })
    .lean();
  if (invites.length === 0) return [];
  const companies = await Company.find({ _id: { $in: invites.map((i) => i.companyId) } }).lean();
  const nameBy = new Map(companies.map((c) => [String(c._id), c.name]));
  return invites
    .filter((i) => nameBy.has(String(i.companyId)))
    .map((i) => ({
      inviteId: String(i._id),
      companyName: nameBy.get(String(i.companyId))!,
      role: roleSchema.parse(i.role),
    }));
}

/**
 * Accepts an invite (from the emailed link) for the signed-in user. The user's email must
 * match the invited email, so a forwarded/leaked link can't be used by someone else.
 */
export async function acceptInvite(
  user: { id: Types.ObjectId; email: string },
  raw: string,
  now: Date = new Date(),
): Promise<{ slug: string }> {
  if (!raw || raw.length > 100) throw new DomainError("This invite link is invalid.");
  await connectDb();
  return acceptLoadedInvite(user, await findInviteDoc({ tokenHash: hashToken(raw) }), now);
}

/** Accepts by id from /home. Safe because the invite's email must equal the user's email. */
export async function acceptInviteById(
  user: { id: Types.ObjectId; email: string },
  inviteId: string,
  now: Date = new Date(),
): Promise<{ slug: string }> {
  if (!Types.ObjectId.isValid(inviteId)) throw new DomainError("Invite not found.");
  await connectDb();
  return acceptLoadedInvite(user, await findInviteDoc({ _id: new Types.ObjectId(inviteId) }), now);
}

async function acceptLoadedInvite(
  user: { id: Types.ObjectId; email: string },
  invite: InviteDoc | null,
  now: Date,
): Promise<{ slug: string }> {
  const preview = await describeInvite(invite, now);
  if (!invite || preview.status !== "valid") {
    throw new DomainError(
      preview.status === "expired"
        ? "This invite has expired. Ask your admin to send a new one."
        : "This invite link is invalid or has already been used.",
    );
  }
  if (preview.email !== user.email.toLowerCase()) {
    throw new DomainError(
      `This invite was sent to ${preview.email}. Log in with that email to accept it.`,
    );
  }
  const role = preview.role;
  const ctx: TenantContext = {
    companyId: invite.companyId,
    companySlug: preview.companySlug,
    companyName: preview.companyName,
    userId: user.id,
    role,
  };

  await withTransaction(async (session) => {
    const db = scoped(ctx);
    const claimed = await db.updateOne(
      Invite,
      { _id: invite._id, acceptedAt: null, revokedAt: null },
      { $set: { acceptedAt: now, acceptedBy: user.id } },
      { session },
    );
    if (claimed.modifiedCount === 0) throw new DomainError("This invite was already used.");

    const existing = await db.findOne(Membership, { userId: user.id }, { session });
    if (existing?.status === "active" && invite.employeeId) {
      // Already in the company (e.g. a manager): a portal invite only links their employee
      // record; it never lowers their role to "employee".
    } else if (existing) {
      // Re-joining (e.g. previously removed): reactivate with the invited role.
      await db.updateOne(
        Membership,
        { _id: existing._id },
        { $set: { status: "active", role } },
        { session },
      );
    } else {
      await db.create(Membership, { userId: user.id, role }, { session });
    }
    if (invite.employeeId) {
      await linkLoginToEmployee(ctx, invite.employeeId, user.id, session);
    }
    await writeAudit(
      ctx,
      {
        action: "member.joined",
        entityType: "membership",
        entityId: String(user.id),
        after: { role },
        meta: { inviteId: String(invite._id) },
      },
      { session },
    );
  });
  return { slug: preview.companySlug };
}

async function activeOwnerCount(ctx: TenantContext): Promise<number> {
  return scoped(ctx).countDocuments(Membership, { role: "owner", status: "active" });
}

export async function changeMemberRole(
  ctx: TenantContext,
  membershipId: string,
  to: Role,
): Promise<void> {
  if (!Types.ObjectId.isValid(membershipId)) throw new DomainError("Member not found.");
  await connectDb();
  const db = scoped(ctx);
  const target = await db.findById(Membership, membershipId);
  if (!target || target.status !== "active") throw new DomainError("Member not found.");
  const from = roleSchema.parse(target.role);
  if (from === to) return;
  if (!canChangeRole(ctx.role, from, to)) throw new ForbiddenError();
  if (from === "owner" && (await activeOwnerCount(ctx)) <= 1) {
    throw new DomainError("A company needs at least one owner. Make someone else owner first.");
  }
  await withTransaction(async (session) => {
    await db.updateOne(Membership, { _id: target._id }, { $set: { role: to } }, { session });
    await writeAudit(
      ctx,
      {
        action: "member.role_changed",
        entityType: "membership",
        entityId: String(target.userId),
        before: { role: from },
        after: { role: to },
      },
      { session },
    );
  });
}

export async function removeMember(ctx: TenantContext, membershipId: string): Promise<void> {
  if (!Types.ObjectId.isValid(membershipId)) throw new DomainError("Member not found.");
  if (!can(ctx.role, "members:manage")) throw new ForbiddenError();
  await connectDb();
  const db = scoped(ctx);
  const target = await db.findById(Membership, membershipId);
  if (!target || target.status !== "active") throw new DomainError("Member not found.");
  const role = roleSchema.parse(target.role);
  if (!assignableRoles(ctx.role).includes(role)) throw new ForbiddenError();
  if (role === "owner" && (await activeOwnerCount(ctx)) <= 1) {
    throw new DomainError("You can't remove the only owner.");
  }
  await withTransaction(async (session) => {
    await db.updateOne(
      Membership,
      { _id: target._id },
      { $set: { status: "disabled" } },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "member.removed",
        entityType: "membership",
        entityId: String(target.userId),
        before: { role },
      },
      { session },
    );
  });
}
