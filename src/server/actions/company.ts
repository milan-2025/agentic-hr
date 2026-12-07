"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { stateCodeSchema } from "@/lib/india/states";
import { slugSchema } from "@/lib/tenant/slug";
import { createCompany, suggestSlug } from "@/server/services/company";
import { DomainError } from "@/server/errors";
import { fieldErrorState, formObject, type ActionState } from "./types";

const createCompanySchema = z.object({
  name: z.string().trim().min(2, "Enter your company name").max(160),
  slug: slugSchema,
  state: stateCodeSchema.refine(Boolean, "Choose a state"),
});

export async function createCompanyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser("/onboarding");
  const parsed = createCompanySchema.safeParse(formObject(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  let slug: string;
  try {
    ({ slug } = await createCompany(user, parsed.data));
  } catch (err) {
    if (err instanceof DomainError) {
      return {
        status: "error",
        message: err.message,
        fieldErrors: err.field ? { [err.field]: [err.message] } : undefined,
      };
    }
    throw err;
  }
  redirect(`/${slug}/dashboard`);
}

/** Live suggestion for the web-address field as the user types the company name. */
export async function suggestSlugAction(name: string): Promise<string> {
  await requireUser("/onboarding");
  const clean = z.string().trim().max(160).safeParse(name);
  if (!clean.success || clean.data.length < 2) return "";
  return suggestSlug(clean.data);
}
