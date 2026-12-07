import { z } from "zod";

export const EMPLOYEE_STATUSES = ["onboarding", "active", "notice", "exited"] as const;
export const employeeStatusSchema = z.enum(EMPLOYEE_STATUSES);
export type EmployeeStatus = z.infer<typeof employeeStatusSchema>;
export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  onboarding: "Onboarding",
  active: "Active",
  notice: "On notice",
  exited: "Exited",
};

export const EMPLOYMENT_TYPES = ["full_time", "probation", "contract", "intern"] as const;
export const employmentTypeSchema = z.enum(EMPLOYMENT_TYPES);
export type EmploymentType = z.infer<typeof employmentTypeSchema>;
export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  full_time: "Full-time",
  probation: "On probation",
  contract: "Contract",
  intern: "Intern",
};

export const GENDERS = ["female", "male", "other", "undisclosed"] as const;
export const genderSchema = z.enum(GENDERS);
export const GENDER_LABELS: Record<z.infer<typeof genderSchema>, string> = {
  female: "Female",
  male: "Male",
  other: "Other",
  undisclosed: "Prefer not to say",
};

export const TAX_REGIMES = ["new", "old"] as const;
export const taxRegimeSchema = z.enum(TAX_REGIMES);

export const ONBOARDING_STATES = ["not_sent", "sent", "submitted", "verified"] as const;

/** Blind-index scopes (see src/lib/crypto/field.ts). */
export const INDEX_SCOPE = { pan: "pan", bankAccount: "bank_account" } as const;
