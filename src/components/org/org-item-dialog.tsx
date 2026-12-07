"use client";

import { useActionState, useState, type ReactNode } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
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
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { INDIAN_STATES, type StateCode } from "@/lib/india/states";
import { ORG_KIND_LABELS, type OrgKind } from "@/lib/org/schema";
import { saveOrgItemAction } from "@/server/actions/org";
import { idleState, type ActionState } from "@/server/actions/types";
import type { BranchRow, DepartmentRow, DesignationRow } from "@/server/services/org";
import { ActionForm } from "@/components/shared/action-form";

type Item = Partial<BranchRow & DesignationRow & DepartmentRow>;

const DESCRIPTIONS: Record<OrgKind, string> = {
  branch: "A showroom, office or workshop. Its state decides Professional Tax and LWF.",
  department: "A team inside the company, like Sales, Service or Accounts.",
  designation: "A job title. Mark sales titles so they can earn commission later.",
};

function Checkbox({
  name,
  label,
  hint,
  defaultChecked,
}: {
  name: string;
  label: string;
  hint: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 size-4 accent-primary"
      />
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

/** Add/edit dialog for a branch, department or designation. */
export function OrgItemDialog({
  companySlug,
  kind,
  item,
  defaultState,
  trigger,
}: {
  companySlug: string;
  kind: OrgKind;
  item?: Item;
  defaultState: StateCode;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await saveOrgItemAction(prev, fd);
    if (res.status === "success") setOpen(false);
    return res;
  }, idleState);
  useActionToast(state);
  const label = ORG_KIND_LABELS[kind].one;
  const errors = state.fieldErrors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {item?.id ? `Edit ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
          </DialogTitle>
          <DialogDescription>{DESCRIPTIONS[kind]}</DialogDescription>
        </DialogHeader>
        {/* key resets the fields each time the dialog opens */}
        <ActionForm key={String(open)} action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="companySlug" value={companySlug} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={item?.id ?? ""} />
          <FormField
            label="Name"
            name="name"
            defaultValue={item?.name}
            placeholder={
              kind === "branch"
                ? "Ludhiana showroom"
                : kind === "department"
                  ? "Sales"
                  : "Sales Executive"
            }
            required
            autoFocus
            errors={errors.name}
          />
          {kind === "branch" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="org-state">State</Label>
                  <NativeSelect
                    id="org-state"
                    name="state"
                    defaultValue={item?.state ?? defaultState}
                  >
                    {Object.entries(INDIAN_STATES).map(([code, n]) => (
                      <option key={code} value={code}>
                        {n}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <FormField
                  label="City"
                  name="city"
                  defaultValue={item?.city ?? ""}
                  errors={errors.city}
                />
              </div>
              <FormField
                label="Short code (optional)"
                name="code"
                defaultValue={item?.code ?? ""}
                placeholder="LDH"
                hint="Handy on reports and imports."
                errors={errors.code}
              />
              <FormField
                label="Address (optional)"
                name="address"
                defaultValue={item?.address ?? ""}
                errors={errors.address}
              />
              <Checkbox
                name="isHeadOffice"
                label="Head office"
                hint="Only one branch can be the head office."
                defaultChecked={item?.isHeadOffice}
              />
            </>
          ) : null}
          {kind === "designation" ? (
            <Checkbox
              name="isSalesRole"
              label="Sales role"
              hint="People with this title can earn commission (set up in Salary rules)."
              defaultChecked={item?.isSalesRole}
            />
          ) : null}
          <FormMessage
            status={state.status === "error" ? "error" : "idle"}
            message={state.message}
          />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <SubmitButton>{item?.id ? "Save changes" : `Add ${label.toLowerCase()}`}</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
