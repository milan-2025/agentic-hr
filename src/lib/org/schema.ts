import { z } from "zod";
import { stateCodeSchema } from "@/lib/india/states";

export const ORG_KINDS = ["branch", "department", "designation"] as const;
export const orgKindSchema = z.enum(ORG_KINDS);
export type OrgKind = z.infer<typeof orgKindSchema>;

export const ORG_KIND_LABELS: Record<OrgKind, { one: string; many: string }> = {
  branch: { one: "Branch", many: "Branches" },
  department: { one: "Department", many: "Departments" },
  designation: { one: "Designation", many: "Designations" },
};

const name = z.string().trim().min(2, "At least 2 characters").max(80);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));
/** HTML checkboxes send "on" when ticked and nothing when not. */
const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal("false"), z.boolean()])
  .optional()
  .transform((v) => v === true || v === "on" || v === "true");

export const branchInputSchema = z.object({
  name,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .max(12)
    .regex(/^[A-Z0-9-]*$/, "Letters, numbers and dashes only")
    .optional()
    .transform((v) => (v ? v : null)),
  state: stateCodeSchema,
  city: optionalText(80),
  address: optionalText(300),
  isHeadOffice: checkbox,
});
export type BranchInput = z.infer<typeof branchInputSchema>;

export const departmentInputSchema = z.object({ name });
export type DepartmentInput = z.infer<typeof departmentInputSchema>;

export const designationInputSchema = z.object({ name, isSalesRole: checkbox });
export type DesignationInput = z.infer<typeof designationInputSchema>;
