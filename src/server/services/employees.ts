import "server-only";
import { Types, type ClientSession } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { blindIndex, encryptField, lastChars } from "@/lib/crypto/field";
import { fieldKeys } from "@/lib/crypto/keys";
import { connectDb } from "@/lib/db/connect";
import { Branch, Company, Department, Designation, Employee } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { formatEmployeeCode } from "@/lib/employees/code";
import { INDEX_SCOPE } from "@/lib/employees/constants";
import type {
  EmployeeBankInput,
  EmployeeJobInput,
  EmployeeStatutoryInput,
} from "@/lib/employees/schema";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";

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
): Promise<void> {
  const db = scoped(ctx);
  const checks: [string | undefined, () => Promise<unknown>, string][] = [
    [
      input.branchId,
      () => db.findOne(Branch, { _id: input.branchId, archivedAt: null }, { session }).lean(),
      "branchId",
    ],
    [
      input.departmentId,
      () =>
        db.findOne(Department, { _id: input.departmentId, archivedAt: null }, { session }).lean(),
      "departmentId",
    ],
    [
      input.designationId,
      () =>
        db.findOne(Designation, { _id: input.designationId, archivedAt: null }, { session }).lean(),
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
    const created = await scoped(ctx).create(
      Employee,
      {
        employeeCode,
        userId: input.userId ?? null,
        firstName: input.firstName,
        lastName: input.lastName ?? "",
        workEmail: input.workEmail ?? null,
        phone: input.phone ?? null,
        dateOfJoining: input.dateOfJoining,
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
      },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "employee.created",
        entityType: "employee",
        entityId: String(created._id),
        // Never put sensitive values in the audit log: only what changed, masked.
        after: {
          employeeCode,
          name: `${input.firstName} ${input.lastName ?? ""}`.trim(),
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
