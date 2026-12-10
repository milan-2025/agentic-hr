import { describe, expect, it } from "vitest";
import {
  canSubmitWeek,
  needsTimesheet,
  timesheetEntryInputSchema,
  weekDates,
  weekProblems,
  weekStartOf,
} from "@/lib/attendance/timesheet";

// 7 Dec 2026 is a Monday.
describe("weeks", () => {
  it("starts on Monday; Sunday belongs to the week before it", () => {
    expect(weekStartOf("2026-12-07")).toBe("2026-12-07");
    expect(weekStartOf("2026-12-10")).toBe("2026-12-07");
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(weekStartOf("2027-01-01")).toBe("2026-12-28"); // across the year end
    expect(weekDates("2026-12-28")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });

  it("can be submitted from Saturday", () => {
    expect(canSubmitWeek("2026-12-07", "2026-12-11")).toBe(false); // Friday
    expect(canSubmitWeek("2026-12-07", "2026-12-12")).toBe(true); // Saturday
    expect(canSubmitWeek("2026-11-30", "2026-12-10")).toBe(true); // last week
  });
});

describe("which days need a timesheet", () => {
  const today = "2026-12-10";
  const day = (status: string, mode = "office", date = "2026-12-09") =>
    ({ date, status, mode }) as Parameters<typeof needsTimesheet>[1];

  it("WFH & field setting: home, field and remote days only, plus forgotten check-outs", () => {
    expect(needsTimesheet("wfh_field", day("present", "wfh"), today)).toBe(true);
    expect(needsTimesheet("wfh_field", day("half_day", "field"), today)).toBe(true);
    expect(needsTimesheet("wfh_field", day("present", "remote"), today)).toBe(true);
    expect(needsTimesheet("wfh_field", day("present", "office"), today)).toBe(false);
    expect(needsTimesheet("wfh_field", day("missing_punch", "office"), today)).toBe(true);
  });

  it("everyone: every worked day, including today while checked in", () => {
    expect(needsTimesheet("everyone", day("present"), today)).toBe(true);
    expect(needsTimesheet("everyone", day("in_progress", "office", today), today)).toBe(true);
  });

  it("never for days not worked, future days, or when timesheets are off", () => {
    for (const s of ["absent", "leave", "weekly_off", "holiday", "upcoming", "not_employed"]) {
      expect(needsTimesheet("everyone", day(s), today)).toBe(false);
    }
    expect(needsTimesheet("everyone", day("present", "office", "2026-12-11"), today)).toBe(false);
    expect(needsTimesheet("off", day("missing_punch"), today)).toBe(false);
  });
});

describe("submitting", () => {
  it("each required day needs entries, and a leaving time if the check-out was missed", () => {
    const required = [
      { date: "2026-12-07", missingCheckOut: false },
      { date: "2026-12-08", missingCheckOut: true },
      { date: "2026-12-09", missingCheckOut: false },
    ];
    const entries = [
      { date: "2026-12-07", minutes: 480 },
      { date: "2026-12-08", minutes: 300 },
      { date: "2026-12-09", minutes: 900 },
      { date: "2026-12-09", minutes: 600 }, // 25 h in total
    ];
    expect(weekProblems(required, entries, [])).toEqual([
      { date: "2026-12-08", message: "Say what time you left" },
      { date: "2026-12-09", message: "More than 24 hours logged" },
    ]);
    expect(weekProblems(required.slice(0, 2), entries, [{ date: "2026-12-08" }])).toEqual([]);
    expect(weekProblems([{ date: "2026-12-10", missingCheckOut: false }], entries, [])).toEqual([
      { date: "2026-12-10", message: "Add what you did" },
    ]);
  });

  it("an entry needs a category and 15 min to 12 h", () => {
    const ok = { date: "2026-12-07", category: "Test drives", minutes: "90", note: " " };
    expect(timesheetEntryInputSchema.parse(ok)).toEqual({ ...ok, minutes: 90, note: null });
    expect(timesheetEntryInputSchema.safeParse({ ...ok, minutes: "10" }).success).toBe(false);
    expect(timesheetEntryInputSchema.safeParse({ ...ok, minutes: "780" }).success).toBe(false);
    expect(timesheetEntryInputSchema.safeParse({ ...ok, category: "" }).success).toBe(false);
  });
});
