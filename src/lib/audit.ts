import type { ClientSession, Types } from "mongoose";
import { AuditLog } from "@/lib/db/models/audit-log";
import type { TenantContext } from "@/lib/tenant";

/**
 * Actions that MUST be audited (CLAUDE.md §6 rule 13). Extend as features land.
 * Naming: <entity>.<verb>
 */
export const AUDIT_ACTIONS = [
  "company.created",
  "company.updated",
  "member.invited",
  "member.invite_revoked",
  "member.joined",
  "member.role_changed",
  "member.removed",
  "org.created",
  "org.updated",
  "org.archived",
  "org.restored",
  "employee.created",
  "employee.updated",
  "employee.sensitive_viewed",
  "employee.verified",
  "employee.imported",
  "employee.portal_invited",
  "employee.login_linked",
  "employee.portal_access_removed",
  "onboarding.link_sent",
  "onboarding.link_revoked",
  "onboarding.submitted",
  "shift.created",
  "shift.updated",
  "shift.archived",
  "shift.restored",
  "shift.default_changed",
  "holiday.created",
  "holiday.updated",
  "holiday.deleted",
  "attendance.settings_updated",
  "attendance.marked",
  "attendance.review_decided",
  "attendance.request_decided",
  "attendance.imported",
  "attendance.import_undone",
  "timesheet.decided",
  "branch.location_updated",
  "document.uploaded",
  "document.deleted",
  "rule.created",
  "rule.updated",
  "salary.changed",
  "payroll.approved",
  "payroll.locked",
  "adjustment.created",
  "export.generated",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntry = {
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  meta?: Record<string, unknown>;
};

/** Append an audit row. Pass the transaction session when auditing inside a transaction. */
export async function writeAudit(
  ctx: TenantContext,
  entry: AuditEntry,
  opts: { session?: ClientSession } = {},
): Promise<void> {
  await appendAudit(ctx.companyId, ctx.userId, entry, opts);
}

/**
 * Lower level: audit an action that has no logged-in member behind it (e.g. an employee
 * filling in their onboarding link). `actorUserId` null = not a user; say who in `meta.via`.
 */
export async function appendAudit(
  companyId: Types.ObjectId,
  actorUserId: Types.ObjectId | null,
  entry: AuditEntry,
  opts: { session?: ClientSession } = {},
): Promise<void> {
  const row = new AuditLog({
    companyId,
    createdBy: actorUserId,
    actorUserId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    meta: entry.meta ?? null,
  });
  await row.save({ session: opts.session });
}

/** Many audit rows in one round trip (bulk operations like an Excel import). */
export async function writeAuditMany(
  ctx: TenantContext,
  entries: AuditEntry[],
  opts: { session?: ClientSession } = {},
): Promise<void> {
  if (entries.length === 0) return;
  await AuditLog.insertMany(
    entries.map((entry) => ({
      companyId: ctx.companyId,
      createdBy: ctx.userId,
      actorUserId: ctx.userId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
      meta: entry.meta ?? null,
    })),
    { session: opts.session },
  );
}
