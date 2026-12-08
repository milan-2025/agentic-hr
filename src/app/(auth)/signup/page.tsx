import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthHeading } from "@/components/auth/auth-heading";
import { SignupForm } from "@/components/auth/signup-form";
import { getCurrentUser, safeCallbackUrl } from "@/lib/auth/session";
import { googleEnabled } from "@/lib/env";
import { z } from "zod";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const sp = await searchParams;
  const callbackUrl = safeCallbackUrl(typeof sp.callbackUrl === "string" ? sp.callbackUrl : null);
  if (await getCurrentUser()) redirect(callbackUrl);
  // Coming from an invite: they're joining an existing company, not creating one.
  const invited = callbackUrl.startsWith("/invite/");
  const email = invited ? z.email().max(254).safeParse(sp.email).data : undefined;

  return (
    <>
      {invited ? (
        <AuthHeading title="Set up your login">
          Choose a password, or continue with Google using the email your company invited.
        </AuthHeading>
      ) : (
        <AuthHeading title="Create your account">
          Free to try. Set up your company in under 2 minutes.
        </AuthHeading>
      )}
      <SignupForm google={googleEnabled()} callbackUrl={callbackUrl} defaultEmail={email} />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={invited ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login"}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Log in
        </Link>
      </p>
    </>
  );
}
