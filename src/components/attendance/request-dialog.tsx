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
import {
  ATTENDANCE_REQUEST_KINDS,
  REQUEST_KIND_LABELS,
  type AttendanceRequestKind,
} from "@/lib/attendance/requests";
import { createRequestAction } from "@/server/actions/attendance";
import { idleState, type ActionState } from "@/server/actions/types";

/** The employee asks their manager to fix a day, or for a WFH / field day. */
export function RequestDialog({
  companySlug,
  defaultKind = "regularize",
  defaultDate,
  defaultTimes,
  trigger,
}: {
  companySlug: string;
  defaultKind?: AttendanceRequestKind;
  defaultDate: string;
  defaultTimes?: { inTime: string; outTime: string };
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<AttendanceRequestKind>(defaultKind);
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await createRequestAction(prev, fd);
    if (res.status === "success") setOpen(false);
    return res;
  }, idleState);
  useActionToast(state);
  const e = state.fieldErrors ?? {};

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setKind(defaultKind);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ask your manager</DialogTitle>
          <DialogDescription>
            They&apos;ll approve or reject it. You&apos;ll see the answer here.
          </DialogDescription>
        </DialogHeader>
        <ActionForm key={String(open)} action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="companySlug" value={companySlug} />
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">What do you need?</legend>
            {ATTENDANCE_REQUEST_KINDS.map((k) => (
              <label
                key={k}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 has-checked:border-primary has-checked:bg-primary/10"
              >
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  className="mt-0.5 accent-primary"
                />
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium">{REQUEST_KIND_LABELS[k].label}</span>
                  <span className="text-xs text-muted-foreground">
                    {REQUEST_KIND_LABELS[k].hint}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <FormField
            label="Date"
            name="date"
            type="date"
            defaultValue={defaultDate}
            errors={e.date}
          />
          {kind === "regularize" ? (
            <div className="grid grid-cols-2 gap-3">
              <FormField
                label="Came in at"
                name="inTime"
                type="time"
                defaultValue={defaultTimes?.inTime}
                errors={e.inTime}
              />
              <FormField
                label="Left at"
                name="outTime"
                type="time"
                defaultValue={defaultTimes?.outTime}
                errors={e.outTime}
              />
            </div>
          ) : null}
          <FormField
            label="Reason"
            name="reason"
            placeholder={
              kind === "regularize" ? "Forgot to check out" : "Customer visits in Khanna"
            }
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
            <SubmitButton>Send request</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
