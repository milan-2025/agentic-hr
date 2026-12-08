"use server";

import { z } from "zod";
import { passwordSchema } from "@/lib/auth/password";
import { connectDb } from "@/lib/db/connect";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import {
  registerUser,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  verifyEmailToken,
} from "@/server/services/auth";
import { errorState, fieldErrorState, formObject, type ActionState } from "./types";

const emailSchema = z.email("Enter a valid email address").max(254).trim().toLowerCase();
const RATE_LIMITED = errorState("Too many attempts. Please wait a few minutes and try again.");

const signUpSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(120),
  email: emailSchema,
  password: passwordSchema,
});

export async function signUpAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse(formObject(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  await connectDb();
  if (!(await rateLimit("signupIp", `ip:${await clientIp()}`))) return RATE_LIMITED;
  if (!(await rateLimit("signup", `email:${parsed.data.email}`))) return RATE_LIMITED;
  await registerUser(parsed.data);
  return {
    status: "success",
    message: `We've sent a verification link to ${parsed.data.email}. Open it to activate your account.`,
  };
}

export async function resendVerificationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z.object({ email: emailSchema }).safeParse(formObject(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  await connectDb();
  if (!(await rateLimit("verifyEmail", `email:${parsed.data.email}`))) return RATE_LIMITED;
  await resendVerification(parsed.data.email);
  return {
    status: "success",
    message: "If that account needs verifying, a new link is on its way.",
  };
}

export async function verifyEmailAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  const ok = await verifyEmailToken(token);
  return ok
    ? { status: "success", message: "Email verified. You can log in now." }
    : errorState("This link is invalid, expired or already used. Request a new one below.");
}

export async function forgotPasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z.object({ email: emailSchema }).safeParse(formObject(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  await connectDb();
  const ip = await clientIp();
  const [a, b] = await Promise.all([
    rateLimit("passwordReset", `email:${parsed.data.email}`),
    rateLimit("passwordReset", `ip:${ip}`),
  ]);
  if (!a || !b) return RATE_LIMITED;
  await requestPasswordReset(parsed.data.email);
  // Same message whether or not the account exists (no account enumeration).
  return {
    status: "success",
    message: `If an account exists for ${parsed.data.email}, you'll get a reset link shortly.`,
  };
}

const resetSchema = z
  .object({ token: z.string().min(1), password: passwordSchema, confirm: z.string() })
  .refine((d) => d.password === d.confirm, {
    path: ["confirm"],
    message: "Passwords don't match",
  });

export async function resetPasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = resetSchema.safeParse(formObject(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const ok = await resetPassword(parsed.data.token, parsed.data.password);
  return ok
    ? { status: "success", message: "Password updated. Log in with your new password." }
    : errorState("This reset link is invalid, expired or already used. Request a new one.");
}
