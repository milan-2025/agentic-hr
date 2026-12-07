import { z } from "zod";
import {
  aadhaarLast4Schema,
  bankAccountSchema,
  esiSchema,
  ifscSchema,
  mobileSchema,
  panSchema,
  uanSchema,
} from "@/lib/india/ids";
import { EMPLOYEE_CODE_RE } from "./code";
import {
  EMPLOYEE_STATUS_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  GENDER_LABELS,
  type EmployeeStatus,
  type EmploymentType,
} from "./constants";
import { isoDateSchema } from "./schema";

/**
 * Bulk employee import from Excel/CSV. PURE: runs in the browser (column mapping, cell
 * clean-up) and on the server (validation). The server re-validates everything.
 */

export const MAX_IMPORT_ROWS = 1000;

export const IMPORT_FIELDS = [
  {
    key: "employeeCode",
    label: "Employee code",
    hint: "Blank = auto (e.g. DM-0026)",
    aliases: ["emp code", "employee id", "emp id", "staff id", "code", "emp no", "employee no"],
  },
  {
    key: "fullName",
    label: "Full name",
    hint: "Use this OR first + last name",
    aliases: ["name", "employee name", "full name", "emp name", "staff name"],
  },
  { key: "firstName", label: "First name", aliases: ["first name", "given name"] },
  { key: "lastName", label: "Last name", aliases: ["last name", "surname", "family name"] },
  {
    key: "dateOfJoining",
    label: "Date of joining",
    required: true,
    hint: "DD/MM/YYYY",
    aliases: ["doj", "joining date", "date of joining", "joined on", "join date"],
  },
  {
    key: "workEmail",
    label: "Work email",
    aliases: ["email", "email id", "work email", "official email", "office email", "mail"],
  },
  {
    key: "phone",
    label: "Mobile",
    aliases: [
      "mobile",
      "phone",
      "mobile no",
      "mobile number",
      "phone number",
      "contact",
      "contact no",
    ],
  },
  {
    key: "branch",
    label: "Branch",
    hint: "Name or code, as in Organisation",
    aliases: ["branch", "location", "showroom", "office", "branch name"],
  },
  { key: "department", label: "Department", aliases: ["department", "dept"] },
  {
    key: "designation",
    label: "Designation",
    aliases: ["designation", "role", "title", "job title", "position", "post"],
  },
  {
    key: "manager",
    label: "Reports to",
    hint: "Manager's employee code (or exact name)",
    aliases: ["manager", "reports to", "reporting manager", "manager code", "reporting to"],
  },
  {
    key: "employmentType",
    label: "Employment type",
    hint: "Full-time, Probation, Contract, Intern",
    aliases: ["employment type", "type", "emp type"],
  },
  {
    key: "status",
    label: "Status",
    hint: "Active (default), Onboarding, On notice",
    aliases: ["status", "employee status"],
  },
  {
    key: "dateOfBirth",
    label: "Date of birth",
    aliases: ["dob", "date of birth", "birth date", "birthday"],
  },
  { key: "gender", label: "Gender", aliases: ["gender", "sex"] },
  { key: "pan", label: "PAN", aliases: ["pan", "pan no", "pan number", "pan card"] },
  { key: "uan", label: "UAN", aliases: ["uan", "uan no", "pf uan", "uan number"] },
  {
    key: "esiNumber",
    label: "ESI number",
    aliases: ["esi", "esic", "esi no", "esi number", "ip number"],
  },
  {
    key: "aadhaarLast4",
    label: "Aadhaar (last 4)",
    hint: "Only the last 4 digits are kept",
    aliases: ["aadhaar", "aadhar", "aadhaar no", "aadhar no", "aadhaar last 4", "uid"],
  },
  {
    key: "taxRegime",
    label: "Tax regime",
    hint: "New (default) or Old",
    aliases: ["tax regime", "regime"],
  },
  {
    key: "bankAccount",
    label: "Bank account no.",
    aliases: [
      "account number",
      "account no",
      "bank account",
      "a/c no",
      "ac no",
      "bank a/c",
      "bank account number",
    ],
  },
  { key: "ifsc", label: "IFSC", aliases: ["ifsc", "ifsc code"] },
  {
    key: "bankHolder",
    label: "Account holder",
    hint: "Blank = employee's name",
    aliases: ["account holder", "holder name", "account name", "beneficiary name"],
  },
  { key: "bankName", label: "Bank name", aliases: ["bank", "bank name"] },
] as const satisfies readonly {
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
  aliases: readonly string[];
}[];

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]["key"];
export type ImportRawRow = Partial<Record<ImportFieldKey, string>>;
export type ColumnMapping = Partial<Record<ImportFieldKey, number>>;

