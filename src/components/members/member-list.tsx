"use client";

import { UserMinus } from "lucide-react";
import { useActionState, useRef, useState } from "react";
import { Stagger, StaggerItem } from "@/components/motion";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { ROLE_LABELS, type Role } from "@/lib/auth/roles";
import { changeRoleAction, removeMemberAction } from "@/server/actions/members";
import { idleState } from "@/server/actions/types";
import type { MemberRow } from "@/server/services/members";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function RoleSelect({
  companySlug,
  member,
  assignable,
}: {
  companySlug: string;
  member: MemberRow;
  assignable: Role[];
}) {
  const [state, action, pending] = useActionState(changeRoleAction, idleState);
  const formRef = useRef<HTMLFormElement>(null);
  useActionToast(state);
  return (
    <form ref={formRef} action={action} className="w-full sm:w-44">
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="id" value={member.membershipId} />
      <NativeSelect
        name="role"
        defaultValue={member.role}
        disabled={pending}
        aria-label={`Role for ${member.name}`}
        onChange={() => formRef.current?.requestSubmit()}
      >
        {assignable.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </NativeSelect>
    </form>
  );
}

function RemoveButton({ companySlug, member }: { companySlug: string; member: MemberRow }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(async (prev: typeof idleState, fd: FormData) => {
    const res = await removeMemberAction(prev, fd);
    if (res.status === "success") setOpen(false);
    return res;
  }, idleState);
  useActionToast(state);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Remove ${member.name}`}>
          <UserMinus />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {member.name}?</DialogTitle>
          <DialogDescription>
            They&apos;ll lose access to this company immediately. Their payroll history stays.
          </DialogDescription>
        </DialogHeader>
        <form action={action}>
          <input type="hidden" name="companySlug" value={companySlug} />
          <input type="hidden" name="id" value={member.membershipId} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <SubmitButton variant="destructive">Remove</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MemberList({
  companySlug,
  members,
  assignable,
  canManage,
}: {
  companySlug: string;
  members: MemberRow[];
  assignable: Role[];
  canManage: boolean;
}) {
  return (
    <Stagger className="grid grid-cols-1 gap-2" stagger={0.03}>
      {members.map((m) => {
        // You can edit someone only if you can assign both their current role and others.
        const editable = canManage && !m.isYou && assignable.includes(m.role);
        return (
          <StaggerItem
            key={m.membershipId}
            className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 sm:flex-nowrap sm:p-4"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-medium">
              {initials(m.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {m.name} {m.isYou ? <span className="text-muted-foreground">(you)</span> : null}
              </p>
              <p className="truncate text-sm text-muted-foreground">{m.email}</p>
            </div>
            {editable ? (
              <div className="flex w-full items-center gap-1 sm:w-auto">
                <div className="flex-1 sm:flex-none">
                  <RoleSelect companySlug={companySlug} member={m} assignable={assignable} />
                </div>
                <RemoveButton companySlug={companySlug} member={m} />
              </div>
            ) : (
              <Badge variant={m.role === "owner" ? "default" : "secondary"}>
                {ROLE_LABELS[m.role]}
              </Badge>
            )}
          </StaggerItem>
        );
      })}
    </Stagger>
  );
}
