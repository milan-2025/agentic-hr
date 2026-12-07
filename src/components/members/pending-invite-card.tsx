"use client";

import { Mail } from "lucide-react";
import { useActionState } from "react";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { ROLE_LABELS, type Role } from "@/lib/auth/roles";
import { acceptInviteByIdAction } from "@/server/actions/members";
import { idleState } from "@/server/actions/types";

export function PendingInviteCard({
  inviteId,
  companyName,
  role,
}: {
  inviteId: string;
  companyName: string;
  role: Role;
}) {
  const [state, action] = useActionState(acceptInviteByIdAction, idleState);
  return (
    <form action={action} className="grid gap-3 rounded-2xl border border-primary/30 bg-card p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-positive">
          <Mail className="size-5" />
        </span>
        <div className="flex-1">
          <p className="font-medium">{companyName}</p>
          <p className="text-xs text-muted-foreground">Invited you as {ROLE_LABELS[role]}</p>
        </div>
      </div>
      <FormMessage status={state.status} message={state.message} />
      <input type="hidden" name="id" value={inviteId} />
      <SubmitButton>Accept and join</SubmitButton>
    </form>
  );
}
