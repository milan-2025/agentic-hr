import { describe, expect, it } from "vitest";
import {
  autoMapAttendance,
  detectFormat,
  fixDateTimeColumn,
  groupRecords,
  missingColumns,
  normalizePersonId,
  parseDateCell,
  parseDateTimeCell,
  parseDirection,
  parseTimeCell,
  planDays,
  readRecords,
  type ImportPerson,
  type ImportRecord,
} from "@/lib/attendance/import";

describe("reading cells", () => {
  it("times in every common shape", () => {
    expect(parseTimeCell("9:32")).toBe("09:32");
    expect(parseTimeCell("09:32:59")).toBe("09:32");
    expect(parseTimeCell("6.40 PM")).toBe("18:40");
    expect(parseTimeCell("12:05 am")).toBe("00:05");
    expect(parseTimeCell("12:30 p.m.")).toBe("12:30");
    expect(parseTimeCell("0932")).toBe("09:32");
    expect(parseTimeCell(0.5)).toBe("12:00"); // Excel: half a day
    expect(parseTimeCell(46365.75)).toBe("18:00"); // a date-time cell used as a time
    for (const bad of ["25:00", "9:75", "13:00 pm", "abc", "", null, 46365]) {
      expect(parseTimeCell(bad)).toBeNull();
    }
  });

  it("dates day-first, Excel serials, and date-times in one cell", () => {
    expect(parseDateCell("09/12/2026")).toBe("2026-12-09");
    expect(parseDateCell("2026-12-09")).toBe("2026-12-09");
    expect(parseDateCell("9-Dec-26")).toBe("2026-12-09");
    expect(parseDateCell(46365)).toBe("2026-12-09");
    expect(parseDateTimeCell("09-12-2026 09:32")).toEqual({ date: "2026-12-09", time: "09:32" });
    expect(parseDateTimeCell("2026-12-09T18:40:12")).toEqual({ date: "2026-12-09", time: "18:40" });
    expect(parseDateTimeCell("9/12/2026 6:40 PM")).toEqual({ date: "2026-12-09", time: "18:40" });
    expect(parseDateTimeCell(46365.4)).toEqual({ date: "2026-12-09", time: "09:36" });
    expect(parseDateTimeCell("09-12-2026")).toBeNull();
  });

  it("directions and machine IDs", () => {
    for (const v of ["IN", "C/In", "Check In", "0", "entry"]) expect(parseDirection(v)).toBe("in");
    for (const v of ["out", "C/Out", "CheckOut", "1", "Exit"])
      expect(parseDirection(v)).toBe("out");
    expect(parseDirection("P")).toBeNull();
    expect(normalizePersonId("00107")).toBe("107");
    expect(normalizePersonId(107)).toBe("107");
    expect(normalizePersonId(" dm-0007 ")).toBe("DM-0007");
  });
});

describe("columns", () => {
  it("recognises a typical eSSL / ZKTeco log and a daily sheet", () => {
    const log = autoMapAttendance(["AC-No.", "Name", "Time", "State"]);
    expect(log).toEqual({ person: 0, time: 2, direction: 3 });
    expect(missingColumns(detectFormat(log), log)).toEqual([
      "Date & time (one column), or Date and Time",
    ]);
    const log2 = autoMapAttendance(["Emp Code", "Punch Time"]);
    expect(log2).toEqual({ person: 0, dateTime: 1 });
    expect(missingColumns("punches", log2)).toEqual([]);

    const daily = autoMapAttendance(["Employee Code", "Date", "In Time", "Out Time", "Status"]);
    expect(daily).toEqual({ person: 0, date: 1, inTime: 2, outTime: 3 });
    expect(detectFormat(daily)).toBe("daily");
  });

  it("remembers last time's header names first", () => {
    const m = autoMapAttendance(["Staff", "When"], { person: "Staff", dateTime: "When" });
    expect(m).toEqual({ person: 0, dateTime: 1 });
  });

  it("a 'Time' column holding the date too becomes Date & time", () => {
    const m = autoMapAttendance(["AC-No", "Time"]);
    expect(m).toEqual({ person: 0, time: 1 });
    expect(
      fixDateTimeColumn(m, [
        ["107", "09/12/2026 09:31"],
        ["107", "09/12/2026 18:40"],
      ]),
    ).toEqual({ person: 0, dateTime: 1 });
    // A real time-only column, or one next to a Date column, is left alone.
    expect(fixDateTimeColumn(m, [["107", "09:31"]])).toEqual(m);
    const withDate = { person: 0, date: 1, time: 2 };
    expect(fixDateTimeColumn(withDate, [["107", "09/12/2026", "09/12/2026 09:31"]])).toEqual(
      withDate,
    );
  });

  it("reads rows into compact records and reports what it can't read", () => {
    const rows = [
      { rowNumber: 2, cells: ["107", "Aman", "09-12-2026 09:32", "IN"] },
      { rowNumber: 3, cells: ["", "?", "09-12-2026 09:40", ""] },
      { rowNumber: 4, cells: ["108", "Ritu", "yesterday", ""] },
    ];
    const r = readRecords("punches", { person: 0, dateTime: 2, direction: 3 }, rows);
    expect(r.records).toEqual([[2, "107", "2026-12-09", "09:32", "in"]]);
    expect(r.issues).toEqual([
      { row: 3, message: "No employee code or machine ID" },
      { row: 4, message: "Couldn't read the date and time" },
    ]);
    const d = readRecords("daily", { person: 0, date: 1, inTime: 2, outTime: 3 }, [
      { rowNumber: 2, cells: ["DM-0007", "09/12/2026", "9:30", "18:40"] },
      { rowNumber: 3, cells: ["DM-0008", "09/12/2026", "--:--", ""] }, // absent: skipped
      { rowNumber: 4, cells: ["DM-0009", "09/12/2026", "late", ""] },
    ]);
    expect(d.records).toEqual([[2, "DM-0007", "2026-12-09", "09:30", "18:40"]]);
    expect(d.issues).toEqual([{ row: 4, message: "Couldn't read the in or out time" }]);
  });
});

