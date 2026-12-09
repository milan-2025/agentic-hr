import type { WeeklyOff } from "./schema";

/** What a weekday can be in the shift form, as plain choices. */
export const WEEKLY_OFF_CHOICES = [
  { value: "none", label: "Working day" },
  { value: "all", label: "Off every week" },
  { value: "2,4", label: "Off 2nd & 4th" },
  { value: "1,3", label: "Off 1st & 3rd" },
  { value: "1,3,5", label: "Off 1st, 3rd & 5th" },
  { value: "2", label: "Off 2nd only" },
  { value: "4", label: "Off 4th only" },
] as const;
export type WeeklyOffChoice = (typeof WEEKLY_OFF_CHOICES)[number]["value"];

/** PURE. Form fields `off-0` … `off-6` → weekly-off rules. Unknown values are ignored. */
export function weeklyOffsFromForm(data: Record<string, unknown>): WeeklyOff[] {
  const out: WeeklyOff[] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    const v = data[`off-${weekday}`];
    if (v === "all") out.push({ weekday, weeks: "all" });
    else if (
      typeof v === "string" &&
      WEEKLY_OFF_CHOICES.some((c) => c.value === v && v !== "none")
    ) {
      out.push({ weekday, weeks: v.split(",").map(Number) });
    }
  }
  return out;
}

/** PURE. The form choice that shows an existing rule (custom combinations fall back to "all"). */
export function weeklyOffChoice(rules: readonly WeeklyOff[], weekday: number): string {
  const rule = rules.find((r) => r.weekday === weekday);
  if (!rule) return "none";
  if (rule.weeks === "all") return "all";
  const key = [...rule.weeks].sort((a, b) => a - b).join(",");
  return WEEKLY_OFF_CHOICES.some((c) => c.value === key) ? key : "all";
}

/** PURE. "8.5" hours → 510 minutes; anything unparseable → NaN (Zod then reports it). */
export function hoursToMinutes(v: unknown): number {
  const n = typeof v === "string" ? Number(v.trim()) : Number.NaN;
  return Number.isFinite(n) ? Math.round(n * 60) : Number.NaN;
}
