import type { Metadata } from "next";
import { CreateCompanyForm } from "@/components/onboarding/create-company-form";
import { FadeIn } from "@/components/motion";
import { Logo } from "@/components/shared/logo";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { requireUser } from "@/lib/auth/session";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Set up your company" };

export default async function OnboardingPage() {
  const user = await requireUser("/onboarding");
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col px-4 py-4">
      <header className="flex items-center justify-between">
        <Logo href="/home" />
        <SignOutButton variant="ghost" />
      </header>
      <FadeIn className="flex-1 py-10">
        <p className="text-sm text-muted-foreground">Welcome, {user.name.split(" ")[0]} 👋</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Set up your company</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          You&apos;ll be the owner. You can invite HR, payroll and managers next.
        </p>
        <div className="mt-8">
          <CreateCompanyForm host={new URL(env().NEXTAUTH_URL).host} />
        </div>
      </FadeIn>
    </div>
  );
}
