import { expect, test, type Page } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

async function search(page: Page, text: string) {
  const box = page.getByLabel("Search employees");
  await box.fill(text);
  await expect(page).toHaveURL((url) => url.searchParams.get("q") === text);
}

test("HR searches the directory and opens a profile", async ({ page }) => {
  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await page.goto(`/${DEMO_SLUG}/employees`);
  await expect(page.getByRole("heading", { level: 1, name: "Employees" })).toBeVisible();
  await expect(page.getByText(/\d+ people at Demo Motors/)).toBeVisible();

  await search(page, "aman gill");
  await expect(page.getByText("1 person match")).toBeVisible();
  await page
    .getByRole("link", { name: /Aman Gill/ })
    .first()
    .click();
  await page.waitForURL(/employees\/[a-f0-9]{24}/);
  await expect(page.getByRole("heading", { level: 1, name: "Aman Gill" })).toBeVisible();
  await expect(page.getByText("Gurpreet Singh")).toBeVisible(); // reports to
  await expectNoHorizontalOverflow(page);

  await page.getByRole("link", { name: "Bank & tax" }).click();
  await expect(page.getByRole("heading", { name: "Salary bank account" })).toBeVisible();
});

test("a manager sees only their own team, without bank & tax", async ({ page }) => {
  await login(page, "gurpreet@demo-motors.test");
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await page.goto(`/${DEMO_SLUG}/employees`);
  await expect(page.getByRole("heading", { level: 1, name: "My team" })).toBeVisible();
  await expect(page.getByText("10 people report to you")).toBeVisible();
  await search(page, "sandeep"); // Jalandhar, not Gurpreet's team
  await expect(page.getByText("Nobody matches")).toBeVisible();

  await search(page, "aman");
  await page
    .getByRole("link", { name: /Aman Gill/ })
    .first()
    .click();
  await page.waitForURL(/employees\/[a-f0-9]{24}/);
  await expect(page.getByRole("link", { name: "Bank & tax" })).toHaveCount(0);
});

test("employees cannot open the directory", async ({ page }) => {
  await login(page, LOGINS.employee);
  await page.waitForURL(`**/${DEMO_SLUG}/me`);
  await page.goto(`/${DEMO_SLUG}/employees`);
  await expect(page.getByRole("heading", { name: "You don't have access" })).toBeVisible();
});
