"use client";

import { useActionState, useState, type ReactNode } from "react";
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
import { formatIsoDate } from "@/lib/format";
import { markDayAction } from "@/server/actions/attendance";
import { idleState, type ActionState } from "@/server/actions/types";

const CHOICES = [
  { value: "present", label: "Present", hint: "Paid full day" },
  { value: "half_day", label: "Half day", hint: "Half a day's pay is cut" },
  { value: "absent", label: "Absent", hint: "Loss of pay for the day" },
] as const;

/** Manager / HR sets a day by hand. A reason is required: it goes in the audit log. */
export function MarkDayDialog({
  companySlug,
  employeeId,
  name,
  date,
  overridden,
  trigger,
}: {
  companySlug: string;
  employeeId: string;
  name: string;
  date: string;
  overridden: boolean;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await markDayAction(prev, fd);
    if (res.status === "success") setOpen(false);
    return res;
  }, idleState);
  useActionToast(state);
  const e = state.fieldErrors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mark {name}</DialogTitle>
          <DialogDescription>
            {formatIsoDate(date)}. This replaces what the check-ins say for that day.
          </DialogDescription>
        </DialogHeader>
        <ActionForm key={String(open)} action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="companySlug" value={companySlug} />
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="date" value={date} />
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Mark as</legend>
            {[
              ...CHOICES,
              ...(overridden
                ? [
                    {
                      value: "clear",
                      label: "Undo my marking",
                      hint: "Go back to the check-ins",
                    } as const,
                  ]
                : []),
            ].map((c, i) => (
              <label
                key={c.value}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 has-checked:border-primary has-checked:bg-primary/10"
              >
                <input
                  type="radio"
                  name="status"
                  value={c.value}
                  defaultChecked={i === 0}
                  className="accent-primary"
                />
                <span className="text-sm font-medium">{c.label}</span>
                <span className="ml-auto text-xs text-muted-foreground">{c.hint}</span>
              </label>
            ))}
          </fieldset>
          <FormField
            label="Reason"
            name="reason"
            placeholder="Biometric was down; confirmed with branch head"
            maxLength={300}
            errors={e.reason}
          />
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
            <SubmitButton>Save</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
