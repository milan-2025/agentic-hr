/**
 * What's still missing from an employee's record, and who can add it. PURE (used by the
 * /me home and tested on its own).
 */
export type CompletenessInput = {
  dateOfBirth: string | null;
  currentAddress: { line1?: string | null; city?: string | null } | null;
  emergencyContact: { name?: string | null; phone?: string | null } | null;
  panLast4: string | null;
  aadhaarLast4: string | null;
  bankAccountLast4: string | null;
  documentTypes: string[];
};

export type CompletenessItem = {
  key: "dateOfBirth" | "address" | "emergency" | "photo" | "pan" | "aadhaar" | "bank";
  label: string;
  done: boolean;
  /** "you": the employee can add it on their profile; "hr": HR adds it (pay-related). */
  by: "you" | "hr";
};

export function profileCompleteness(i: CompletenessInput): {
  items: CompletenessItem[];
  percent: number;
} {
  const items: CompletenessItem[] = [
    { key: "dateOfBirth", label: "Date of birth", done: Boolean(i.dateOfBirth), by: "you" },
    {
      key: "address",
      label: "Current address",
      done: Boolean(i.currentAddress?.line1 && i.currentAddress?.city),
      by: "you",
    },
    {
      key: "emergency",
      label: "Emergency contact",
      done: Boolean(i.emergencyContact?.name && i.emergencyContact?.phone),
      by: "you",
    },
    { key: "photo", label: "Photo", done: i.documentTypes.includes("photo"), by: "you" },
    { key: "pan", label: "PAN", done: Boolean(i.panLast4), by: "hr" },
    { key: "aadhaar", label: "Aadhaar (last 4 digits)", done: Boolean(i.aadhaarLast4), by: "hr" },
    { key: "bank", label: "Salary bank account", done: Boolean(i.bankAccountLast4), by: "hr" },
  ];
  const percent = Math.round((items.filter((x) => x.done).length / items.length) * 100);
  return { items, percent };
}
