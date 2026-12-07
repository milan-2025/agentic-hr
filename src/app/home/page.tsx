import { ArrowRight, Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { PendingInviteCard } from "@/components/members/pending-invite-card";
import { Stagger, StaggerItem } from "@/components/motion";
import { Logo } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { createCompanyPrompt } from "@/lib/create-company-prompt";
import { requireUser } from "@/lib/auth/session";
import { buildNav } from "@/lib/nav";
import { listMyCompanies } from "@/server/services/company";
import { listInvitesForEmail } from "@/server/services/members";

export const metadata: Metadata = { title: "Your companies" };

/**
 * Post-login router: pending invites are always shown first; otherwise
 * 0 companies → onboarding, 1 → its dashboard, many → chooser.
 */
export default async function HomePage() {
  const user = await requireUser("/home");
  const [companies, invites] = await Promise.all([
    listMyCompanies(user.id),
    listInvitesForEmail(user.email),
  ]);
  if (invites.length === 0) {
    if (companies.length === 0) redirect("/onboarding");
    if (companies.length === 1) redirect(buildNav(companies[0]!.role, companies[0]!.slug).homeHref);
  }

  const prompt = createCompanyPrompt({
    hasPendingInvites: invites.length > 0,
    roles: companies.map((c) => c.role),
  });

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col px-4 py-4">
      <header className="flex items-center justify-between">
        <Logo href="/home" />
        <SignOutButton variant="ghost" />
      </header>
      <main className="flex-1 py-10">
        {invites.length > 0 ? (
          <section className="mb-10">
            <h1 className="text-2xl font-semibold tracking-tight">You have an invite</h1>
            <p className="mt-1 text-sm text-muted-foreground">Signed in as {user.email}</p>
            <Stagger className="mt-6 grid gap-3">
              {invites.map((i) => (
                <StaggerItem key={i.inviteId}>
                  <PendingInviteCard {...i} />
                </StaggerItem>
              ))}
            </Stagger>
          </section>
        ) : null}

        {companies.length > 0 ? (
          <section>
            <h2
              className={
                invites.length > 0
                  ? "text-lg font-semibold"
                  : "text-2xl font-semibold tracking-tight"
              }
            >
              {invites.length > 0 ? "Your companies" : "Choose a company"}
            </h2>
            {invites.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">Signed in as {user.email}</p>
            ) : null}
            <Stagger className="mt-6 grid gap-2">
              {companies.map((c) => (
                <StaggerItem key={c.slug}>
                  <Link
                    href={buildNav(c.role, c.slug).homeHref}
                    className="group flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-accent"
                  >
                    <span className="grid size-10 place-items-center rounded-xl bg-secondary">
                      <Building2 className="size-5" />
                    </span>
                    <span className="flex-1">
                      <span className="block font-medium">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{ROLE_LABELS[c.role]}</span>
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </StaggerItem>
              ))}
            </Stagger>
          </section>
        ) : null}

        {prompt === "primary" ? (
          <Button variant="outline" className="mt-4 w-full" asChild>
            <Link href="/onboarding">
              <Plus /> {companies.length > 0 ? "Create another company" : "Create a company"}
            </Link>
          </Button>
        ) : (
          <p className="mt-10 text-center text-xs text-muted-foreground">
            Setting up a new business?{" "}
            <Link
              href="/onboarding"
              className="inline-block py-2 underline underline-offset-4 hover:text-foreground"
            >
              Create a company
            </Link>
          </p>
        )}
      </main>
    </div>
  );
}
