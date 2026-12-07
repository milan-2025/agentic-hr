import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

/**
 * Field-level encryption for sensitive values (PAN, bank account number), CLAUDE.md §6 rule 12.
 *
 * - AES-256-GCM with a random 96-bit IV per value; output: `v1.<iv>.<tag>.<ciphertext>` (base64url)
 * - A keyed "blind index" (HMAC-SHA256) lets us find duplicates (same bank account on two
 *   employees) without decrypting. It uses a separate key derived from the master key.
 * - Pure: the caller passes the 32-byte master key (see `fieldKeys()` in ./keys.ts).
 */
export type FieldKeys = { enc: Buffer; index: Buffer };

const VERSION = "v1";

export function deriveFieldKeys(master: Buffer): FieldKeys {
  if (master.length !== 32) throw new Error("FIELD_ENCRYPTION_KEY must decode to 32 bytes");
  const derive = (info: string) =>
    Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), info, 32));
  return { enc: derive("agentichr/field-enc/v1"), index: derive("agentichr/blind-index/v1") };
}

export function encryptField(keys: FieldKeys, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.enc, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ct]
    .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
    .join(".");
}

export function decryptField(keys: FieldKeys, payload: string): string {
  const [version, iv, tag, ct] = payload.split(".");
  if (version !== VERSION || !iv || !tag || ct === undefined) {
    throw new Error("Unrecognised encrypted field format");
  }
  const decipher = createDecipheriv("aes-256-gcm", keys.enc, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString(
    "utf8",
  );
}

/**
 * Deterministic keyed hash of a normalised value. `scope` keeps indexes for different
 * kinds of value apart (a PAN never matches a bank account number).
 */
export function blindIndex(keys: FieldKeys, scope: string, normalised: string): string {
  return createHmac("sha256", keys.index).update(`${scope}:${normalised}`).digest("base64url");
}

/** Last N characters, for display ("•••• 4321"). */
export function lastChars(value: string, n = 4): string {
  return value.slice(-n);
}
