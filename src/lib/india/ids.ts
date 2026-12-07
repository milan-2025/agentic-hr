import { z } from "zod";

/**
 * Formats of Indian identifiers. Format checks only: they don't prove a number is real.
 * Normalisers strip spaces/dashes and upper-case, so "abcde 1234 f" → "ABCDE1234F".
 */
export const normaliseId = (v: string) => v.replace(/[\s-]/g, "").toUpperCase();

/** PAN: 5 letters, 4 digits, 1 letter (e.g. ABCPE1234F). */
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
/** IFSC: 4-letter bank code, a zero, 6-character branch code (e.g. HDFC0001234). */
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** UAN (EPFO Universal Account Number): 12 digits. */
export const UAN_RE = /^\d{12}$/;
/** ESIC insurance number: 10 digits. */
export const ESI_RE = /^\d{10}$/;
/** Bank account numbers in India are 9–18 digits. */
export const BANK_ACCOUNT_RE = /^\d{9,18}$/;
/** Indian mobile: 10 digits starting 6–9 (after removing +91 / leading 0). */
export const MOBILE_RE = /^[6-9]\d{9}$/;
export const PINCODE_RE = /^[1-9]\d{5}$/;

export function normaliseMobile(v: string): string {
  const digits = v.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

const idField = (re: RegExp, message: string) =>
  z.string().transform(normaliseId).pipe(z.string().regex(re, message));

export const panSchema = idField(PAN_RE, "PAN looks wrong (format: ABCDE1234F)");
export const ifscSchema = idField(IFSC_RE, "IFSC looks wrong (format: HDFC0001234)");
export const uanSchema = idField(UAN_RE, "UAN is 12 digits");
export const esiSchema = idField(ESI_RE, "ESI number is 10 digits");
export const bankAccountSchema = idField(BANK_ACCOUNT_RE, "Account number is 9–18 digits");
export const pincodeSchema = z.string().trim().regex(PINCODE_RE, "PIN code is 6 digits");
export const mobileSchema = z
  .string()
  .transform(normaliseMobile)
  .pipe(z.string().regex(MOBILE_RE, "Enter a 10-digit mobile number"));
/** We never store a full Aadhaar number (CLAUDE.md §6 rule 12): last 4 digits only. */
export const aadhaarLast4Schema = z
  .string()
  .trim()
  .regex(/^\d{4}$/, "Last 4 digits only");
