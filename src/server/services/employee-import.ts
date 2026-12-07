import "server-only";
import { Types, type ClientSession } from "mongoose";
import { writeAudit, writeAuditMany, type AuditEntry } from "@/lib/audit";
import { blindIndex, lastChars } from "@/lib/crypto/field";
import { fieldKeys } from "@/lib/crypto/keys";
import { connectDb } from "@/lib/db/connect";
import { Branch, Company, Department, Designation, Employee } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { formatEmployeeCode } from "@/lib/employees/code";
import { INDEX_SCOPE } from "@/lib/employees/constants";
import {
  validateImportRow,
  type ImportPayload,
  type ImportPlan,
  type PlannedRow,
  type ImportRow,
  type RowIssue,
} from "@/lib/employees/import";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";
import { buildEmployeeDoc } from "./employees";

export type { ImportPlan, PlannedRow } from "@/lib/employees/import";

type ManagerRef = { kind: "existing"; id: Types.ObjectId } | { kind: "file"; index: number };
type Resolved = {
  row: ImportRow;
  branchId?: string;
  departmentId?: string;
  designationId?: string;
  manager?: ManagerRef;
};

const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Name/code → id lookups for the company's live (not archived) org items. */
async function orgLookups(ctx: TenantContext, session?: ClientSession) {
  const db = scoped(ctx);
  // Sequential on purpose: one transaction session can't run queries in parallel.
  const branches = await db
    .find(Branch, { archivedAt: null }, { session })
    .select("name code")
    .lean();
  const departments = await db
    .find(Department, { archivedAt: null }, { session })
    .select("name")
    .lean();
  const designations = await db
    .find(Designation, { archivedAt: null }, { session })
    .select("name")
    .lean();
  const byName = <T extends { _id: Types.ObjectId; name: string }>(xs: T[]) =>
    new Map(xs.map((x) => [key(x.name), String(x._id)]));
  const branchMap = byName(branches);
  for (const b of branches) if (b.code) branchMap.set(key(b.code), String(b._id));
  return { branch: branchMap, department: byName(departments), designation: byName(designations) };
}

/**
 * Checks every row against the company's data and against the other rows. Nothing is
 * written. Used for the preview and again (inside the transaction) before importing.
 */
