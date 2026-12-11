import { expect, test } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, isDesktop, login } from "./helpers";

test.describe("admin shell", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, LOGINS.hr);
    await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  });

  test("navigates to Members and lists the team", async ({ page }) => {
    if (isDesktop(page)) {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Members" })
        .click();
    } else {
      await page.getByRole("button", { name: "Open menu" }).click();
      const drawer = page.getByRole("dialog");
      await drawer.getByRole("link", { name: "Members" }).click();
      await expect(drawer).toBeHidden(); // drawer closes after navigating
    }
    await page.waitForURL(`**/${DEMO_SLUG}/settings/members`);
    await expect(page.getByRole("heading", { level: 1, name: "Members" })).toBeVisible();
    await expect(page.getByText("Rajesh Sharma").first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("company switcher offers Create a company to admins", async ({ page }) => {
    test.skip(!isDesktop(page), "switcher lives in the desktop sidebar");
    await page.getByRole("button", { name: /Switch company/ }).click();
    await expect(page.getByRole("menuitem", { name: "Create a company" })).toBeVisible();
  });

  test("desktop sidebar collapse is remembered after reload", async ({ page }) => {
    test.skip(!isDesktop(page), "sidebar is desktop-only");
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();
  });
});

test.describe("employee self-service", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, LOGINS.employee);
    await page.waitForURL(`**/${DEMO_SLUG}/me`);
  });

  test("uses bottom tabs on mobile and has no horizontal scroll", async ({ page }) => {
    test.skip(isDesktop(page), "bottom tabs are mobile/tablet only");
    const tabs = page.getByRole("navigation", { name: "Tabs" });
    await expect(tabs).toBeVisible();
    await tabs.getByRole("link", { name: "Payslips" }).click();
    await page.waitForURL(`**/${DEMO_SLUG}/me/payslips`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("company switcher does not offer Create a company", async ({ page }) => {
    test.skip(!isDesktop(page), "switcher lives in the desktop sidebar");
    await page.getByRole("button", { name: /Switch company/ }).click();
    await expect(page.getByRole("menuitem", { name: /Demo Motors/ })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Create a company" })).toHaveCount(0);
  });

  test("cannot open admin payroll", async ({ page }) => {
    await page.goto(`/${DEMO_SLUG}/payroll`);
    await expect(page.getByRole("heading", { name: "You don't have access" })).toBeVisible();
  });
});

test("a manager reaches their own attendance and payslips from the menu", async ({ page }) => {
  await login(page, "gurpreet@demo-motors.test");
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  const menu = async () => {
    if (isDesktop(page)) return page.getByRole("navigation", { name: "Main" });
    await page.getByRole("button", { name: "Open menu" }).click();
    return page.getByRole("dialog");
  };
  await (await menu()).getByRole("link", { name: "My attendance" }).click();
  await page.waitForURL(`**/${DEMO_SLUG}/me/attendance`);
  await expect(page.getByRole("heading", { name: /^Today,/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Check (in|out)$/ })).toBeVisible();

  await (await menu()).getByRole("link", { name: "My payslips" }).click();
  await page.waitForURL(`**/${DEMO_SLUG}/me/payslips`);
  await expectNoHorizontalOverflow(page);
});
