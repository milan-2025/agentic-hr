"use client";

import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { GoogleButton } from "./google-button";
import { ResendVerificationForm } from "./resend-verification-form";

const MESSAGES: Record<string, string> = {
  CredentialsSignin: "Wrong email or password.",
  EmailNotVerified: "Please verify your email first. Check your inbox for the link.",
  RateLimited: "Too many attempts. Please wait a few minutes and try again.",
  AccountDisabled: "This account has been disabled. Contact your company admin.",
  GoogleEmailNotVerified: "Your Google email isn't verified, so we can't use it to sign in.",
  OAuthAccountNotLinked: "This email is already registered. Log in with your password.",
};

export function errorMessage(code: string | null | undefined): string | undefined {
  if (!code) return undefined;
  return MESSAGES[code] ?? "Something went wrong. Please try again.";
}

const noopSubscribe = () => () => {};

export function LoginForm({
  callbackUrl,
  google,
  initialError,
}: {
  callbackUrl: string;
  google: boolean;
  initialError?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(errorMessage(initialError));
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  // False in the server HTML, true once React runs. Until then the button stays disabled:
  // a native submit would skip signIn() entirely.
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") ?? "");
    const password = String(fd.get("password") ?? "");
    setError(undefined);
    setUnverifiedEmail(null);
    startTransition(async () => {
      const res = await signIn("credentials", { email, password, redirect: false });
      if (res?.ok && !res.error) {
        router.replace(callbackUrl);
        router.refresh();
        return;
      }
      setError(errorMessage(res?.error ?? "unknown"));
      if (res?.error === "EmailNotVerified") setUnverifiedEmail(email);
    });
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

      {/* method="post": even a too-early native submit never puts the password in the URL. */}
      <form method="post" onSubmit={onSubmit} className="grid gap-4" noValidate>
        <FormMessage status={error ? "error" : "idle"} message={error} />
        <FormField
          label="Work email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
        />
        <div className="grid gap-1.5">
          <FormField
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Link
            href="/forgot-password"
            className="justify-self-end py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            Forgot password?
          </Link>
        </div>
        <SubmitButton size="lg" pending={pending} disabled={!hydrated}>
          Log in
        </SubmitButton>
      </form>

      {unverifiedEmail ? <ResendVerificationForm email={unverifiedEmail} /> : null}
    </div>
  );
}
