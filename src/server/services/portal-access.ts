import "server-only";
import { Types, type ClientSession } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { can } from "@/lib/auth/rbac";
import { ROLE_LABELS, roleSchema, type Role } from "@/lib/auth/roles";
import { generateToken, hashToken, INVITE_TTL_MS } from "@/lib/auth/tokens";
import { connectDb } from "@/lib/db/connect";
import { Employee, Invite, Membership, User } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { sendEmail } from "@/lib/email/send";
import { portalInviteMessage } from "@/lib/email/templates";
import { env } from "@/lib/env";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError, ForbiddenError } from "@/server/errors";

/**
 * Portal access = an employee's own login to AgenticHR (/me: payslips, attendance, sales).
 *
 * Employees and logins are separate: many staff never log in. HR invites an employee by
 * email; the invite remembers the employee, and accepting it creates the company login
 * (role "employee") AND links it to that employee record, in one transaction.
 */
export type PortalAccess =
  | { state: "active"; email: string; role: Role; lastLoginAt: Date | null }
  | { state: "disabled"; email: string }
  | {
      state: "invited";
      inviteId: string;
      email: string;
      sentAt: Date;
      expiresAt: Date;
      expired: boolean;
      emails: string[];
    }
  | { state: "not_invited"; emails: string[] }
  | { state: "no_email" }
  | { state: "exited" };

/** Staff who have left can't be given (new) access. */
const CAN_HAVE_ACCESS = ["onboarding", "active", "notice"] as const;
export const MAX_BULK_INVITES = 100;

function oid(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new DomainError("Employee not found.");
  return new Types.ObjectId(id);
}

function assertCanInvite(ctx: TenantContext) {
  if (!can(ctx.role, "employees:write") || !can(ctx.role, "members:invite")) {
    throw new ForbiddenError();
  }
}

function emailsOf(e: { workEmail?: string | null; personalEmail?: string | null }): string[] {
  return [...new Set([e.workEmail, e.personalEmail].filter((x): x is string => Boolean(x)))];
}

export async function portalAccessStatus(
  ctx: TenantContext,
  employeeId: string,
  now: Date = new Date(),
): Promise<PortalAccess | null> {
  await connectDb();
  const db = scoped(ctx);
  const e = await db
    .findOne(Employee, { _id: oid(employeeId) })
    .select("userId workEmail personalEmail status")
    .lean();
  if (!e) return null;

  if (e.userId) {
    const [user, membership] = [
      await User.findById(e.userId).select("email lastLoginAt").lean(),
      await db.findOne(Membership, { userId: e.userId }).lean(),
    ];
    if (user && membership?.status === "active") {
      return {
        state: "active",
        email: user.email,
        role: roleSchema.parse(membership.role),
        lastLoginAt: user.lastLoginAt ?? null,
      };
    }
    return { state: "disabled", email: user?.email ?? "" };
  }
  if (!(CAN_HAVE_ACCESS as readonly string[]).includes(e.status)) return { state: "exited" };

  const emails = emailsOf(e);
  const invite = await db
    .findOne(Invite, { employeeId: e._id, acceptedAt: null, revokedAt: null })
    .sort({ createdAt: -1 })
    .lean();
  if (invite) {
    return {
      state: "invited",
      inviteId: String(invite._id),
      email: invite.email,
      sentAt: invite.createdAt as Date,
      expiresAt: invite.expiresAt,
      expired: invite.expiresAt <= now,
      emails,
    };
  }
  return emails.length > 0 ? { state: "not_invited", emails } : { state: "no_email" };
}

export type InviteResult =
  { result: "invited"; email: string; url: string } | { result: "linked"; email: string };

/**
 * Invites an employee to set up their login (or re-sends the invite). If the email already
 * belongs to an active member of this company (e.g. a manager invited from Settings), their
 * existing login is linked straight away instead.
 */
