"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertCan, requireMember } from "@/lib/auth/guards";
import {
  employeeBankSchema,
  employeeJobSchema,
  employeePersonalSchema,
  employeeStatutorySchema,
} from "@/lib/employees/schema";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import {
  createEmployee,
  revealSensitive,
  updateEmployeeBank,
  updateEmployeeJob,
  updateEmployeePersonal,
  updateEmployeeStatutory,
} from "@/server/services/employees";
import { memberAction } from "./guard";
import {
  errorState,
  fieldErrorState,
  formObject,
  nestedFormObject,
  type ActionState,
} from "./types";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const profilePath = (slug: string, id: string, tab?: string) =>
  `/${slug}/employees/${id}${tab ? `?tab=${tab}` : ""}`;

export async function createEmployeeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  let target: string | null = null;
  const res = await memberAction(data.companySlug, "employees:write", async (ctx) => {
    const parsed = employeeJobSchema.safeParse(data);
    if (!parsed.success) return fieldErrorState(parsed.error);
    const { id } = await createEmployee(ctx, parsed.data);
    revalidatePath(`/${ctx.companySlug}/employees`);
    target = profilePath(ctx.companySlug, id);
    return { status: "success" };
  });
  if (target) redirect(target);
  return res;
}

/** Shared shape for "edit one section of a profile" actions. */
function sectionAction<T>(
  schema: z.ZodType<T>,
  tab: string,
  save: (
    ctx: Parameters<Parameters<typeof memberAction>[2]>[0],
    id: string,
    input: T,
  ) => Promise<unknown>,
  nested = false,
) {
  return async (_prev: ActionState, formData: FormData): Promise<ActionState> => {
    const flat = formObject(formData);
    let target: string | null = null;
    const res = await memberAction(flat.companySlug, "employees:write", async (ctx) => {
      const id = objectId.safeParse(flat.employeeId);
      if (!id.success) return errorState("Employee not found.");
      const parsed = schema.safeParse(nested ? nestedFormObject(formData) : flat);
      if (!parsed.success) return fieldErrorState(parsed.error as z.ZodError);
      await save(ctx, id.data, parsed.data);
      revalidatePath(`/${ctx.companySlug}/employees`, "layout");
      target = profilePath(ctx.companySlug, id.data, tab);
      return { status: "success" };
    });
    if (target) redirect(target);
    return res;
  };
}

const updateJob = sectionAction(employeeJobSchema, "overview", updateEmployeeJob);
const updatePersonal = sectionAction(
  employeePersonalSchema,
  "personal",
  updateEmployeePersonal,
  true,
);
const updateStatutory = sectionAction(employeeStatutorySchema, "bank-tax", updateEmployeeStatutory);
const updateBank = sectionAction(employeeBankSchema, "bank-tax", (ctx, id, input) =>
  updateEmployeeBank(ctx, id, input),
);

export async function updateEmployeeJobAction(prev: ActionState, fd: FormData) {
  return updateJob(prev, fd);
}
export async function updateEmployeePersonalAction(prev: ActionState, fd: FormData) {
  return updatePersonal(prev, fd);
}
export async function updateEmployeeStatutoryAction(prev: ActionState, fd: FormData) {
  return updateStatutory(prev, fd);
}
export async function updateEmployeeBankAction(prev: ActionState, fd: FormData) {
  return updateBank(prev, fd);
}

const revealSchema = z.object({
  companySlug: slugSchema,
  employeeId: objectId,
  field: z.enum(["pan", "bankAccount"]),
});

export type RevealResult = { ok: true; value: string | null } | { ok: false; message: string };

/** Shows one full PAN / bank account number. Needs employees:sensitive; always audited. */
export async function revealSensitiveAction(input: unknown): Promise<RevealResult> {
  const parsed = revealSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Something went wrong." };
  try {
    const ctx = await requireMember(parsed.data.companySlug);
    assertCan(ctx, "employees:sensitive");
    const value = await revealSensitive(ctx, parsed.data.employeeId, parsed.data.field);
    return { ok: true, value };
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof DomainError) {
      return { ok: false, message: err.message };
    }
    throw err;
  }
}
