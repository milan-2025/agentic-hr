import { model, Schema } from "mongoose";
import { reuseModel } from "../reuse-model";

/** Linked OAuth identity (e.g. Google) for a user. Not tenant-scoped. */
const accountSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: String, required: true, enum: ["google"] },
    providerAccountId: { type: String, required: true },
  },
  { timestamps: true },
);
accountSchema.index({ provider: 1, providerAccountId: 1 }, { unique: true });

const make = () => model("Account", accountSchema);
export const Account = reuseModel("Account", accountSchema, make);
