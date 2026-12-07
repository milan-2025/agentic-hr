"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { acceptInviteAction } from "@/server/actions/members";
import { idleState } from "@/server/actions/types";

export function AcceptInviteForm({ token }: { token: string }) {
  const [state, action] = useActionState(acceptInviteAction, idleState);
  return (
    <form action={action} className="grid gap-3">
      <FormMessage status={state.status} message={state.message} />
      <input type="hidden" name="token" value={token} />
      <SubmitButton size="lg" className="w-full">
        Accept and join
      </SubmitButton>
    </form>
  );
}
