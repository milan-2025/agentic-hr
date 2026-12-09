/**
 * Calendar maths for attendance, in India time. PURE: no clock, no time-zone database.
 *
 * India has one time zone and no daylight saving, so IST is always UTC+05:30. Attendance
 * days are "YYYY-MM-DD" strings in IST; punches are exact instants (Date). Converting with a
 * fixed offset means 11:30 pm in Ludhiana is never saved as the next day.
 */

export const IST_OFFSET_MINUTES = 330;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" of an instant, in India time. */
export function istDateOf(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/** Minutes since midnight, in India time (0–1439). */
export function istMinutesOf(instant: Date): number {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MINUTES * 60_000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** The instant at which an IST date + "HH:MM" happens. */
export function istInstant(isoDate: string, hhmm: string): Date {
  const utcMidnight = Date.parse(`${isoDate}T00:00:00Z`);
  return new Date(utcMidnight + (toMinutes(hhmm) - IST_OFFSET_MINUTES) * 60_000);
}

/** "09:30" → 570. */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
}

/** 570 → "09:30". */
export function fromMinutes(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

/** Which occurrence of its weekday this date is in its month: 1st … 5th. */
export function nthWeekdayOfMonth(isoDate: string): number {
  return Math.ceil(Number(isoDate.slice(8, 10)) / 7);
}

export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** "2026-02" → 28. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

/** Every date of a month: "2026-02" → ["2026-02-01", …, "2026-02-28"]. */
export function datesOfMonth(month: string): string[] {
  return Array.from(
    { length: daysInMonth(month) },
    (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
  );
}

/** "2026-12" + 1 → "2027-01". */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-12" → "Dec 2026". */
export function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** A `?month=` value if it's a real month between 2020 and 2100, else the fallback. */
export function parseMonth(v: string | undefined, fallback: string): string {
  if (!v || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return fallback;
  const y = Number(v.slice(0, 4));
  return y >= 2020 && y <= 2100 ? v : fallback;
}

/** A `?date=` value if it's a real calendar date, else the fallback. */
export function parseIsoDate(v: string | undefined, fallback: string): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return fallback;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (Number.isNaN(t)) return fallback;
  const y = Number(v.slice(0, 4));
  return new Date(t).toISOString().slice(0, 10) === v && y >= 2020 && y <= 2100 ? v : fallback;
}

export const WEEKDAY_LABELS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
