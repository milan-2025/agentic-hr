"use client";

import { Plus } from "lucide-react";
import { useActionState, useState } from "react";
import { ActionForm } from "@/components/shared/action-form";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { DURATION_CHOICES } from "@/lib/attendance/timesheet";
import { formatMinutes } from "@/lib/format";
import { addTimesheetEntryAction } from "@/server/actions/timesheets";
import { idleState, type ActionState } from "@/server/actions/types";

/** One line of the day: what, how long, an optional note. Clears itself after adding. */
export function TimesheetEntryForm({
  companySlug,
  date,
  categories,
  suggestedMinutes,
}: {
  companySlug: string;
  date: string;
  categories: string[];
  suggestedMinutes: number;
}) {
  const [round, setRound] = useState(0);
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await addTimesheetEntryAction(prev, fd);
    if (res.status === "success") setRound((r) => r + 1);
    return res;
  }, idleState);
  useActionToast(state);
  const e = state.fieldErrors ?? {};
  const fallback = DURATION_CHOICES.includes(suggestedMinutes) ? suggestedMinutes : 60;

  return (
    <ActionForm
      key={round}
      action={action}
      className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.2fr)_8rem_minmax(0,1.5fr)_auto]"
      noValidate
    >
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="date" value={date} />
      <label className="sr-only" htmlFor={`cat-${date}`}>
        What did you do?
      </label>
      <NativeSelect id={`cat-${date}`} name="category" defaultValue="" aria-invalid={!!e.category}>
        <option value="" disabled>
          What did you do?
        </option>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </NativeSelect>
      <label className="sr-only" htmlFor={`min-${date}`}>
        How long?
      </label>
      <NativeSelect id={`min-${date}`} name="minutes" defaultValue={String(fallback)}>
        {DURATION_CHOICES.map((m) => (
          <option key={m} value={m}>
            {formatMinutes(m)}
          </option>
        ))}
      </NativeSelect>
      <Input
        name="note"
        aria-label="Note (optional)"
        placeholder="Note (optional)"
        maxLength={200}
        className="col-span-2 h-11 sm:col-span-1 sm:h-9"
      />
      <SubmitButton variant="outline" className="col-span-2 sm:col-span-1">
        <Plus /> Add
      </SubmitButton>
      {e.category || e.minutes ? (
        <p className="col-span-full text-xs text-negative" role="alert">
          {e.category?.[0] ?? e.minutes?.[0]}
        </p>
      ) : null}
    </ActionForm>
  );
}
