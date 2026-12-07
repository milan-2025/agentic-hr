"use client";

import { createContext, useTransition, type ComponentProps } from "react";

/** Pending state for SubmitButton inside an ActionForm. */
export const FormPendingContext = createContext<boolean | null>(null);

/**
 * A <form> for server actions that KEEPS what the user typed when the server returns
 * validation errors. (React 19 resets uncontrolled fields after every `action` submit,
 * which would wipe e.g. a re-entered bank account number on one typo.)
 *
 * The `action` prop stays on the element, so a submit before hydration still POSTs to the
 * server action (never a GET that would put field values in the URL).
 */
export function ActionForm({
  action,
  children,
  ...props
}: Omit<ComponentProps<"form">, "action" | "onSubmit"> & {
  action: (formData: FormData) => void;
}) {
  const [pending, start] = useTransition();
  return (
    <FormPendingContext value={pending}>
      <form
        {...props}
        action={action}
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter;
          const formData = new FormData(e.currentTarget, submitter);
          start(() => action(formData));
        }}
      >
        {children}
      </form>
    </FormPendingContext>
  );
}
