import { expect, test } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

// Read-only on purpose: doesn't add rows to the shared demo company on every run.
// Create/archive/duplicate rules are covered by tests/db/org-employees.test.ts.

test("HR sees the seeded structure and gets validation in the add dialog", async ({ page }) => {
  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await page.goto(`/${DEMO_SLUG}/settings/organisation`);
  await expect(page.getByRole("heading", { level: 1, name: "Organisation" })).toBeVisible();
  await expect(page.getByText("Ludhiana", { exact: true })).toBeVisible();
  await expect(page.getByText("Head office")).toBeVisible();

  await page.getByRole("tab", { name: /Designations/ }).click();
  await expect(page.getByText("Sales Executive", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Add designation" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Add designation" }).click();
  await expect(dialog.getByText("At least 2 characters")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expectNoHorizontalOverflow(page);
});

test("employees cannot open organisation settings", async ({ page }) => {
  await login(page, LOGINS.employee);
  await page.waitForURL(`**/${DEMO_SLUG}/me`);
  await page.goto(`/${DEMO_SLUG}/settings/organisation`);
  await expect(page.getByRole("heading", { name: "You don't have access" })).toBeVisible();
});
