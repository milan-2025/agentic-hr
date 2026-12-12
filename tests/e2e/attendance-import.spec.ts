import { expect, test } from "@playwright/test";
import { DEMO_PEOPLE } from "../../src/server/seed/demo-data";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

/** Viewports run in parallel, so each imports for its own person. */
const HANDLE: Record<string, string> = {
  "mobile-360": "karan",
  "tablet-768": "deepak",
  "desktop-1280": "nisha",
};
const TEAM = `/${DEMO_SLUG}/attendance`;

/** India date n days back, skipping Sundays (the demo's weekly off). */
function workingDayBefore(n: number): string {
  const d = new Date(Date.now() + 330 * 60_000 - n * 86_400_000);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

test("HR imports a biometric punch log, checks it, then undoes it", async ({ page }, info) => {
  test.setTimeout(120_000);
  const handle = HANDLE[info.project.name]!;
  const index = DEMO_PEOPLE.findIndex((p) => p.handle === handle);
  const person = DEMO_PEOPLE[index]!;
  const machineId = String(101 + index); // as seeded
  const date = workingDayBefore(9);
  const [y, m, d] = date.split("-");
  const fileName = `machine-${info.project.name}-${Date.now()}.csv`;
  const csv = [
    "AC-No,Time",
    `000${machineId},${d}/${m}/${y} 09:31`,
    `000${machineId},${d}/${m}/${y} 18:40`,
    `9999,${d}/${m}/${y} 09:00`,
  ].join("\n");

  page.on("dialog", (dlg) => void dlg.accept());
  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await page.goto(TEAM);
  await page.getByRole("link", { name: "Import" }).click();
  await expect(page.getByRole("heading", { name: "Import attendance" })).toBeVisible();

  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: fileName, mimeType: "text/csv", buffer: Buffer.from(csv) });

  // Columns were guessed from the header names; a punch log is detected.
  await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible();
  await expect(page.getByLabel("Punch log")).toBeChecked();
  await expect(page.getByLabel("Employee code or machine ID")).toHaveValue("0");
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: /^Check 3 rows/ }).click();

  await expect(page.getByText("Who are these IDs?")).toBeVisible();
  await expect(page.getByText("ID 9999", { exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Import 1 day" }).click();
  await expect(page.getByRole("heading", { name: "1 day imported" })).toBeVisible();

  // The day shows as present in the register.
  await page.goto(`${TEAM}?view=day&date=${date}`);
  const row = page.getByRole("listitem").filter({ hasText: person.name });
  await expect(row.getByText("Present", { exact: true })).toBeVisible();

  // Undo from the history.
  await page.goto(`${TEAM}/import`);
  const entry = page.getByRole("listitem").filter({ hasText: fileName });
  await entry.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: "Import undone" }),
  ).toBeVisible();
  await expect(entry.getByText(/^Undone/)).toBeVisible();
});

test("employees can't open the import", async ({ page }) => {
  await login(page, LOGINS.employee);
  await page.waitForURL(`**/${DEMO_SLUG}/me`);
  await page.goto(`${TEAM}/import`);
  await expect(page.getByText(/permission|don.t have access/i).first()).toBeVisible();
});
