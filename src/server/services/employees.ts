import "server-only";
import { Types, type ClientSession } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { blindIndex, decryptField, encryptField, lastChars } from "@/lib/crypto/field";
import { fieldKeys } from "@/lib/crypto/keys";
import { connectDb } from "@/lib/db/connect";
import { Branch, Company, Department, Designation, Employee } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { formatEmployeeCode } from "@/lib/employees/code";
import { INDEX_SCOPE } from "@/lib/employees/constants";
import type {
  EmployeeBankInput,
  EmployeeJobInput,
  EmployeePersonalInput,
  EmployeeStatutoryInput,
} from "@/lib/employees/schema";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";
import { fullName, reportsOf } from "./employee-queries";

export type Sealed = { enc: string; last4: string; hash: string };

/** Encrypt a sensitive value and compute its display tail + duplicate-check index. */
export function seal(scope: string, normalised: string): Sealed {
  const keys = fieldKeys();
  return {
    enc: encryptField(keys, normalised),
    last4: lastChars(normalised),
    hash: blindIndex(keys, scope, normalised),
  };
}

/**
 * Reserves the next free code from the company counter (atomic $inc). Skips numbers HR
 * already used by typing a code by hand.
 */
async function nextEmployeeCode(ctx: TenantContext, session: ClientSession): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const before = await Company.findOneAndUpdate(
      { _id: ctx.companyId },
      { $inc: { "employeeCode.nextNumber": 1 } },
      { session, returnDocument: "before" },
    ).lean();
    if (!before) throw new Error("Company not found");
    const code = formatEmployeeCode(
      before.employeeCode?.prefix ?? "EMP",
      before.employeeCode?.nextNumber ?? 1,
    );
    const taken = await scoped(ctx).findOne(Employee, { employeeCode: code }, { session }).lean();
    if (!taken) return code;
  }
  throw new DomainError("Couldn't find a free employee code. Type one in.", "employeeCode");
}

/** Every referenced branch/department/designation/manager must belong to this company. */
async function assertRefs(
  ctx: TenantContext,
  input: Pick<EmployeeJobInput, "branchId" | "departmentId" | "designationId" | "managerId">,
  selfId: Types.ObjectId | null,
  session: ClientSession,
  /** Ids the employee already has: these may stay even if since archived. */
  keep: Set<string> = new Set(),
): Promise<void> {
  const db = scoped(ctx);
  const live = (id: string | undefined) => (id && keep.has(id) ? {} : { archivedAt: null });
  const checks: [string | undefined, () => Promise<unknown>, string][] = [
    [
      input.branchId,
      () =>
        db.findOne(Branch, { _id: input.branchId, ...live(input.branchId) }, { session }).lean(),
      "branchId",
    ],
    [
      input.departmentId,
      () =>
        db
          .findOne(
            Department,
            { _id: input.departmentId, ...live(input.departmentId) },
            { session },
          )
          .lean(),
      "departmentId",
    ],
    [
      input.designationId,
      () =>
        db
          .findOne(
            Designation,
            { _id: input.designationId, ...live(input.designationId) },
            { session },
          )
          .lean(),
      "designationId",
    ],
    [
      input.managerId,
      () =>
        db
          .findOne(Employee, { _id: input.managerId, status: { $ne: "exited" } }, { session })
          .lean(),
      "managerId",
    ],
  ];
  for (const [value, find, field] of checks) {
    if (!value) continue;
    if (!(await find())) throw new DomainError("Pick an option from the list.", field);
  }
  if (selfId && input.managerId && selfId.equals(input.managerId)) {
    throw new DomainError("Someone can't be their own manager.", "managerId");
  }
}

export type CreateEmployeeInput = EmployeeJobInput & {
  userId?: Types.ObjectId | null;
  statutory?: EmployeeStatutoryInput;
  bank?: Omit<EmployeeBankInput, "confirmAccountNumber">;
};

/**
 * The stored shape of a new employee (shared by single create and bulk import), with PAN
 * and bank account sealed. companyId/createdBy are added by the tenant helpers.
 */