async function analyse(
  ctx: TenantContext,
  payload: ImportPayload,
  session?: ClientSession,
): Promise<{ plan: ImportPlan; resolved: (Resolved | null)[] }> {
  await connectDb();
  const keys = fieldKeys();
  const org = await orgLookups(ctx, session);
  const existing = await scoped(ctx)
    .find(Employee, {}, { session })
    .select(
      "employeeCode firstName lastName workEmail phone status statutory.pan.hash bank.account.hash",
    )
    .lean();

  const existingByCode = new Map(existing.map((e) => [e.employeeCode.toUpperCase(), e]));
  const existingByEmail = new Map(
    existing.filter((e) => e.workEmail).map((e) => [e.workEmail!, e]),
  );
  const existingByPan = new Map(
    existing.filter((e) => e.statutory?.pan?.hash).map((e) => [e.statutory!.pan!.hash, e]),
  );
  const existingByAccount = new Map(
    existing.filter((e) => e.bank?.account?.hash).map((e) => [e.bank!.account!.hash, e]),
  );
  const existingByPhone = new Map(existing.filter((e) => e.phone).map((e) => [e.phone!, e]));
  const who = (e: { employeeCode: string; firstName: string; lastName?: string | null }) =>
    `${e.employeeCode} ${e.firstName}${e.lastName ? ` ${e.lastName}` : ""}`;

  const validated = payload.rows.map((r) => validateImportRow(r.values));
  const planned: PlannedRow[] = payload.rows.map((r, i) => {
    const v = validated[i]!;
    const row = v.row;
    const name = row
      ? `${row.firstName} ${row.lastName}`.trim()
      : (r.values.fullName ?? `${r.values.firstName ?? ""} ${r.values.lastName ?? ""}`).trim();
    return {
      rowNumber: r.rowNumber,
      name: name || "(no name)",
      employeeCode: row?.employeeCode ?? null,
      branch: row?.branch ?? null,
      designation: row?.designation ?? null,
      manager: row?.manager ?? null,
      issues: [...v.issues],
      warnings: [],
    };
  });

  // Duplicates inside the file: first occurrence wins, later rows are flagged.
  const seen = <T>(label: string, field: RowIssue["field"], value: (r: ImportRow) => T | null) => {
    const first = new Map<T, number>();
    validated.forEach((v, i) => {
      const val = v.row ? value(v.row) : null;
      if (val === null || val === undefined) return;
      const at = first.get(val);
      if (at === undefined) first.set(val, i);
      else
        planned[i]!.issues.push({
          field,
          message: `Same ${label} as row ${planned[at]!.rowNumber}`,
        });
    });
  };
  seen("employee code", "employeeCode", (r) => r.employeeCode);
  seen("work email", "workEmail", (r) => r.workEmail);
  seen("PAN", "pan", (r) => r.pan);

  // Name → file rows, for "Reports to" given as a name.
  const fileByCode = new Map<string, number>();
  const fileByName = new Map<string, number[]>();
  validated.forEach((v, i) => {
    if (!v.row) return;
    if (v.row.employeeCode) fileByCode.set(v.row.employeeCode, i);
    const n = key(`${v.row.firstName} ${v.row.lastName}`);
    fileByName.set(n, [...(fileByName.get(n) ?? []), i]);
  });
  const existingByName = new Map<string, typeof existing>();
  for (const e of existing) {
    if (e.status === "exited") continue;
    const n = key(`${e.firstName} ${e.lastName ?? ""}`);
    existingByName.set(n, [...(existingByName.get(n) ?? []), e]);
  }

  const resolved: (Resolved | null)[] = validated.map((v, i) => {
    const row = v.row;
    const p = planned[i]!;
    // Org names are checked even on rows with other problems, so every issue shows at once.
    const orgIds: Pick<Resolved, "branchId" | "departmentId" | "designationId"> = {};
    for (const [field, map, label] of [
      ["branch", org.branch, "Branch"],
      ["department", org.department, "Department"],
      ["designation", org.designation, "Designation"],
    ] as const) {
      const value = (payload.rows[i]!.values[field] ?? "").trim();
      if (!value) continue;
      const id = map.get(key(value));
      if (id) orgIds[`${field}Id`] = id;
      else
        p.issues.push({
          field,
          message: `${label} “${value.slice(0, 80)}” not found. Add it in Settings → Organisation first.`,
        });
    }
    // Clashes with existing employees: also checked on rows with other problems.
    const raw = payload.rows[i]!.values;
    const rawCode = (raw.employeeCode ?? "").trim().toUpperCase();
    const rawEmail = (raw.workEmail ?? "").trim().toLowerCase();
    if (rawCode && existingByCode.has(rawCode)) {
      p.issues.push({
        field: "employeeCode",
        message: `Already used by ${who(existingByCode.get(rawCode)!)}`,
      });
    }
    if (rawEmail && existingByEmail.has(rawEmail)) {
      p.issues.push({
        field: "workEmail",
        message: `Already used by ${who(existingByEmail.get(rawEmail)!)}`,
      });
    }
    if (!row) return null;
    const out: Resolved = { row, ...orgIds };

    if (row.pan) {
      const hit = existingByPan.get(blindIndex(keys, INDEX_SCOPE.pan, row.pan));
      if (hit) p.issues.push({ field: "pan", message: `Same PAN as ${who(hit)}` });
    }
    if (row.bank) {
      const hit = existingByAccount.get(
        blindIndex(keys, INDEX_SCOPE.bankAccount, row.bank.accountNumber),
      );
      if (hit) p.warnings.push(`Same bank account as ${who(hit)}`);
    }
    if (row.phone && existingByPhone.has(row.phone)) {
      p.warnings.push(`Same mobile as ${who(existingByPhone.get(row.phone)!)}`);
    }

    if (row.manager) {
      const m = row.manager;
      const code = m.toUpperCase();
      const byName = existingByName.get(key(m)) ?? [];
      const inFileByName = fileByName.get(key(m)) ?? [];
      if (fileByCode.has(code)) out.manager = { kind: "file", index: fileByCode.get(code)! };
      else if (existingByCode.has(code)) {
        const e = existingByCode.get(code)!;
        if (e.status === "exited")
          p.issues.push({ field: "manager", message: `${who(e)} has left the company` });
        else out.manager = { kind: "existing", id: e._id };
      } else if (byName.length + inFileByName.length === 1) {
        out.manager = byName[0]
          ? { kind: "existing", id: byName[0]._id }
          : { kind: "file", index: inFileByName[0]! };
      } else if (byName.length + inFileByName.length > 1) {
        p.issues.push({
          field: "manager",
          message: `More than one person is called “${m}”. Use their employee code.`,
        });
      } else {
        p.issues.push({
          field: "manager",
          message: `No employee “${m}” found (use an employee code)`,
        });
      }
      if (out.manager?.kind === "file" && out.manager.index === i) {
        p.issues.push({ field: "manager", message: "Someone can't be their own manager" });
        delete out.manager;
      }
    }
    return out;
  });

  // Reporting loops inside the file (A → B → A).
  resolved.forEach((r, i) => {
    const visited = new Set<number>([i]);
    let cur = r?.manager;
    while (cur?.kind === "file") {
      if (visited.has(cur.index)) {
        if (cur.index === i)
          planned[i]!.issues.push({
            field: "manager",
            message: "Reporting loop: managers report to each other",
          });
        break;
      }
      visited.add(cur.index);
      cur = resolved[cur.index]?.manager;
    }
  });

  const withIssues = planned.filter((p) => p.issues.length > 0).length;
  return { plan: { rows: planned, ready: planned.length - withIssues, withIssues }, resolved };
}

