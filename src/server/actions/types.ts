import { z } from "zod";

/** Standard return shape for form server actions (used with React's useActionState). */
export type ActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
};

export const idleState: ActionState = { status: "idle" };

export function fieldErrorState(
  error: z.ZodError,
  message = "Please fix the highlighted fields.",
): ActionState {
  return { status: "error", message, fieldErrors: z.flattenError(error).fieldErrors };
}

/** Like fieldErrorState, but nested issues are keyed by their full path ("bank.ifsc"). */
export function pathErrorState(
  error: z.ZodError,
  message = "Please fix the highlighted fields.",
): ActionState {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return { status: "error", message, fieldErrors };
}

export function errorState(message: string): ActionState {
  return { status: "error", message };
}

export function formObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** Like formObject, but "currentAddress.city" becomes { currentAddress: { city } }. */
export function nestedFormObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, v] of formData.entries()) {
    if (typeof v !== "string") continue;
    const parts = key.split(".");
    if (parts.some((p) => p === "__proto__" || p === "constructor" || p === "prototype")) continue;
    let node = out;
    for (const p of parts.slice(0, -1)) {
      const next = node[p];
      if (typeof next !== "object" || next === null) node[p] = {};
      node = node[p] as Record<string, unknown>;
    }
    node[parts[parts.length - 1]!] = v;
  }
  return out;
}
