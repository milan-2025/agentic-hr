import "server-only";
import { env } from "@/lib/env";
import { deriveFieldKeys, type FieldKeys } from "./field";

let cached: FieldKeys | undefined;

/** Keys derived from FIELD_ENCRYPTION_KEY (base64, 32 bytes). Throws if it is not set. */
export function fieldKeys(): FieldKeys {
  if (cached) return cached;
  const raw = env().FIELD_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      "FIELD_ENCRYPTION_KEY is not set. Generate one with: " +
        `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`,
    );
  }
  cached = deriveFieldKeys(Buffer.from(raw, "base64"));
  return cached;
}
