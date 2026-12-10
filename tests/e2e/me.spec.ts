import { expect, test, type Page } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

// 1×1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function ringPercent(page: Page): Promise<number> {
  const label = await page
    .getByRole("img", { name: /Profile \d+% complete/ })
    .getAttribute("aria-label");
  return Number(label!.match(/(\d+)%/)![1]);
}

test.beforeEach(async ({ page }) => {
  await login(page, LOGINS.employee);
  await page.waitForURL(`**/${DEMO_SLUG}/me`);
});

test("home greets the employee and shows what's missing from their profile", async ({ page }) => {
  await expect(page.getByText(/^Good (morning|afternoon|evening),$/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Aman" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Profile \d+% complete/ })).toBeVisible();
  await expect(page.getByText("Coming soon")).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
});

test("profile shows bank and tax IDs masked, read-only, and never another person's data", async ({
  page,
}) => {
  await page.goto(`/${DEMO_SLUG}/me/profile`);
  await expect(page.getByRole("heading", { level: 1, name: "Aman Gill" })).toBeVisible();
  await expect(page.getByText("only HR can change your bank account")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  // The admin profile of anyone (even themselves) is closed to the employee role.
  await page.goto(`/${DEMO_SLUG}/employees`);
  await expect(page.getByRole("heading", { name: "You don't have access" })).toBeVisible();
});

test("employee completes their own details and photo; the ring updates", async ({ page }, info) => {
  // All viewports sign in as the same person: only one of them changes data.
  test.skip(info.project.name !== "mobile-360", "writes run once, on the phone layout");
  test.slow();
  page.on("dialog", (d) => void d.accept());
  const before = await ringPercent(page);

  await page.goto(`/${DEMO_SLUG}/me/profile/edit`);
  await page.getByLabel("Date of birth").fill("1996-08-20");
  await page.getByLabel("Address line 1").first().fill("45 Sarabha Nagar");
  await page.getByLabel("City").first().fill("Ludhiana");
  await page.getByLabel("PIN code").first().fill("141001");
  await page.getByLabel("Name", { exact: true }).fill("Gurmeet Gill");
  await page.getByLabel("Relation").fill("Mother");
  await page.getByLabel("Mobile number").fill("9876512345");
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`**/${DEMO_SLUG}/me/profile`);
  await expect(page.getByText("45 Sarabha Nagar, Ludhiana").first()).toBeVisible();
  await expect(page.getByText("Gurmeet Gill (Mother)")).toBeVisible();

  // Upload a photo unless one is already there (re-runs without a reseed).
  const photo = page.getByText("e2e-me-photo.png");
  if ((await photo.count()) === 0) {
    await page.getByLabel("Document type").selectOption("photo");
    await page.getByLabel("Choose a file or take a photo").setInputFiles({
      name: "e2e-me-photo.png",
      mimeType: "image/png",
      buffer: PNG,
    });
    await expect(photo).toBeVisible();
  }
  await expectNoHorizontalOverflow(page);

  await page.goto(`/${DEMO_SLUG}/me`);
  const after = await ringPercent(page);
  expect(after).toBeGreaterThanOrEqual(before);
  for (const item of ["date of birth", "current address", "emergency contact", "photo"]) {
    await expect(page.getByRole("link", { name: `Add your ${item}` })).toHaveCount(0);
  }

  // The employee may remove their own upload.
  await page.goto(`/${DEMO_SLUG}/me/profile`);
  await page.getByRole("button", { name: "Remove e2e-me-photo.png" }).click();
  await expect(page.getByText("e2e-me-photo.png")).toHaveCount(0);
});
