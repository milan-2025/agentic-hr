import { expect, test } from "@playwright/test";
import * as XLSX from "xlsx";
import { DEMO_SLUG, LOGINS, expectNoHorizontalOverflow, login } from "./helpers";

/** A spreadsheet the way an SME keeps it: their own headers, not our template. */
function workbook(rows: (string | number)[][]): Buffer {
  const ws = XLSX.utils.aoa_to_sheet([
    ["Sr No", "Name", "DOJ", "Mobile No.", "Designation", "Branch", "Aadhaar"],
    ...rows,
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Staff");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

test("HR imports employees from their own Excel, fixing a bad row first", async ({
  page,
}, info) => {
  test.slow();
  const tag = info.project.name.replace(/\W/g, "").slice(0, 8); // unique names per viewport
  const a = `Bulka ${tag}`;
  const b = `Bulkb ${tag}`;

  await login(page, LOGINS.hr);
  await page.waitForURL(`**/${DEMO_SLUG}/dashboard`);
  await page.goto(`/${DEMO_SLUG}/employees`);
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Import employees from Excel" })).toBeVisible();

  // The template is a real .xlsx with our columns and the company's lists.
  const tpl = await page.request.get(`/${DEMO_SLUG}/employees/import/template`);
  expect(tpl.status()).toBe(200);
  const tplBook = XLSX.read(await tpl.body(), { type: "buffer" });
  expect(tplBook.SheetNames).toEqual(["Employees", "Help"]);
  const help = XLSX.utils.sheet_to_csv(tplBook.Sheets.Help!);
  expect(help).toContain("Ludhiana");

  // 1. A file with one bad row: nothing can be imported.
  await page.getByLabel(/Choose your Excel or CSV file/).setInputFiles({
    name: "staff.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: workbook([
      [1, a, "01/04/2026", "9876500011", "Sales Executive", "Ludhiana", "1234 5678 9012"],
      [2, b, "31/02/2026", "9876500012", "Sales Executive", "Mumbai", ""],
    ]),
  });
  await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("1"); // guessed: column 2 ("Name")
  await expect(page.getByLabel("Date of joining")).toHaveValue("2");
  await expect(page.getByText("e.g. 9012")).toBeVisible(); // full Aadhaar cut to last 4 in the browser
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Check 2 rows" }).click();

  await expect(page.getByText("Nothing has been imported")).toBeVisible();
  await expect(page.getByText("Date not understood. Use DD/MM/YYYY")).toBeVisible();
  await expect(page.getByText(/Branch “Mumbai” not found/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Import \d/ })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  // 2. Upload the fixed file from the preview.
  await page.getByLabel("Upload the fixed file").setInputFiles({
    name: "staff-fixed.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: workbook([
      [1, a, "01/04/2026", "9876500011", "Sales Executive", "Ludhiana", "1234 5678 9012"],
      [2, b, "28/02/2026", "9876500012", "Sales Executive", "Jalandhar", ""],
    ]),
  });
  await page.getByRole("button", { name: "Check 2 rows" }).click();
  await expect(page.getByText("All 2 rows look good")).toBeVisible();
  await page.getByRole("button", { name: "Import 2 employees" }).click();
  await expect(page.getByRole("heading", { name: "2 employees added" })).toBeVisible();

  // 3. They're in the directory.
  await page.getByRole("link", { name: "Go to employees" }).click();
  await page.getByLabel("Search employees").fill(tag);
  await expect(page.getByText("2 people match")).toBeVisible();
});
