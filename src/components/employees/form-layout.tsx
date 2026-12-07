"use client";

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

/** A titled card that groups related fields. */
export function FormSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border bg-card p-4 sm:p-5", className)}>
      <h2 className="font-medium">{title}</h2>
      {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** Label + native select + error, matching FormField. */
export function SelectField({
  label,
  name,
  errors,
  hint,
  className,
  children,
  ...select
}: ComponentProps<typeof NativeSelect> & {
  label: string;
  name: string;
  errors?: string[];
  hint?: string;
}) {
  const id = `f-${name}`;
  const error = errors?.[0];
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...select}
      >
        {children}
      </NativeSelect>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-negative" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Save / cancel. On phones it sticks to the bottom of the screen so the main action is
 * always in thumb reach (CLAUDE.md §7).
 */
export function FormActions({
  cancelHref,
  submitLabel,
}: {
  cancelHref?: string;
  submitLabel: string;
}) {
  return (
    <div className="pb-safe sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
      <div className="flex justify-end gap-2">
        {cancelHref ? (
          <Button variant="ghost" asChild>
            <Link href={cancelHref}>Cancel</Link>
          </Button>
        ) : null}
        <SubmitButton className="flex-1 sm:flex-none">{submitLabel}</SubmitButton>
      </div>
    </div>
  );
}
