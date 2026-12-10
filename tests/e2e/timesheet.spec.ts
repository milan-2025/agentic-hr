import { expect, test, type Page } from "@playwright/test";
import { forgotCheckOut } from "./db";
import { DEMO_SLUG, expectNoHorizontalOverflow, login } from "./helpers";

/** Each viewport its own Ludhiana salesperson (all report to Gurpreet). */
const PEOPLE: Record<string, [string, string]> = {
  "mobile-360": ["harpreet", "Harpreet Kaur"],
  "tablet-768": ["rohit", "Rohit Kumar"],
  "desktop-1280": ["simran", "Simran Kaur"],
};
const email = (handle: string) => `${handle}@demo-motors.test`;
const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: text });

/** Last week's Monday and Tuesday, India time. */
function lastWeek(): { monday: string; tuesday: string } {
  const ist = new Date(Date.now() + 330 * 60_000);
  const sinceMonday = (ist.getUTCDay() + 6) % 7;
  const monday = new Date(ist.getTime() - (sinceMonday + 7) * 86_400_000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { monday: iso(monday), tuesday: iso(new Date(monday.getTime() + 86_400_000)) };
}

test("forgot to check out: say when you left in the timesheet; the manager approves the week", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000); // two logins and first-time page compiles
  const [handle, name] = PEOPLE[info.project.name]!;
  const { monday, tuesday } = lastWeek();
  await forgotCheckOut(email(handle), tuesday, monday);

  await login(page, email(handle));
  await page.waitForURL(`**/${DEMO_SLUG}/me`);
  await page.goto(`/${DEMO_SLUG}/me/timesheet?week=${monday}`);
  await expect(page.getByRole("heading", { level: 1, name: "Timesheet" })).toBeVisible();
  const day = page.getByRole("listitem").filter({ hasText: "You didn't check out" });
  await expect(day.getByText("Say what time you left")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to manager" })).toBeDisabled();

  await day.getByLabel("You didn't check out. What time did you leave?").fill("18:40");
  await day.getByRole("button", { name: "Save" }).click();
  await expect(toast(page, "Leaving time saved.")).toBeVisible();

  await day.getByLabel("What did you do?").selectOption("Test drives");
  await day.getByLabel("How long?").selectOption("240");
  await day.getByLabel("Note (optional)").fill("Three customers, new 125cc");
  await day.getByRole("button", { name: "Add" }).click();
  await expect(toast(page, "Added.")).toBeVisible();
  await expect(day.getByText("Three customers, new 125cc")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Send to manager" }).click();
  await expect(toast(page, "Sent to your manager.")).toBeVisible();
  await expect(page.getByText("Sent. Waiting for your manager.")).toBeVisible();

  // The manager approves the week, and with it the check-out time.
  await context.clearCookies();
  await login(page, email("gurpreet"));
  await page.waitForURL(`**/${DEMO_SLUG}/**`);
  await page.goto(`/${DEMO_SLUG}/attendance?view=review`);
  const sheet = page
    .getByRole("region", { name: "Timesheets" })
    .getByRole("listitem")
    .filter({ hasText: name })
    .filter({ hasText: "says they left at 18:40" });
  await expect(sheet.first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await sheet.first().getByRole("button", { name: "Approve" }).click();
  await expect(toast(page, "Timesheet approved.")).toBeVisible();

  await page.goto(`/${DEMO_SLUG}/attendance?view=day&date=${tuesday}`);
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row.getByText("Present", { exact: true })).toBeVisible();
});
