"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { ActionState } from "@/server/actions/types";

/** Shows a toast whenever a server action returns a new success/error state. */
export function useActionToast(state: ActionState): void {
  const last = useRef<ActionState | null>(null);
  useEffect(() => {
    if (state === last.current || state.status === "idle" || !state.message) return;
    last.current = state;
    if (state.status === "success") toast.success(state.message);
    else toast.error(state.message);
  }, [state]);
}
