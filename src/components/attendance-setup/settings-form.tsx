"use client";

import { useActionState, useState } from "react";
import { FormActions, FormSection, SelectField } from "@/components/employees/form-layout";
import { ActionForm } from "@/components/shared/action-form";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { useActionToast } from "@/components/shared/use-action-toast";
import {
  PAID_DAYS_BASES,
  PAID_DAYS_BASIS_LABELS,
  type AttendanceSettings,
} from "@/lib/attendance/schema";
import { saveAttendanceSettingsAction } from "@/server/actions/attendance-setup";
import { idleState } from "@/server/actions/types";

function Toggle({
  name,
  label,
  hint,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 sm:col-span-2">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-primary"
      />
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

export function AttendanceSettingsForm({
  companySlug,
  settings,
}: {
  companySlug: string;
  settings: AttendanceSettings;
}) {
  const [state, action] = useActionState(saveAttendanceSettingsAction, idleState);
  useActionToast(state);
  const [late, setLate] = useState(settings.lateMarks.enabled);
  const [sandwich, setSandwich] = useState(settings.sandwichRule);
  const e = state.fieldErrors ?? {};

  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="companySlug" value={companySlug} />
      <FormMessage status={state.status === "error" ? "error" : "idle"} message={state.message} />

      <FormSection
        title="Days in a month"
        description="How a month's salary is split into days. A day's pay = monthly pay ÷ this number, and each LOP day cuts one day's pay."
      >
        <SelectField
          label="Count a month as"
          name="paidDaysBasis"
          defaultValue={settings.paidDaysBasis}
          className="sm:col-span-2"
          errors={e.paidDaysBasis}
        >
          {PAID_DAYS_BASES.map((b) => (
            <option key={b} value={b}>
              {PAID_DAYS_BASIS_LABELS[b]}
            </option>
          ))}
        </SelectField>
      </FormSection>

      <FormSection title="Late arrivals">
        <Toggle
          name="lateMarksEnabled"
          label="Cut pay for repeated late arrivals"
          hint="Off: late marks are shown, but cost nothing."
          checked={late}
          onChange={setLate}
        />
        {late ? (
          <FormField
            label="Late marks that cost half a day"
            name="lateMarksPerHalfDay"
            type="number"
            inputMode="numeric"
            min={1}
            max={10}
            defaultValue={settings.lateMarks.perHalfDay}
            hint="Arriving after the shift's grace time is one late mark."
            errors={e["lateMarks.perHalfDay"]}
          />
        ) : (
          <input type="hidden" name="lateMarksPerHalfDay" value={settings.lateMarks.perHalfDay} />
        )}
      </FormSection>

      <FormSection title="Leave and holidays">
        <Toggle
          name="sandwichRule"
          label="Sandwich rule"
          hint="A weekly off or holiday between two leave days counts as leave too (e.g. leave on Saturday and Monday uses Sunday as well)."
          checked={sandwich}
          onChange={setSandwich}
        />
        <FormField
          label="Optional holidays per person a year"
          name="optionalHolidayQuota"
          type="number"
          inputMode="numeric"
          min={0}
          max={10}
          defaultValue={settings.optionalHolidayQuota}
          hint="From the holidays marked optional."
          errors={e.optionalHolidayQuota}
        />
        <FormField
          label="Work-from-home days a month (hybrid staff)"
          name="wfhLimitPerMonth"
          type="number"
          inputMode="numeric"
          min={0}
          max={31}
          defaultValue={settings.wfhLimitPerMonth ?? ""}
          placeholder="No limit"
          hint="Beyond this, HR is alerted."
          errors={e.wfhLimitPerMonth}
        />
      </FormSection>

      <p className="rounded-xl border border-review/40 bg-review/10 p-3 text-sm">
        Absent on a working day with no approved leave counts as <b>loss of pay</b>, unless a
        manager or HR corrects it before payroll runs.
      </p>
      <FormActions submitLabel="Save rules" />
    </ActionForm>
  );
}
