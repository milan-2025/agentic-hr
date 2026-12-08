import { Building2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AcceptInviteForm } from "@/components/members/accept-invite-form";
import { FadeIn } from "@/components/motion";
import { Logo } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/auth/roles";
import { getCurrentUser } from "@/lib/auth/session";
import { previewInvite } from "@/server/services/members";

export const metadata: Metadata = { title: "Join your team" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const [invite, user] = await Promise.all([previewInvite(token), getCurrentUser()]);
  const here = `/invite/${encodeURIComponent(token)}`;

  let body: React.ReactNode;
  if (invite.status !== "valid") {
    body = (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">
          {invite.status === "expired" ? "This invite has expired" : "This invite isn't valid"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {invite.status === "used"
            ? "It has already been used. If that was you, just log in."
            : "Ask your company admin to send you a new invite."}
        </p>
        <Button className="mt-6 w-full" size="lg" asChild>
          <Link href="/login">Go to log in</Link>
        </Button>
      </>
    );
  } else {
    body = (
      <>
        <div className="flex items-center gap-3">
          <span className="grid size-12 place-items-center rounded-2xl bg-secondary">
            <Building2 className="size-6" />
          </span>
          <div>
            <p className="text-sm text-muted-foreground">You&apos;re invited to join</p>
            <h1 className="text-xl font-semibold tracking-tight">{invite.companyName}</h1>
          </div>
        </div>
        <div className="mt-6 rounded-2xl border bg-card p-4">
          <p className="text-sm font-medium">as {ROLE_LABELS[invite.role]}</p>
          <p className="mt-1 text-sm text-muted-foreground">{ROLE_DESCRIPTIONS[invite.role]}</p>
          <p className="mt-3 text-xs text-muted-foreground">Invite for {invite.email}</p>
        </div>
        <div className="mt-6">
          {!user ? (
            <div className="grid gap-2">
              <Button size="lg" asChild>
                <Link
                  href={`/signup?callbackUrl=${encodeURIComponent(here)}&email=${encodeURIComponent(invite.email)}`}
                >
                  Create an account to join
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <Link href={`/login?callbackUrl=${encodeURIComponent(here)}`}>
                  I already have an account
                </Link>
              </Button>
              <p className="mt-1 text-xs text-muted-foreground">
                Use <b>{invite.email}</b> so we can match your invite.
              </p>
            </div>
          ) : user.email !== invite.email ? (
            <p className="rounded-xl border border-review/30 bg-review/10 p-3 text-sm">
              You&apos;re logged in as <b>{user.email}</b>, but this invite is for{" "}
              <b>{invite.email}</b>. Log out and log in with that email to accept.
            </p>
          ) : (
            <AcceptInviteForm token={token} />
          )}
        </div>
      </>
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 py-4">
      <Logo />
      <FadeIn className="flex flex-1 flex-col justify-center py-10">{body}</FadeIn>
    </div>
  );
}
