import "server-only";
import { assertCan, requireMember } from "@/lib/auth/guards";
import type { Permission } from "@/lib/auth/rbac";
import type { TenantContext } from "@/lib/tenant";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import { errorState, type ActionState } from "./types";

/**
 * Wraps a tenant-scoped server action: resolves membership from the SESSION for the given
 * company slug, checks the permission, and maps known errors to a friendly ActionState.
 * The slug is only a lookup key; access comes from the membership, never from the client.
 */
export async function memberAction(
  rawSlug: unknown,
  permission: Permission,
  fn: (ctx: TenantContext) => Promise<ActionState>,
): Promise<ActionState> {
  const slug = slugSchema.safeParse(rawSlug);
  if (!slug.success) return errorState("Unknown company.");
  try {
    const ctx = await requireMember(slug.data);
    assertCan(ctx, permission);
    return await fn(ctx);
  } catch (err) {
    if (err instanceof ForbiddenError) return errorState(err.message);
    if (err instanceof DomainError) {
      return err.field
        ? { status: "error", message: err.message, fieldErrors: { [err.field]: [err.message] } }
        : errorState(err.message);
    }
    throw err; // includes Next's redirect()/notFound() signals
  }
}
