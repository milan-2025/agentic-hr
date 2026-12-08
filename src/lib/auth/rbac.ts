import type { Role } from "./roles";

/**
 * Permission matrix. Pure: no DB, no session. Enforced in every server action and route
 * handler via `requireMember(...)`, never only in the UI (CLAUDE.md §6 rule 11).
 */
export const PERMISSIONS = [
  "company:manage", // company profile, settings, billing
  "members:read",
  "members:invite",
  "members:manage", // change roles, remove members
  "audit:read",
  "employees:read",
  "employees:write",
  "employees:sensitive", // reveal full PAN / bank account (audited)
  "org:write", // branches, departments, designations
  "team:read", // a manager's own team
  "attendance:approve",
  "leave:approve",
  "sales:approve",
  "rules:write", // salary plans & commission rules
  "payroll:read",
  "payroll:run", // draft → checks → review
  "payroll:approve", // approve + lock
  "exports:run",
  "self:read", // own payslips, attendance, sales
  "self:write", // own contact details and own documents (never bank/PAN: HR changes those)
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  owner: ALL,
  hr_admin: new Set<Permission>([
    "members:read",
    "members:invite",
    "members:manage",
    "audit:read",
    "employees:read",
    "employees:write",
    "employees:sensitive",
    "org:write",
    "team:read",
    "attendance:approve",
    "leave:approve",
    "sales:approve",
    "payroll:read",
    "exports:run",
    "self:read",
    "self:write",
  ]),
  // Maker-checker (decided by the developer, Dec 2026): payroll_admin prepares the run
  // (draft → checks → review) but only the owner can approve + lock it.
  payroll_admin: new Set<Permission>([
    "members:read",
    "audit:read",
    "employees:read",
    "employees:sensitive",
    "rules:write",
    "sales:approve",
    "payroll:read",
    "payroll:run",
    "exports:run",
    "self:read",
    "self:write",
  ]),
  manager: new Set<Permission>([
    "team:read",
    "attendance:approve",
    "leave:approve",
    "sales:approve",
    "self:read",
    "self:write",
  ]),
  employee: new Set<Permission>(["self:read", "self:write"]),
};

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role].has(permission);
}

/** Roles each role may grant (invite as, or change someone to). */
const ASSIGNABLE: Record<Role, readonly Role[]> = {
  owner: ["owner", "hr_admin", "payroll_admin", "manager", "employee"],
  hr_admin: ["hr_admin", "manager", "employee"],
  payroll_admin: [],
  manager: [],
  employee: [],
};

export function assignableRoles(actor: Role): readonly Role[] {
  return ASSIGNABLE[actor];
}

/**
 * Can `actor` change a member whose current role is `from` to `to`?
 * Non-owners can never touch an owner, nor create one.
 */
export function canChangeRole(actor: Role, from: Role, to: Role): boolean {
  if (!can(actor, "members:manage")) return false;
  const allowed = ASSIGNABLE[actor];
  return allowed.includes(from) && allowed.includes(to);
}
