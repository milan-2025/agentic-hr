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
import { saveHolidayAction } from "@/server/actions/attendance-setup";
import { idleState, type ActionState } from "@/server/actions/types";

export type HolidayEditable = {
  id: string;
  date: string;
  name: string;
  optional: boolean;
  branchIds: string[];
};

export function HolidayDialog({
  companySlug,
  branches,
  holiday,
  defaultDate,
  trigger,
}: {
  companySlug: string;
  branches: { id: string; name: string }[];
  holiday?: HolidayEditable;
  defaultDate: string;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"all" | "some">(
    holiday && holiday.branchIds.length ? "some" : "all",
  );
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await saveHolidayAction(prev, fd);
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
          <DialogTitle>{holiday ? "Edit holiday" : "Add holiday"}</DialogTitle>
          <DialogDescription>A paid day off. Nobody is marked absent on it.</DialogDescription>
        </DialogHeader>
        <ActionForm key={String(open)} action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="companySlug" value={companySlug} />
          <input type="hidden" name="id" value={holiday?.id ?? ""} />
          <FormField
            label="Date"
            name="date"
            type="date"
            defaultValue={holiday?.date ?? defaultDate}
            errors={e.date}
          />
          <FormField
            label="Name"
            name="name"
            defaultValue={holiday?.name}
            placeholder="Diwali"
            errors={e.name}
          />
          {branches.length > 1 ? (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Which branches?</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["all", "some"] as const).map((v) => (
                  <label
                    key={v}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm has-checked:border-primary has-checked:bg-primary/10"
                  >
                    <input
                      type="radio"
                      name="scope"
                      value={v}
                      checked={scope === v}
                      onChange={() => setScope(v)}
                      className="accent-primary"
                    />
                    {v === "all" ? "All branches" : "Only some"}
                  </label>
                ))}
              </div>
              {scope === "some" ? (
                <div className="grid gap-1 rounded-xl border p-2">
                  {branches.map((b) => (
                    <label
                      key={b.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-accent"
                    >
                      <input
                        type="checkbox"
                        name="branchIds"
                        value={b.id}
                        defaultChecked={holiday?.branchIds.includes(b.id)}
                        className="size-4 accent-primary"
                      />
                      {b.name}
                    </label>
                  ))}
                  {e.branchIds ? (
                    <p className="px-2 text-xs text-negative" role="alert">
                      {e.branchIds[0]}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </fieldset>
          ) : (
            <input type="hidden" name="scope" value="all" />
          )}
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3">
            <input
              type="checkbox"
              name="optional"
              defaultChecked={holiday?.optional}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="grid gap-0.5">
              <span className="text-sm font-medium">Optional holiday</span>
              <span className="text-xs text-muted-foreground">
                Not a day off for everyone: each person picks a few of these a year.
              </span>
            </span>
          </label>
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
            <SubmitButton>{holiday ? "Save changes" : "Add holiday"}</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
