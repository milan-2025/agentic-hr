"use client";

import { Loader2 } from "lucide-react";
import { useContext, type ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { FormPendingContext } from "./action-form";

/** Submit button that shows a spinner while its parent <form> action is pending. */
export function SubmitButton({
  children,
  pending: pendingProp,
  disabled,
  ...props
}: ComponentProps<typeof Button> & { pending?: boolean }) {
  const { pending: formPending } = useFormStatus();
  const actionFormPending = useContext(FormPendingContext);
  const pending = pendingProp ?? actionFormPending ?? formPending;
  return (
    <Button type="submit" {...props} disabled={pending || disabled} aria-busy={pending}>
      {pending ? <Loader2 className="animate-spin" /> : null}
      {children}
    </Button>
  );
}
