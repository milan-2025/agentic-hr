import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthHeading } from "@/components/auth/auth-heading";
import { LoginForm } from "@/components/auth/login-form";
import { getCurrentUser, safeCallbackUrl } from "@/lib/auth/session";
import { googleEnabled } from "@/lib/env";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const callbackUrl = safeCallbackUrl(typeof sp.callbackUrl === "string" ? sp.callbackUrl : null);
  if (await getCurrentUser()) redirect(callbackUrl);
  const error = typeof sp.error === "string" ? sp.error : undefined;

  return (
    <>
      <AuthHeading title="Welcome back">Log in to run payroll or see your payslips.</AuthHeading>
      <LoginForm callbackUrl={callbackUrl} google={googleEnabled()} initialError={error} />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        New to AgenticHR?{" "}
        <Link
          href={`/signup${callbackUrl !== "/home" ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : ""}`}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}
