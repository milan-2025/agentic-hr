import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { RateLimit } from "@/lib/db/models/rate-limit";

export type RateLimitRule = { limit: number; windowMs: number };

export const RATE_LIMITS = {
  login: { limit: 10, windowMs: 15 * 60 * 1000 },
  signup: { limit: 5, windowMs: 60 * 60 * 1000 },
  passwordReset: { limit: 5, windowMs: 60 * 60 * 1000 },
  verifyEmail: { limit: 5, windowMs: 60 * 60 * 1000 },
  invite: { limit: 50, windowMs: 60 * 60 * 1000 },
} satisfies Record<string, RateLimitRule>;

/**
 * Fixed-window rate limit backed by MongoDB (works across serverless instances).
 * Returns true if the request is allowed.
 */
export async function rateLimit(
  bucket: keyof typeof RATE_LIMITS,
  identifier: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { limit, windowMs } = RATE_LIMITS[bucket];
  const window = Math.floor(now.getTime() / windowMs);
  // Hash the identifier so raw emails/IPs aren't stored in this collection.
  const id = createHash("sha256").update(identifier.toLowerCase()).digest("hex").slice(0, 32);
  const key = `${bucket}:${id}:${window}`;
  const doc = await RateLimit.findOneAndUpdate(
    { key },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * windowMs) } },
    { upsert: true, returnDocument: "after" },
  );
  return (doc?.count ?? 0) <= limit;
}

/** Best-effort client IP (behind Vercel/Cloudflare proxies). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("cf-connecting-ip") ??
    h.get("x-real-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}
