"use client";

import { Lock } from "lucide-react";
import { useActionState } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import {
  updateEmployeeBankAction,
  updateEmployeeStatutoryAction,
} from "@/server/actions/employees";
import { idleState } from "@/server/actions/types";
import type { EmployeeProfile } from "@/server/services/employee-queries";
import { FormActions, FormSection, SelectField } from "./form-layout";
import { ActionForm } from "@/components/shared/action-form";

function EncryptedNote() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground sm:col-span-2">
      <Lock className="size-3.5" /> Stored encrypted. Only HR, payroll and the owner can see it in
      full.
    </p>
  );
}

export function EmployeeStatutoryForm({
  companySlug,
  employeeId,
  statutory,
  cancelHref,
}: {
  companySlug: string;
  employeeId: string;
  statutory: NonNullable<EmployeeProfile["statutory"]>;
  cancelHref: string;
}) {
  const [state, action] = useActionState(updateEmployeeStatutoryAction, idleState);
  const e = state.fieldErrors ?? {};
  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="employeeId" value={employeeId} />
      <FormSection
        title="Tax & statutory IDs"
        description="Needed for PF, ESI and income-tax (TDS). Leave blank if not available yet."
      >
        <FormField
          label="PAN"
          name="pan"
          autoComplete="off"
          className="uppercase"
          maxLength={10}
          placeholder={statutory.panLast4 ? `Saved: •••••••${statutory.panLast4}` : "ABCDE1234F"}
          hint={statutory.panLast4 ? "Leave blank to keep the saved PAN." : undefined}
          errors={e.pan}
        />
        <SelectField
          label="Income-tax regime"
          name="taxRegime"
          defaultValue={statutory.taxRegime}
          hint="New regime is the default unless the employee chooses old."
          errors={e.taxRegime}
        >
          <option value="new">New regime</option>
          <option value="old">Old regime</option>
        </SelectField>
        <FormField
          label="UAN (PF number)"
          name="uan"
          inputMode="numeric"
          maxLength={14}
          defaultValue={statutory.uan ?? ""}
          hint="12 digits, from the EPFO portal."
          errors={e.uan}
        />
        <FormField
          label="ESI number"
          name="esiNumber"
          inputMode="numeric"
          maxLength={12}
          defaultValue={statutory.esiNumber ?? ""}
          hint="10 digits, only for staff covered by ESI."
          errors={e.esiNumber}
        />
        <FormField
          label="Aadhaar (last 4 digits only)"
          name="aadhaarLast4"
          inputMode="numeric"
          maxLength={4}
          defaultValue={statutory.aadhaarLast4 ?? ""}
          hint="We never store the full Aadhaar number."
          errors={e.aadhaarLast4}
        />
        <EncryptedNote />
      </FormSection>
      <FormMessage status={state.status === "error" ? "error" : "idle"} message={state.message} />
      <FormActions cancelHref={cancelHref} submitLabel="Save changes" />
    </ActionForm>
  );
}

export function EmployeeBankForm({
  companySlug,
  employeeId,
  bank,
  cancelHref,
}: {
  companySlug: string;
  employeeId: string;
  bank: NonNullable<EmployeeProfile["bank"]>;
  cancelHref: string;
}) {
  const [state, action] = useActionState(updateEmployeeBankAction, idleState);
  const e = state.fieldErrors ?? {};
  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="employeeId" value={employeeId} />
      <FormSection
        title="Salary bank account"
        description={
          bank.accountLast4
            ? `Currently paid to account ending ${bank.accountLast4}. Enter the full details to change it.`
            : "Where this person's salary is paid."
        }
      >
        <FormField
          label="Account holder name"
          name="holderName"
          defaultValue={bank.holderName ?? ""}
          autoComplete="off"
          className="sm:col-span-2"
          errors={e.holderName}
        />
        <FormField
          label="Account number"
          name="accountNumber"
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          errors={e.accountNumber}
        />
        <FormField
          label="Re-enter account number"
          name="confirmAccountNumber"
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          onPaste={(ev) => ev.preventDefault()}
          hint="Typed again to catch mistakes."
          errors={e.confirmAccountNumber}
        />
        <FormField
          label="IFSC"
          name="ifsc"
          defaultValue={bank.ifsc ?? ""}
          className="uppercase"
          maxLength={11}
          placeholder="HDFC0001234"
          errors={e.ifsc}
        />
        <FormField
          label="Bank name (optional)"
          name="bankName"
          defaultValue={bank.bankName ?? ""}
          errors={e.bankName}
        />
        <EncryptedNote />
      </FormSection>
      <FormMessage status={state.status === "error" ? "error" : "idle"} message={state.message} />
      <FormActions cancelHref={cancelHref} submitLabel="Save bank details" />
    </ActionForm>
  );
}