export async function previewImport(
  ctx: TenantContext,
  payload: ImportPayload,
): Promise<ImportPlan> {
  return (await analyse(ctx, payload)).plan;
}

/**
 * Imports every row or none (one transaction). Codes for blank rows come from the
 * company counter, skipping any already taken.
 */
export async function importEmployees(
  ctx: TenantContext,
  payload: ImportPayload,
): Promise<{ created: number }> {
  await connectDb();
  return withTransaction(async (session) => {
    const { plan, resolved } = await analyse(ctx, payload, session);
    if (plan.withIssues > 0) {
      throw new DomainError(`${plan.withIssues} row(s) have problems. Check the file again.`);
    }
    const rows = resolved as Resolved[];

    // Allocate codes: continue the company counter, skipping codes already in use.
    const company = await Company.findById(ctx.companyId, null, { session }).lean();
    if (!company) throw new Error("Company not found");
    const prefix = company.employeeCode?.prefix ?? "EMP";
    let next = company.employeeCode?.nextNumber ?? 1;
    const taken = new Set(
      (await scoped(ctx).find(Employee, {}, { session }).select("employeeCode").lean()).map((e) =>
        e.employeeCode.toUpperCase(),
      ),
    );
    for (const r of rows) if (r.row.employeeCode) taken.add(r.row.employeeCode);
    const codes = rows.map((r) => {
      if (r.row.employeeCode) return r.row.employeeCode;
      let code = formatEmployeeCode(prefix, next++);
      while (taken.has(code)) code = formatEmployeeCode(prefix, next++);
      taken.add(code);
      return code;
    });
    await Company.updateOne(
      { _id: ctx.companyId },
      { $max: { "employeeCode.nextNumber": next } },
      { session },
    );

    const ids = rows.map(() => new Types.ObjectId());
    const docs = rows.map((r, i) => {
      const row = r.row;
      const managerId =
        r.manager?.kind === "existing"
          ? String(r.manager.id)
          : r.manager
            ? String(ids[r.manager.index])
            : undefined;
      return {
        _id: ids[i],
        ...buildEmployeeDoc(
          {
            firstName: row.firstName,
            lastName: row.lastName,
            employeeCode: codes[i],
            dateOfJoining: row.dateOfJoining,
            employmentType: row.employmentType,
            status: row.status,
            workEmail: row.workEmail ?? undefined,
            phone: row.phone ?? undefined,
            branchId: r.branchId,
            departmentId: r.departmentId,
            designationId: r.designationId,
            managerId,
            statutory: {
              pan: row.pan ?? undefined,
              uan: row.uan ?? undefined,
              esiNumber: row.esiNumber ?? undefined,
              aadhaarLast4: row.aadhaarLast4 ?? undefined,
              taxRegime: row.taxRegime,
            },
            bank: row.bank ? { ...row.bank, bankName: row.bank.bankName ?? undefined } : undefined,
          },
          codes[i]!,
        ),
        dateOfBirth: row.dateOfBirth,
        gender: row.gender,
      };
    });
    await scoped(ctx).insertMany(Employee, docs, { session });

    const batch = new Types.ObjectId().toHexString();
    const entries: AuditEntry[] = rows.map((r, i) => ({
      action: "employee.created",
      entityType: "employee",
      entityId: String(ids[i]),
      after: {
        employeeCode: codes[i],
        name: `${r.row.firstName} ${r.row.lastName}`.trim(),
        dateOfJoining: r.row.dateOfJoining,
        pan: r.row.pan ? `•••••••${lastChars(r.row.pan)}` : undefined,
        bankAccount: r.row.bank ? `••••${lastChars(r.row.bank.accountNumber)}` : undefined,
      },
      meta: { via: "import", batch, rowNumber: payload.rows[i]!.rowNumber },
    }));
    await writeAuditMany(ctx, entries, { session });
    await writeAudit(
      ctx,
      {
        action: "employee.imported",
        entityType: "company",
        entityId: String(ctx.companyId),
        after: { count: rows.length, fileName: payload.fileName },
        meta: { batch },
      },
      { session },
    );
    return { created: rows.length };
  });
}
