"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertCan, requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { onboardingSubmitSchema } from "@/lib/employees/onboarding-schema";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import {
  createOnboardingLink,
  submitOnboarding,
  verifyOnboarding,
} from "@/server/services/onboarding";
import { inviteEmployeeToPortal } from "@/server/services/portal-access";
import { memberAction } from "./guard";
import {
  errorState,
  formObject,
  nestedFormObject,
  pathErrorState,
  type ActionState,
} from "./types";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);

export type SendLinkResult =
  | { ok: true; url: string; emailedTo: string | null; expiresAt: string }
  | { ok: false; message: string };

/** HR: create (and email) a fresh onboarding link. The URL is shown once to copy/share. */
export async function sendOnboardingLinkAction(input: unknown): Promise<SendLinkResult> {
  const parsed = z.object({ companySlug: slugSchema, employeeId: objectId }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Something went wrong. Please reload." };
  try {
    const ctx = await requireMember(parsed.data.companySlug);
    assertCan(ctx, "employees:write");
    if (!(await rateLimit("invite", `company:${String(ctx.companyId)}`))) {
      return { ok: false, message: "Too many links sent in the last hour. Try again later." };
    }
    const res = await createOnboardingLink(ctx, parsed.data.employeeId);
    revalidatePath(`/${ctx.companySlug}/employees/${parsed.data.employeeId}`);
    return {
      ok: true,
      url: res.url,
      emailedTo: res.emailedTo,
      expiresAt: res.expiresAt.toISOString(),
    };
  } catch (err) {
    if (err instanceof DomainError || err instanceof ForbiddenError) {
      return { ok: false, message: err.message };
    }
    throw err;
  }
}

export async function verifyOnboardingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "employees:write", async (ctx) => {
    const id = objectId.safeParse(data.employeeId);
    if (!id.success) return errorState("Employee not found.");
    await verifyOnboarding(ctx, id.data);
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    if (data.invite !== "on" || !can(ctx.role, "members:invite")) {
      return { status: "success", message: "Marked as verified." };
    }
    // Verification is done either way; an invite problem is reported, not fatal.
    try {
      const r = await inviteEmployeeToPortal(ctx, id.data);
      return {
        status: "success",
        message:
          r.result === "invited"
            ? `Marked as verified. Login invite sent to ${r.email}.`
            : `Marked as verified and linked to their existing login (${r.email}).`,
      };
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      return {
        status: "error",
        message: `Marked as verified, but the login invite wasn't sent: ${err.message}`,
      };
    }
  });
}

/** Employee (no login): submit their details from the onboarding link. */
export async function submitOnboardingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const token = z.string().min(20).max(100).safeParse(formData.get("token"));
  if (!token.success) return errorState("This link is not valid.");
  if (!(await rateLimit("onboarding", `ip:${await clientIp()}`))) {
    return errorState("Too many attempts. Please wait a few minutes and try again.");
  }
  const parsed = onboardingSubmitSchema.safeParse(nestedFormObject(formData));
  if (!parsed.success) return pathErrorState(parsed.error, "Please check the highlighted fields.");
  try {
    await submitOnboarding(token.data, parsed.data);
    return { status: "success" };
  } catch (err) {
    if (err instanceof DomainError) {
      return err.field
        ? { status: "error", message: err.message, fieldErrors: { [err.field]: [err.message] } }
        : errorState(err.message);
    }
    throw err;
  }
}
