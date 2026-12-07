import "server-only";
import { Types, type Model } from "mongoose";
import { writeAudit } from "@/lib/audit";
import { connectDb } from "@/lib/db/connect";
import { Branch, Company, Department, Designation, Employee } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import type { StateCode } from "@/lib/india/states";
import {
  ORG_KIND_LABELS,
  type BranchInput,
  type DepartmentInput,
  type DesignationInput,
  type OrgKind,
} from "@/lib/org/schema";
import { scoped, type TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";

export type BranchRow = {
  id: string;
  name: string;
  code: string | null;
  state: StateCode;
  city: string | null;
  address: string | null;
  isHeadOffice: boolean;
  archived: boolean;
  employeeCount: number;
};
export type DepartmentRow = { id: string; name: string; archived: boolean; employeeCount: number };
export type DesignationRow = DepartmentRow & { isSalesRole: boolean };
export type OrgData = {
  branches: BranchRow[];
  departments: DepartmentRow[];
  designations: DesignationRow[];
};

type OrgDoc = { companyId: Types.ObjectId; name: string; archivedAt?: Date | null };

function modelFor(kind: OrgKind): Model<OrgDoc> {
  const map = { branch: Branch, department: Department, designation: Designation };
  return map[kind] as unknown as Model<OrgDoc>;
}

const EMPLOYEE_FIELD: Record<OrgKind, "branchId" | "departmentId" | "designationId"> = {
  branch: "branchId",
  department: "departmentId",
  designation: "designationId",
};

async function employeeCounts(ctx: TenantContext, kind: OrgKind): Promise<Map<string, number>> {
  const field = EMPLOYEE_FIELD[kind];
  const rows = await scoped(ctx).aggregate<
    typeof Employee extends Model<infer T> ? T : never,
    {
      _id: Types.ObjectId;
      n: number;
    }
  >(Employee, [
    { $match: { status: { $ne: "exited" }, [field]: { $ne: null } } },
    { $group: { _id: "$" + field, n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** Branches, departments and designations with active-employee counts, A→Z. */
export async function listOrg(ctx: TenantContext): Promise<OrgData> {
  await connectDb();
  const db = scoped(ctx);
  const byName = { name: 1 } as const;
  const en = { locale: "en" };
  const [branches, departments, designations, bCount, dCount, gCount] = await Promise.all([
    db.find(Branch).sort(byName).collation(en).lean(),
    db.find(Department).sort(byName).collation(en).lean(),
    db.find(Designation).sort(byName).collation(en).lean(),
    employeeCounts(ctx, "branch"),
    employeeCounts(ctx, "department"),
    employeeCounts(ctx, "designation"),
  ]);
  return {
    branches: branches.map((b) => ({
      id: String(b._id),
      name: b.name,
      code: b.code ?? null,
      state: b.state as StateCode,
      city: b.city ?? null,
      address: b.address ?? null,
      isHeadOffice: b.isHeadOffice,
      archived: Boolean(b.archivedAt),
      employeeCount: bCount.get(String(b._id)) ?? 0,
    })),
    departments: departments.map((d) => ({
      id: String(d._id),
      name: d.name,
      archived: Boolean(d.archivedAt),
      employeeCount: dCount.get(String(d._id)) ?? 0,
    })),
    designations: designations.map((d) => ({
      id: String(d._id),
      name: d.name,
      isSalesRole: d.isSalesRole,
      archived: Boolean(d.archivedAt),
      employeeCount: gCount.get(String(d._id)) ?? 0,
    })),
  };
}

async function duplicate(ctx: TenantContext, kind: OrgKind, name: string): Promise<DomainError> {
  const label = ORG_KIND_LABELS[kind].one.toLowerCase();
  const existing = await scoped(ctx)
    .findOne(modelFor(kind), { name })
    .collation({ locale: "en", strength: 2 })
    .lean();
  return new DomainError(
    existing?.archivedAt
      ? `An archived ${label} has that name. Restore it from the Archived list instead.`
      : `A ${label} with that name already exists.`,
    "name",
  );
}

function parseId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new DomainError("Not found.");
  return new Types.ObjectId(id);
}

export type OrgInput<K extends OrgKind> = K extends "branch"
  ? BranchInput
  : K extends "department"
    ? DepartmentInput
    : DesignationInput;

/**
 * Creates, or updates when `id` is given, a branch/department/designation, with an audit
 * entry. Branches: only one head office; a branch in a new state adds it to company.states.
 */
export async function saveOrgItem<K extends OrgKind>(
  ctx: TenantContext,
  kind: K,
  input: OrgInput<K>,
  id?: string,
): Promise<{ id: string }> {
  await connectDb();
  const model = modelFor(kind);
  const objectId = id ? parseId(id) : null;
  try {
    return await withTransaction(async (session) => {
      const db = scoped(ctx);
      if (kind === "branch" && (input as BranchInput).isHeadOffice) {
        await db.updateMany(
          Branch,
          { isHeadOffice: true, ...(objectId ? { _id: { $ne: objectId } } : {}) },
          { $set: { isHeadOffice: false } },
          { session },
        );
      }
      let savedId: string;
      if (objectId) {
        const before = await db.findById(model, objectId, { session }).lean();
        if (!before) throw new DomainError("Not found.");
        await db.updateOne(model, { _id: objectId }, { $set: input }, { session });
        savedId = String(objectId);
        const { _id: _a, companyId: _b, ...beforeFields } = before as Record<string, unknown>;
        await writeAudit(
          ctx,
          {
            action: "org.updated",
            entityType: kind,
            entityId: savedId,
            before: beforeFields,
            after: input,
          },
          { session },
        );
      } else {
        const created = await db.create(model, input as Partial<OrgDoc>, { session });
        savedId = String(created._id);
        await writeAudit(
          ctx,
          { action: "org.created", entityType: kind, entityId: savedId, after: input },
          { session },
        );
      }
      if (kind === "branch") {
        await Company.updateOne(
          { _id: ctx.companyId },
          { $addToSet: { states: (input as BranchInput).state } },
          { session },
        );
      }
      return { id: savedId };
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw await duplicate(ctx, kind, input.name);
    throw err;
  }
}

/**
 * Archive hides an item from pickers; employees already assigned keep it. Never deleted,
 * because records (and later, locked payslips) refer to it.
 */
export async function setOrgArchived(
  ctx: TenantContext,
  kind: OrgKind,
  id: string,
  archived: boolean,
): Promise<void> {
  await connectDb();
  const objectId = parseId(id);
  const model = modelFor(kind);
  await withTransaction(async (session) => {
    const res = await scoped(ctx).updateOne(
      model,
      { _id: objectId },
      { $set: { archivedAt: archived ? new Date() : null } },
      { session },
    );
    if (res.matchedCount === 0) throw new DomainError("Not found.");
    await writeAudit(
      ctx,
      { action: archived ? "org.archived" : "org.restored", entityType: kind, entityId: id },
      { session },
    );
  });
}
