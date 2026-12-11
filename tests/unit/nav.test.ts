import { describe, expect, it } from "vitest";
import { activeNavKey, buildNav } from "@/lib/nav";

const keys = (role: Parameters<typeof buildNav>[0]) =>
  buildNav(role, "acme")
    .groups.flatMap((g) => g.items)
    .map((i) => i.key);

describe("buildNav", () => {
  it("employees get the five self-service tabs and nothing else", () => {
    const nav = buildNav("employee", "acme");
    expect(nav.mode).toBe("employee");
    expect(nav.tabs.map((t) => t.label)).toEqual([
      "Home",
      "Attendance",
      "Payslips",
      "Sales",
      "Profile",
    ]);
    expect(nav.homeHref).toBe("/acme/me");
    expect(keys("employee")).not.toContain("payroll");
  });

  it("owner sees every admin section", () => {
    expect(keys("owner")).toEqual([
      "dashboard",
      "me",
      "me-attendance",
      "me-payslips",
      "me-sales",
      "me-profile",
      "employees",
      "attendance",
      "leave",
      "payroll",
      "sales",
      "rules",
      "recruitment",
      "organisation",
      "attendance-setup",
      "members",
      "settings",
    ]);
  });

  it("manager sees team-facing items but not payroll, rules or members", () => {
    const k = keys("manager");
    expect(k).toEqual(expect.arrayContaining(["dashboard", "employees", "attendance", "leave"]));
    expect(k).not.toContain("payroll");
    expect(k).not.toContain("rules");
    expect(k).not.toContain("members");
  });

  it("payroll_admin sees payroll and rules but not recruitment or company settings", () => {
    const k = keys("payroll_admin");
    expect(k).toEqual(expect.arrayContaining(["payroll", "rules", "sales"]));
    expect(k).not.toContain("recruitment");
    expect(k).not.toContain("settings");
  });

  it("hr_admin can't edit salary rules", () => {
    expect(keys("hr_admin")).not.toContain("rules");
  });

  it("a manager also gets their own pages, right after the dashboard", () => {
    const nav = buildNav("manager", "acme");
    expect(nav.groups.map((g) => g.label).slice(0, 2)).toEqual(["Overview", "My space"]);
    expect(nav.groups[1]!.items.map((i) => [i.label, i.href])).toEqual([
      ["My home", "/acme/me"],
      ["My attendance", "/acme/me/attendance"],
      ["My payslips", "/acme/me/payslips"],
      ["My sales", "/acme/me/sales"],
      ["My profile", "/acme/me/profile"],
    ]);
    expect(activeNavKey(nav, "/acme/me/attendance")).toBe("me-attendance");
  });

  it("no My space for an owner who isn't on the payroll", () => {
    const nav = buildNav("owner", "acme", { hasEmployeeRecord: false });
    expect(nav.groups.map((g) => g.label)).not.toContain("My space");
  });

  it("builds tenant-prefixed hrefs", () => {
    const items = buildNav("owner", "sharma-motors").groups.flatMap((g) => g.items);
    expect(items.every((i) => i.href.startsWith("/sharma-motors/"))).toBe(true);
  });
});

describe("activeNavKey", () => {
  const nav = buildNav("owner", "acme");
  it("prefers the most specific match", () => {
    expect(activeNavKey(nav, "/acme/settings/members")).toBe("members");
    expect(activeNavKey(nav, "/acme/settings")).toBe("settings");
  });
  it("matches nested pages", () => {
    expect(activeNavKey(nav, "/acme/payroll/2026-11")).toBe("payroll");
  });
  it("doesn't match on a shared prefix", () => {
    expect(activeNavKey(nav, "/acme/payrollx")).toBeNull();
  });
});
