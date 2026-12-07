import { expect, test } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

test("wrong password shows a friendly error", async ({ page }, info) => {
  // Unique email per run so the per-email failed-login limit is never reached.
  await login(page, `nobody-${Date.now()}-${info.project.name}@example.com`, "wrong-password");
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("owner logs in, lands on the dashboard, and logs out", async ({ page }) => {
  await login(page, LOGINS.owner);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await expect(page.getByRole("heading", { level: 1, name: "Demo Motors" })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Account menu" }).first().click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.waitForURL("**/login**");
  await page.goto(`/${DEMO_SLUG}/dashboard`);
  await expect(page).toHaveURL(/\/login/);
});

test("credentials never stay in the address bar", async ({ page }) => {
  await page.goto("/login?email=someone%40demo.in&password=secret123&callbackUrl=%2Fhome");
  await expect(page).toHaveURL(
    (url) => url.pathname === "/login" && !url.search.includes("password"),
  );
  await expect(page.getByRole("button", { name: "Log in" })).toBeEnabled(); // once hydrated
});
