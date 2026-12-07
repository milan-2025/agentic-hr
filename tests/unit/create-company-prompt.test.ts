import { describe, expect, it } from "vitest";
import { createCompanyPrompt, showCreateInSwitcher } from "@/lib/create-company-prompt";

describe("createCompanyPrompt", () => {
  it("is primary for a brand-new user with no invites", () => {
    expect(createCompanyPrompt({ hasPendingInvites: false, roles: [] })).toBe("primary");
  });

  it("is subtle when the user has a pending invite", () => {
    expect(createCompanyPrompt({ hasPendingInvites: true, roles: [] })).toBe("subtle");
    expect(createCompanyPrompt({ hasPendingInvites: true, roles: ["owner"] })).toBe("subtle");
  });

  it("is subtle for people who are only employees", () => {
    expect(createCompanyPrompt({ hasPendingInvites: false, roles: ["employee"] })).toBe("subtle");
    expect(createCompanyPrompt({ hasPendingInvites: false, roles: ["employee", "employee"] })).toBe(
      "subtle",
    );
  });

  it("is primary for owners, admins and managers", () => {
    for (const role of ["owner", "hr_admin", "payroll_admin", "manager"] as const) {
      expect(createCompanyPrompt({ hasPendingInvites: false, roles: [role, "employee"] })).toBe(
        "primary",
      );
    }
  });
});

describe("showCreateInSwitcher", () => {
  it("hides the option from employee-only members", () => {
    expect(showCreateInSwitcher(["employee"])).toBe(false);
  });
  it("shows it if the person has any non-employee role", () => {
    expect(showCreateInSwitcher(["employee", "manager"])).toBe(true);
    expect(showCreateInSwitcher(["owner"])).toBe(true);
  });
});
