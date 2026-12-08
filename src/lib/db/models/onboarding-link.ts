import { model, Schema } from "mongoose";
import { reuseModel } from "../reuse-model";
import { tenantFields, tenantPlugin } from "../plugins/tenant";

/**
 * One-time link an employee uses to fill in their own details (no login needed).
 * Only the SHA-256 of the token is stored. A new link revokes older ones.
 */
const onboardingLinkSchema = new Schema(
  {
    ...tenantFields,
    employeeId: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    tokenHash: { type: String, required: true, unique: true },
    sentTo: { type: String, default: null },
    expiresAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
onboardingLinkSchema.plugin(tenantPlugin);
onboardingLinkSchema.index({ companyId: 1, employeeId: 1 });

const make = () => model("OnboardingLink", onboardingLinkSchema);
export const OnboardingLink = reuseModel("OnboardingLink", onboardingLinkSchema, make);
