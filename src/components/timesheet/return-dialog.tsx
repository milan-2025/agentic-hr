"use client";

import { Undo2 } from "lucide-react";
import { useActionState, useState } from "react";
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
import { decideTimesheetAction } from "@/server/actions/timesheets";
import { idleState, type ActionState } from "@/server/actions/types";

/** Manager sends a week back; the note tells the employee what to fix. */
export function ReturnTimesheetDialog({
  companySlug,
  id,
  name,
}: {
  companySlug: string;
  id: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await decideTimesheetAction(prev, fd);
    if (res.status === "success") setOpen(false);
    return res;
  }, idleState);
  useActionToast(state);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Undo2 /> Send back
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send back to {name}</DialogTitle>
          <DialogDescription>
            They can fix it and send it again. Any check-out times in it are not approved.
          </DialogDescription>
        </DialogHeader>
        <ActionForm key={String(open)} action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="companySlug" value={companySlug} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="decision" value="return" />
          <FormField
            label="What should they fix?"
            name="comment"
            placeholder="Tuesday: you left at 5 pm, not 6:30"
            maxLength={300}
            errors={state.fieldErrors?.comment}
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
            <SubmitButton>Send back</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
