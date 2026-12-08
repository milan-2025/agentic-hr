import { expect, test, type Page } from "@playwright/test";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

// Each viewport works on its own employee so the parallel runs don't collide.
const PEOPLE: Record<string, { name: string; pan: string }> = {
  "mobile-360": { name: "Rohit Kumar", pan: "AAAPK1111A" },
  "tablet-768": { name: "Simran Kaur", pan: "AAAPK2222B" },
  "desktop-1280": { name: "Manpreet Singh", pan: "AAAPK3333C" },
};

// Signed PUT to real R2, then a server-side check of the stored file: slower than a page
// load when four browsers share the dev server.
const UPLOAD_TIMEOUT = 30_000;

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
// 1×1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function openProfile(page: Page, name: string) {
  await page.goto(`/${DEMO_SLUG}/employees?q=${encodeURIComponent(name)}`);
  await page
    .getByRole("link", { name: new RegExp(name) })
    .first()
    .click();
  await page.waitForURL(/employees\/[a-f0-9]{24}$/);
}

test("HR uploads a document, the employee fills in their details by link, HR verifies", async ({
  page,
  browser,
}, info) => {
  test.slow(); // one long journey across two browsers (HR + employee)
  const person = PEOPLE[info.project.name]!;
  const firstName = person.name.split(" ")[0]!;
  page.on("dialog", (d) => void d.accept()); // "Remove this document?" confirms

  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await openProfile(page, person.name);
  await page.getByRole("link", { name: "Documents" }).click();
  await expect(
    page.getByRole("heading", { name: "Ask them to fill in their details" }),
  ).toBeVisible();

  // 1. HR upload (real R2 when configured): signed PUT, then server-side size/type check.
  await page.getByLabel("Choose a file or take a photo").setInputFiles({
    name: "e2e-offer.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await expect(page.getByText("e2e-offer.pdf")).toBeVisible({ timeout: UPLOAD_TIMEOUT });
  await expectNoHorizontalOverflow(page);

  // Opening it goes through our permission check, then to a short-lived signed URL.
  const href = await page.getByRole("link", { name: /e2e-offer\.pdf/ }).getAttribute("href");
  const res = await page.request.get(href!, { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  const file = await page.request.get(res.headers().location!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("application/pdf");
  expect((await file.body()).toString()).toContain("%PDF-1.4");

  // 2. Send the onboarding link (seeded people have .test emails, so nothing is really sent).
  await page.getByRole("button", { name: "Send onboarding link" }).click();
  const url = (await page.locator("code").filter({ hasText: "/onboard/" }).textContent())!;
  expect(url).toMatch(/\/onboard\/[\w-]{40,}$/);

  // 3. The employee opens it without logging in.
  const ctx = await browser.newContext({ viewport: page.viewportSize()! });
  const emp = await ctx.newPage();
  await emp.goto(url);
  await expect(emp.getByRole("heading", { name: `Welcome, ${firstName}! 👋` })).toBeVisible();
  await expectNoHorizontalOverflow(emp);

  await emp.getByLabel("Date of birth").fill("1997-03-15");
  await emp.getByLabel("Address line 1").fill("22 Model Town");
  await emp.getByLabel("City").fill("Ludhiana");
  await emp.getByLabel("PIN code").fill("141002");
  await emp.getByLabel("Name", { exact: true }).fill("Raj Kumar");
  await emp.getByLabel("Relation").fill("Father");
  await emp.getByLabel("Mobile number").fill("9876501234");
  await emp.getByLabel("PAN").fill(person.pan);
  await emp.getByLabel("Aadhaar: last 4 digits only").fill("4321");
  await emp.getByLabel("Account holder name").fill(person.name);
  await emp.getByLabel("Account number", { exact: true }).fill("50100123456789");
  await emp.getByLabel("Re-enter account number").fill("50100123456789");
  await emp.getByLabel("IFSC").fill("HDFC0001234");

  await emp.getByLabel("Document type").selectOption("aadhaar_masked");
  await emp.getByLabel("Choose a file or take a photo").setInputFiles({
    name: "aadhaar-masked.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(emp.getByText("aadhaar-masked.png")).toBeVisible({ timeout: UPLOAD_TIMEOUT });
  await expectNoHorizontalOverflow(emp); // long file names truncate, never widen the page
  // Typed values survive the refresh after an upload.
  await expect(emp.getByLabel("PAN")).toHaveValue(person.pan);

  // Consent is required.
  await emp.getByRole("button", { name: "Send my details" }).click();
  await expect(emp.getByText("Please read and accept to continue")).toBeVisible();
  await expect(emp.getByLabel("City")).toHaveValue("Ludhiana"); // kept after the error
  await emp.getByLabel(/I have read this and I agree/).check();
  await emp.getByRole("button", { name: "Send my details" }).click();
  await expect(emp.getByRole("heading", { name: `Thank you, ${firstName}!` })).toBeVisible();

  // The link is single-use.
  await emp.reload();
  await expect(emp.getByRole("heading", { name: "This link isn't active anymore" })).toBeVisible();
  await ctx.close();

  // 4. HR sees the submission, checks it and marks it verified.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Details received: please check them" }),
  ).toBeVisible();
  await expect(page.getByText("aadhaar-masked.png")).toBeVisible();
  await expect(page.getByText(/by employee/)).toBeVisible();
  await page.getByRole("button", { name: "Mark verified" }).click();
  await expect(page.getByRole("heading", { name: "Details verified" })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("link", { name: "Bank & tax" }).click();
  await expect(page.getByRole("heading", { name: "Tax & statutory IDs" })).toBeVisible();
  await expect(page.getByText(`••••••${person.pan.slice(-4)}`)).toBeVisible();
  await expect(page.getByText("•••• 6789")).toBeVisible();

  // Tidy up the bucket: remove both test files.
  await page.getByRole("link", { name: "Documents" }).click();
  for (const name of ["e2e-offer.pdf", "aadhaar-masked.png"]) {
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(page.getByText(name)).toHaveCount(0);
  }
});
