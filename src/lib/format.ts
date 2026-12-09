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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Day, month (1–12) and year of an instant as seen in India. */
const istParts = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

/**
 * "DD MMM YYYY" built by hand: Intl's en-IN short month for September is "Sept", which
 * breaks the fixed three-letter format (CLAUDE.md §6 rule 20).
 */
function ddMmmYyyy(day: number, month: number, year: number): string {
  return `${String(day).padStart(2, "0")} ${MONTHS[month - 1]} ${year}`;
}

/** "07 Dec 2026" in Asia/Kolkata. */
export function formatDate(d: Date): string {
  const parts = Object.fromEntries(istParts.formatToParts(d).map((p) => [p.type, p.value]));
  return ddMmmYyyy(Number(parts.day), Number(parts.month), Number(parts.year));
}

/** Calendar date "2026-04-01" → "01 Apr 2026" (no time-zone shift). */
export function formatIsoDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return ddMmmYyyy(Number(m[3]), Number(m[2]), Number(m[1]));
}

/** "Good morning" / "Good afternoon" / "Good evening" by the hour in India (IST). */
export function istGreeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Asia/Kolkata",
    }).format(now),
  );
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

const timeFormat = new Intl.DateTimeFormat("en-IN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Kolkata",
});

/** "09:32 am" in Asia/Kolkata. */
export function formatTime(d: Date): string {
  return timeFormat.format(d).toLowerCase();
}

/** 545 → "9 h 5 min"; 40 → "40 min". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
