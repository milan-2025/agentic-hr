/** Employee codes: `DM-0001`. Pure helpers. */

const NOISE = new Set(["pvt", "private", "ltd", "limited", "llp", "and", "the", "co", "of", "inc"]);

/** "Sharma Motors Pvt. Ltd." → "SM"; falls back to "EMP". Letters only, max 4. */
export function defaultCodePrefix(companyName: string): string {
  const letters = companyName
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !NOISE.has(w))
    .map((w) => w[0]!.toUpperCase())
    .join("")
    .slice(0, 4);
  return letters.length >= 2 ? letters : "EMP";
}

export function formatEmployeeCode(prefix: string, n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error("Employee number must be a positive integer");
  return `${prefix}-${String(n).padStart(4, "0")}`;
}

export const EMPLOYEE_CODE_RE = /^[A-Z0-9][A-Z0-9/-]{0,19}$/;
