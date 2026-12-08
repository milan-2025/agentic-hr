import { expect, test } from "@playwright/test";
import { markEmailVerified } from "./db";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

test("HR invites a new employee; they set up a login and land on their own page", async ({
  page,
  browser,
}, info) => {
  test.slow(); // two browsers, signup + login + accept
  // A fresh person per viewport and run (the seed reset removes @demo-motors.test logins).
  const tag = `${info.project.name.replace(/\W/g, "")}${Date.now().toString(36)}`;
  const email = `e2e-join-${tag}@demo-motors.test`;
  const password = "joiner-password-123";

  // 1. HR adds the employee with a work email.
  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await page.goto(`/${DEMO_SLUG}/employees/new`);
  await page.getByLabel("First name").fill("Joiner");
  await page.getByLabel("Last name").fill(tag);
  await page.getByLabel("Work email (optional)").fill(email);
  await page.getByLabel("Joining date").fill("2026-11-01");
  await page.getByRole("button", { name: "Add employee" }).click();
  await page.waitForURL(/employees\/[a-f0-9]{24}$/);

  // 2. HR invites them to log in from the profile.
  const card = page.getByRole("region", { name: /Portal access/ });
  await expect(card.getByText("No login yet")).toBeVisible();
  await card.getByRole("button", { name: "Invite to log in" }).click();
  await expect(card.getByText(/Login invite sent/)).toBeVisible();
  const url = (await card.locator("code").textContent())!;
  expect(url).toMatch(/\/invite\/[\w-]{40,}$/);
  await expectNoHorizontalOverflow(page);

  // 3. The employee opens the invite on their phone and creates a login.
  const ctx = await browser.newContext({ viewport: page.viewportSize()! });
  const emp = await ctx.newPage();
  await emp.goto(url);
  await expect(emp.getByRole("heading", { name: "Demo Motors" })).toBeVisible();
  await emp.getByRole("link", { name: "Create an account to join" }).click();
  await expect(emp.getByRole("heading", { name: "Set up your login" })).toBeVisible();
  await expect(emp.getByLabel("Work email")).toHaveValue(email); // pre-filled from the invite
  await emp.getByLabel("Full name").fill(`Joiner ${tag}`);
  await emp.getByLabel("Password").fill(password);
  await emp.getByRole("button", { name: "Create account" }).click();
  await expect(emp.getByText(`We've sent a verification link to ${email}`)).toBeVisible();
  await markEmailVerified(email);

  // 4. They log in, accept, and land on their own space.
  await login(emp, email, password);
  await emp.waitForURL((u) => !u.pathname.startsWith("/login"));
  await emp.goto(url);
  await emp.getByRole("button", { name: "Accept and join" }).click();
  await emp.waitForURL(`**/${DEMO_SLUG}/me`);
  await expect(emp.getByRole("heading", { level: 1, name: "Joiner" })).toBeVisible();
  await expect(emp.getByRole("img", { name: /Profile \d+% complete/ })).toBeVisible();
  await expectNoHorizontalOverflow(emp);
  await emp.goto(`/${DEMO_SLUG}/me/profile`);
  await expect(emp.getByRole("heading", { level: 1, name: `Joiner ${tag}` })).toBeVisible();
  await ctx.close();

  // 5. HR now sees that they can log in.
  await page.reload();
  await expect(card.getByText("Can log in")).toBeVisible();
  await expect(card.getByText(email)).toBeVisible();
});

test("HR can see who can't log in yet and invite them in bulk", async ({ page }) => {
  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await page.goto(`/${DEMO_SLUG}/employees/logins`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Invite staff to log in" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  // The page always shows either the list or the "everyone is set" state.
  await expect(
    page
      .getByRole("button", { name: /Send \d+ invites?/ })
      .or(page.getByText("Everyone with an email has a login or an invite")),
  ).toBeVisible();
});
