"use client";

import { CircleCheck, ShieldCheck } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { ActionForm } from "@/components/shared/action-form";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { FormActions, FormSection, SelectField } from "@/components/employees/form-layout";
import { AddressFields } from "@/components/employees/personal-form";
import { GENDER_LABELS, GENDERS } from "@/lib/employees/constants";
import { submitOnboardingAction } from "@/server/actions/onboarding";
import { idleState } from "@/server/actions/types";

export type OnboardingPrefill = {
  dateOfBirth: string | null;
  personalEmail: string | null;
  uan: string | null;
  esiNumber: string | null;
  aadhaarLast4: string | null;
  taxRegime: "new" | "old";
  panSaved: boolean;
  bankSaved: boolean;
};

export function OnboardingForm({
  token,
  firstName,
  companyName,
  prefill,
  consent,
  documents,
}: {
  token: string;
  firstName: string;
  companyName: string;
  prefill: OnboardingPrefill;
  consent: { title: string; points: string[] };
  /** Upload section, rendered before the submit button (uploads stop once submitted). */
  documents: ReactNode;
}) {
  const [state, action] = useActionState(submitOnboardingAction, idleState);
  const [same, setSame] = useState(true);
  const e = state.fieldErrors ?? {};

  if (state.status === "success") {
    return (
      <div className="ahr-fade-up grid place-items-center gap-3 rounded-2xl border bg-card p-8 text-center">
        <CircleCheck className="size-12 text-positive" />
        <h2 className="text-xl font-semibold">Thank you, {firstName}!</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Your details have been sent to {companyName}&apos;s HR team. Once they&apos;ve checked
          them, you&apos;ll get a link to set up your login, where you can see your payslips and
          attendance. They&apos;ll contact you if anything is missing. You can close this page now.
        </p>
      </div>
    );
  }

  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="token" value={token} />

      <FormSection title="About you">
        <FormField
          label="Date of birth"
          name="dateOfBirth"
          type="date"
          defaultValue={prefill.dateOfBirth ?? ""}
          errors={e.dateOfBirth}
        />
        <SelectField label="Gender" name="gender" defaultValue="" errors={e.gender}>
          <option value="">Prefer not to say</option>
          {GENDERS.map((g) => (
            <option key={g} value={g}>
              {GENDER_LABELS[g]}
            </option>
          ))}
        </SelectField>
        <FormField
          label="Personal email"
          name="personalEmail"
          type="email"
          inputMode="email"
          autoComplete="email"
          defaultValue={prefill.personalEmail ?? ""}
          errors={e.personalEmail}
          className="sm:col-span-2"
        />
      </FormSection>

      <FormSection title="Where you live now">
        <AddressFields prefix="currentAddress" value={null} errors={e} />
      </FormSection>

      <FormSection title="Permanent address">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 sm:col-span-2">
          <input
            type="checkbox"
            name="permanentSameAsCurrent"
            checked={same}
            onChange={(ev) => setSame(ev.target.checked)}
            className="size-4 accent-primary"
          />
          <span className="text-sm">Same as where I live now</span>
        </label>
        {!same ? <AddressFields prefix="permanentAddress" value={null} errors={e} /> : null}
      </FormSection>

      <FormSection
        title="Emergency contact"
        description="Someone we can call if something happens to you at work."
      >
        <FormField label="Name" name="emergencyContact.name" errors={e["emergencyContact.name"]} />
        <FormField
          label="Relation"
          name="emergencyContact.relation"
          placeholder="Father, spouse…"
          errors={e["emergencyContact.relation"]}
        />
        <FormField
          label="Mobile number"
          name="emergencyContact.phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          errors={e["emergencyContact.phone"] ?? e.emergencyContact}
        />
      </FormSection>

      <FormSection
        title="Tax & PF"
        description="Needed to deduct the right tax and to add your PF and ESI."
      >
        <FormField
          label="PAN"
          name="pan"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={10}
          placeholder={prefill.panSaved ? "Already on file" : "ABCDE1234F"}
          hint={prefill.panSaved ? "Leave blank to keep the one HR has." : undefined}
          errors={e.pan}
        />
        <SelectField
          label="Income-tax regime"
          name="taxRegime"
          defaultValue={prefill.taxRegime}
          hint="Not sure? Keep “New regime”. You can change it later with HR."
          errors={e.taxRegime}
        >
          <option value="new">New regime</option>
          <option value="old">Old regime</option>
        </SelectField>
        <FormField
          label="UAN (if you had PF before)"
          name="uan"
          inputMode="numeric"
          maxLength={12}
          defaultValue={prefill.uan ?? ""}
          errors={e.uan}
        />
        <FormField
          label="ESI number (if any)"
          name="esiNumber"
          inputMode="numeric"
          maxLength={17}
          defaultValue={prefill.esiNumber ?? ""}
          errors={e.esiNumber}
        />
        <FormField
          label="Aadhaar: last 4 digits only"
          name="aadhaarLast4"
          inputMode="numeric"
          maxLength={4}
          defaultValue={prefill.aadhaarLast4 ?? ""}
          hint="We never ask for your full Aadhaar number."
          errors={e.aadhaarLast4}
        />
      </FormSection>

      <FormSection
        title="Salary bank account"
        description={
          prefill.bankSaved
            ? "HR already has a bank account for you. Fill this in only to change it."
            : "Your salary will be paid into this account."
        }
      >
        <FormField
          label="Account holder name"
          name="bank.holderName"
          autoComplete="off"
          errors={e["bank.holderName"]}
          className="sm:col-span-2"
        />
        <FormField
          label="Account number"
          name="bank.accountNumber"
          inputMode="numeric"
          autoComplete="off"
          errors={e["bank.accountNumber"]}
        />
        <FormField
          label="Re-enter account number"
          name="bank.confirmAccountNumber"
          inputMode="numeric"
          autoComplete="off"
          onPaste={(ev) => ev.preventDefault()}
          errors={e["bank.confirmAccountNumber"]}
        />
        <FormField
          label="IFSC"
          name="bank.ifsc"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={11}
          placeholder="SBIN0001234"
          errors={e["bank.ifsc"]}
        />
        <FormField
          label="Bank name"
          name="bank.bankName"
          autoComplete="off"
          errors={e["bank.bankName"]}
        />
      </FormSection>

      {documents}

      <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-medium">
          <ShieldCheck className="size-4 text-positive" /> {consent.title}
        </h2>
        <ul className="grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">
          {consent.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3">
          <input
            type="checkbox"
            name="consent"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            aria-invalid={e.consent ? true : undefined}
          />
          <span className="text-sm">
            I have read this and I agree to {companyName} using my details as described.
          </span>
        </label>
        {e.consent ? <p className="text-sm text-negative">{e.consent[0]}</p> : null}
      </section>

      <FormMessage status={state.status === "error" ? "error" : "idle"} message={state.message} />
      <FormActions submitLabel="Send my details" />
    </ActionForm>
  );
}
