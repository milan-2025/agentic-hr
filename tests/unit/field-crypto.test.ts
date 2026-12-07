import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  blindIndex,
  decryptField,
  deriveFieldKeys,
  encryptField,
  lastChars,
} from "@/lib/crypto/field";

const keys = deriveFieldKeys(Buffer.alloc(32, 7));

describe("field encryption", () => {
  it("round-trips a value", () => {
    const enc = encryptField(keys, "ABCPE1234F");
    expect(enc.startsWith("v1.")).toBe(true);
    expect(enc).not.toContain("ABCPE1234F");
    expect(decryptField(keys, enc)).toBe("ABCPE1234F");
  });

  it("uses a fresh IV each time (same input → different ciphertext)", () => {
    expect(encryptField(keys, "123456789012")).not.toBe(encryptField(keys, "123456789012"));
  });

  it("refuses to decrypt with the wrong key", () => {
    const other = deriveFieldKeys(randomBytes(32));
    expect(() => decryptField(other, encryptField(keys, "secret"))).toThrow();
  });

  it("detects tampering", () => {
    const parts = encryptField(keys, "123456789012").split(".");
    const ct = Buffer.from(parts[3]!, "base64url");
    ct[0] = ct[0]! ^ 1;
    parts[3] = ct.toString("base64url");
    expect(() => decryptField(keys, parts.join("."))).toThrow();
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => deriveFieldKeys(Buffer.alloc(16))).toThrow(/32 bytes/);
  });
});

describe("blind index", () => {
  it("is deterministic so duplicates can be found", () => {
    expect(blindIndex(keys, "bank_account", "123456789012")).toBe(
      blindIndex(keys, "bank_account", "123456789012"),
    );
  });

  it("separates scopes and values", () => {
    const a = blindIndex(keys, "bank_account", "123456789012");
    expect(blindIndex(keys, "pan", "123456789012")).not.toBe(a);
    expect(blindIndex(keys, "bank_account", "123456789013")).not.toBe(a);
  });

  it("depends on the secret key (not a plain hash)", () => {
    const other = deriveFieldKeys(Buffer.alloc(32, 8));
    expect(blindIndex(other, "pan", "ABCPE1234F")).not.toBe(blindIndex(keys, "pan", "ABCPE1234F"));
  });
});

describe("lastChars", () => {
  it("keeps the tail for display", () => {
    expect(lastChars("123456789012")).toBe("9012");
    expect(lastChars("AB")).toBe("AB");
  });
});
