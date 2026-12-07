/**
 * Display-only formatting (Indian style). This is NOT money maths: the paise helpers with
 * rounding rules arrive in Phase 3 (`src/lib/money.ts`).
 */
export type DisplayFormat = "number" | "paise" | "paise-whole" | "percent";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const inrWhole = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const num = new Intl.NumberFormat("en-IN");

/** paise → "₹1,23,456.00"; paise-whole → "₹1,23,456"; number → "1,23,456"; percent → "42%". */
export function formatDisplay(value: number, format: DisplayFormat): string {
  switch (format) {
    case "paise":
      return inr.format(value / 100);
    case "paise-whole":
      return inrWhole.format(value / 100);
    case "percent":
      return `${num.format(value)}%`;
    default:
      return num.format(value);
  }
}

const dateFmt = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

/** "07 Dec 2026" in Asia/Kolkata. */
export function formatDate(d: Date): string {
  return dateFmt.format(d);
}
