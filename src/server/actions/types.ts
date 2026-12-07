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

export function errorState(message: string): ActionState {
  return { status: "error", message };
}

export function formObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") out[k] = v;
  return out;
}
