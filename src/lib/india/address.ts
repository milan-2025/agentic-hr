import { INDIAN_STATES, type StateCode } from "./states";

export type AddressParts = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
} | null;

/** "12 Model Town, Ludhiana, Punjab, 141002", or null if nothing useful is filled in. */
export function formatAddress(a: AddressParts): string | null {
  if (!a?.line1 && !a?.city) return null;
  const state = a.state ? (INDIAN_STATES[a.state as StateCode] ?? a.state) : null;
  return [a.line1, a.line2, a.city, state, a.pincode].filter(Boolean).join(", ");
}
