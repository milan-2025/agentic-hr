import path from "node:path";
import { describe, expect, it } from "vitest";
import { uploadRequestSchema, MAX_UPLOAD_BYTES, formatBytes } from "@/lib/documents/rules";
import { decodeLocalTicket, encodeLocalTicket, LOCAL_ROOT, localPath } from "@/lib/storage";

const SECRET = "s".repeat(40);
const NOW = 1_800_000_000_000;

describe("local upload tickets (dev stand-in for signed URLs)", () => {
  const t = { op: "put" as const, key: "a/b.pdf", contentType: "application/pdf", size: 10 };

  it("round-trips a valid ticket", () => {
    const token = encodeLocalTicket({ ...t, exp: NOW + 1000 }, SECRET);
    expect(decodeLocalTicket(token, SECRET, NOW)).toMatchObject(t);
  });

  it("rejects expired, tampered or wrongly-signed tickets", () => {
    const token = encodeLocalTicket({ ...t, exp: NOW + 1000 }, SECRET);
    expect(decodeLocalTicket(token, SECRET, NOW + 1000)).toBeNull(); // expired
    expect(decodeLocalTicket(token, "o".repeat(40), NOW)).toBeNull(); // other secret
    const [, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...t, size: 999_999, exp: NOW + 1000 })).toString(
      "base64url",
    );
    expect(decodeLocalTicket(`${forged}.${mac}`, SECRET, NOW)).toBeNull(); // payload swapped
    expect(decodeLocalTicket("garbage", SECRET, NOW)).toBeNull();
  });

  it("never resolves a key outside the uploads folder", () => {
    expect(localPath("companies/x/y.pdf")).toBe(path.join(LOCAL_ROOT, "companies", "x", "y.pdf"));
    expect(() => localPath("../secrets.txt")).toThrow();
    expect(() => localPath("a/../../etc/passwd")).toThrow();
  });
});

describe("uploadRequestSchema", () => {
  const ok = { type: "pan_card", fileName: "pan.pdf", contentType: "application/pdf", size: 1234 };

  it("accepts PDFs and images up to 5 MB", () => {
    expect(uploadRequestSchema.safeParse(ok).success).toBe(true);
    expect(
      uploadRequestSchema.safeParse({ ...ok, contentType: "image/jpeg", size: MAX_UPLOAD_BYTES })
        .success,
    ).toBe(true);
  });

  it("rejects other file types, empty and oversized files", () => {
    expect(uploadRequestSchema.safeParse({ ...ok, contentType: "text/html" }).success).toBe(false);
    expect(uploadRequestSchema.safeParse({ ...ok, contentType: "image/svg+xml" }).success).toBe(
      false,
    );
    expect(uploadRequestSchema.safeParse({ ...ok, size: 0 }).success).toBe(false);
    expect(uploadRequestSchema.safeParse({ ...ok, size: MAX_UPLOAD_BYTES + 1 }).success).toBe(
      false,
    );
    expect(uploadRequestSchema.safeParse({ ...ok, type: "aadhaar_full" }).success).toBe(false);
  });

  it("cleans file names (they only label the download)", () => {
    const r = uploadRequestSchema.parse({ ...ok, fileName: 'my "pan"<card>/../x.pdf' });
    expect(r.fileName).toBe("my _pan__card__.._x.pdf");
  });

  it("formats sizes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(1.5 * 1024 * 1024)).toBe("1.5 MB");
  });
});
