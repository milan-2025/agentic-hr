import { model, Schema, type InferSchemaType } from "mongoose";
import { reuseModel } from "../reuse-model";

/** A login identity. Not tenant-scoped: one user can belong to many companies. */
const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    /** argon2id hash; null for Google-only users. Never selected by default. */
    passwordHash: { type: String, default: null, select: false },
    emailVerifiedAt: { type: Date, default: null },
    image: { type: String, default: null },
    lastLoginAt: { type: Date, default: null },
    disabledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type UserRaw = InferSchemaType<typeof userSchema>;

const make = () => model("User", userSchema);
export const User = reuseModel("User", userSchema, make);