const DATE_FIELDS = new Set<ImportFieldKey>(["dateOfJoining", "dateOfBirth"]);

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_.*:#()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Guess which file column holds which field, from the header names. */
export function autoMap(headers: string[]): ColumnMapping {
  const map: ColumnMapping = {};
  const used = new Set<number>();
  const normalised = headers.map((h) => norm(String(h ?? "")));
  for (const f of IMPORT_FIELDS) {
    const names = [norm(f.label), norm(f.key), ...f.aliases.map(norm)];
    const i = normalised.findIndex((h, idx) => !used.has(idx) && h !== "" && names.includes(h));
    if (i >= 0) {
      map[f.key] = i;
      used.add(i);
    }
  }
  // "Name" alone is a full name; don't also treat it as a first name.
  if (map.fullName !== undefined && map.firstName === undefined) delete map.lastName;
  return map;
}

/** Excel stores dates as days since 1899-12-30 (with the 1900 leap-year bug baked in). */
export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const ms = Math.round((Math.floor(serial) - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 10);
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += y >= 50 ? 1900 : 2000;
  const s = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isoDateSchema.safeParse(s).success ? s : null;
}

/**
 * Dates as Indian offices type them. ASSUMPTION: numeric dates are DAY first
 * (15/03/2026 = 15 March), as in India; YYYY-MM-DD is also accepted.
 */
export function parseIndianDate(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) return iso(+m[3]!, +m[2]!, +m[1]!);
  m = /^(\d{1,2})[-/. ]+([a-z]{3,9})[-/. ,]+(\d{2}|\d{4})$/i.exec(s);
  if (m) {
    const name = m[2]!.toLowerCase();
    const month = MONTHS[name] ?? MONTHS[name.slice(0, 3)];
    return month ? iso(+m[3]!, month, +m[1]!) : null;
  }
  if (/^\d{4,6}(\.\d+)?$/.test(s)) return excelSerialToIso(Number(s)); // serial typed as text
  return null;
}

/**
 * Turns one spreadsheet cell into text for a field, in the BROWSER, before anything is
 * sent. Notably a full 12-digit Aadhaar is cut to its last 4 digits here, so the full
 * number never leaves the user's computer (CLAUDE.md §6 rule 12).
 */
export function cellToText(field: ImportFieldKey, value: unknown): string {
  // Aadhaar first, whatever the cell type (a 12-digit number cell included).
  if (field === "aadhaarLast4") {
    const digits = String(value ?? "").replace(/\D/g, "");
    return digits.length >= 4 ? digits.slice(-4) : String(value ?? "").trim();
  }
  if (value === null || value === undefined) return "";
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    if (DATE_FIELDS.has(field)) return excelSerialToIso(value) ?? String(value);
    // Excel keeps only 15 significant digits: a 16+ digit number (bank account typed in a
    // Number column) has already lost its last digits, and shows as 1.23E+17.
    if (Math.abs(value) >= 1e15) return "#PRECISION";
    return String(value);
  }
  return String(value).trim();
}

// ---------------------------------------------------------------------------------------
// Row validation
// ---------------------------------------------------------------------------------------

function choice<T extends string>(labels: Record<T, string>, extra: Record<string, T> = {}) {
  const lookup = new Map<string, T>();
  for (const [k, label] of Object.entries(labels) as [T, string][]) {
    lookup.set(norm(k.replace(/_/g, " ")), k);
    lookup.set(norm(label), k);
  }
  for (const [k, v] of Object.entries(extra)) lookup.set(norm(k), v);
  return (raw: string): T | null => lookup.get(norm(raw)) ?? null;
}

