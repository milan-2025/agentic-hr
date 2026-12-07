import "server-only";
import { Types } from "mongoose";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/auth/password";
import { consumeAuthToken, issueAuthToken } from "@/lib/auth/tokens";
import { connectDb } from "@/lib/db/connect";
import { Account, User } from "@/lib/db/models";
import { sendEmail } from "@/lib/email/send";
import {
  accountExistsMessage,
  resetPasswordMessage,
  verifyEmailMessage,
} from "@/lib/email/templates";
import { env } from "@/lib/env";
import { isRateLimited, recordAttempt } from "@/lib/rate-limit";

function appUrl(path: string): string {
  return new URL(path, env().NEXTAUTH_URL).toString();
}

export async function sendVerificationEmail(user: {
  _id: Types.ObjectId;
  email: string;
  name: string;
}): Promise<void> {
  const token = await issueAuthToken(user._id, "verify_email");
  await sendEmail(
    verifyEmailMessage(user.email, user.name, appUrl(`/verify-email?token=${token}`)),
  );
}

/**
 * Registers an email/password user. Same outcome is shown to the caller whether or not the
 * email already exists (prevents account enumeration); the email itself tells the truth.
 */
export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<void> {
  await connectDb();
  const email = input.email.toLowerCase();
  const existing = await User.findOne({ email });
  if (existing) {
    if (!existing.emailVerifiedAt) await sendVerificationEmail(existing);
    else await sendEmail(accountExistsMessage(email, appUrl("/login")));
    return;
  }
  const user = await User.create({
    email,
    name: input.name,
    passwordHash: await hashPassword(input.password),
  });
  await sendVerificationEmail(user);
}

export type CredentialsResult =
  | { ok: true; user: { id: string; email: string; name: string; image: string | null } }
  | { ok: false; reason: "invalid" | "unverified" | "disabled" };

export async function checkCredentials(
  email: string,
  password: string,
): Promise<CredentialsResult> {
  await connectDb();
  const user = await User.findOne({ email: email.toLowerCase() }).select("+passwordHash");
  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    return { ok: false, reason: "invalid" };
  }
  if (!(await verifyPassword(user.passwordHash, password))) return { ok: false, reason: "invalid" };
  if (user.disabledAt) return { ok: false, reason: "disabled" };
  if (!user.emailVerifiedAt) return { ok: false, reason: "unverified" };
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  return {
    ok: true,
    user: { id: String(user._id), email: user.email, name: user.name, image: user.image ?? null },
  };
}

export type LoginResult = CredentialsResult | { ok: false; reason: "rate_limited" };

/**
 * Password login with brute-force protection. Only FAILED attempts (wrong email/password)
 * count toward the limits, so a showroom full of staff on one office IP can log in freely.
 */
export async function attemptPasswordLogin(
  email: string,
  password: string,
  ip: string,
): Promise<LoginResult> {
  await connectDb();
  const emailKey = `email:${email.toLowerCase()}`;
  const ipKey = `ip:${ip}`;
  const [emailBlocked, ipBlocked] = await Promise.all([
    isRateLimited("loginEmail", emailKey),
    isRateLimited("loginIp", ipKey),
  ]);
  if (emailBlocked || ipBlocked) return { ok: false, reason: "rate_limited" };

  const res = await checkCredentials(email, password);
  if (!res.ok && res.reason === "invalid") {
    await Promise.all([recordAttempt("loginEmail", emailKey), recordAttempt("loginIp", ipKey)]);
  }
  return res;
}

export type GoogleProfileInput = {
  sub: string;
  email: string | undefined;
  emailVerified: boolean;
  name: string | undefined;
  image: string | undefined;
};

/**
 * Finds or creates our user for a Google sign-in.
 * Links to an existing email/password account ONLY if Google says the email is verified
 * (otherwise someone could claim another person's account via an unverified Google email).
 */
export async function resolveGoogleUser(
  p: GoogleProfileInput,
): Promise<{ ok: true; userId: Types.ObjectId } | { ok: false; reason: string }> {
  await connectDb();
  const linked = await Account.findOne({ provider: "google", providerAccountId: p.sub });
  if (linked) {
    const user = await User.findById(linked.userId);
    if (!user || user.disabledAt) return { ok: false, reason: "AccountDisabled" };
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    return { ok: true, userId: user._id };
  }

  if (!p.email || !p.emailVerified) return { ok: false, reason: "GoogleEmailNotVerified" };
  const email = p.email.toLowerCase();

  let user = await User.findOne({ email });
  if (user?.disabledAt) return { ok: false, reason: "AccountDisabled" };
  if (!user) {
    user = await User.create({
      email,
      name: p.name?.trim() || email.split("@")[0],
      image: p.image ?? null,
      emailVerifiedAt: new Date(),
    });
  } else if (!user.emailVerifiedAt) {
    // Google proved ownership of this email, so the account is now verified.
    user.emailVerifiedAt = new Date();
    await user.save();
  }
  await Account.create({ userId: user._id, provider: "google", providerAccountId: p.sub });
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  return { ok: true, userId: user._id };
}

export async function userIdForGoogleAccount(sub: string): Promise<string | null> {
  await connectDb();
  const acc = await Account.findOne({ provider: "google", providerAccountId: sub }).lean();
  return acc ? String(acc.userId) : null;
}

export async function verifyEmailToken(token: string): Promise<boolean> {
  await connectDb();
  const userId = await consumeAuthToken(token, "verify_email");
  if (!userId) return false;
  await User.updateOne(
    { _id: userId, emailVerifiedAt: null },
    { $set: { emailVerifiedAt: new Date() } },
  );
  return true;
}

export async function resendVerification(email: string): Promise<void> {
  await connectDb();
  const user = await User.findOne({ email: email.toLowerCase() });
  if (user && !user.emailVerifiedAt && !user.disabledAt) await sendVerificationEmail(user);
}

export async function requestPasswordReset(email: string): Promise<void> {
  await connectDb();
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user || user.disabledAt) return;
  const token = await issueAuthToken(user._id, "reset_password");
  await sendEmail(resetPasswordMessage(user.email, appUrl(`/reset-password?token=${token}`)));
}

export async function resetPassword(token: string, newPassword: string): Promise<boolean> {
  await connectDb();
  const userId = await consumeAuthToken(token, "reset_password");
  if (!userId) return false;
  const now = new Date();
  await User.updateOne(
    { _id: userId },
    { $set: { passwordHash: await hashPassword(newPassword) } },
  );
  // Resetting via an emailed link also proves email ownership.
  await User.updateOne({ _id: userId, emailVerifiedAt: null }, { $set: { emailVerifiedAt: now } });
  return true;
}
