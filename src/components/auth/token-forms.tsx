"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import {
  forgotPasswordAction,
  resetPasswordAction,
  verifyEmailAction,
} from "@/server/actions/auth";
import { idleState } from "@/server/actions/types";
import { ResendVerificationForm } from "./resend-verification-form";
import { ActionForm } from "@/components/shared/action-form";

function LoginLink() {
  return (
    <Button size="lg" asChild>
      <Link href="/login">Go to log in</Link>
    </Button>
  );
}

/**
 * Verification requires a click (POST), not just opening the link, so email security
 * scanners that pre-fetch links can't burn the one-time token.
 */
export function VerifyEmailForm({ token }: { token: string }) {
  const [state, action] = useActionState(verifyEmailAction, idleState);
  if (state.status === "success") {
    return (
      <div className="grid gap-4">
        <FormMessage status="success" message={state.message} />
        <LoginLink />
      </div>
    );
  }
  return (
    <div className="grid gap-4">
      <ActionForm action={action} className="grid gap-4">
        <FormMessage status={state.status} message={state.message} />
        <input type="hidden" name="token" value={token} />
        <SubmitButton size="lg">Verify my email</SubmitButton>
      </ActionForm>
      {state.status === "error" ? <ResendVerificationForm /> : null}
    </div>
  );
}

export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, idleState);
  if (state.status === "success") return <FormMessage status="success" message={state.message} />;
  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <FormMessage status={state.status} message={state.message} />
      <FormField
        label="Work email"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        errors={state.fieldErrors?.email}
      />
      <SubmitButton size="lg">Send reset link</SubmitButton>
    </ActionForm>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, idleState);
  if (state.status === "success") {
    return (
      <div className="grid gap-4">
        <FormMessage status="success" message={state.message} />
        <LoginLink />
      </div>
    );
  }
  return (
    <ActionForm action={action} className="grid gap-4" noValidate>
      <FormMessage status={state.status} message={state.message} />
      <input type="hidden" name="token" value={token} />
      <FormField
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        hint="At least 8 characters."
        errors={state.fieldErrors?.password}
      />
      <FormField
        label="Confirm new password"
        name="confirm"
        type="password"
        autoComplete="new-password"
        required
        errors={state.fieldErrors?.confirm}
      />
      <SubmitButton size="lg">Update password</SubmitButton>
    </ActionForm>
  );
}
