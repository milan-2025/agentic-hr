"use client";

import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { revealSensitiveAction } from "@/server/actions/employees";

/**
 * Masked value with a "show" button. The full value is fetched on demand (never sent with
 * the page) and every reveal is written to the audit log.
 */
export function RevealValue({
  companySlug,
  employeeId,
  field,
  masked,
  label,
}: {
  companySlug: string;
  employeeId: string;
  field: "pan" | "bankAccount";
  masked: string;
  label: string;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function toggle() {
    if (value) return setValue(null);
    start(async () => {
      const res = await revealSensitiveAction({ companySlug, employeeId, field });
      if (!res.ok) toast.error(res.message);
      else setValue(res.value);
    });
  }

  return (
    <span className="inline-flex items-center gap-1">
      <span className="num font-medium tracking-wide">{value ?? masked}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={toggle}
        disabled={pending}
        aria-label={value ? `Hide ${label}` : `Show full ${label}`}
        title={value ? "Hide" : "Show (this is logged)"}
      >
        {pending ? <Loader2 className="animate-spin" /> : value ? <EyeOff /> : <Eye />}
      </Button>
    </span>
  );
}
