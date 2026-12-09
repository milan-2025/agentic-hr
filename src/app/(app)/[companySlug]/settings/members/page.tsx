import type { Metadata } from "next";
import { InviteMemberForm } from "@/components/members/invite-member-form";
import { InviteList } from "@/components/members/invite-list";
import { MemberList } from "@/components/members/member-list";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { assignableRoles, can } from "@/lib/auth/rbac";
import { listMembers, listPendingInvites } from "@/server/services/members";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({
  params,
}: PageProps<"/[companySlug]/settings/members">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "members:read")) return <AccessDenied what="the member list" />;

  const canInvite = can(ctx.role, "members:invite");
  const canManage = can(ctx.role, "members:manage");
  const [members, invites] = await Promise.all([
    listMembers(ctx),
    canInvite ? listPendingInvites(ctx) : Promise.resolve([]),
  ]);
  const assignable = [...assignableRoles(ctx.role)];

  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          People who can log in to {ctx.companyName}, and what each of them can do.
        </p>
      </header>

      {canInvite ? (
        <section className="rounded-2xl border bg-card p-4 sm:p-5">
          <h2 className="font-medium">Invite someone</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            They&apos;ll get an email link that works for 7 days.
          </p>
          <InviteMemberForm companySlug={ctx.companySlug} roles={assignable} />
        </section>
      ) : null}

      <section className="grid grid-cols-1 gap-3">
        <h2 className="font-medium">
          Team <span className="num text-muted-foreground">· {members.length}</span>
        </h2>
        <MemberList
          companySlug={ctx.companySlug}
          members={members}
          assignable={assignable}
          canManage={canManage}
        />
      </section>

      {canInvite && invites.length > 0 ? (
        <section className="grid grid-cols-1 gap-3">
          <h2 className="font-medium">
            Pending invites <span className="num text-muted-foreground">· {invites.length}</span>
          </h2>
          <InviteList companySlug={ctx.companySlug} invites={invites} />
        </section>
      ) : null}
    </div>
  );
}
