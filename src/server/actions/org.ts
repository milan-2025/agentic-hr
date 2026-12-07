"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  branchInputSchema,
  departmentInputSchema,
  designationInputSchema,
  ORG_KIND_LABELS,
  orgKindSchema,
  type OrgKind,
} from "@/lib/org/schema";
import { saveOrgItem, setOrgArchived } from "@/server/services/org";
import { memberAction } from "./guard";
import { errorState, fieldErrorState, formObject, type ActionState } from "./types";

const orgPath = (slug: string) => `/${slug}/settings/organisation`;

const SCHEMAS = {
  branch: branchInputSchema,
  department: departmentInputSchema,
  designation: designationInputSchema,
} as const;

const idSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i)
  .optional()
  .or(z.literal("").transform(() => undefined));

/** Create (no id) or update (id) a branch, department or designation. */
export async function saveOrgItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const kind = orgKindSchema.safeParse(data.kind);
    const id = idSchema.safeParse(data.id);
    if (!kind.success || !id.success) return errorState("Something went wrong. Please reload.");
    const parsed = SCHEMAS[kind.data].safeParse(data);
    if (!parsed.success) return fieldErrorState(parsed.error);
    await saveOrgItem(ctx, kind.data as OrgKind, parsed.data as never, id.data);
    revalidatePath(orgPath(ctx.companySlug));
    const label = ORG_KIND_LABELS[kind.data].one;
    return { status: "success", message: id.data ? `${label} updated.` : `${label} added.` };
  });
}

const archiveSchema = z.object({
  kind: orgKindSchema,
  id: z.string().regex(/^[a-f\d]{24}$/i),
  archived: z.enum(["true", "false"]).transform((v) => v === "true"),
});

export async function archiveOrgItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const data = formObject(formData);
  return memberAction(data.companySlug, "org:write", async (ctx) => {
    const parsed = archiveSchema.safeParse(data);
    if (!parsed.success) return errorState("Something went wrong. Please reload.");
    const { kind, id, archived } = parsed.data;
    await setOrgArchived(ctx, kind, id, archived);
    revalidatePath(orgPath(ctx.companySlug));
    const label = ORG_KIND_LABELS[kind].one;
    return { status: "success", message: archived ? `${label} archived.` : `${label} restored.` };
  });
}
