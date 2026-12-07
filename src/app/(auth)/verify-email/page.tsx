import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";
import { VerifyEmailForm } from "@/components/auth/token-forms";

export const metadata: Metadata = { title: "Verify email" };

export default async function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";

  if (!token) {
    return (
      <>
        <AuthHeading title="Check your inbox">
          We sent you a verification link. It works for 24 hours.
        </AuthHeading>
        <ResendVerificationForm />
      </>
    );
  }
  return (
    <>
      <AuthHeading title="Verify your email">One click and you&apos;re in.</AuthHeading>
      <VerifyEmailForm token={token} />
    </>
  );
}
