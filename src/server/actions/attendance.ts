"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertCan, requireMember } from "@/lib/auth/guards";
import { attendanceRequestInputSchema } from "@/lib/attendance/requests";
import { isoDateSchema } from "@/lib/employees/schema";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import { decideReview, markDay, punch } from "@/server/services/attendance";
import {
  cancelMyRequest,
  createRequest,
  decideRequest,
} from "@/server/services/attendance-requests";
import { memberAction } from "./guard";
import { errorState, fieldErrorState, formObject, type ActionState } from "./types";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const note = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((v) => (v ? v : null));

function refresh(slug: string) {
  revalidatePath(`/${slug}/me/attendance`);
  revalidatePath(`/${slug}/me`);
  revalidatePath(`/${slug}/attendance`);
}

export type PunchActionResult =
  { ok: true; message: string; flagged: boolean } | { ok: false; message: string };

const punchInput = z.object({
  companySlug: slugSchema,
  kind: z.enum(["in", "out"]),
  location: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracyM: z.number().min(0).max(1_000_000),
    })
    .nullable(),
});

/** The employee's own check-in / check-out (location optional; the server decides). */
export async function punchAction(input: unknown): Promise<PunchActionResult> {
  const parsed = punchInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Something went wrong. Please reload." };
  try {
    const ctx = await requireMember(parsed.data.companySlug);
    assertCan(ctx, "self:write");
    if (!(await rateLimit("punch", `user:${String(ctx.userId)}`))) {
      return { ok: false, message: "Too many tries. Wait a few minutes." };
    }
    const r = await punch(
      ctx,
      parsed.data.kind,
      parsed.data.location,
      await clientIp(),
      new Date(),
    );
    refresh(ctx.companySlug);
    return { ok: true, message: r.message, flagged: r.flagged };
  } catch (err) {
    if (err instanceof DomainError || err instanceof ForbiddenError) {
      return { ok: false, message: err.message };
    }
    throw err;
  }
}

const markInput = z.object({
  employeeId: objectId,
  date: isoDateSchema,
  status: z.enum(["present", "half_day", "absent", "clear"]),
  reason: z.string().trim().min(3, "Say why (it's kept in the audit log)").max(300),
});

/** Manager / HR marks or corrects a day (reason required, audited). */
export async function markDayAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "attendance:approve", async (ctx) => {
    const parsed = markInput.safeParse(data);
    if (!parsed.success) return fieldErrorState(parsed.error);
    const { employeeId, date, status, reason } = parsed.data;
    await markDay(ctx, employeeId, date, status === "clear" ? null : status, reason, new Date());
    refresh(ctx.companySlug);
    return {
      status: "success",
      message: status === "clear" ? "Back to what the check-ins say." : "Day updated.",
    };
  });
}

const decisionInput = z.object({
  decision: z.enum(["approve", "reject"]),
  note,
});

export async function decideReviewAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "attendance:approve", async (ctx) => {
    const parsed = decisionInput
      .extend({ employeeId: objectId, date: isoDateSchema })
      .safeParse(data);
    if (!parsed.success) return errorState("Something went wrong. Please reload.");
    const approve = parsed.data.decision === "approve";
    await decideReview(
      ctx,
      parsed.data.employeeId,
      parsed.data.date,
      approve,
      parsed.data.note,
      new Date(),
    );
    refresh(ctx.companySlug);
    return { status: "success", message: approve ? "Check-in accepted." : "Check-in rejected." };
  });
}

export async function createRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "self:write", async (ctx) => {
    const parsed = attendanceRequestInputSchema.safeParse(data);
    if (!parsed.success) return fieldErrorState(parsed.error);
    await createRequest(ctx, parsed.data, new Date());
    refresh(ctx.companySlug);
    return { status: "success", message: "Sent to your manager." };
  });
}

export async function cancelRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "self:write", async (ctx) => {
    const id = objectId.safeParse(data.id);
    if (!id.success) return errorState("Request not found.");
    await cancelMyRequest(ctx, id.data);
    refresh(ctx.companySlug);
    return { status: "success", message: "Request cancelled." };
  });
}

export async function decideRequestAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "attendance:approve", async (ctx) => {
    const parsed = decisionInput.extend({ id: objectId }).safeParse(data);
    if (!parsed.success) return errorState("Something went wrong. Please reload.");
    const approve = parsed.data.decision === "approve";
    await decideRequest(ctx, parsed.data.id, approve, parsed.data.note, new Date());
    refresh(ctx.companySlug);
    return { status: "success", message: approve ? "Approved." : "Rejected." };
  });
}
