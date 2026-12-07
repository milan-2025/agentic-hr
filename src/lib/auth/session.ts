import "server-only";
import { getServerSession } from "next-auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { Types } from "mongoose";
import { connectDb } from "@/lib/db/connect";
import { User } from "@/lib/db/models";
import { getAuthOptions } from "./options";

export type CurrentUser = {
  id: Types.ObjectId;
  email: string;
  name: string;
  image: string | null;
};

/**
 * Data Access Layer entry point: the signed-in, active user, or null.
 * Re-checks the DB on every request so disabled users lose access immediately
 * (a JWT alone would stay valid until it expires). Memoised per request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  await cookies(); // request-time read first: marks every caller as dynamic (never prerendered)
  const session = await getServerSession(getAuthOptions());
  const uid = session?.user?.id;
  if (!uid || !Types.ObjectId.isValid(uid)) return null;
  await connectDb();
  const user = await User.findById(uid).lean();
  if (!user || user.disabledAt || !user.emailVerifiedAt) return null;
  return { id: user._id, email: user.email, name: user.name, image: user.image ?? null };
});

export async function requireUser(callbackUrl?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect(callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login");
  }
  return user;
}

/** Only allow same-site relative redirects (blocks open redirects like `//evil.com`). */
export function safeCallbackUrl(url: string | null | undefined, fallback = "/home"): string {
  if (!url || !url.startsWith("/") || url.startsWith("//") || url.startsWith("/\\")) {
    return fallback;
  }
  return url;
}