const employmentTypeOf = choice<EmploymentType>(EMPLOYMENT_TYPE_LABELS, {
  "full time": "full_time",
  fulltime: "full_time",
  permanent: "full_time",
  regular: "full_time",
  probation: "probation",
  trainee: "probation",
  contractual: "contract",
  internship: "intern",
});
const statusOf = choice<Exclude<EmployeeStatus, "exited">>(
  {
    onboarding: EMPLOYEE_STATUS_LABELS.onboarding,
    active: EMPLOYEE_STATUS_LABELS.active,
    notice: EMPLOYEE_STATUS_LABELS.notice,
  },
  { working: "active", "notice period": "notice", joining: "onboarding", new: "onboarding" },
);
const genderOf = choice(GENDER_LABELS, { m: "male", f: "female", man: "male", woman: "female" });
const regimeOf = choice({ new: "New regime", old: "Old regime" } as Record<"new" | "old", string>);

export type ImportRow = {
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  dateOfJoining: string;
  workEmail: string | null;
  phone: string | null;
  branch: string | null;
  department: string | null;
  designation: string | null;
  manager: string | null;
  employmentType: EmploymentType;
  status: Exclude<EmployeeStatus, "exited">;
  dateOfBirth: string | null;
  gender: "female" | "male" | "other" | "undisclosed" | null;
  pan: string | null;
  uan: string | null;
  esiNumber: string | null;
  aadhaarLast4: string | null;
  taxRegime: "new" | "old";
  bank: { holderName: string; accountNumber: string; ifsc: string; bankName: string | null } | null;
};

export type RowIssue = { field: ImportFieldKey | "row"; message: string };

const emailSchema = z.email().max(254);

