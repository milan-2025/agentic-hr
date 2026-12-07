"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { roleSchema } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/server/errors";
import {
  acceptInvite,
  acceptInviteById,
  changeMemberRole,
  inviteMember,
  removeMember,
  revokeInvite,
} from "@/server/services/members";
import { memberAction } from "./guard";
import { errorState, fieldErrorState, formObject, type ActionState } from "./types";

const membersPath = (slug: string) => `/${slug}/settings/members`;

const inviteSchema = z.object({
  email: z.email("Enter a valid email address").max(254).trim().toLowerCase(),
  role: roleSchema,
});

export async function inviteMemberAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "members:invite", async (ctx) => {
    const parsed = inviteSchema.safeParse(data);
    if (!parsed.success) return fieldErrorState(parsed.error);
    if (!(await rateLimit("invite", `company:${String(ctx.companyId)}`))) {
      return errorState("Too many invites in the last hour. Please try again later.");
    }
    await inviteMember(ctx, parsed.data);
    revalidatePath(membersPath(ctx.companySlug));
    return { status: "success", message: `Invite sent to ${parsed.data.email}.` };
  });
}

const idSchema = z.object({ id: z.string().min(1).max(64) });

export async function revokeInviteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "members:invite", async (ctx) => {
    const parsed = idSchema.safeParse(data);
    if (!parsed.success) return errorState("Invite not found.");
    await revokeInvite(ctx, parsed.data.id);
    revalidatePath(membersPath(ctx.companySlug));
    return { status: "success", message: "Invite revoked." };
  });
}

export async function changeRoleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "members:manage", async (ctx) => {
    const parsed = idSchema.extend({ role: roleSchema }).safeParse(data);
    if (!parsed.success) return errorState("Choose a valid role.");
    await changeMemberRole(ctx, parsed.data.id, parsed.data.role);
    revalidatePath(membersPath(ctx.companySlug));
    return { status: "success", message: "Role updated." };
  });
}

export async function removeMemberAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "members:manage", async (ctx) => {
    const parsed = idSchema.safeParse(data);
    if (!parsed.success) return errorState("Member not found.");
    await removeMember(ctx, parsed.data.id);
    revalidatePath(membersPath(ctx.companySlug));
    return { status: "success", message: "Member removed." };
  });
}

export async function acceptInviteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  const user = await requireUser(`/invite/${encodeURIComponent(token)}`);
  if (!(await rateLimit("invite", `accept:${await clientIp()}`))) {
    return errorState("Too many attempts. Please try again later.");
  }
  let slug: string;
  try {
    ({ slug } = await acceptInvite(user, token));
  } catch (err) {
    if (err instanceof DomainError) return errorState(err.message);
    throw err;
  }
  redirect(`/${slug}/dashboard`);
}

export async function acceptInviteByIdAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser("/home");
  const parsed = idSchema.safeParse(formObject(formData));
  if (!parsed.success) return errorState("Invite not found.");
  let slug: string;
  try {
    ({ slug } = await acceptInviteById(user, parsed.data.id));
  } catch (err) {
    if (err instanceof DomainError) return errorState(err.message);
    throw err;
  }
  redirect(`/${slug}/dashboard`);
}
