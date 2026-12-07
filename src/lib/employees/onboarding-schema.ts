import { z } from "zod";
import {
  aadhaarLast4Schema,
  bankAccountSchema,
  esiSchema,
  ifscSchema,
  panSchema,
  uanSchema,
} from "@/lib/india/ids";
import { taxRegimeSchema } from "./constants";
import { employeePersonalSchema } from "./schema";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = <T extends z.ZodType>(s: T) => z.preprocess(blank, s.optional());

/** Bank block is optional, but if any field is filled, all are required and must match. */
const bankBlock = z
  .object({
    holderName: opt(z.string().trim().min(2, "Required").max(120)),
    ifsc: opt(ifscSchema),
    bankName: opt(z.string().trim().max(120)),
    accountNumber: opt(bankAccountSchema),
    confirmAccountNumber: opt(z.string().transform((v) => v.replace(/[\s-]/g, ""))),
  })
  .default({})
  .superRefine((b, ctx) => {
    const any = b.holderName || b.ifsc || b.accountNumber || b.confirmAccountNumber;
    if (!any) return;
    if (!b.holderName) ctx.addIssue({ code: "custom", path: ["holderName"], message: "Required" });
    if (!b.ifsc) ctx.addIssue({ code: "custom", path: ["ifsc"], message: "Required" });
    if (!b.accountNumber) {
      ctx.addIssue({ code: "custom", path: ["accountNumber"], message: "Required" });
    } else if (b.accountNumber !== b.confirmAccountNumber) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmAccountNumber"],
        message: "Account numbers don't match",
      });
    }
  });

/** Everything the employee fills in on their onboarding link. */
export const onboardingSubmitSchema = employeePersonalSchema.extend({
  consent: z.literal("on", { message: "Please read and accept to continue" }),
  pan: opt(panSchema),
  uan: opt(uanSchema),
  esiNumber: opt(esiSchema),
  aadhaarLast4: opt(aadhaarLast4Schema),
  taxRegime: taxRegimeSchema.default("new"),
  bank: bankBlock,
});
export type OnboardingSubmitInput = z.infer<typeof onboardingSubmitSchema>;
