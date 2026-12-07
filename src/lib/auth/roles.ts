import { z } from "zod";

export const ROLES = ["owner", "hr_admin", "payroll_admin", "manager", "employee"] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  hr_admin: "HR admin",
  payroll_admin: "Payroll admin",
  manager: "Manager",
  employee: "Employee",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Full access, including billing and approving payroll.",
  hr_admin: "Manages employees, attendance, leave and invites.",
  payroll_admin: "Prepares payroll for the owner to approve; edits salary & commission rules.",
  manager: "Sees their team, approves leave and sales.",
  employee: "Sees only their own payslips, attendance and sales.",
};
