import { Schema, type MongooseQueryMiddleware, type Query } from "mongoose";

export class TenantGuardError extends Error {
  constructor(op: string, model: string) {
    super(
      `Tenant guard: ${model}.${op}() ran without a companyId filter. ` +
        `Use the helpers in src/lib/tenant, or pass { skipTenantGuard: true } for an audited system lookup.`,
    );
    this.name = "TenantGuardError";
  }
}

const GUARDED_QUERY_OPS: MongooseQueryMiddleware[] = [
  "find",
  "findOne",
  "countDocuments",
  "distinct",
  "updateOne",
  "updateMany",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndUpdate",
  "findOneAndDelete",
  "findOneAndReplace",
];

/** Spread into every tenant schema definition so the fields are part of the inferred type. */
export const tenantFields = {
  companyId: {
    type: Schema.Types.ObjectId,
    ref: "Company",
    required: true,
    immutable: true,
    index: true,
  },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", immutable: true },
} as const;

/**
 * Base plugin for every tenant-owned collection (CLAUDE.md §6 rule 10):
 * - requires `...tenantFields` (companyId, createdBy) and adds `createdAt`/`updatedAt`
 * - defence in depth: any query without `companyId` in its top-level filter throws.
 *   Queries should go through `src/lib/tenant`, which always injects it.
 */
export function tenantPlugin(schema: Schema): void {
  if (!schema.path("companyId")) {
    throw new Error("tenantPlugin: spread `...tenantFields` into the schema definition first.");
  }
  schema.set("timestamps", true);

  schema.pre(GUARDED_QUERY_OPS, async function (this: Query<unknown, unknown>) {
    if (this.getOptions().skipTenantGuard === true) return;
    const filter = this.getFilter() as Record<string, unknown>;
    if (filter.companyId == null)
      throw new TenantGuardError(
        (this as unknown as { op?: string }).op ?? "query",
        this.model.modelName,
      );
  });

  schema.pre("aggregate", async function () {
    if (this.options.skipTenantGuard === true) return;
    const first = this.pipeline()[0] as { $match?: Record<string, unknown> } | undefined;
    if (first?.$match?.companyId == null) {
      throw new TenantGuardError("aggregate", this.model().modelName);
    }
  });
}
