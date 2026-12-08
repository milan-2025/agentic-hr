import { model, Schema } from "mongoose";
import { reuseModel } from "../reuse-model";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

export class AuditLogImmutableError extends Error {
  constructor() {
    super("Audit logs are append-only and cannot be modified or deleted.");
    this.name = "AuditLogImmutableError";
  }
}

/** Append-only audit trail (CLAUDE.md §6 rule 13). */
const auditLogSchema = new Schema(
  {
    ...tenantFields,
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, default: null },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    meta: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);
auditLogSchema.plugin(tenantPlugin);
auditLogSchema.index({ companyId: 1, createdAt: -1 });
auditLogSchema.index({ companyId: 1, entityType: 1, entityId: 1 });

auditLogSchema.pre(
  [
    "updateOne",
    "updateMany",
    "replaceOne",
    "deleteOne",
    "deleteMany",
    "findOneAndUpdate",
    "findOneAndDelete",
    "findOneAndReplace",
  ],
  async function () {
    throw new AuditLogImmutableError();
  },
);
auditLogSchema.pre("save", async function () {
  if (!this.isNew) throw new AuditLogImmutableError();
});

const make = () => model("AuditLog", auditLogSchema);
export const AuditLog = reuseModel("AuditLog", auditLogSchema, make);
