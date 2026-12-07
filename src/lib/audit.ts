import type { ClientSession } from "mongoose";
import { AuditLog } from "@/lib/db/models/audit-log";
import { scoped, type TenantContext } from "@/lib/tenant";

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
  await scoped(ctx).create(
    AuditLog,
    {
      actorUserId: ctx.userId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
      meta: entry.meta ?? null,
    },
    opts,
  );
}
