"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/shared/action-form";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
import { Input } from "@/components/ui/input";
import { setLeftAtAction } from "@/server/actions/timesheets";
import { idleState } from "@/server/actions/types";

/** "What time did you leave?" for a day with a check-in but no check-out. */
export function LeftAtForm({
  companySlug,
  date,
  checkedInAt,
  value,
  disabled,
}: {
  companySlug: string;
  date: string;
  checkedInAt: string | null;
  value: string | null;
  disabled: boolean;
}) {
  const [state, action] = useActionState(setLeftAtAction, idleState);
  useActionToast(state);
  return (
    <ActionForm
      action={action}
      className="grid gap-2 rounded-xl border border-review/40 bg-review/10 p-3"
      noValidate
    >
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="date" value={date} />
      <label htmlFor={`left-${date}`} className="text-sm font-medium">
        You didn&apos;t check out. What time did you leave?
      </label>
      <p className="text-xs text-muted-foreground">
        {checkedInAt ? `You checked in at ${checkedInAt}. ` : ""}Your manager approves this with the
        timesheet, and the day stops counting as loss of pay.
      </p>
      <div className="flex gap-2">
        <Input
          id={`left-${date}`}
          name="time"
          type="time"
          defaultValue={value ?? ""}
          disabled={disabled}
          className="h-11 w-36 sm:h-9"
          aria-invalid={!!state.fieldErrors?.time}
        />
        {disabled ? null : (
          <SubmitButton variant="outline">{value ? "Change" : "Save"}</SubmitButton>
        )}
      </div>
      {state.fieldErrors?.time ? (
        <p className="text-xs text-negative" role="alert">
          {state.fieldErrors.time[0]}
        </p>
      ) : null}
    </ActionForm>
  );
}
