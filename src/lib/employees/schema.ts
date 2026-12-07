import { z } from "zod";
import {
  aadhaarLast4Schema,
  bankAccountSchema,
  esiSchema,
  ifscSchema,
  mobileSchema,
  panSchema,
  pincodeSchema,
  uanSchema,
} from "@/lib/india/ids";
import { EMPLOYEE_CODE_RE } from "./code";
import { stateCodeSchema } from "@/lib/india/states";
import {
  employmentTypeSchema,
  employeeStatusSchema,
  genderSchema,
  taxRegimeSchema,
} from "./constants";

/** Empty form fields arrive as "": treat them as "not given". */
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToUndefined, schema.optional());

/** Calendar date as "YYYY-MM-DD" (stored as a string so it never shifts time zone). */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-04-01")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, "Not a real date");

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Pick an option from the list");

export const employeeJobSchema = z
  .object({
    firstName: z.string().trim().min(1, "Required").max(60),
    lastName: opt(z.string().trim().max(60)),
    /** Leave blank to auto-generate (e.g. DM-0007). */
    employeeCode: opt(
      z
        .string()
        .trim()
        .toUpperCase()
        .regex(EMPLOYEE_CODE_RE, "Letters, numbers, / and - only (max 20)"),
    ),
    dateOfJoining: isoDateSchema,
    employmentType: employmentTypeSchema.default("full_time"),
    status: employeeStatusSchema.default("active"),
    branchId: opt(objectIdSchema),
    departmentId: opt(objectIdSchema),
    designationId: opt(objectIdSchema),
    managerId: opt(objectIdSchema),
    workEmail: opt(z.email("Enter a valid email").max(254).toLowerCase()),
    phone: opt(mobileSchema),
    dateOfLeaving: opt(isoDateSchema),
  })
  .refine((v) => v.status !== "exited" || Boolean(v.dateOfLeaving), {
    message: "Last working day is required for someone who has left",
    path: ["dateOfLeaving"],
  })
  .refine((v) => !v.dateOfLeaving || v.dateOfLeaving >= v.dateOfJoining, {
    message: "Can't be before the joining date",
    path: ["dateOfLeaving"],
  });
export type EmployeeJobInput = z.infer<typeof employeeJobSchema>;

const addressSchema = z.object({
  line1: opt(z.string().trim().max(200)),
  line2: opt(z.string().trim().max(200)),
  city: opt(z.string().trim().max(80)),
  state: opt(stateCodeSchema),
  pincode: opt(pincodeSchema),
});
export type AddressInput = z.infer<typeof addressSchema>;

export const employeePersonalSchema = z.object({
  dateOfBirth: opt(isoDateSchema),
  gender: opt(genderSchema),
  personalEmail: opt(z.email("Enter a valid email").max(254).toLowerCase()),
  currentAddress: addressSchema.default({}),
  permanentSameAsCurrent: z
    .union([z.literal("on"), z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((v) => v === true || v === "on" || v === "true"),
  permanentAddress: addressSchema.default({}),
  emergencyContact: z
    .object({
      name: opt(z.string().trim().max(80)),
      relation: opt(z.string().trim().max(40)),
      phone: opt(mobileSchema),
    })
    .default({}),
});
export type EmployeePersonalInput = z.infer<typeof employeePersonalSchema>;

export const employeeStatutorySchema = z.object({
  uan: opt(uanSchema),
  esiNumber: opt(esiSchema),
  pan: opt(panSchema),
  aadhaarLast4: opt(aadhaarLast4Schema),
  taxRegime: taxRegimeSchema.default("new"),
});
export type EmployeeStatutoryInput = z.infer<typeof employeeStatutorySchema>;

export const employeeBankSchema = z
  .object({
    holderName: z.string().trim().min(2, "Required").max(120),
    ifsc: ifscSchema,
    bankName: opt(z.string().trim().max(120)),
    accountNumber: bankAccountSchema,
    confirmAccountNumber: z.string().transform((v) => v.replace(/[\s-]/g, "")),
  })
  .refine((v) => v.accountNumber === v.confirmAccountNumber, {
    message: "Account numbers don't match",
    path: ["confirmAccountNumber"],
  });
export type EmployeeBankInput = z.infer<typeof employeeBankSchema>;
