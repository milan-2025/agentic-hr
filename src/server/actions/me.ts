"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { employeePersonalSchema } from "@/lib/employees/schema";
import { ownEmployeeId } from "@/server/services/employee-queries";
import { updateEmployeePersonal } from "@/server/services/employees";
import { memberAction } from "./guard";
import {
  errorState,
  fieldErrorState,
  formObject,
  nestedFormObject,
  type ActionState,
} from "./types";

/**
 * The signed-in employee edits their OWN personal and contact details. The record is
 * found from the session (no employee id is accepted from the browser). Bank, PAN and job
 * details are not editable here: HR changes those.
 */
export async function updateMyPersonalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const flat = formObject(formData);
  let target: string | null = null;
  const res = await memberAction(flat.companySlug, "self:write", async (ctx) => {
    const own = await ownEmployeeId(ctx);
    if (!own) return errorState("Your login isn't linked to an employee record yet.");
    const parsed = employeePersonalSchema.safeParse(nestedFormObject(formData));
    if (!parsed.success) return fieldErrorState(parsed.error);
    await updateEmployeePersonal(ctx, String(own), parsed.data);
    revalidatePath(`/${ctx.companySlug}/me`, "layout");
    revalidatePath(`/${ctx.companySlug}/employees`, "layout");
    target = `/${ctx.companySlug}/me/profile`;
    return { status: "success" };
  });
  if (target) redirect(target);
  return res;
}
