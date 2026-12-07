import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { EMPLOYMENT_TYPE_LABELS } from "@/lib/employees/constants";
import { IMPORT_FIELDS } from "@/lib/employees/import";
import { orgOptions } from "@/server/services/employee-queries";

/** Columns in the template (first + last name instead of "Full name"). */
const COLUMNS = IMPORT_FIELDS.filter((f) => f.key !== "fullName");
/** Typed as text so Excel doesn't drop leading zeros, round long numbers, or reformat dates. */
const TEXT_KEYS = new Set([
  "employeeCode",
  "phone",
  "dateOfJoining",
  "dateOfBirth",
  "pan",
  "uan",
  "esiNumber",
  "aadhaarLast4",
  "bankAccount",
  "ifsc",
]);
const PREFORMATTED_ROWS = 500;

export async function GET(
  _req: Request,
  { params }: RouteContext<"/[companySlug]/employees/import/template">,
) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "employees:write")) {
    return new NextResponse("You don't have permission to import employees.", { status: 403 });
  }
  const options = await orgOptions(ctx);
  const live = (xs: { name: string; archived: boolean }[]) =>
    xs.filter((x) => !x.archived).map((x) => x.name);

  // Sheet 1: headers only (an example row would be imported by mistake).
  const ws = XLSX.utils.aoa_to_sheet([COLUMNS.map((c) => c.label)]);
  COLUMNS.forEach((c, col) => {
    if (!TEXT_KEYS.has(c.key)) return;
    for (let r = 1; r <= PREFORMATTED_ROWS; r++) {
      ws[XLSX.utils.encode_cell({ r, c: col })] = { t: "s", v: "", z: "@" };
    }
  });
  ws["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: PREFORMATTED_ROWS, c: COLUMNS.length - 1 },
  });
  ws["!cols"] = COLUMNS.map((c) => ({ wch: Math.max(14, c.label.length + 4) }));

  // Sheet 2: how to fill it in + the company's own lists.
  const help: (string | null)[][] = [
    ["How to fill in the Employees sheet"],
    [],
    ["Column", "Required?", "How to fill it"],
    ...COLUMNS.map((c) => [
      c.label,
      "required" in c && c.required ? "Required" : c.key === "firstName" ? "Required" : "Optional",
      "hint" in c ? c.hint : null,
    ]),
    [],
    ["Dates: type them as DD/MM/YYYY, for example 15/03/2026."],
    ["Leave a whole row empty to skip it. Up to 1,000 employees per file."],
    ["Nothing is saved until you check the preview and click Import."],
    [],
    ["Branches (name or code)", "Departments", "Designations", "Employment types"],
  ];
  const branches = options.branches.filter((b) => !b.archived).map((b) => b.name);
  const lists = [
    branches,
    live(options.departments),
    live(options.designations),
    Object.values(EMPLOYMENT_TYPE_LABELS),
  ];
  const longest = Math.max(...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) help.push(lists.map((l) => l[i] ?? null));
  const helpWs = XLSX.utils.aoa_to_sheet(help);
  helpWs["!cols"] = [{ wch: 26 }, { wch: 18 }, { wch: 40 }, { wch: 20 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Employees");
  XLSX.utils.book_append_sheet(wb, helpWs, "Help");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${ctx.companySlug}-employees-template.xlsx"`,
      "cache-control": "no-store",
    },
  });
}
