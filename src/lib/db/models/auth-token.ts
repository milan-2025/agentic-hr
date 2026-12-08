import { model, Schema } from "mongoose";
import { reuseModel } from "../reuse-model";

export const AUTH_TOKEN_TYPES = ["verify_email", "reset_password"] as const;
export type AuthTokenType = (typeof AUTH_TOKEN_TYPES)[number];

/**
 * One-time email tokens. Only the SHA-256 hash is stored; the raw token lives only in the
 * emailed link. Expired rows are removed by a TTL index.
 */
const authTokenSchema = new Schema(
  {
    type: { type: String, required: true, enum: AUTH_TOKEN_TYPES },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, expires: 0 },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

const make = () => model("AuthToken", authTokenSchema);
export const AuthToken = reuseModel("AuthToken", authTokenSchema, make);