/** Validates one row (already cleaned by `cellToText`). Never throws. */
export function validateImportRow(raw: ImportRawRow): {
  row: ImportRow | null;
  issues: RowIssue[];
} {
  const issues: RowIssue[] = [];
  const get = (k: ImportFieldKey) => (raw[k] ?? "").trim();
  const opt = <T>(k: ImportFieldKey, parse: (s: string) => T | null, message: string): T | null => {
    const v = get(k);
    if (!v) return null;
    if (v === "#PRECISION") {
      issues.push({
        field: k,
        message: "Excel rounded this long number. Format the column as Text and type it again.",
      });
      return null;
    }
    const out = parse(v);
    if (out === null) issues.push({ field: k, message });
    return out;
  };
  const viaSchema = (schema: z.ZodType<string>) => (s: string) => {
    const r = schema.safeParse(s);
    return r.success ? r.data : null;
  };

  // Name: first/last columns win; otherwise split "Full name" at the first space.
  let firstName = get("firstName");
  let lastName = get("lastName");
  if (!firstName && get("fullName")) {
    const [first, ...rest] = get("fullName").split(/\s+/);
    firstName = first ?? "";
    lastName = lastName || rest.join(" ");
  }
  if (!firstName)
    issues.push({ field: get("fullName") ? "fullName" : "firstName", message: "Name is required" });
  if (firstName.length > 60 || lastName.length > 60)
    issues.push({ field: "fullName", message: "Name is too long" });

  const codeRaw = get("employeeCode").toUpperCase();
  if (codeRaw && !EMPLOYEE_CODE_RE.test(codeRaw)) {
    issues.push({ field: "employeeCode", message: "Letters, numbers, / and - only (max 20)" });
  }

  const dateOfJoining = opt(
    "dateOfJoining",
    parseIndianDate,
    "Date not understood. Use DD/MM/YYYY",
  );
  if (!get("dateOfJoining"))
    issues.push({ field: "dateOfJoining", message: "Date of joining is required" });
  const dateOfBirth = opt("dateOfBirth", parseIndianDate, "Date not understood. Use DD/MM/YYYY");
  if (dateOfBirth && dateOfJoining && dateOfBirth >= dateOfJoining) {
    issues.push({ field: "dateOfBirth", message: "Date of birth must be before joining" });
  }

  const workEmail = opt(
    "workEmail",
    (s) => (emailSchema.safeParse(s.toLowerCase()).success ? s.toLowerCase() : null),
    "Email looks wrong",
  );
  const phone = opt("phone", viaSchema(mobileSchema), "Enter a 10-digit mobile number");
  const employmentType =
    opt("employmentType", employmentTypeOf, "Use Full-time, Probation, Contract or Intern") ??
    "full_time";
  const status =
    opt("status", statusOf, "Use Active, Onboarding or On notice (add people who left by hand)") ??
    "active";
  const gender = opt("gender", genderOf, "Use Male, Female or Other");
  const pan = opt("pan", viaSchema(panSchema), "PAN looks wrong (format: ABCDE1234F)");
  const uan = opt("uan", viaSchema(uanSchema), "UAN is 12 digits");
  const esiNumber = opt("esiNumber", viaSchema(esiSchema), "ESI number is 10 digits");
  const aadhaarLast4 = opt(
    "aadhaarLast4",
    viaSchema(aadhaarLast4Schema),
    "Last 4 digits of Aadhaar only",
  );
  const taxRegime = opt("taxRegime", regimeOf, "Use New or Old") ?? "new";

  // Bank: all-or-nothing. Holder defaults to the employee's own name.
  const accountNumber = opt(
    "bankAccount",
    viaSchema(bankAccountSchema),
    "Account number is 9–18 digits",
  );
  const ifsc = opt("ifsc", viaSchema(ifscSchema), "IFSC looks wrong (format: HDFC0001234)");
  let bank: ImportRow["bank"] = null;
  if (get("bankAccount") || get("ifsc")) {
    if (!get("bankAccount"))
      issues.push({ field: "bankAccount", message: "IFSC given but no account number" });
    if (!get("ifsc")) issues.push({ field: "ifsc", message: "Account number given but no IFSC" });
    if (accountNumber && ifsc) {
      bank = {
        accountNumber,
        ifsc,
        holderName: (get("bankHolder") || `${firstName} ${lastName}`.trim()).slice(0, 120),
        bankName: get("bankName").slice(0, 120) || null,
      };
    }
  }

  const text = (k: ImportFieldKey, max: number) => get(k).slice(0, max) || null;
  if (issues.length > 0 || !dateOfJoining) return { row: null, issues };
  return {
    row: {
      employeeCode: codeRaw || null,
      firstName,
      lastName,
      dateOfJoining,
      workEmail,
      phone,
      branch: text("branch", 80),
      department: text("department", 80),
      designation: text("designation", 80),
      manager: text("manager", 120),
      employmentType,
      status,
      dateOfBirth,
      gender,
      pan,
      uan,
      esiNumber,
      aadhaarLast4,
      taxRegime,
      bank,
    },
    issues,
  };
}

/** What the browser sends: cleaned text per mapped field + the sheet row number. */
export const importPayloadSchema = z.object({
  fileName: z.string().trim().max(200).default("import"),
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().positive(),
        values: z.partialRecord(
          z.enum(IMPORT_FIELDS.map((f) => f.key) as [ImportFieldKey, ...ImportFieldKey[]]),
          z.string().max(300),
        ),
      }),
    )
    .min(1, "The file has no rows")
    .max(MAX_IMPORT_ROWS, `Up to ${MAX_IMPORT_ROWS} employees per file`),
});
export type ImportPayload = z.infer<typeof importPayloadSchema>;

/** One row of the preview (no sensitive values: PAN/bank are never echoed back). */
export type PlannedRow = {
  rowNumber: number;
  name: string;
  employeeCode: string | null; // null = will be auto-generated
  branch: string | null;
  designation: string | null;
  manager: string | null;
  issues: RowIssue[];
  warnings: string[];
};
export type ImportPlan = { rows: PlannedRow[]; ready: number; withIssues: number };
