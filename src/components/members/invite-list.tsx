"use client";

import { Clock, X } from "lucide-react";
import { useActionState } from "react";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { formatDate } from "@/lib/format";
import { revokeInviteAction } from "@/server/actions/members";
import { idleState } from "@/server/actions/types";
import type { InviteRow } from "@/server/services/members";

function RevokeButton({ companySlug, inviteId }: { companySlug: string; inviteId: string }) {
  const [state, action] = useActionState(revokeInviteAction, idleState);
  useActionToast(state);
  return (
    <form action={action}>
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="id" value={inviteId} />
      <SubmitButton variant="ghost" size="sm" className="h-11 sm:h-8">
        <X /> Revoke
      </SubmitButton>
    </form>
  );
}

export function InviteList({
  companySlug,
  invites,
}: {
  companySlug: string;
  invites: InviteRow[];
}) {
  return (
    <ul className="grid grid-cols-1 gap-2">
      {invites.map((i) => (
        <li
          key={i.inviteId}
          className="flex items-center gap-3 rounded-2xl border border-dashed p-3 sm:p-4"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary">
            <Clock className="size-4 text-muted-foreground" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{i.email}</p>
            <p className="text-sm text-muted-foreground">
              {ROLE_LABELS[i.role]} ·{" "}
              {i.expired ? (
                <span className="text-review">expired</span>
              ) : (
                <>expires {formatDate(new Date(i.expiresAt))}</>
              )}
            </p>
          </div>
          <RevokeButton companySlug={companySlug} inviteId={i.inviteId} />
        </li>
      ))}
    </ul>
  );
}
