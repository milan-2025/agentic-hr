import type {
  ClientSession,
  Model,
  PipelineStage,
  QueryFilter,
  Types,
  UpdateQuery,
} from "mongoose";
import type { TenantContext } from "./context";

type TenantDoc = { companyId: Types.ObjectId };
type Opts = { session?: ClientSession };
/** `upsert` inserts when nothing matches: companyId comes from the forced filter, createdBy is stamped. */
type WriteOpts = Opts & { upsert?: boolean };
type NewDoc<T> = Omit<Partial<T>, "companyId" | "createdBy">;

/**
 * Tenant-scoped data access. Every helper forces `companyId` from the server-side context,
 * AFTER spreading the caller's filter, so a filter can never point at another company.
 *
 *   const db = scoped(ctx);
 *   const members = await db.find(Membership, { status: "active" }).lean();
 */
export function scoped(ctx: TenantContext) {
  const companyId = ctx.companyId;

  function where<T extends TenantDoc>(filter: QueryFilter<T> = {}): QueryFilter<T> {
    return { ...filter, companyId } as QueryFilter<T>;
  }

  /** Strip fields the caller must never control on writes. */
  function cleanUpdate<T>(update: UpdateQuery<T>): UpdateQuery<T> {
    const u = { ...update } as Record<string, unknown>;
    delete u.companyId;
    delete u.createdBy;
    for (const op of ["$set", "$setOnInsert", "$unset", "$rename"]) {
      const inner = u[op];
      if (inner && typeof inner === "object") {
        const copy = { ...(inner as Record<string, unknown>) };
        delete copy.companyId;
        delete copy.createdBy;
        u[op] = copy;
      }
    }
    return u as UpdateQuery<T>;
  }

  function writeUpdate<T>(update: UpdateQuery<T>, upsert: boolean): UpdateQuery<T> {
    const u = cleanUpdate(update) as Record<string, unknown>;
    if (upsert) {
      u.$setOnInsert = { ...((u.$setOnInsert as object | undefined) ?? {}), createdBy: ctx.userId };
    }
    return u as UpdateQuery<T>;
  }

  return {
    companyId,
    where,

    find<T extends TenantDoc>(model: Model<T>, filter?: QueryFilter<T>, opts: Opts = {}) {
      return model.find(where(filter), null, { session: opts.session ?? undefined });
    },

    findOne<T extends TenantDoc>(model: Model<T>, filter?: QueryFilter<T>, opts: Opts = {}) {
      return model.findOne(where(filter), null, { session: opts.session ?? undefined });
    },

    findById<T extends TenantDoc>(model: Model<T>, id: Types.ObjectId | string, opts: Opts = {}) {
      return model.findOne(where<T>({ _id: id } as QueryFilter<T>), null, {
        session: opts.session ?? undefined,
      });
    },

    countDocuments<T extends TenantDoc>(model: Model<T>, filter?: QueryFilter<T>) {
      return model.countDocuments(where(filter));
    },

    async create<T extends TenantDoc>(model: Model<T>, doc: NewDoc<T>, opts: Opts = {}) {
      const created = new model({ ...doc, companyId, createdBy: ctx.userId });
      await created.save({ session: opts.session });
      return created;
    },

    /** Bulk insert (one round trip); companyId/createdBy are forced like `create`. */
    async insertMany<T extends TenantDoc>(model: Model<T>, docs: NewDoc<T>[], opts: Opts = {}) {
      return model.insertMany(
        docs.map((d) => ({ ...d, companyId, createdBy: ctx.userId })),
        { session: opts.session ?? undefined, ordered: true },
      );
    },

    updateOne<T extends TenantDoc>(
      model: Model<T>,
      filter: QueryFilter<T>,
      update: UpdateQuery<T>,
      opts: WriteOpts = {},
    ) {
      return model.updateOne(where(filter), writeUpdate(update, !!opts.upsert), {
        session: opts.session ?? undefined,
        upsert: !!opts.upsert,
      });
    },

    updateMany<T extends TenantDoc>(
      model: Model<T>,
      filter: QueryFilter<T>,
      update: UpdateQuery<T>,
      opts: Opts = {},
    ) {
      return model.updateMany(where(filter), cleanUpdate(update), {
        session: opts.session ?? undefined,
      });
    },

    findOneAndUpdate<T extends TenantDoc>(
      model: Model<T>,
      filter: QueryFilter<T>,
      update: UpdateQuery<T>,
      opts: WriteOpts = {},
    ) {
      return model.findOneAndUpdate(where(filter), writeUpdate(update, !!opts.upsert), {
        session: opts.session ?? undefined,
        upsert: !!opts.upsert,
        returnDocument: "after",
        runValidators: true,
      });
    },

    /**
     * Many updateOne writes in one round trip, in order. companyId is forced into every
     * filter (and so onto upserted documents); createdBy is stamped on insert.
     */
    bulkUpdate<T extends TenantDoc>(
      model: Model<T>,
      ops: { filter: QueryFilter<T>; update: UpdateQuery<T>; upsert?: boolean }[],
      opts: Opts = {},
    ) {
      return model.bulkWrite(
        ops.map((op) => ({
          updateOne: {
            filter: where(op.filter),
            update: writeUpdate(op.update, !!op.upsert),
            upsert: !!op.upsert,
          },
        })) as Parameters<Model<T>["bulkWrite"]>[0],
        { session: opts.session ?? undefined, ordered: true },
      );
    },

    deleteOne<T extends TenantDoc>(model: Model<T>, filter: QueryFilter<T>, opts: Opts = {}) {
      return model.deleteOne(where(filter), { session: opts.session ?? undefined });
    },

    aggregate<T extends TenantDoc, R = unknown>(model: Model<T>, pipeline: PipelineStage[]) {
      return model.aggregate<R>([{ $match: { companyId } }, ...pipeline]);
    },
  };
}

export type ScopedDb = ReturnType<typeof scoped>;
