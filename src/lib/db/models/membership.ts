import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";
import { ROLES } from "@/lib/auth/roles";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

/** userId ↔ companyId ↔ role. */
const membershipSchema = new Schema(
  {
    ...tenantFields,
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    role: { type: String, required: true, enum: ROLES },
    status: { type: String, enum: ["active", "disabled"], default: "active" },
  },
  { timestamps: true },
);
membershipSchema.plugin(tenantPlugin);
membershipSchema.index({ companyId: 1, userId: 1 }, { unique: true });

export type MembershipRaw = InferSchemaType<typeof membershipSchema>;

const make = () => model("Membership", membershipSchema);
export const Membership = reuseModel("Membership", membershipSchema, make);
