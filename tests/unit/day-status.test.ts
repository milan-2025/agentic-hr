import { describe, expect, it } from "vitest";
import { istInstant } from "@/lib/attendance/dates";
import {
  attendanceDateFor,
  expectedMode,
  resolveDay,
  workedMinutes,
  type DayInput,
  type Punch,
} from "@/lib/attendance/day-status";

/**
 * Golden cases for one employee-day. Shift: 09:30–18:30, 10 min grace,
 * full day = 8 h (480 min), half day = 4 h (240 min). Times are India time.
 */
const shift = {
  startTime: "09:30",
  endTime: "18:30",
  graceMinutes: 10,
  fullDayMinutes: 480,
  halfDayMinutes: 240,
};
const D = "2026-12-08"; // a Tuesday
const t = (hhmm: string, date = D) => istInstant(date, hhmm);
const ins = (hhmm: string, date = D): Punch => ({ at: t(hhmm, date), kind: "in" });
const out = (hhmm: string, date = D): Punch => ({ at: t(hhmm, date), kind: "out" });
const day = (over: Partial<DayInput>): DayInput => ({
  date: D,
  kind: "working",
  shift,
  punches: [],
  employment: { joined: "2026-01-01", left: null },
  now: t("10:00", "2026-12-20"), // well after D
  ...over,
});

describe("working days from punches", () => {
  it("09:30–18:30 = 540 min ≥ 480 → present, not late, no LOP", () => {
    expect(resolveDay(day({ punches: [ins("09:30"), out("18:30")] }))).toEqual({
      status: "present",
      workedMinutes: 540,
      lateMinutes: 0,
      lop: 0,
      note: null,
    });
  });

  it("grace: in at 09:40 (10 min) is on time; 09:41 is 11 min late", () => {
    expect(resolveDay(day({ punches: [ins("09:40"), out("18:30")] })).lateMinutes).toBe(0);
    expect(resolveDay(day({ punches: [ins("09:41"), out("18:30")] })).lateMinutes).toBe(11);
  });

  it("09:30–14:00 = 270 min: ≥ 240 but < 480 → half day, ½ LOP", () => {
    expect(resolveDay(day({ punches: [ins("09:30"), out("14:00")] }))).toMatchObject({
      status: "half_day",
      workedMinutes: 270,
      lop: 0.5,
    });
  });

  it("09:30–12:00 = 150 min < 240 → absent, full LOP", () => {
    expect(resolveDay(day({ punches: [ins("09:30"), out("12:00")] }))).toMatchObject({
      status: "absent",
      workedMinutes: 150,
      lop: 1,
      note: "Only 150 min worked",
    });
  });

  it("a lunch break: 09:30–13:00 (210) + 14:00–18:30 (270) = exactly 480 → present", () => {
    const punches = [ins("09:30"), out("13:00"), ins("14:00"), out("18:30")];
    expect(resolveDay(day({ punches }))).toMatchObject({ status: "present", workedMinutes: 480 });
  });

  it("no punches on a past working day → absent, full LOP", () => {
    expect(resolveDay(day({}))).toMatchObject({ status: "absent", lop: 1 });
  });

  it("checked in but never out, on a past day → no check-out, LOP until corrected", () => {
    expect(resolveDay(day({ punches: [ins("09:30")] }))).toMatchObject({
      status: "missing_punch",
      lop: 1,
      note: "No check-out: ask for a correction",
    });
  });
});

describe("today and the future", () => {
  it("checked in at 09:30, now 13:00 → in progress, 210 min so far", () => {
    expect(resolveDay(day({ punches: [ins("09:30")], now: t("13:00") }))).toMatchObject({
      status: "in_progress",
      workedMinutes: 210,
      lop: 0,
    });
  });

  it("no punches yet today, and future days → upcoming, no LOP", () => {
    expect(resolveDay(day({ now: t("11:00") })).status).toBe("upcoming");
    expect(resolveDay(day({ now: t("11:00", "2026-12-01") })).status).toBe("upcoming");
  });
});

