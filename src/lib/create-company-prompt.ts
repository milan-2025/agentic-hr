import type { Role } from "@/lib/auth/roles";

/**
 * How prominently to offer "create a company". Invited staff (especially salespeople) should
 * be steered to join their employer, not set up an empty company of their own by mistake.
 *
 *   "primary" → a full button (new users, or people who already run/manage a company)
 *   "subtle"  → a small text link for the rare person who really is starting a business
 */
export type CreateCompanyPrompt = "primary" | "subtle";

export function createCompanyPrompt(opts: {
  hasPendingInvites: boolean;
  roles: Role[];
}): CreateCompanyPrompt {
  if (opts.hasPendingInvites) return "subtle";
  if (opts.roles.length > 0 && opts.roles.every((r) => r === "employee")) return "subtle";
  return "primary";
}

/** The in-app company switcher offers "Create a company" only to non-employee members. */
export function showCreateInSwitcher(roles: Role[]): boolean {
  return roles.some((r) => r !== "employee");
}
