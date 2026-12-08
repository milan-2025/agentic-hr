"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertCan, requireMember } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/rate-limit";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import {
  cancelPortalInvite,
  inviteEmployeeToPortal,
  inviteManyToPortal,
  MAX_BULK_INVITES,
  removePortalAccess,
} from "@/server/services/portal-access";
import { memberAction } from "./guard";
import { errorState, formObject, type ActionState } from "./types";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);

export type PortalInviteResult =
  | { ok: true; result: "invited"; email: string; url: string }
  | { ok: true; result: "linked"; email: string }
  | { ok: false; message: string };

const inviteInput = z.object({
  companySlug: slugSchema,
  employeeId: objectId,
  email: z.email().max(254).trim().toLowerCase().optional(),
});

/** HR: invite (or re-invite) one employee. Returns the link so HR can also share it. */
export async function inviteToPortalAction(input: unknown): Promise<PortalInviteResult> {
  const parsed = inviteInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Something went wrong. Please reload." };
  try {
    const ctx = await requireMember(parsed.data.companySlug);
    assertCan(ctx, "employees:write");
    assertCan(ctx, "members:invite");
    if (!(await rateLimit("invite", `company:${String(ctx.companyId)}`))) {
      return { ok: false, message: "Too many invites in the last hour. Try again later." };
    }
    const r = await inviteEmployeeToPortal(ctx, parsed.data.employeeId, {
      email: parsed.data.email,
    });
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    return { ok: true, ...r };
  } catch (err) {
    if (err instanceof DomainError || err instanceof ForbiddenError) {
      return { ok: false, message: err.message };
    }
    throw err;
  }
}

export async function cancelPortalInviteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "members:invite", async (ctx) => {
    const id = objectId.safeParse(data.employeeId);
    if (!id.success) return errorState("Employee not found.");
    await cancelPortalInvite(ctx, id.data);
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    return { status: "success", message: "Invite cancelled." };
  });
}

export async function removePortalAccessAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "members:manage", async (ctx) => {
    const id = objectId.safeParse(data.employeeId);
    if (!id.success) return errorState("Employee not found.");
    await removePortalAccess(ctx, id.data);
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    return { status: "success", message: "Login switched off." };
  });
}

/** HR: invite everyone ticked on the bulk-invite page. */
export async function bulkPortalInviteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "members:invite", async (ctx) => {
    const ids = z
      .array(objectId)
      .max(MAX_BULK_INVITES, `You can invite up to ${MAX_BULK_INVITES} people at a time.`)
      .safeParse(formData.getAll("employeeId"));
    if (!ids.success) return errorState(ids.error.issues[0]?.message ?? "Please reload.");
    if (!(await rateLimit("invite", `company:${String(ctx.companyId)}`))) {
      return errorState("Too many invites in the last hour. Try again later.");
    }
    const r = await inviteManyToPortal(ctx, ids.data);
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    const parts = [
      r.invited ? `${r.invited} invite${r.invited === 1 ? "" : "s"} sent` : null,
      r.linked ? `${r.linked} existing login${r.linked === 1 ? "" : "s"} linked` : null,
      r.failed.length ? `${r.failed.length} couldn't be invited` : null,
    ].filter(Boolean);
    return {
      status: r.failed.length && !r.invited && !r.linked ? "error" : "success",
      message: `${parts.join(", ")}.`,
    };
  });
}
