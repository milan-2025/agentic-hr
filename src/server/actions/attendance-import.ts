"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { attendanceImportPayloadSchema } from "@/lib/attendance/import";
import { assertCan, requireMember } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/rate-limit";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import { memberAction } from "./guard";
import { errorState, formObject, type ActionState } from "./types";
import {
  linkMachineId,
  previewAttendanceImport,
  runAttendanceImport,
  undoAttendanceImport,
  type AttendanceImportPreview,
} from "@/server/services/attendance-import";
import type { ImportPlan } from "@/lib/attendance/import";

type Fail = { ok: false; message: string };
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const payloadInput = z.object({ companySlug: slugSchema, payload: attendanceImportPayloadSchema });

function fail(err: unknown): Fail {
  if (err instanceof DomainError || err instanceof ForbiddenError) {
    return { ok: false, message: err.message };
  }
  throw err;
}

async function member(companySlug: string) {
  const ctx = await requireMember(companySlug);
  assertCan(ctx, "employees:write");
  return ctx;
}

async function prepare(input: unknown) {
  const parsed = payloadInput.safeParse(input);
  if (!parsed.success) {
    throw new DomainError(parsed.error.issues[0]?.message ?? "The file couldn't be read.");
  }
  const ctx = await member(parsed.data.companySlug);
  if (!(await rateLimit("upload", `company:${String(ctx.companyId)}`))) {
    throw new DomainError("Too many imports in the last hour. Please try again later.");
  }
  return { ctx, payload: parsed.data.payload };
}

const revalidate = (slug: string) => {
  revalidatePath(`/${slug}/attendance`, "layout");
  revalidatePath(`/${slug}/me`, "layout");
};

/** What the file would do. Writes nothing. */
export async function previewAttendanceImportAction(
  input: unknown,
): Promise<{ ok: true; preview: AttendanceImportPreview } | Fail> {
  try {
    const { ctx, payload } = await prepare(input);
    return { ok: true, preview: await previewAttendanceImport(ctx, payload, new Date()) };
  } catch (err) {
    return fail(err);
  }
}

/** Saves the punches as one undoable import. */
export async function runAttendanceImportAction(
  input: unknown,
): Promise<{ ok: true; importId: string; stats: ImportPlan["stats"] } | Fail> {
  try {
    const { ctx, payload } = await prepare(input);
    const res = await runAttendanceImport(ctx, payload, new Date());
    revalidate(ctx.companySlug);
    return { ok: true, ...res };
  } catch (err) {
    return fail(err);
  }
}

/** Undo button in the import history (a form action, so it works as an ActionButton). */
export async function undoAttendanceImportAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "employees:write", async (ctx) => {
    const id = objectId.safeParse(data.importId);
    if (!id.success) return errorState("Import not found.");
    const res = await undoAttendanceImport(ctx, id.data, new Date());
    revalidate(ctx.companySlug);
    return {
      status: "success",
      message: `Import undone. ${res.days} ${res.days === 1 ? "day" : "days"} cleared.`,
    };
  });
}

const linkInput = z.object({
  companySlug: slugSchema,
  employeeId: objectId,
  machineId: z.string().trim().min(1).max(40),
});

/** Gives an unknown ID from the file to an employee, so the preview can match it. */
export async function linkMachineIdAction(input: unknown): Promise<{ ok: true } | Fail> {
  try {
    const parsed = linkInput.safeParse(input);
    if (!parsed.success) throw new DomainError("Pick an employee.");
    const ctx = await member(parsed.data.companySlug);
    await linkMachineId(ctx, parsed.data.employeeId, parsed.data.machineId);
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
