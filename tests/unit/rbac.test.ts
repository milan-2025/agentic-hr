import { describe, expect, it } from "vitest";
import { assignableRoles, can, canChangeRole, PERMISSIONS } from "@/lib/auth/rbac";
import { ROLES } from "@/lib/auth/roles";

describe("RBAC matrix", () => {
  it("owner has every permission", () => {
    for (const p of PERMISSIONS) expect(can("owner", p)).toBe(true);
  });

  it("employee can only see and edit their own record", () => {
    const allowed = PERMISSIONS.filter((p) => can("employee", p));
    expect(allowed).toEqual(["self:read", "self:write"]);
  });

  it("every role can use self-service, but only HR-side roles change other people", () => {
    for (const r of ROLES) {
      expect(can(r, "self:read"), r).toBe(true);
      expect(can(r, "self:write"), r).toBe(true);
    }
    expect(ROLES.filter((r) => can(r, "employees:write"))).toEqual(["owner", "hr_admin"]);
  });

  it("only the owner can approve + lock payroll (maker-checker)", () => {
    const approvers = ROLES.filter((r) => can(r, "payroll:approve"));
    expect(approvers).toEqual(["owner"]);
  });

  it("payroll_admin prepares payroll but cannot approve it", () => {
    expect(can("payroll_admin", "payroll:run")).toBe(true);
    expect(can("payroll_admin", "payroll:approve")).toBe(false);
  });

  it("only owner and payroll_admin can edit salary/commission rules", () => {
    expect(ROLES.filter((r) => can(r, "rules:write"))).toEqual(["owner", "payroll_admin"]);
  });

  it("managers cannot see the full employee list or payroll", () => {
    expect(can("manager", "employees:read")).toBe(false);
    expect(can("manager", "payroll:read")).toBe(false);
    expect(can("manager", "team:read")).toBe(true);
  });
});

describe("role assignment", () => {
  it("owner can assign any role", () => {
    expect(assignableRoles("owner")).toEqual(ROLES);
  });

  it("hr_admin cannot create owners or payroll admins", () => {
    expect(assignableRoles("hr_admin")).not.toContain("owner");
    expect(assignableRoles("hr_admin")).not.toContain("payroll_admin");
  });

  it("hr_admin cannot demote an owner", () => {
    expect(canChangeRole("hr_admin", "owner", "employee")).toBe(false);
  });

  it("hr_admin can promote employee to manager", () => {
    expect(canChangeRole("hr_admin", "employee", "manager")).toBe(true);
  });

  it("roles without members:manage cannot change anyone", () => {
    expect(canChangeRole("payroll_admin", "employee", "manager")).toBe(false);
    expect(canChangeRole("manager", "employee", "employee")).toBe(false);
  });
});
