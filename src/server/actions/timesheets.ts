"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { leftAtInputSchema, timesheetEntryInputSchema } from "@/lib/attendance/timesheet";
import { isoDateSchema } from "@/lib/employees/schema";
import {
  addTimesheetEntry,
  decideTimesheet,
  removeTimesheetEntry,
  setLeftAt,
  submitTimesheet,
} from "@/server/services/timesheets";
import { memberAction } from "./guard";
import { errorState, fieldErrorState, formObject, type ActionState } from "./types";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);

function refresh(slug: string) {
  revalidatePath(`/${slug}/me/timesheet`);
  revalidatePath(`/${slug}/me/attendance`);
  revalidatePath(`/${slug}/me`);
  revalidatePath(`/${slug}/attendance`);
}

export async function addTimesheetEntryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "self:write", async (ctx) => {
    const parsed = timesheetEntryInputSchema.safeParse(data);
    if (!parsed.success) return fieldErrorState(parsed.error);
    await addTimesheetEntry(ctx, parsed.data, new Date());
    refresh(ctx.companySlug);
    return { status: "success", message: "Added." };
  });
}

export async function removeTimesheetEntryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "self:write", async (ctx) => {
    const parsed = z.object({ date: isoDateSchema, id: objectId }).safeParse(data);
    if (!parsed.success) return errorState("Entry not found.");
    await removeTimesheetEntry(ctx, parsed.data.date, parsed.data.id, new Date());
    refresh(ctx.companySlug);
    return { status: "success", message: "Removed." };
  });
}

export async function setLeftAtAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "self:write", async (ctx) => {
    const parsed = leftAtInputSchema.safeParse(data);
    if (!parsed.success) return fieldErrorState(parsed.error);
    await setLeftAt(ctx, parsed.data.date, parsed.data.time, new Date());
    refresh(ctx.companySlug);
    return { status: "success", message: "Leaving time saved." };
  });
}

export async function submitTimesheetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "self:write", async (ctx) => {
    const week = isoDateSchema.safeParse(data.weekStart);
    if (!week.success) return errorState("Something went wrong. Please reload.");
    await submitTimesheet(ctx, week.data, new Date());
    refresh(ctx.companySlug);
    return { status: "success", message: "Sent to your manager." };
  });
}

const decisionInput = z.object({
  id: objectId,
  decision: z.enum(["approve", "return"]),
  comment: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v ? v : null)),
});

export async function decideTimesheetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "attendance:approve", async (ctx) => {
    const parsed = decisionInput.safeParse(data);
    if (!parsed.success) return errorState("Something went wrong. Please reload.");
    const approve = parsed.data.decision === "approve";
    await decideTimesheet(ctx, parsed.data.id, approve, parsed.data.comment, new Date());
    refresh(ctx.companySlug);
    return {
      status: "success",
      message: approve ? "Timesheet approved." : "Sent back with your note.",
    };
  });
}