export function buildEmployeeDoc(input: CreateEmployeeInput, employeeCode: string) {
  const s = input.statutory;
  const b = input.bank;
  return {
    employeeCode,
    userId: input.userId ?? null,
    firstName: input.firstName,
    lastName: input.lastName ?? "",
    workEmail: input.workEmail ?? null,
    phone: input.phone ?? null,
    dateOfJoining: input.dateOfJoining,
    dateOfLeaving: input.dateOfLeaving ?? null,
    status: input.status,
    employmentType: input.employmentType,
    branchId: input.branchId ? new Types.ObjectId(input.branchId) : null,
    departmentId: input.departmentId ? new Types.ObjectId(input.departmentId) : null,
    designationId: input.designationId ? new Types.ObjectId(input.designationId) : null,
    managerId: input.managerId ? new Types.ObjectId(input.managerId) : null,
    statutory: {
      uan: s?.uan ?? null,
      esiNumber: s?.esiNumber ?? null,
      pan: s?.pan ? seal(INDEX_SCOPE.pan, s.pan) : null,
      aadhaarLast4: s?.aadhaarLast4 ?? null,
      taxRegime: s?.taxRegime ?? "new",
    },
    bank: {
      holderName: b?.holderName ?? null,
      ifsc: b?.ifsc ?? null,
      bankName: b?.bankName ?? null,
      account: b ? seal(INDEX_SCOPE.bankAccount, b.accountNumber) : null,
    },
  };
}

/** Creates an employee (auto code if none given), encrypting PAN/bank, with an audit row. */
export async function createEmployee(
  ctx: TenantContext,
  input: CreateEmployeeInput,
  opts: { session?: ClientSession } = {},
): Promise<{ id: string; employeeCode: string }> {
  await connectDb();
  const run = async (session: ClientSession) => {
    await assertRefs(ctx, input, null, session);
    const employeeCode = input.employeeCode ?? (await nextEmployeeCode(ctx, session));
    const s = input.statutory;
    const b = input.bank;
    if (s?.pan) await assertPanUnique(ctx, s.pan, null, session);
    const created = await scoped(ctx).create(Employee, buildEmployeeDoc(input, employeeCode), {
      session,
    });
    await writeAudit(
      ctx,
      {
        action: "employee.created",
        entityType: "employee",
        entityId: String(created._id),
        // Never put sensitive values in the audit log: only what changed, masked.
        after: {
          employeeCode,
          name: fullName(input),
          dateOfJoining: input.dateOfJoining,
          pan: s?.pan ? `•••••••${lastChars(s.pan)}` : undefined,
          bankAccount: b ? `••••${lastChars(b.accountNumber)}` : undefined,
        },
      },
      { session },
    );
    return { id: String(created._id), employeeCode };
  };
  try {
    return opts.session ? await run(opts.session) : await withTransaction(run);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new DomainError("That employee code is already in use.", "employeeCode");
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------------------
// Updates (one per profile section). Each writes a masked before/after diff to the audit log.
// ---------------------------------------------------------------------------------------

function parseEmployeeId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new DomainError("Employee not found.");
  return new Types.ObjectId(id);
}

async function loadForUpdate(ctx: TenantContext, _id: Types.ObjectId, session: ClientSession) {
  const e = await scoped(ctx).findById(Employee, _id, { session }).lean();
  if (!e) throw new DomainError("Employee not found.");
  return e;
}

/** Only the keys whose values changed, for a readable audit entry. */
export function diff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    const x = JSON.stringify(before[key] ?? null);
    const y = JSON.stringify(after[key] ?? null);
    if (x !== y) {
      b[key] = before[key] ?? null;
      a[key] = after[key] ?? null;
    }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}

const idOrNull = (v: string | undefined) => (v ? new Types.ObjectId(v) : null);
const str = (v: unknown) => (v == null ? null : String(v));

