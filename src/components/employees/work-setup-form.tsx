"use client";

import { useActionState, useState } from "react";
import { FormActions, FormSection, SelectField } from "@/components/employees/form-layout";
import { ActionForm } from "@/components/shared/action-form";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { useActionToast } from "@/components/shared/use-action-toast";
import { WEEKDAY_SHORT } from "@/lib/attendance/dates";
import { WORK_MODE_LABELS, WORK_MODES, type WorkMode } from "@/lib/attendance/schema";
import { saveWorkSetupAction } from "@/server/actions/attendance-setup";
import { idleState } from "@/server/actions/types";

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function WorkSetupForm({
  companySlug,
  employeeId,
  work,
  shifts,
  cancelHref,
}: {
  companySlug: string;
  employeeId: string;
  work: { mode: WorkMode; wfhDays: number[]; shiftId: string | null; biometricId: string | null };
  shifts: { id: string; name: string; startTime: string; endTime: string; isDefault: boolean }[];
  cancelHref: string;
}) {
  const [state, action] = useActionState(saveWorkSetupAction, idleState);
  useActionToast(state);
  const [mode, setMode] = useState<WorkMode>(work.mode);
  const e = state.fieldErrors ?? {};
  const defaultShift = shifts.find((s) => s.isDefault);

  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="employeeId" value={employeeId} />
      <FormMessage status={state.status === "error" ? "error" : "idle"} message={state.message} />

      <FormSection
        title="Where they work"
        description="Decides whether check-ins are matched to their branch's location."
      >
        <fieldset className="grid gap-2 sm:col-span-2">
          <legend className="sr-only">Work mode</legend>
          {WORK_MODES.map((m) => (
            <label
              key={m}
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 has-checked:border-primary has-checked:bg-primary/10"
            >
              <input
                type="radio"
                name="workMode"
                value={m}
                checked={mode === m}
                onChange={() => setMode(m)}
                className="mt-0.5 accent-primary"
              />
              <span className="grid gap-0.5">
                <span className="text-sm font-medium">{WORK_MODE_LABELS[m].label}</span>
                <span className="text-xs text-muted-foreground">{WORK_MODE_LABELS[m].hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {mode === "hybrid" ? (
          <fieldset className="grid gap-2 sm:col-span-2">
            <legend className="mb-1 text-sm font-medium">Work-from-home days</legend>
            <div className="flex flex-wrap gap-2">
              {WEEK_ORDER.map((d) => (
                <label
                  key={d}
                  className="flex min-h-11 min-w-14 cursor-pointer items-center justify-center rounded-xl border px-3 text-sm has-checked:border-primary has-checked:bg-primary/10 has-checked:font-medium"
                >
                  <input
                    type="checkbox"
                    name="wfhDays"
                    value={d}
                    defaultChecked={work.wfhDays.includes(d)}
                    className="sr-only"
                  />
                  {WEEKDAY_SHORT[d]}
                </label>
              ))}
            </div>
            {e.wfhDays ? (
              <p className="text-xs text-negative" role="alert">
                {e.wfhDays[0]}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Other working days are office days. One-off changes go through a WFH request.
              </p>
            )}
          </fieldset>
        ) : null}
      </FormSection>

      <FormSection title="Shift">
        <SelectField
          label="Shift"
          name="shiftId"
          defaultValue={work.shiftId ?? ""}
          className="sm:col-span-2"
          errors={e.shiftId}
        >
          <option value="">
            Company default
            {defaultShift
              ? ` (${defaultShift.name}, ${defaultShift.startTime}–${defaultShift.endTime})`
              : ""}
          </option>
          {shifts
            .filter((s) => !s.isDefault)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.startTime}–{s.endTime})
              </option>
            ))}
        </SelectField>
      </FormSection>

      <FormSection
        title="Biometric machine"
        description="The number the fingerprint / face machine shows for them, so its attendance file can be imported."
      >
        <FormField
          label="Machine ID (optional)"
          name="biometricId"
          defaultValue={work.biometricId ?? ""}
          placeholder="e.g. 107"
          maxLength={20}
          hint="Often called Enroll No, AC-No or User ID on the machine."
          errors={e.biometricId}
        />
      </FormSection>
      <FormActions cancelHref={cancelHref} submitLabel="Save changes" />
    </ActionForm>
  );
}
