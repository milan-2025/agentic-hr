import { ArrowLeft, KeyRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BulkInviteForm } from "@/components/employees/bulk-invite-form";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { listUninvited, MAX_BULK_INVITES } from "@/server/services/portal-access";

export const metadata: Metadata = { title: "Invite staff to log in" };

export default async function PortalInvitesPage({
  params,
}: PageProps<"/[companySlug]/employees/logins">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "employees:write") || !can(ctx.role, "members:invite")) {
    return <AccessDenied what="staff logins" />;
  }
  const { ready, noEmail } = await listUninvited(ctx);
  const base = `/${ctx.companySlug}/employees`;

  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5">
      <Link
        href={base}
        className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Employees
      </Link>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Invite staff to log in</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Each person gets an email to set up their own login. They&apos;ll see their payslips, mark
          attendance and keep their details up to date. Invites work for 7 days.
        </p>
      </header>

      {noEmail > 0 ? (
        <p className="rounded-xl border border-review/40 bg-review/10 p-3 text-sm">
          <span className="num font-medium">{noEmail}</span>{" "}
          {noEmail === 1 ? "person has" : "people have"} no email saved, so they aren&apos;t listed.
          Add an email on their profile, then invite them there.
        </p>
      ) : null}

      {ready.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
          <KeyRound className="size-8 text-muted-foreground" />
          <p className="font-medium">Everyone with an email has a login or an invite</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            You can resend or cancel an invite from each person&apos;s profile.
          </p>
        </div>
      ) : (
        <BulkInviteForm companySlug={ctx.companySlug} rows={ready} max={MAX_BULK_INVITES} />
      )}
    </div>
  );
}
