"use client";

import { useActionState } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { resendVerificationAction } from "@/server/actions/auth";
import { idleState } from "@/server/actions/types";
import { ActionForm } from "@/components/shared/action-form";

/** "Send me a new verification link". Email is pre-filled when known. */
export function ResendVerificationForm({ email }: { email?: string }) {
  const [state, action] = useActionState(resendVerificationAction, idleState);
  return (
    <ActionForm action={action} className="grid gap-3 rounded-2xl border bg-card p-4">
      <p className="text-sm font-medium">Need a new verification link?</p>
      <FormMessage status={state.status} message={state.message} />
      {email ? (
        <input type="hidden" name="email" value={email} />
      ) : (
        <FormField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          errors={state.fieldErrors?.email}
        />
      )}
      <SubmitButton variant="outline">Resend link</SubmitButton>
    </ActionForm>
  );
}
