"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertCan, requireMember } from "@/lib/auth/guards";
import { importPayloadSchema } from "@/lib/employees/import";
import { rateLimit } from "@/lib/rate-limit";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import { importEmployees, previewImport, type ImportPlan } from "@/server/services/employee-import";

const inputSchema = z.object({ companySlug: slugSchema, payload: importPayloadSchema });

type Fail = { ok: false; message: string };

async function prepare(input: unknown) {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError(parsed.error.issues[0]?.message ?? "The file couldn't be read.");
  }
  const ctx = await requireMember(parsed.data.companySlug);
  assertCan(ctx, "employees:write");
  if (!(await rateLimit("upload", `company:${String(ctx.companyId)}`))) {
    throw new DomainError("Too many imports in the last hour. Please try again later.");
  }
  return { ctx, payload: parsed.data.payload };
}

function fail(err: unknown): Fail {
  if (err instanceof DomainError || err instanceof ForbiddenError) {
    return { ok: false, message: err.message };
  }
  throw err;
}

/** Checks the rows and returns a preview. Writes nothing. */
export async function previewImportAction(
  input: unknown,
): Promise<{ ok: true; plan: ImportPlan } | Fail> {
  try {
    const { ctx, payload } = await prepare(input);
    return { ok: true, plan: await previewImport(ctx, payload) };
  } catch (err) {
    return fail(err);
  }
}

/** Imports all rows in one transaction, or none. */
export async function runImportAction(
  input: unknown,
): Promise<{ ok: true; created: number } | Fail> {
  try {
    const { ctx, payload } = await prepare(input);
    const res = await importEmployees(ctx, payload);
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    return { ok: true, created: res.created };
  } catch (err) {
    return fail(err);
  }
}
