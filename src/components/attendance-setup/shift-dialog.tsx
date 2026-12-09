"use client";

import { useActionState, useState, type ReactNode } from "react";
import { SelectField } from "@/components/employees/form-layout";
import { ActionForm } from "@/components/shared/action-form";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { WEEKDAY_LABELS } from "@/lib/attendance/dates";
import { WEEKLY_OFF_CHOICES, weeklyOffChoice } from "@/lib/attendance/forms";
import type { ShiftInput } from "@/lib/attendance/schema";
import { saveShiftAction } from "@/server/actions/attendance-setup";
import { idleState, type ActionState } from "@/server/actions/types";

// Monday first: how people read a week.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const hours = (m: number) => String(Math.round((m / 60) * 100) / 100);

export function ShiftDialog({
  companySlug,
  shift,
  trigger,
}: {
  companySlug: string;
  shift?: ShiftInput & { id: string };
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await saveShiftAction(prev, fd);
    if (res.status === "success") setOpen(false);
    return res;
  }, idleState);
  useActionToast(state);
  const e = state.fieldErrors ?? {};
  const s = shift ?? {
    name: "",
    startTime: "09:30",
    endTime: "18:30",
    graceMinutes: 10,
    fullDayMinutes: 480,
    halfDayMinutes: 240,
    weeklyOffs: [{ weekday: 0, weeks: "all" as const }],
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{shift ? "Edit shift" : "Add shift"}</DialogTitle>
          <DialogDescription>
            Working hours, how long counts as a full or half day, and weekly offs.
          </DialogDescription>
        </DialogHeader>
        <ActionForm key={String(open)} action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="companySlug" value={companySlug} />
          <input type="hidden" name="id" value={shift?.id ?? ""} />
          <FormField
            label="Name"
            name="name"
            defaultValue={s.name}
            placeholder="Showroom shift"
            required
            errors={e.name}
          />
          <div className="grid grid-cols-2 gap-4">
            <FormField
              label="Starts at"
              name="startTime"
              type="time"
              defaultValue={s.startTime}
              errors={e.startTime}
            />
            <FormField
              label="Ends at"
              name="endTime"
              type="time"
              defaultValue={s.endTime}
              hint="Earlier than the start = ends next morning."
              errors={e.endTime}
            />
          </div>
          <FormField
            label="Grace time (minutes)"
            name="graceMinutes"
            type="number"
            inputMode="numeric"
            min={0}
            max={120}
            defaultValue={s.graceMinutes}
            hint="Arriving within this isn't late."
            errors={e.graceMinutes}
          />
          <div className="grid grid-cols-2 gap-4">
            <FormField
              label="Full day (hours)"
              name="fullDayHours"
              type="number"
              inputMode="decimal"
              step="0.5"
              min={1}
              defaultValue={hours(s.fullDayMinutes)}
              errors={e.fullDayHours}
            />
            <FormField
              label="Half day (hours)"
              name="halfDayHours"
              type="number"
              inputMode="decimal"
              step="0.5"
              min={0.5}
              defaultValue={hours(s.halfDayMinutes)}
              errors={e.halfDayHours}
            />
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Weekly offs</legend>
            {WEEK_ORDER.map((d) => (
              <SelectField
                key={d}
                label={WEEKDAY_LABELS[d]!}
                name={`off-${d}`}
                defaultValue={weeklyOffChoice(s.weeklyOffs, d)}
                className="grid-cols-[6rem_1fr] items-center gap-3 [&>label]:text-muted-foreground"
              >
                {WEEKLY_OFF_CHOICES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </SelectField>
            ))}
            {e.weeklyOffs ? (
              <p className="text-xs text-negative" role="alert">
                {e.weeklyOffs[0]}
              </p>
            ) : null}
          </fieldset>
          <FormMessage
            status={state.status === "error" ? "error" : "idle"}
            message={state.message}
          />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <SubmitButton>{shift ? "Save changes" : "Add shift"}</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
