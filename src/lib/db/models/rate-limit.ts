import { model, Schema } from "mongoose";
import { reuseModel } from "../reuse-model";

/** Fixed-window counters shared by all server instances. Rows expire via TTL. */
const rateLimitSchema = new Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, required: true, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
});

const make = () => model("RateLimit", rateLimitSchema);
export const RateLimit = reuseModel("RateLimit", rateLimitSchema, make);
