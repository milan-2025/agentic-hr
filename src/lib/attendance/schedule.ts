import { nthWeekdayOfMonth, weekdayOf } from "./dates";
import type { WeeklyOff } from "./schema";

/** PURE. Is this date a weekly off under these rules? */
export function isWeeklyOff(isoDate: string, rules: readonly WeeklyOff[]): boolean {
  const weekday = weekdayOf(isoDate);
  const rule = rules.find((r) => r.weekday === weekday);
  if (!rule) return false;
  return rule.weeks === "all" || rule.weeks.includes(nthWeekdayOfMonth(isoDate));
}

export type DayKind = "working" | "weekly_off" | "holiday";

/**
 * PURE. What kind of day this is for someone on a shift with these weekly offs, given the
 * (non-optional) holidays that apply to their branch. A holiday on a weekly off is still a
 * weekly off: it doesn't give an extra day.
 */
export function dayKind(
  isoDate: string,
  input: { weeklyOffs: readonly WeeklyOff[]; holidays: ReadonlySet<string> },
): DayKind {
  if (isWeeklyOff(isoDate, input.weeklyOffs)) return "weekly_off";
  if (input.holidays.has(isoDate)) return "holiday";
  return "working";
}

const ORDINAL = ["", "1st", "2nd", "3rd", "4th", "5th"];
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Sunday", "2nd & 4th Saturday" … for showing a rule in plain words. */
export function describeWeeklyOff(rule: WeeklyOff): string {
  if (rule.weeks === "all") return DAY[rule.weekday]!;
  const weeks = [...rule.weeks].sort((a, b) => a - b).map((w) => ORDINAL[w]);
  const joined =
    weeks.length === 1 ? weeks[0] : `${weeks.slice(0, -1).join(", ")} & ${weeks.at(-1)}`;
  return `${joined} ${DAY[rule.weekday]}`;
}

/** Fixed-date national holidays. Festivals move every year, so HR adds those per state. */
export function nationalHolidays(year: number): { date: string; name: string }[] {
  return [
    { date: `${year}-01-26`, name: "Republic Day" },
    { date: `${year}-08-15`, name: "Independence Day" },
    { date: `${year}-10-02`, name: "Gandhi Jayanti" },
  ];
}
