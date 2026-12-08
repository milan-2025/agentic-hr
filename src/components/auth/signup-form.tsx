"use client";

import { useActionState } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { signUpAction } from "@/server/actions/auth";
import { idleState } from "@/server/actions/types";
import { GoogleButton } from "./google-button";
import { ActionForm } from "@/components/shared/action-form";

export function SignupForm({
  google,
  callbackUrl,
  defaultEmail,
}: {
  google: boolean;
  callbackUrl: string;
  /** Pre-filled from an invite, so the email matches it. */
  defaultEmail?: string;
}) {
  const [state, action] = useActionState(signUpAction, idleState);

  if (state.status === "success") {
    return <FormMessage status="success" message={state.message} />;
  }

  return (
    <div className="grid gap-5">
      {google ? (
        <>
          <GoogleButton callbackUrl={callbackUrl} />
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
        </>
      ) : null}
      <ActionForm action={action} className="grid gap-4" noValidate>
        <FormMessage status={state.status} message={state.message} />
        <FormField
          label="Full name"
          name="name"
          autoComplete="name"
          required
          errors={state.fieldErrors?.name}
        />
        <FormField
          label="Work email"
          name="email"
          defaultValue={defaultEmail}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          errors={state.fieldErrors?.email}
        />
        <FormField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 8 characters."
          errors={state.fieldErrors?.password}
        />
        <SubmitButton size="lg">Create account</SubmitButton>
        <p className="text-xs text-muted-foreground">
          By continuing you agree to process your data under India&apos;s DPDP Act for running
          payroll. We only collect what payroll needs.
        </p>
      </ActionForm>
    </div>
  );
}
