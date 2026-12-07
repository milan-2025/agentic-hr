"use client";

import { Send } from "lucide-react";
import { useActionState, useEffect, useRef } from "react";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/auth/roles";
import { inviteMemberAction } from "@/server/actions/members";
import { idleState } from "@/server/actions/types";
import { ActionForm } from "@/components/shared/action-form";

export function InviteMemberForm({ companySlug, roles }: { companySlug: string; roles: Role[] }) {
  const [state, action] = useActionState(inviteMemberAction, idleState);
  const formRef = useRef<HTMLFormElement>(null);
  useActionToast(state);
  useEffect(() => {
    if (state.status === "success") formRef.current?.reset();
  }, [state]);

  const defaultRole: Role = roles.includes("employee") ? "employee" : (roles[0] ?? "employee");

  return (
    <ActionForm
      ref={formRef}
      action={action}
      className="mt-4 grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-start"
      noValidate
    >
      <input type="hidden" name="companySlug" value={companySlug} />
      <FormField
        label="Email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="off"
        placeholder="name@company.com"
        required
        errors={state.fieldErrors?.email}
      />
      <div className="grid gap-1.5">
        <Label htmlFor="invite-role">Role</Label>
        <NativeSelect id="invite-role" name="role" defaultValue={defaultRole}>
          {roles.map((r) => (
            <option key={r} value={r} title={ROLE_DESCRIPTIONS[r]}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <SubmitButton className="sm:mt-[1.375rem]">
        <Send /> Send invite
      </SubmitButton>
    </ActionForm>
  );
}
