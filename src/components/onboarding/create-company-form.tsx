"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { INDIAN_STATES } from "@/lib/india/states";
import { createCompanyAction, suggestSlugAction } from "@/server/actions/company";
import { idleState } from "@/server/actions/types";
import { ActionForm } from "@/components/shared/action-form";

const STATES = Object.entries(INDIAN_STATES).sort((a, b) => a[1].localeCompare(b[1]));

export function CreateCompanyForm({ host }: { host: string }) {
  const [state, action] = useActionState(createCompanyAction, idleState);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const slugTouched = useRef(false);

  // Suggest a free web address from the company name (debounced) until the user edits it.
  useEffect(() => {
    if (slugTouched.current || name.trim().length < 2) return;
    const t = setTimeout(async () => {
      const s = await suggestSlugAction(name);
      if (!slugTouched.current) setSlug(s);
    }, 350);
    return () => clearTimeout(t);
  }, [name]);

  return (
    <ActionForm action={action} className="grid gap-5" noValidate>
      <FormMessage status={state.status} message={state.message} />
      <FormField
        label="Company name"
        name="name"
        placeholder="e.g. Sharma Motors Pvt. Ltd."
        autoComplete="organization"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        errors={state.fieldErrors?.name}
      />
      <div className="grid gap-1.5">
        <FormField
          label="Web address"
          name="slug"
          required
          value={slug}
          onChange={(e) => {
            slugTouched.current = true;
            setSlug(e.target.value.toLowerCase());
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          hint={`${host}/${slug || "your-company"}`}
          errors={state.fieldErrors?.slug}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="f-state">Main state of operation</Label>
        <NativeSelect
          id="f-state"
          name="state"
          defaultValue=""
          required
          aria-invalid={state.fieldErrors?.state ? true : undefined}
        >
          <option value="" disabled>
            Choose a state
          </option>
          {STATES.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">
          {state.fieldErrors?.state ? (
            <span className="text-negative">Choose a state</span>
          ) : (
            "Used for state taxes like Professional Tax. You can add more states later."
          )}
        </p>
      </div>
      <SubmitButton size="lg">Create company</SubmitButton>
    </ActionForm>
  );
}
