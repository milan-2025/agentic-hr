import { expect, test, type Page } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

const SETUP = `/${DEMO_SLUG}/settings/attendance`;

async function asHr(page: Page) {
  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
}

test("rules: HR saves the attendance rules", async ({ page }) => {
  await asHr(page);
  await page.goto(SETUP);
  await expect(page.getByRole("heading", { level: 1, name: "Attendance setup" })).toBeVisible();
  await expect(page.getByLabel("Count a month as")).toHaveValue("calendar");
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByText("Attendance rules saved.")).toBeVisible();
});

test("shifts: add a shift with 2nd & 4th Saturdays off, then archive it", async ({
  page,
}, info) => {
  const name = `E2E shift ${info.project.name}`;
  page.on("dialog", (d) => void d.accept());
  await asHr(page);
  await page.goto(`${SETUP}?tab=shifts`);
  await expect(page.getByRole("heading", { name: "General shift" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Showroom late shift" })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Add shift" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Starts at").fill("10:00");
  await dialog.getByLabel("Ends at").fill("19:00");
  await dialog.getByLabel("Saturday").selectOption("2,4");
  await dialog.getByRole("button", { name: "Add shift" }).click();
  await expect(dialog).toBeHidden();

  const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name }) });
  await expect(card.getByText("10:00–19:00")).toBeVisible();
  await expect(card.getByText("Sunday, 2nd & 4th Saturday")).toBeVisible();
  await card.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Shift archived.")).toBeVisible();
  await expect(page.getByRole("heading", { name })).toHaveCount(0);
});

test("holidays: the national and festival list, add one and remove it", async ({ page }, info) => {
  const name = `E2E holiday ${info.project.name}`;
  page.on("dialog", (d) => void d.accept());
  await asHr(page);
  await page.goto(`${SETUP}?tab=holidays&year=2027`);
  await expect(page.getByText("Republic Day")).toBeVisible();
  await expect(page.getByText("Lohri")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Add holiday" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Date").fill("2027-06-15");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Add holiday" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Holiday removed.")).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
});

test("office location: set from the phone's location", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  // The same point every run, so parallel viewports agree.
  await context.setGeolocation({ latitude: 30.901, longitude: 75.8573, accuracy: 12 });
  await asHr(page);
  await page.goto(`${SETUP}?tab=locations`);
  const card = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Ludhiana" }) });
  await expect(card.getByText("200 m")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await card.getByRole("button", { name: "Change location" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Use my current location" }).click();
  await expect(dialog.getByText("30.901, 75.8573")).toBeVisible();
  await expect(dialog.getByText("(±12 m)")).toBeVisible();
  await dialog.getByRole("button", { name: "Save location" }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByRole("link", { name: "30.901, 75.8573" })).toBeVisible();
});

test("employee work setup: hybrid with Friday at home", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile-360", "changes one shared employee: runs once");
  await asHr(page);
  await page.goto(`/${DEMO_SLUG}/employees?q=${encodeURIComponent("Aman Gill")}`);
  await page
    .getByRole("link", { name: /Aman Gill/ })
    .first()
    .click();
  await page.waitForURL(/employees\/[a-f0-9]{24}$/);
  const profile = page.url();
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Shift & work mode" }) });
  await expect(card.getByText("Company default")).toBeVisible();

  await card.getByRole("link", { name: "Edit" }).click();
  await page.waitForURL(/edit\/work$/);
  await page.getByRole("radio", { name: /^Hybrid/ }).check();
  await page.getByText("Fri", { exact: true }).click();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(profile);
  await expect(card.getByText("Hybrid")).toBeVisible();
  await expect(card.getByText("Home on Fri")).toBeVisible();

  // Back to office so other tests see the seeded setup.
  await card.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("radio", { name: /^Office/ }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(profile);
  await expect(card.getByText("Office", { exact: true })).toBeVisible();
});
