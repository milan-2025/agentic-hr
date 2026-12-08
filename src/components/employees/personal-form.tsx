"use client";

import { useActionState, useState } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { GENDER_LABELS, GENDERS } from "@/lib/employees/constants";
import { INDIAN_STATES } from "@/lib/india/states";
import { updateEmployeePersonalAction } from "@/server/actions/employees";
import { updateMyPersonalAction } from "@/server/actions/me";
import { idleState } from "@/server/actions/types";
import type { EmployeeProfile } from "@/server/services/employee-queries";
import { FormActions, FormSection, SelectField } from "./form-layout";
import { ActionForm } from "@/components/shared/action-form";

type Personal = NonNullable<EmployeeProfile["personal"]>;
type Address = Personal["currentAddress"];

function sameAddress(a: Address, b: Address): boolean {
  const norm = (x: Address) => JSON.stringify([x?.line1, x?.line2, x?.city, x?.state, x?.pincode]);
  return Boolean(a?.line1) && norm(a) === norm(b);
}

export function AddressFields({
  prefix,
  value,
  errors,
}: {
  prefix: "currentAddress" | "permanentAddress";
  value: Address;
  errors: Record<string, string[] | undefined>;
}) {
  const err = (k: string) => errors[`${prefix}.${k}`] ?? errors[prefix];
  return (
    <>
      <FormField
        label="Address line 1"
        name={`${prefix}.line1`}
        defaultValue={value?.line1 ?? ""}
        autoComplete="address-line1"
        className="sm:col-span-2"
      />
      <FormField
        label="Address line 2"
        name={`${prefix}.line2`}
        defaultValue={value?.line2 ?? ""}
        autoComplete="address-line2"
        className="sm:col-span-2"
      />
      <FormField label="City" name={`${prefix}.city`} defaultValue={value?.city ?? ""} />
      <SelectField label="State" name={`${prefix}.state`} defaultValue={value?.state ?? ""}>
        <option value="">Not set</option>
        {Object.entries(INDIAN_STATES).map(([code, n]) => (
          <option key={code} value={code}>
            {n}
          </option>
        ))}
      </SelectField>
      <FormField
        label="PIN code"
        name={`${prefix}.pincode`}
        inputMode="numeric"
        maxLength={6}
        defaultValue={value?.pincode ?? ""}
        errors={err("pincode")}
      />
    </>
  );
}

export function EmployeePersonalForm({
  companySlug,
  employeeId,
  personal,
  cancelHref,
  self = false,
}: {
  companySlug: string;
  /** Not needed when `self`: the server finds the record from the session. */
  employeeId?: string;
  personal: Personal;
  cancelHref: string;
  /** The employee editing their own details (in /me). */
  self?: boolean;
}) {
  const [state, action] = useActionState(
    self ? updateMyPersonalAction : updateEmployeePersonalAction,
    idleState,
  );
  const [same, setSame] = useState(sameAddress(personal.currentAddress, personal.permanentAddress));
  // Zod reports nested paths flattened under the top key; show them on the right field.
  const e = state.fieldErrors ?? {};

  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="companySlug" value={companySlug} />
      {employeeId && !self ? <input type="hidden" name="employeeId" value={employeeId} /> : null}

      <FormSection title="About">
        <FormField
          label="Date of birth"
          name="dateOfBirth"
          type="date"
          defaultValue={personal.dateOfBirth ?? ""}
          errors={e.dateOfBirth}
        />
        <SelectField
          label="Gender"
          name="gender"
          defaultValue={personal.gender ?? ""}
          errors={e.gender}
        >
          <option value="">Not set</option>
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
          defaultValue={personal.personalEmail ?? ""}
          errors={e.personalEmail}
          className="sm:col-span-2"
        />
      </FormSection>

      <FormSection title="Current address">
        <AddressFields prefix="currentAddress" value={personal.currentAddress} errors={e} />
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
          <span className="text-sm">Same as current address</span>
        </label>
        {!same ? (
          <AddressFields prefix="permanentAddress" value={personal.permanentAddress} errors={e} />
        ) : null}
      </FormSection>

      <FormSection title="Emergency contact">
        <FormField
          label="Name"
          name="emergencyContact.name"
          defaultValue={personal.emergencyContact?.name ?? ""}
        />
        <FormField
          label="Relation"
          name="emergencyContact.relation"
          defaultValue={personal.emergencyContact?.relation ?? ""}
          placeholder="Father, spouse…"
        />
        <FormField
          label="Mobile number"
          name="emergencyContact.phone"
          type="tel"
          inputMode="tel"
          defaultValue={personal.emergencyContact?.phone ?? ""}
          errors={e.emergencyContact}
        />
      </FormSection>

      <FormMessage status={state.status === "error" ? "error" : "idle"} message={state.message} />
      <FormActions cancelHref={cancelHref} submitLabel="Save changes" />
    </ActionForm>
  );
}
