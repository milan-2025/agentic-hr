import type { Metadata } from "next";
import Link from "next/link";
import { AuthHeading } from "@/components/auth/auth-heading";
import { ResetPasswordForm } from "@/components/auth/token-forms";

export const metadata: Metadata = { title: "Reset password" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  if (!token) {
    return (
      <>
        <AuthHeading title="Link missing">
          This page needs the link from your reset email.
        </AuthHeading>
        <Link
          href="/forgot-password"
          className="text-sm font-medium underline-offset-4 hover:underline"
        >
          Request a new reset link
        </Link>
      </>
    );
  }
  return (
    <>
      <AuthHeading title="Choose a new password" />
      <ResetPasswordForm token={token} />
    </>
  );
}