export async function inviteEmployeeToPortal(
  ctx: TenantContext,
  employeeId: string,
  input: { email?: string } = {},
  now: Date = new Date(),
): Promise<InviteResult> {
  assertCanInvite(ctx);
  await connectDb();
  const db = scoped(ctx);
  const e = await db.findOne(Employee, { _id: oid(employeeId) }).lean();
  if (!e) throw new DomainError("Employee not found.");
  if (!(CAN_HAVE_ACCESS as readonly string[]).includes(e.status)) {
    throw new DomainError("This person has left the company, so they can't be given a login.");
  }
  if (e.userId) throw new DomainError(`${e.firstName} already has a login.`);

  const emails = emailsOf(e);
  if (emails.length === 0) {
    throw new DomainError("Add a work or personal email for them first.");
  }
  const email = input.email?.toLowerCase() ?? emails[0]!;
  if (!emails.includes(email)) {
    throw new DomainError("Choose one of the emails saved on their profile.", "email");
  }

  const user = await User.findOne({ email }).lean();
  if (user) {
    const takenBy = await db.findOne(Employee, { userId: user._id }).lean();
    if (takenBy) {
      const name = [takenBy.firstName, takenBy.lastName].filter(Boolean).join(" ");
      throw new DomainError(
        `${email} is already the login of ${name} (${takenBy.employeeCode}).`,
        "email",
      );
    }
    const member = await db.findOne(Membership, { userId: user._id, status: "active" }).lean();
    if (member) {
      await withTransaction(async (session) => {
        await linkLoginToEmployee(ctx, e._id, user._id, session);
      });
      return { result: "linked", email };
    }
  }

  const raw = generateToken();
  await withTransaction(async (session) => {
    // One live invite per person and per email: older ones stop working.
    await db.updateMany(
      Invite,
      { $or: [{ email }, { employeeId: e._id }], acceptedAt: null, revokedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    const invite = await db.create(
      Invite,
      {
        email,
        role: "employee",
        employeeId: e._id,
        tokenHash: hashToken(raw),
        expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
      },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "employee.portal_invited",
        entityType: "employee",
        entityId: String(e._id),
        after: { email },
        meta: { inviteId: String(invite._id) },
      },
      { session },
    );
  });

  const url = new URL(`/invite/${raw}`, env().NEXTAUTH_URL).toString();
  await sendEmail(portalInviteMessage(email, e.firstName, ctx.companyName, url));
  return { result: "invited", email, url };
}

/**
 * Links a login to an employee record. Runs inside the caller's transaction (invite
 * acceptance, or HR linking an existing member). One login ↔ one employee per company.
 */
export async function linkLoginToEmployee(
  ctx: TenantContext,
  employeeId: Types.ObjectId,
  userId: Types.ObjectId,
  session: ClientSession,
): Promise<void> {
  const db = scoped(ctx);
  const e = await db.findOne(Employee, { _id: employeeId }, { session }).lean();
  if (!e || !(CAN_HAVE_ACCESS as readonly string[]).includes(e.status)) {
    throw new DomainError("This invite is no longer valid. Ask HR to send you a new one.");
  }
  if (e.userId) {
    if (e.userId.equals(userId)) return;
    throw new DomainError("This employee record already has a login. Please contact HR.");
  }
  const other = await db.findOne(Employee, { userId }, { session }).lean();
  if (other) {
    throw new DomainError(
      "Your login is already linked to another employee record here. Please contact HR.",
    );
  }
  await db.updateOne(Employee, { _id: employeeId }, { $set: { userId } }, { session });
  await writeAudit(
    ctx,
    {
      action: "employee.login_linked",
      entityType: "employee",
      entityId: String(employeeId),
    },
    { session },
  );
}

/** HR: cancel a pending portal invite. */
export async function cancelPortalInvite(
  ctx: TenantContext,
  employeeId: string,
  now: Date = new Date(),
): Promise<void> {
  assertCanInvite(ctx);
  await connectDb();
  const res = await scoped(ctx).updateMany(
    Invite,
    { employeeId: oid(employeeId), acceptedAt: null, revokedAt: null },
    { $set: { revokedAt: now } },
  );
  if (res.modifiedCount === 0) throw new DomainError("There's no pending invite to cancel.");
  await writeAudit(ctx, {
    action: "member.invite_revoked",
    entityType: "employee",
    entityId: employeeId,
  });
}

/**
 * HR: switch off an employee's login (e.g. they left). Their data stays; they can be
 * invited again later. HR/manager logins are managed in Settings → Members instead, so
 * this can never lock out an admin.
 */
export async function removePortalAccess(
  ctx: TenantContext,
  employeeId: string,
  now: Date = new Date(),
): Promise<void> {
  if (!can(ctx.role, "employees:write") || !can(ctx.role, "members:manage")) {
    throw new ForbiddenError();
  }
  await connectDb();
  const db = scoped(ctx);
  const e = await db.findOne(Employee, { _id: oid(employeeId) }).lean();
  if (!e?.userId) throw new DomainError("This person doesn't have a login.");
  const userId = e.userId;
  const membership = await db.findOne(Membership, { userId }).lean();
  if (membership && membership.status === "active" && membership.role !== "employee") {
    throw new DomainError(
      `${e.firstName} is a ${ROLE_LABELS[roleSchema.parse(membership.role)]}. Change their access in Settings → Members.`,
    );
  }
  await withTransaction(async (session) => {
    await db.updateOne(Employee, { _id: e._id }, { $set: { userId: null } }, { session });
    if (membership) {
      await db.updateOne(
        Membership,
        { _id: membership._id },
        { $set: { status: "disabled" } },
        { session },
      );
    }
    await db.updateMany(
      Invite,
      { employeeId: e._id, acceptedAt: null, revokedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "employee.portal_access_removed",
        entityType: "employee",
        entityId: String(e._id),
      },
      { session },
    );
  });
}

export type UninvitedRow = {
  id: string;
  name: string;
  employeeCode: string;
  email: string;
};

/** Current staff with no login and no live invite: who a bulk invite would reach. */
export async function listUninvited(
  ctx: TenantContext,
  now: Date = new Date(),
): Promise<{ ready: UninvitedRow[]; noEmail: number }> {
  await connectDb();
  const db = scoped(ctx);
  const [staff, live] = [
    await db
      .find(Employee, { userId: null, status: { $in: [...CAN_HAVE_ACCESS] } })
      .select("firstName lastName employeeCode workEmail personalEmail")
      .sort({ firstName: 1, lastName: 1 })
      .lean(),
    await db
      .find(Invite, {
        employeeId: { $ne: null },
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
      })
      .select("employeeId")
      .lean(),
  ];
  const invited = new Set(live.map((i) => String(i.employeeId)));
  const ready: UninvitedRow[] = [];
  let noEmail = 0;
  for (const e of staff) {
    if (invited.has(String(e._id))) continue;
    const email = emailsOf(e)[0];
    if (!email) {
      noEmail++;
      continue;
    }
    ready.push({
      id: String(e._id),
      name: [e.firstName, e.lastName].filter(Boolean).join(" "),
      employeeCode: e.employeeCode,
      email,
    });
  }
  return { ready, noEmail };
}

export type BulkInviteResult = {
  invited: number;
  linked: number;
  failed: { id: string; message: string }[];
};

/** Invites several employees, one by one, so one bad email doesn't stop the rest. */
export async function inviteManyToPortal(
  ctx: TenantContext,
  employeeIds: string[],
  now: Date = new Date(),
): Promise<BulkInviteResult> {
  assertCanInvite(ctx);
  const ids = [...new Set(employeeIds)];
  if (ids.length === 0) throw new DomainError("Choose at least one person.");
  if (ids.length > MAX_BULK_INVITES) {
    throw new DomainError(`You can invite up to ${MAX_BULK_INVITES} people at a time.`);
  }
  const out: BulkInviteResult = { invited: 0, linked: 0, failed: [] };
  for (const id of ids) {
    try {
      const r = await inviteEmployeeToPortal(ctx, id, {}, now);
      if (r.result === "invited") out.invited++;
      else out.linked++;
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      out.failed.push({ id, message: err.message });
    }
  }
  return out;
}
