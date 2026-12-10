import { expect, test, type Page } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

/**
 * The three viewports run in parallel against one database, so each uses its own people.
 * All Ludhiana staff below report to Gurpreet (showroom manager).
 */
const PEOPLE: Record<string, { inside: string; outside: [string, string] }> = {
  "mobile-360": { inside: "harpreet", outside: ["manpreet", "Manpreet Singh"] },
  "tablet-768": { inside: "rohit", outside: ["jaspreet", "Jaspreet Singh"] },
  "desktop-1280": { inside: "simran", outside: ["ritu", "Ritu Arora"] },
};
const LUDHIANA = { latitude: 30.901, longitude: 75.8573, accuracy: 12 };
const FAR_AWAY = { latitude: 30.911, longitude: 75.8573, accuracy: 12 }; // ~1.1 km north
const MY = `/${DEMO_SLUG}/me/attendance`;
const TEAM = `/${DEMO_SLUG}/attendance`;

const email = (handle: string) => `${handle}@demo-motors.test`;
const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: text });

/** Leaves the employee checked out, whatever an earlier run today left behind. */
async function openCheckedOut(page: Page) {
  await page.goto(MY);
  const out = page.getByRole("button", { name: "Check out" });
  const into = page.getByRole("button", { name: "Check in" });
  await expect(out.or(into)).toBeVisible();
  if (await out.isVisible()) {
    await out.click();
    await expect(into).toBeVisible();
  }
}

/** India date, n days back, skipping Sundays (the demo's weekly off). */
function workingDayBefore(n: number): string {
  const d = new Date(Date.now() + 330 * 60_000 - n * 86_400_000);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

test("employee checks in at the showroom and out again", async ({ page, context }, info) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(LUDHIANA);
  await login(page, email(PEOPLE[info.project.name]!.inside));
  await page.waitForURL(`**/${DEMO_SLUG}/me`);
  await openCheckedOut(page);

  await expect(page.getByRole("heading", { name: /^Today,/ })).toBeVisible();
  await expect(page.getByText(/checked against your branch/)).toBeVisible();
  await page.getByRole("button", { name: "Check in" }).click();
  await expect(toast(page, /^Checked in$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Check out" })).toBeVisible();
  await expect(page.getByText("Waiting for manager review")).toHaveCount(0);

  await page.getByRole("button", { name: "Check out" }).click();
  await expect(toast(page, /^Checked out$/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "My requests" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /: (Present|Half day|Absent|Upcoming|Weekly off)/ }).first(),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("check-in from 1 km away goes to the manager, who accepts it and approves a WFH day", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000); // two logins and first-time page compiles
  const [handle, name] = PEOPLE[info.project.name]!.outside;
  const reason = `Waiting for a delivery at home (${Date.now().toString(36)})`;
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(FAR_AWAY);
  await login(page, email(handle));
  await page.waitForURL(`**/${DEMO_SLUG}/me`);
  await openCheckedOut(page);

  await page.getByRole("button", { name: "Check in" }).click();
  await expect(toast(page, /from Ludhiana.*review/)).toBeVisible();
  await expect(page.getByText("Waiting for manager review")).toBeVisible();

  // A WFH day a few weeks out (varies per run so reruns don't clash with an approved one).
  const ahead = 10 + (Math.floor(Date.now() / 60_000) % 40);
  const wfhDate = new Date(Date.now() + 330 * 60_000 + ahead * 86_400_000)
    .toISOString()
    .slice(0, 10);
  await page.getByRole("button", { name: "Ask manager" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /^Work from home/ }).check();
  await dialog.getByLabel("Date").fill(wfhDate);
  await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Sent to your manager.")).toBeVisible();
  await expect(page.getByText(reason)).toBeVisible();

  // The manager.
  await context.clearCookies();
  await login(page, email("gurpreet"));
  await page.waitForURL(`**/${DEMO_SLUG}/**`);
  await page.goto(`${TEAM}?view=review`);
  const review = page
    .getByRole("region", { name: "Check-ins from outside the office" })
    .getByRole("listitem")
    .filter({ hasText: name });
  await expect(review.first()).toBeVisible();
  await expect(review.first().getByText(/km from the office/)).toBeVisible();
  await review.first().getByRole("button", { name: "Accept" }).click();
  await expect(toast(page, "Check-in accepted.")).toBeVisible();

  const request = page.getByRole("listitem").filter({ hasText: name }).filter({ hasText: reason });
  await request.first().getByRole("button", { name: "Approve" }).click();
  await expect(toast(page, "Approved.")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`${TEAM}?view=month`);
  await expect(page.getByRole("rowheader", { name })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "LOP" })).toBeVisible();
  await expectNoHorizontalOverflow(page); // the grid scrolls inside its own box
});

test("HR marks a missed day as present, with a reason", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile-360", "changes one shared employee: runs once");
  const date = workingDayBefore(1);
  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/**`);
  await page.goto(`${TEAM}?view=day&date=${date}`);
  const row = page.getByRole("listitem").filter({ hasText: "Sandeep Bansal" });
  await row.getByRole("button", { name: "Mark" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /^Present/ }).check();
  await dialog.getByLabel("Reason").fill("Biometric was down");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Day updated.")).toBeVisible();
  await expect(row.getByText("Present")).toBeVisible();
  await expect(row.getByText("Marked by hand")).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
