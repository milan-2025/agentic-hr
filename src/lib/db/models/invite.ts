import { model, Schema } from "mongoose";
import { reuseModel } from "../reuse-model";
import { ROLES } from "@/lib/auth/roles";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

/** Email invite to join a company with a role. Only the token hash is stored. */
const inviteSchema = new Schema(
  {
    ...tenantFields,
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, required: true, enum: ROLES },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
    acceptedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
inviteSchema.plugin(tenantPlugin);
inviteSchema.index({ companyId: 1, email: 1 });

const make = () => model("Invite", inviteSchema);
export const Invite = reuseModel("Invite", inviteSchema, make);