describe("planning", () => {
  const day = { startTime: "09:30", endTime: "18:30" };
  const night = { startTime: "22:00", endTime: "06:00" };
  const people: ImportPerson[] = [
    {
      id: "a",
      name: "Aman",
      code: "DM-0007",
      biometricId: "107",
      dateOfJoining: "2026-04-01",
      dateOfLeaving: null,
      shift: day,
    },
    {
      id: "r",
      name: "Ritu",
      code: "DM-0008",
      biometricId: null,
      dateOfJoining: "2026-12-08",
      dateOfLeaving: null,
      shift: day,
    },
    {
      id: "g",
      name: "Guard",
      code: "DM-0009",
      biometricId: "9",
      dateOfJoining: "2026-01-01",
      dateOfLeaving: null,
      shift: night,
    },
  ];
  const now = new Date("2026-12-10T12:00:00+05:30");
  const times = (d: { punches: { at: Date; kind: string }[] }) =>
    d.punches.map((p) => `${p.kind} ${p.at.toISOString().slice(11, 16)}Z`);

  it("punch log without directions: first in, last out; double taps merged", () => {
    const recs: ImportRecord[] = [
      [2, "107", "2026-12-09", "09:31", ""],
      [3, "107", "2026-12-09", "09:32", ""], // pressed twice: dropped
      [4, "107", "2026-12-09", "13:10", ""], // lunch: between first and last
      [5, "107", "2026-12-09", "18:40", ""],
      [6, "DM-0007", "2026-12-08", "09:30", ""], // by employee code works too
    ];
    const g = groupRecords("punches", recs, people, now);
    expect(times(g.days.get("a:2026-12-09")!)).toEqual(["in 04:01Z", "out 13:10Z"]);
    expect(times(g.days.get("a:2026-12-08")!)).toEqual(["in 04:00Z"]); // one punch: in only
    expect(g).toMatchObject({ from: "2026-12-08", to: "2026-12-09", people: 1, issues: [] });
  });

  it("directions from the machine are kept; the night shift's morning punch belongs to the night before", () => {
    const recs: ImportRecord[] = [
      [2, "9", "2026-12-08", "21:55", "in"],
      [3, "9", "2026-12-09", "06:05", "out"],
    ];
    const g = groupRecords("punches", recs, people, now);
    expect([...g.days.keys()]).toEqual(["g:2026-12-08"]);
    expect(times(g.days.get("g:2026-12-08")!)).toEqual(["in 16:25Z", "out 00:35Z"]);
  });

  it("unknown IDs, future punches and days before joining are reported, not imported", () => {
    const recs: ImportRecord[] = [
      [2, "118", "2026-12-09", "09:30", ""],
      [3, "118", "2026-12-09", "18:30", ""],
      [4, "107", "2026-12-10", "13:00", ""], // after "now"
      [5, "DM-0008", "2026-12-07", "09:30", ""], // Ritu joined on the 8th
    ];
    const g = groupRecords("punches", recs, people, now);
    expect(g.days.size).toBe(0);
    expect(g.unknown).toEqual([{ person: "118", rows: 2 }]);
    expect(g.issues.map((i) => i.row)).toEqual([4, 5]);
  });

  it("daily sheet: an out time earlier than the in time is the next morning", () => {
    const recs: ImportRecord[] = [
      [2, "9", "2026-12-08", "22:00", "06:00"],
      [3, "107", "2026-12-09", "", "18:30"],
    ];
    const g = groupRecords("daily", recs, people, now);
    expect(times(g.days.get("g:2026-12-08")!)).toEqual(["in 16:30Z", "out 00:30Z"]);
    expect(g.issues).toEqual([{ row: 3, message: "Out time without an in time" }]);
  });

  it("never touches a manager's marking or an approved correction; replaces an earlier import", () => {
    const recs: ImportRecord[] = [
      [2, "107", "2026-12-07", "09:30", ""],
      [3, "107", "2026-12-08", "09:30", ""],
      [4, "107", "2026-12-09", "09:30", ""],
      [5, "DM-0008", "2026-12-09", "09:30", ""],
      [6, "9", "2026-12-08", "22:00", ""],
    ];
    const g = groupRecords("punches", recs, people, now);
    const plan = planDays(
      g.days,
      new Map([
        ["a:2026-12-07", { override: true, manual: false, imported: false, web: false }],
        ["a:2026-12-08", { override: false, manual: true, imported: false, web: false }],
        ["a:2026-12-09", { override: false, manual: false, imported: true, web: true }],
      ]),
    );
    expect(plan.write.map((d) => `${d.employeeId}:${d.date}`)).toEqual([
      "a:2026-12-09",
      "r:2026-12-09",
      "g:2026-12-08",
    ]);
    expect(plan.stats).toEqual({
      punches: 3,
      days: 3,
      newDays: 2,
      replacedDays: 1,
      mergedDays: 1,
      skippedMarked: 1,
      skippedCorrected: 1,
    });
  });
});