describe("days off, employment window, overrides", () => {
  it("weekly off and holiday are paid days off, even when someone came in", () => {
    expect(resolveDay(day({ kind: "weekly_off" }))).toMatchObject({ status: "weekly_off", lop: 0 });
    const worked = resolveDay(day({ kind: "holiday", punches: [ins("10:00"), out("14:00")] }));
    expect(worked).toMatchObject({
      status: "holiday",
      lop: 0,
      workedMinutes: 240,
      note: "Worked 240 min on a holiday",
    });
  });

  it("before joining or after leaving → not employed (never LOP)", () => {
    expect(resolveDay(day({ employment: { joined: "2026-12-10", left: null } })).status).toBe(
      "not_employed",
    );
    expect(
      resolveDay(day({ employment: { joined: "2026-01-01", left: "2026-12-07" } })).status,
    ).toBe("not_employed");
    // The joining day and the last working day themselves count.
    expect(resolveDay(day({ employment: { joined: D, left: D } })).status).toBe("absent");
  });

  it("a manager's mark wins over punches", () => {
    const punches = [ins("09:30"), out("18:30")];
    expect(
      resolveDay(day({ punches, override: { status: "absent", reason: "Was at a wedding" } })),
    ).toMatchObject({ status: "absent", lop: 1, note: "Marked by manager/HR: Was at a wedding" });
    expect(
      resolveDay(day({ override: { status: "present", reason: "Biometric was down" } })),
    ).toMatchObject({ status: "present", lop: 0 });
    expect(
      resolveDay(day({ override: { status: "half_day", reason: "Left early, approved" } })).lop,
    ).toBe(0.5);
  });

  it("a rejected outside-office check-in → absent", () => {
    const r = resolveDay(day({ punches: [ins("09:30"), out("18:30")], reviewRejected: true }));
    expect(r).toMatchObject({ status: "absent", lop: 1 });
  });
});

describe("leave on the day", () => {
  it("full-day leave: paid → no LOP; unpaid → full LOP", () => {
    expect(resolveDay(day({ leave: { portion: "full", paid: true } }))).toMatchObject({
      status: "leave",
      lop: 0,
    });
    expect(resolveDay(day({ leave: { portion: "full", paid: false } })).lop).toBe(1);
  });

  it("half-day leave: 250 min worked (≥ 240) completes the day", () => {
    const punches = [ins("09:30"), out("13:40")]; // 250 min
    expect(resolveDay(day({ punches, leave: { portion: "half", paid: true } }))).toMatchObject({
      status: "present",
      lop: 0,
    });
    // Unpaid half-day leave costs ½ even when the other half is worked.
    expect(resolveDay(day({ punches, leave: { portion: "half", paid: false } })).lop).toBe(0.5);
  });

  it("half-day leave and nothing worked → the other half is absent (½ LOP)", () => {
    expect(resolveDay(day({ leave: { portion: "half", paid: true } }))).toMatchObject({
      status: "half_day",
      lop: 0.5,
    });
  });
});

describe("night shifts", () => {
  const night = { ...shift, startTime: "22:00", endTime: "06:00", graceMinutes: 15 };

  it("early-morning punches belong to the shift that started the evening before", () => {
    expect(attendanceDateFor(t("05:50", "2026-12-09"), night)).toBe("2026-12-08");
    expect(attendanceDateFor(t("09:30", "2026-12-09"), night)).toBe("2026-12-08"); // late out
    expect(attendanceDateFor(t("21:50", "2026-12-08"), night)).toBe("2026-12-08");
    expect(attendanceDateFor(t("05:50", "2026-12-09"), shift)).toBe("2026-12-09"); // day shift
  });

  it("22:12 → 06:00 next morning = 468 min; 12 min late is within 15 min grace", () => {
    const r = resolveDay(
      day({
        shift: { ...night, fullDayMinutes: 460 },
        punches: [ins("22:12"), out("06:00", "2026-12-09")],
      }),
    );
    expect(r).toMatchObject({ status: "present", workedMinutes: 468, lateMinutes: 0 });
  });
});

describe("helpers", () => {
  it("ignores a stray check-out with no check-in", () => {
    expect(workedMinutes([out("09:00"), ins("10:00"), out("11:00")], null)).toBe(60);
  });

  it("expected mode: approved requests beat the weekly pattern", () => {
    const hybrid = { workMode: "hybrid" as const, wfhDays: [5] }; // Friday at home
    const none = { wfh: new Set<string>(), onDuty: new Set<string>() };
    expect(expectedMode(hybrid, "2026-12-11", none)).toBe("wfh"); // Friday
    expect(expectedMode(hybrid, "2026-12-08", none)).toBe("office"); // Tuesday
    expect(
      expectedMode(hybrid, "2026-12-08", { wfh: new Set(["2026-12-08"]), onDuty: new Set() }),
    ).toBe("wfh");
    expect(
      expectedMode({ workMode: "office", wfhDays: [] }, "2026-12-08", {
        wfh: new Set(),
        onDuty: new Set(["2026-12-08"]),
      }),
    ).toBe("field");
    expect(expectedMode({ workMode: "remote", wfhDays: [] }, "2026-12-08", none)).toBe("remote");
  });
});
