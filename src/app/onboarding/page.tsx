import type { Metadata } from "next";
import { CreateCompanyForm } from "@/components/onboarding/create-company-form";
import { PendingInviteCard } from "@/components/members/pending-invite-card";
import { FadeIn } from "@/components/motion";
import { Logo } from "@/components/shared/logo";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { requireUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { listInvitesForEmail } from "@/server/services/members";

export const metadata: Metadata = { title: "Set up your company" };

export default async function OnboardingPage() {
  const user = await requireUser("/onboarding");
  const invites = await listInvitesForEmail(user.email);
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col px-4 py-4">
      <header className="flex items-center justify-between">
        <Logo href="/home" />
        <SignOutButton variant="ghost" />
      </header>
      <FadeIn className="flex-1 py-10">
        <p className="text-sm text-muted-foreground">Welcome, {user.name.split(" ")[0]} 👋</p>
        {invites.length > 0 ? (
          <section className="mt-1 mb-10">
            <h1 className="text-2xl font-semibold tracking-tight">You&apos;ve been invited</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              If you work at {invites.length === 1 ? invites[0]!.companyName : "one of these"}, join
              it here. You don&apos;t need to create a company.
            </p>
            <div className="mt-6 grid gap-3">
              {invites.map((i) => (
                <PendingInviteCard key={i.inviteId} {...i} />
              ))}
            </div>
          </section>
        ) : null}
        {invites.length > 0 ? (
          <h2 className="text-lg font-semibold">Or set up a new business</h2>
        ) : (
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Set up your company</h1>
        )}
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
