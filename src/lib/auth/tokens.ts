import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Types } from "mongoose";
import { AuthToken, type AuthTokenType } from "@/lib/db/models/auth-token";

/** Company invites (members and employee portal logins) work for 7 days. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const TOKEN_TTL_MS: Record<AuthTokenType, number> = {
  verify_email: 24 * 60 * 60 * 1000, // 24 hours
  reset_password: 60 * 60 * 1000, // 1 hour
};

/** 256-bit random token for URLs. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Creates a single-use token; invalidates older unused tokens of the same type for the user. */
export async function issueAuthToken(
  userId: Types.ObjectId,
  type: AuthTokenType,
  now: Date = new Date(),
): Promise<string> {
  const raw = generateToken();
  await AuthToken.updateMany({ userId, type, usedAt: null }, { $set: { usedAt: now } });
  await AuthToken.create({
    userId,
    type,
    tokenHash: hashToken(raw),
    expiresAt: new Date(now.getTime() + TOKEN_TTL_MS[type]),
  });
  return raw;
}

/** Atomically marks the token used. Returns the userId, or null if invalid/expired/used. */
export async function consumeAuthToken(
  raw: string,
  type: AuthTokenType,
  now: Date = new Date(),
): Promise<Types.ObjectId | null> {
  if (!raw || raw.length > 100) return null;
  const doc = await AuthToken.findOneAndUpdate(
    { tokenHash: hashToken(raw), type, usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { returnDocument: "after" },
  );
  return doc?.userId ?? null;
}
