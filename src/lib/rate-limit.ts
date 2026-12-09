import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { RateLimit } from "@/lib/db/models/rate-limit";

export type RateLimitRule = { limit: number; windowMs: number };

export const RATE_LIMITS = {
  /** Failed logins per email (guards one account against password guessing). */
  loginEmail: { limit: 10, windowMs: 15 * 60 * 1000 },
  /**
   * Failed logins per IP. Higher than per-email because a whole showroom often shares one
   * office IP; only FAILED attempts count, so normal logins never use it up.
   */
  loginIp: { limit: 100, windowMs: 15 * 60 * 1000 },
  /** Signups per email (caps verification / "you already have an account" emails). */
  signup: { limit: 5, windowMs: 60 * 60 * 1000 },
  /**
   * Signups per IP. A showroom's staff often share one office IP and set up their logins
   * together after a bulk invite, so this stays well above a team's size.
   */
  signupIp: { limit: 60, windowMs: 60 * 60 * 1000 },
  passwordReset: { limit: 5, windowMs: 60 * 60 * 1000 },
  verifyEmail: { limit: 5, windowMs: 60 * 60 * 1000 },
  invite: { limit: 50, windowMs: 60 * 60 * 1000 },
  /** Public onboarding-link requests (page actions, uploads) per IP. */
  onboarding: { limit: 200, windowMs: 60 * 60 * 1000 },
  /** Check-ins / check-outs per employee (a normal day needs 2–6). */
  punch: { limit: 30, windowMs: 60 * 60 * 1000 },
  /** Signed upload URLs handed out per company (HR side). */
  upload: { limit: 300, windowMs: 60 * 60 * 1000 },
} satisfies Record<string, RateLimitRule>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;

function windowKey(bucket: RateLimitBucket, identifier: string, now: Date) {
  const { windowMs } = RATE_LIMITS[bucket];
  const window = Math.floor(now.getTime() / windowMs);
  // Hash the identifier so raw emails/IPs aren't stored in this collection.
  const id = createHash("sha256").update(identifier.toLowerCase()).digest("hex").slice(0, 32);
  return { key: `${bucket}:${id}:${window}`, expiresAt: new Date((window + 1) * windowMs) };
}

/** Records one attempt and returns the count in the current window. */
export async function recordAttempt(
  bucket: RateLimitBucket,
  identifier: string,
  now: Date = new Date(),
): Promise<number> {
  const { key, expiresAt } = windowKey(bucket, identifier, now);
  const doc = await RateLimit.findOneAndUpdate(
    { key },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
    { upsert: true, returnDocument: "after" },
  );
  return doc?.count ?? 0;
}

/** True if the limit is already used up for this window (does not record anything). */
export async function isRateLimited(
  bucket: RateLimitBucket,
  identifier: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { key } = windowKey(bucket, identifier, now);
  const doc = await RateLimit.findOne({ key }).lean();
  return (doc?.count ?? 0) >= RATE_LIMITS[bucket].limit;
}

/**
 * Fixed-window rate limit backed by MongoDB (works across serverless instances).
 * Counts every call. Returns true if the request is allowed.
 */
export async function rateLimit(
  bucket: RateLimitBucket,
  identifier: string,
  now: Date = new Date(),
): Promise<boolean> {
  return (await recordAttempt(bucket, identifier, now)) <= RATE_LIMITS[bucket].limit;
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
