import { describe, expect, it } from "vitest";
import {
  addDays,
  datesOfMonth,
  daysInMonth,
  fromMinutes,
  istDateOf,
  istInstant,
  istMinutesOf,
  nthWeekdayOfMonth,
  weekdayOf,
} from "@/lib/attendance/dates";
import {
  checkLocation,
  distanceMeters,
  formatDistance,
  parseCoordinates,
} from "@/lib/attendance/geo";
import {
  dayKind,
  describeWeeklyOff,
  isWeeklyOff,
  nationalHolidays,
} from "@/lib/attendance/schedule";
import { shiftInputSchema, shiftLengthMinutes, workSetupSchema } from "@/lib/attendance/schema";

describe("India-time dates", () => {
  it("11:30 pm in India is still the same day (UTC is 18:00 that day)", () => {
    expect(istDateOf(new Date("2026-12-09T18:00:00Z"))).toBe("2026-12-09"); // 23:30 IST
    expect(istDateOf(new Date("2026-12-09T18:30:00Z"))).toBe("2026-12-10"); // 00:00 IST
    expect(istDateOf(new Date("2026-12-08T20:00:00Z"))).toBe("2026-12-09"); // 01:30 IST
  });

  it("minutes since IST midnight and back", () => {
    expect(istMinutesOf(new Date("2026-12-09T04:00:00Z"))).toBe(570); // 09:30 IST
    expect(istInstant("2026-12-09", "09:30").toISOString()).toBe("2026-12-09T04:00:00.000Z");
    expect(fromMinutes(570)).toBe("09:30");
    expect(fromMinutes(1440 + 15)).toBe("00:15");
  });

  it("weekdays, nth weekday, month lengths", () => {
    expect(weekdayOf("2026-12-09")).toBe(3); // Wednesday
    // December 2026: Saturdays are 5, 12, 19, 26 → 1st, 2nd, 3rd, 4th
    expect(["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26"].map(nthWeekdayOfMonth)).toEqual(
      [1, 2, 3, 4],
    );
    expect(nthWeekdayOfMonth("2026-12-29")).toBe(5);
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(datesOfMonth("2026-04")).toHaveLength(30);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("weekly offs and holidays", () => {
  const sundays = [{ weekday: 0, weeks: "all" as const }];
  const sunAnd2nd4thSat = [...sundays, { weekday: 6, weeks: [2, 4] }];

  it("every Sunday; 2nd and 4th Saturday only", () => {
    expect(isWeeklyOff("2026-12-06", sundays)).toBe(true); // Sunday
    expect(isWeeklyOff("2026-12-05", sunAnd2nd4thSat)).toBe(false); // 1st Saturday
    expect(isWeeklyOff("2026-12-12", sunAnd2nd4thSat)).toBe(true); // 2nd Saturday
    expect(isWeeklyOff("2026-12-19", sunAnd2nd4thSat)).toBe(false); // 3rd
    expect(isWeeklyOff("2026-12-26", sunAnd2nd4thSat)).toBe(true); // 4th
  });

  it("a holiday on a weekly off stays a weekly off (no extra day)", () => {
    // 2027-08-15 is a Sunday.
    const holidays = new Set(["2027-08-15", "2026-12-25"]);
    expect(dayKind("2027-08-15", { weeklyOffs: sundays, holidays })).toBe("weekly_off");
    expect(dayKind("2026-12-25", { weeklyOffs: sundays, holidays })).toBe("holiday"); // Friday
    expect(dayKind("2026-12-24", { weeklyOffs: sundays, holidays })).toBe("working");
  });

  it("plain-words rules and the national holiday list", () => {
    expect(describeWeeklyOff({ weekday: 0, weeks: "all" })).toBe("Sunday");
    expect(describeWeeklyOff({ weekday: 6, weeks: [4, 2] })).toBe("2nd & 4th Saturday");
    expect(describeWeeklyOff({ weekday: 6, weeks: [1, 3, 5] })).toBe("1st, 3rd & 5th Saturday");
    expect(nationalHolidays(2027).map((h) => h.date)).toEqual([
      "2027-01-26",
      "2027-08-15",
      "2027-10-02",
    ]);
  });
});

describe("shift rules", () => {
  const base = {
    name: "General",
    startTime: "09:30",
    endTime: "18:30",
    graceMinutes: 10,
    fullDayMinutes: 480,
    halfDayMinutes: 240,
    weeklyOffs: [{ weekday: 0, weeks: "all" }],
  };

  it("night shifts run past midnight", () => {
    expect(shiftLengthMinutes("09:30", "18:30")).toBe(540);
    expect(shiftLengthMinutes("22:00", "06:00")).toBe(480);
  });

  it("validates a sensible shift and rejects impossible ones", () => {
    expect(shiftInputSchema.safeParse(base).success).toBe(true);
    const tooLong = shiftInputSchema.safeParse({ ...base, fullDayMinutes: 600 });
    expect(tooLong.error?.issues[0]?.path).toEqual(["fullDayMinutes"]);
    const half = shiftInputSchema.safeParse({ ...base, halfDayMinutes: 480 });
    expect(half.error?.issues[0]?.path).toEqual(["halfDayMinutes"]);
    const twice = shiftInputSchema.safeParse({
      ...base,
      weeklyOffs: [
        { weekday: 0, weeks: "all" },
        { weekday: 0, weeks: [2] },
      ],
    });
    expect(twice.success).toBe(false);
  });

  it("hybrid needs WFH days; other modes drop them", () => {
    expect(workSetupSchema.safeParse({ workMode: "hybrid", wfhDays: [] }).success).toBe(false);
    expect(workSetupSchema.parse({ workMode: "hybrid", wfhDays: [5, 4, 4] }).wfhDays).toEqual([
      4, 5,
    ]);
    expect(workSetupSchema.parse({ workMode: "office", wfhDays: [4] }).wfhDays).toEqual([]);
  });
});

describe("location check", () => {
  // 0.0009° of latitude ≈ 0.0009 × 111,195 m ≈ 100 m.
  const office = { lat: 30.9, lng: 75.85, radiusM: 200 };
  const north = (metres: number, accuracyM = 10) => ({
    lat: 30.9 + metres / 111_195,
    lng: 75.85,
    accuracyM,
  });

  it("measures distance", () => {
    expect(Math.round(distanceMeters(office, north(100)))).toBe(100);
    expect(formatDistance(1234)).toBe("1.2 km");
    expect(formatDistance(320)).toBe("320 m");
  });

  it("inside within the radius, outside beyond it", () => {
    expect(checkLocation(office, north(150))).toEqual({ result: "inside", distanceM: 150 });
    expect(checkLocation(office, north(1200))).toEqual({ result: "outside", distanceM: 1200 });
  });

  it("gives up to 50 m of the reading's own error in the employee's favour", () => {
    // 240 m away, radius 200: inside with ±40 m accuracy (200 + 40), outside with ±10 m.
    expect(checkLocation(office, north(240, 40)).result).toBe("inside");
    expect(checkLocation(office, north(240, 10)).result).toBe("outside");
    // ±120 m only earns the 50 m cap: 260 m is outside (200 + 50 = 250).
    expect(checkLocation(office, north(260, 120)).result).toBe("outside");
  });

  it("refuses to decide on rough or missing readings", () => {
    expect(checkLocation(office, north(0, 900))).toEqual({ result: "too_rough", accuracyM: 900 });
    expect(checkLocation(office, null)).toEqual({ result: "no_location" });
  });

  it("reads coordinates from what HR pastes", () => {
    expect(parseCoordinates("30.9010, 75.8573")).toEqual({ lat: 30.901, lng: 75.8573 });
    expect(parseCoordinates("https://www.google.com/maps/@30.9010,75.8573,17z?entry=ttu")).toEqual({
      lat: 30.901,
      lng: 75.8573,
    });
    expect(
      parseCoordinates(
        "https://www.google.com/maps/place/Showroom/@30.90,75.85,17z/data=!3d30.9012!4d75.8571",
      ),
    ).toEqual({ lat: 30.9012, lng: 75.8571 });
    expect(parseCoordinates("https://maps.google.com/?q=30.9,75.85")).toEqual({
      lat: 30.9,
      lng: 75.85,
    });
    expect(parseCoordinates("https://maps.app.goo.gl/AbCdEf")).toBeNull();
  });
});

describe("shift form helpers", () => {
  it("turns per-weekday choices into rules and back", async () => {
    const { weeklyOffsFromForm, weeklyOffChoice, hoursToMinutes } =
      await import("@/lib/attendance/forms");
    const rules = weeklyOffsFromForm({
      "off-0": "all",
      "off-6": "2,4",
      "off-3": "none",
      "off-5": "9,9", // not a real choice: ignored
    });
    expect(rules).toEqual([
      { weekday: 0, weeks: "all" },
      { weekday: 6, weeks: [2, 4] },
    ]);
    expect(weeklyOffChoice(rules, 6)).toBe("2,4");
    expect(weeklyOffChoice(rules, 3)).toBe("none");
    expect(hoursToMinutes("8.5")).toBe(510);
    expect(hoursToMinutes("abc")).toBeNaN();
  });
});

describe("month and date params", () => {
  it("adds months across years and labels them", async () => {
    const { addMonths, monthLabel } = await import("@/lib/attendance/dates");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-03", -14)).toBe("2025-01");
    expect(monthLabel("2026-12")).toBe("Dec 2026");
  });

  it("only accepts real months and dates from the URL", async () => {
    const { parseIsoDate, parseMonth } = await import("@/lib/attendance/dates");
    expect(parseMonth("2026-11", "X")).toBe("2026-11");
    for (const bad of [undefined, "2026-13", "2026-1", "1999-01", "abc"]) {
      expect(parseMonth(bad, "X")).toBe("X");
    }
    expect(parseIsoDate("2028-02-29", "X")).toBe("2028-02-29");
    for (const bad of [undefined, "2026-02-30", "2026-13-45", "2026-12-7", "1999-01-01"]) {
      expect(parseIsoDate(bad, "X")).toBe("X");
    }
  });
});
