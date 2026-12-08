"use client";

import { UserPlus } from "lucide-react";
import { useActionState, useState } from "react";
import { ActionForm } from "@/components/shared/action-form";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { bulkPortalInviteAction } from "@/server/actions/portal-access";
import { idleState } from "@/server/actions/types";

type Row = { id: string; name: string; employeeCode: string; email: string };

export function BulkInviteForm({
  companySlug,
  rows,
  max,
}: {
  companySlug: string;
  rows: Row[];
  max: number;
}) {
  const [state, action] = useActionState(bulkPortalInviteAction, idleState);
  const [picked, setPicked] = useState(() => new Set(rows.slice(0, max).map((r) => r.id)));
  const allOn = picked.size === Math.min(rows.length, max);

  function toggle(id: string, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on && next.size < max) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <ActionForm action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="companySlug" value={companySlug} />
      <div className="grid grid-cols-1 overflow-hidden rounded-2xl border bg-card">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b px-4 text-sm font-medium">
          <input
            type="checkbox"
            checked={allOn}
            onChange={(e) =>
              setPicked(e.target.checked ? new Set(rows.slice(0, max).map((r) => r.id)) : new Set())
            }
            className="size-4 accent-primary"
          />
          Select all{rows.length > max ? ` (first ${max})` : ""}
          <span className="num ml-auto text-muted-foreground">{picked.size} selected</span>
        </label>
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id}>
              <label className="flex min-h-14 min-w-0 cursor-pointer items-center gap-3 px-4 py-2 text-sm hover:bg-accent/50">
                <input
                  type="checkbox"
                  name="employeeId"
                  value={r.id}
                  checked={picked.has(r.id)}
                  onChange={(e) => toggle(r.id, e.target.checked)}
                  className="size-4 shrink-0 accent-primary"
                  aria-label={`Invite ${r.name}`}
                />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="truncate text-muted-foreground">{r.email}</span>
                </span>
                <span className="num shrink-0 text-xs text-muted-foreground">{r.employeeCode}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <FormMessage status={state.status} message={state.message} />
      <div className="sticky bottom-20 z-10 lg:static">
        <SubmitButton className="w-full sm:w-fit" disabled={picked.size === 0}>
          <UserPlus /> Send {picked.size} {picked.size === 1 ? "invite" : "invites"}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