export async function updateEmployeeJob(
  ctx: TenantContext,
  id: string,
  input: EmployeeJobInput,
): Promise<void> {
  await connectDb();
  const _id = parseEmployeeId(id);
  try {
    await withTransaction(async (session) => {
      const e = await loadForUpdate(ctx, _id, session);
      const keep = new Set(
        [e.branchId, e.departmentId, e.designationId].filter(Boolean).map(String),
      );
      await assertRefs(ctx, input, _id, session, keep);
      if (input.managerId) {
        // No loops: the new manager can't be someone who (indirectly) reports to this person.
        const reports = await reportsOf(ctx, _id);
        if (reports.some((r) => r.equals(input.managerId!))) {
          throw new DomainError("That person reports to this employee.", "managerId");
        }
      }
      const next = {
        employeeCode: input.employeeCode ?? e.employeeCode,
        firstName: input.firstName,
        lastName: input.lastName ?? "",
        workEmail: input.workEmail ?? null,
        phone: input.phone ?? null,
        dateOfJoining: input.dateOfJoining,
        dateOfLeaving: input.dateOfLeaving ?? null,
        status: input.status,
        employmentType: input.employmentType,
        branchId: idOrNull(input.branchId),
        departmentId: idOrNull(input.departmentId),
        designationId: idOrNull(input.designationId),
        managerId: idOrNull(input.managerId),
      };
      const before = {
        employeeCode: e.employeeCode,
        firstName: e.firstName,
        lastName: e.lastName ?? "",
        workEmail: e.workEmail ?? null,
        phone: e.phone ?? null,
        dateOfJoining: e.dateOfJoining,
        dateOfLeaving: e.dateOfLeaving ?? null,
        status: e.status,
        employmentType: e.employmentType,
        branchId: str(e.branchId),
        departmentId: str(e.departmentId),
        designationId: str(e.designationId),
        managerId: str(e.managerId),
      };
      const changes = diff(before, {
        ...next,
        branchId: str(next.branchId),
        departmentId: str(next.departmentId),
        designationId: str(next.designationId),
        managerId: str(next.managerId),
      });
      if (!changes) return;
      await scoped(ctx).updateOne(Employee, { _id }, { $set: next }, { session });
      await writeAudit(
        ctx,
        {
          action: "employee.updated",
          entityType: "employee",
          entityId: id,
          ...changes,
          meta: { section: "job" },
        },
        { session },
      );
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new DomainError("That employee code is already in use.", "employeeCode");
    }
    throw err;
  }
}

export async function updateEmployeePersonal(
  ctx: TenantContext,
  id: string,
  input: EmployeePersonalInput,
): Promise<void> {
  await connectDb();
  const _id = parseEmployeeId(id);
  await withTransaction(async (session) => {
    const e = await loadForUpdate(ctx, _id, session);
    const permanent = input.permanentSameAsCurrent ? input.currentAddress : input.permanentAddress;
    const next = {
      dateOfBirth: input.dateOfBirth ?? null,
      gender: input.gender ?? null,
      personalEmail: input.personalEmail ?? null,
      currentAddress: input.currentAddress,
      permanentAddress: permanent,
      emergencyContact: input.emergencyContact,
    };
    const changes = diff(
      {
        dateOfBirth: e.dateOfBirth ?? null,
        gender: e.gender ?? null,
        personalEmail: e.personalEmail ?? null,
        currentAddress: e.currentAddress ?? {},
        permanentAddress: e.permanentAddress ?? {},
        emergencyContact: e.emergencyContact ?? {},
      },
      next,
    );
    if (!changes) return;
    await scoped(ctx).updateOne(Employee, { _id }, { $set: next }, { session });
    // Personal details are personal data: record WHICH fields changed, not their values.
    await writeAudit(
      ctx,
      {
        action: "employee.updated",
        entityType: "employee",
        entityId: id,
        meta: { section: "personal", fields: Object.keys(changes.after) },
      },
      { session },
    );
  });
}

/** Throws if another employee of this company already has this PAN. */
export async function assertPanUnique(
  ctx: Pick<TenantContext, "companyId">,
  pan: string,
  selfId: Types.ObjectId | null,
  session?: ClientSession,
): Promise<void> {
  const hash = blindIndex(fieldKeys(), INDEX_SCOPE.pan, pan);
  const other = await Employee.findOne(
    {
      companyId: ctx.companyId,
      "statutory.pan.hash": hash,
      ...(selfId ? { _id: { $ne: selfId } } : {}),
    },
    null,
    { session },
  )
    .select("employeeCode firstName lastName")
    .lean();
  if (other) {
    throw new DomainError(
      `This PAN is already on ${fullName(other)} (${other.employeeCode}).`,
      "pan",
    );
  }
}

/** Statutory IDs. A blank PAN keeps the saved one (we never send the full PAN back to forms). */
export async function updateEmployeeStatutory(
  ctx: TenantContext,
  id: string,
  input: EmployeeStatutoryInput,
): Promise<void> {
  await connectDb();
  const _id = parseEmployeeId(id);
  await withTransaction(async (session) => {
    const e = await loadForUpdate(ctx, _id, session);
    if (input.pan) await assertPanUnique(ctx, input.pan, _id, session);
    const before = {
      uan: e.statutory?.uan ?? null,
      esiNumber: e.statutory?.esiNumber ?? null,
      pan: e.statutory?.pan?.last4 ? `•••••••${e.statutory.pan.last4}` : null,
      aadhaarLast4: e.statutory?.aadhaarLast4 ?? null,
      taxRegime: e.statutory?.taxRegime ?? "new",
    };
    const after = {
      uan: input.uan ?? null,
      esiNumber: input.esiNumber ?? null,
      pan: input.pan ? `•••••••${lastChars(input.pan)}` : before.pan,
      aadhaarLast4: input.aadhaarLast4 ?? null,
      taxRegime: input.taxRegime,
    };
    const changes = diff(before, after);
    if (!changes && !input.pan) return;
    const set: Record<string, unknown> = {
      "statutory.uan": after.uan,
      "statutory.esiNumber": after.esiNumber,
      "statutory.aadhaarLast4": after.aadhaarLast4,
      "statutory.taxRegime": after.taxRegime,
    };
    if (input.pan) set["statutory.pan"] = seal(INDEX_SCOPE.pan, input.pan);
    await scoped(ctx).updateOne(Employee, { _id }, { $set: set }, { session });
    await writeAudit(
      ctx,
      {
        action: "employee.updated",
        entityType: "employee",
        entityId: id,
        ...(changes ?? { before: {}, after: { pan: after.pan } }),
        meta: { section: "statutory" },
      },
      { session },
    );
  });
}

/**
 * Bank details (always re-entered in full). Returns other employees with the SAME account
 * number: allowed (rare family cases) but shown as a warning, and flagged again by the
 * pre-payroll checks in Phase 5.
 */
export async function updateEmployeeBank(
  ctx: TenantContext,
  id: string,
  input: Omit<EmployeeBankInput, "confirmAccountNumber">,
): Promise<{ sharedWith: string[] }> {
  await connectDb();
  const _id = parseEmployeeId(id);
  return withTransaction(async (session) => {
    const e = await loadForUpdate(ctx, _id, session);
    const account = seal(INDEX_SCOPE.bankAccount, input.accountNumber);
    await scoped(ctx).updateOne(
      Employee,
      { _id },
      {
        $set: {
          "bank.holderName": input.holderName,
          "bank.ifsc": input.ifsc,
          "bank.bankName": input.bankName ?? null,
          "bank.account": account,
        },
      },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "employee.updated",
        entityType: "employee",
        entityId: id,
        before: {
          holderName: e.bank?.holderName ?? null,
          ifsc: e.bank?.ifsc ?? null,
          account: e.bank?.account?.last4 ? `••••${e.bank.account.last4}` : null,
        },
        after: {
          holderName: input.holderName,
          ifsc: input.ifsc,
          account: `••••${account.last4}`,
        },
        meta: { section: "bank" },
      },
      { session },
    );
    const shared = await scoped(ctx)
      .find(Employee, { "bank.account.hash": account.hash, _id: { $ne: _id } }, { session })
      .select("employeeCode firstName lastName")
      .lean();
    return {
      sharedWith: shared.map((o) => `${fullName(o)} (${o.employeeCode})`),
    };
  });
}

export type SensitiveField = "pan" | "bankAccount";

/** Decrypts one sensitive value for display. Always audited. Caller checks permission. */
export async function revealSensitive(
  ctx: TenantContext,
  id: string,
  field: SensitiveField,
): Promise<string | null> {
  await connectDb();
  const _id = parseEmployeeId(id);
  const path = field === "pan" ? "statutory.pan.enc" : "bank.account.enc";
  const e = await scoped(ctx).findById(Employee, _id).select(`+${path}`).lean();
  if (!e) throw new DomainError("Employee not found.");
  const enc = field === "pan" ? e.statutory?.pan?.enc : e.bank?.account?.enc;
  if (!enc) return null;
  const value = decryptField(fieldKeys(), enc);
  await writeAudit(ctx, {
    action: "employee.sensitive_viewed",
    entityType: "employee",
    entityId: id,
    meta: { field },
  });
  return value;
}
