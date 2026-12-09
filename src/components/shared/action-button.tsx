"use client";

import { useActionState, type ComponentProps, type ReactNode } from "react";
import { toast } from "sonner";
import { ActionForm } from "@/components/shared/action-form";
import { SubmitButton } from "@/components/shared/submit-button";
import { idleState, type ActionState } from "@/server/actions/types";

/**
 * One button that runs a server action with a few hidden fields, e.g. "Archive" or
 * "Remove" on a list row. Optional confirm() first; the result shows as a toast.
 */
export function ActionButton({
  action,
  fields,
  confirmText,
  children,
  ...button
}: Omit<ComponentProps<typeof SubmitButton>, "children"> & {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  fields: Record<string, string>;
  confirmText?: string;
  children: ReactNode;
}) {
  // Toast straight from the result: the row holding this button often disappears when the
  // list refreshes (archive, remove), so an effect after re-render would never run.
  const [, run] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await action(prev, fd);
    if (res.message) {
      if (res.status === "success") toast.success(res.message);
      else if (res.status === "error") toast.error(res.message);
    }
    return res;
  }, idleState);
  return (
    <ActionForm
      action={(fd) => {
        if (confirmText && !confirm(confirmText)) return;
        run(fd);
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton {...button}>{children}</SubmitButton>
    </ActionForm>
  );
}
