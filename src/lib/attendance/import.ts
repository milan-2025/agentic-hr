import { z } from "zod";
import { excelSerialToIso, parseIndianDate } from "@/lib/employees/import";
import { isoDateSchema } from "@/lib/employees/schema";
import { addDays, istInstant, toMinutes } from "./dates";
import { attendanceDateFor } from "./day-status";

/**
 * Attendance import from Excel / a biometric machine's export. Pure: parsing runs in the
 * browser, planning on the server, and both are unit-tested.
 *
 * Two file shapes:
 *   punches: one row per punch   (ID, date & time [, IN/OUT])     most machines' "log"
 *   daily:   one row per person per day (ID, date, in time, out time)
 */
export const ATTENDANCE_IMPORT_FORMATS = ["punches", "daily"] as const;
export type AttendanceImportFormat = (typeof ATTENDANCE_IMPORT_FORMATS)[number];

export const ATTENDANCE_IMPORT_FIELDS = [
  {
    key: "person",
    label: "Employee code or machine ID",
    aliases: [
      "emp code",
      "employee code",
      "emp id",
      "employee id",
      "empid",
      "empcode",
      "emp no",
      "employee no",
      "enroll no",
      "enrollment no",
      "enroll id",
      "user id",
      "userid",
      "ac no",
      "ac-no",
      "badge",
      "badge no",
      "card no",
      "biometric id",
      "device id",
      "code",
      "id",
    ],
  },
  {
    key: "dateTime",
    label: "Date & time (one column)",
    aliases: [
      "datetime",
      "date time",
      "date and time",
      "punch time",
      "punch date time",
      "log time",
      "log date",
      "timestamp",
      "check time",
      "checktime",
      "attendance time",
    ],
  },
  {
    key: "date",
    label: "Date",
    aliases: ["date", "att date", "attendance date", "punch date", "day"],
  },
  { key: "time", label: "Time", aliases: ["time", "punch", "punch time only"] },
  {
    key: "inTime",
    label: "In time",
    aliases: ["in time", "in", "intime", "first in", "check in", "checkin", "in punch", "time in"],
  },
  {
    key: "outTime",
    label: "Out time",
    aliases: [
      "out time",
      "out",
      "outtime",
      "last out",
      "check out",
      "checkout",
      "out punch",
      "time out",
    ],
  },
  {
    key: "direction",
    label: "In / Out (optional)",
    aliases: ["direction", "in/out", "in out", "inout", "type", "state", "punch type", "io"],
  },
] as const;
export type AttendanceImportField = (typeof ATTENDANCE_IMPORT_FIELDS)[number]["key"];
export type AttendanceMapping = Partial<Record<AttendanceImportField, number>>;

/** Rows per file. About a month of punches for 500 staff. */
export const MAX_ATTENDANCE_IMPORT_ROWS = 50_000;
/** One file covers at most this many days. */
export const MAX_ATTENDANCE_IMPORT_DAYS = 93;
/** Punches this close together are one punch (people press twice). */
export const DUPLICATE_PUNCH_SECONDS = 120;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_.*:#()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Guess columns from header names. `saved` (header names remembered from the last import)
 * wins over the built-in names.
 */
export function autoMapAttendance(
  headers: string[],
  saved: Partial<Record<AttendanceImportField, string>> = {},
): AttendanceMapping {
  const normalised = headers.map((h) => norm(String(h ?? "")));
  const map: AttendanceMapping = {};
  const used = new Set<number>();
  const take = (field: AttendanceImportField, names: string[]) => {
    if (map[field] !== undefined) return;
    const i = normalised.findIndex((h, idx) => !used.has(idx) && h !== "" && names.includes(h));
    if (i >= 0) {
      map[field] = i;
      used.add(i);
    }
  };
  for (const f of ATTENDANCE_IMPORT_FIELDS) {
    const s = saved[f.key];
    if (s) take(f.key, [norm(s)]);
  }
  for (const f of ATTENDANCE_IMPORT_FIELDS) take(f.key, [norm(f.label), ...f.aliases.map(norm)]);
  return map;
}

/**
 * Many machines (ZKTeco among them) call the full date-and-time column just "Time". With no
 * Date column, a "Time" column whose first cells hold a date too is really "Date & time".
 */
export function fixDateTimeColumn(m: AttendanceMapping, sample: unknown[][]): AttendanceMapping {
  if (m.time === undefined || m.date !== undefined || m.dateTime !== undefined) return m;
  const col = m.time;
  const cells = sample.map((r) => r[col]).filter((c) => c !== undefined && c !== "");
  if (cells.length === 0 || !cells.every((c) => parseDateTimeCell(c) !== null)) return m;
  const { time: _time, ...rest } = m;
  return { ...rest, dateTime: col };
}

/** Which shape the mapped columns describe. In / out columns mean a daily sheet. */
export function detectFormat(m: AttendanceMapping): AttendanceImportFormat {
  return m.inTime !== undefined || m.outTime !== undefined ? "daily" : "punches";
}

/** Column choices still needed before the file can be read. */
export function missingColumns(format: AttendanceImportFormat, m: AttendanceMapping): string[] {
  const out: string[] = [];
  if (m.person === undefined) out.push("Employee code or machine ID");
  if (format === "punches") {
    if (m.dateTime === undefined && (m.date === undefined || m.time === undefined)) {
      out.push("Date & time (one column), or Date and Time");
    }
  } else {
    if (m.date === undefined) out.push("Date");
    if (m.inTime === undefined && m.outTime === undefined) out.push("In time or Out time");
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "9:32", "09:32:15", "9.32 PM", "0932", or Excel's fraction of a day → "HH:MM". */
export function parseTimeCell(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    const minutes = Math.round((value % 1) * 1440) % 1440;
    // A whole number with no fraction is a date, not a time (unless it is midnight).
    if (value >= 1 && value % 1 === 0) return null;
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : `${pad(value.getHours())}:${pad(value.getMinutes())}`;
  }
  const s = String(value).trim().toLowerCase().replace(/\s+/g, " ");
  let m = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap])\.?\s*m?\.?$/.exec(s);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 1 || h > 12 || min > 59) return null;
    if (m[4] === "p" && h !== 12) h += 12;
    if (m[4] === "a" && h === 12) h = 0;
    return `${pad(h)}:${pad(min)}`;
  }
  m = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/.exec(s) ?? /^(\d{2})(\d{2})$/.exec(s);
  if (m) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    return h <= 23 && min <= 59 ? `${pad(h)}:${pad(min)}` : null;
  }
  return null;
}

/** A date cell: Excel serial, Date, or text as Indian offices type it (day first). */
export function parseDateCell(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return excelSerialToIso(value);
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return parseIndianDate(String(value));
}

/** One cell with both: "09-12-2026 09:32", "2026-12-09T09:32:15", Excel 46365.397. */
export function parseDateTimeCell(value: unknown): { date: string; time: string } | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    const date = excelSerialToIso(value);
    const time = parseTimeCell(value % 1);
    return date && time ? { date, time } : null;
  }
  if (value instanceof Date) {
    const date = parseDateCell(value);
    const time = parseTimeCell(value);
    return date && time ? { date, time } : null;
  }
  const s = String(value).trim();
  const m =
    /^(.+?)[ T]+(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\.\d+)?\s*(?:[aApP]\.?\s*[mM]?\.?)?)$/.exec(s);
  if (!m) return null;
  const date = parseIndianDate(m[1]!.replace(/,$/, ""));
  const time = parseTimeCell(m[2]!.replace(/\.\d+$/, ""));
  return date && time ? { date, time } : null;
}

/** IN / OUT in the many ways machines write it. Unknown → null (we decide from order). */
export function parseDirection(value: unknown): "in" | "out" | null {
  const s = norm(String(value ?? "")).replace(/[\s/-]/g, "");
  if (["in", "i", "checkin", "cin", "entry", "intime", "0", "duty on", "dutyon"].includes(s)) {
    return "in";
  }
  if (["out", "o", "checkout", "cout", "exit", "outtime", "1", "dutyoff"].includes(s)) return "out";
  return null;
}

/** Machine IDs: "00107", 107 and "107" are the same person. Codes are upper-cased. */
export function normalizePersonId(value: unknown): string {
  const s = String(value ?? "")
    .trim()
    .toUpperCase();
  if (/^\d+(\.0+)?$/.test(s)) return String(Number.parseInt(s, 10));
  return s;
}

/** One row of the file, after reading in the browser: [row, person, date, a, b]. */
export type ImportRecord = [number, string, string, string, string];
// punches: a = "HH:MM", b = "in" | "out" | ""      daily: a = in "HH:MM" | "", b = out | ""

export type RecordIssue = { row: number; message: string };

/** Reads the mapped columns into compact records, in the browser. */
export function readRecords(
  format: AttendanceImportFormat,
  m: AttendanceMapping,
  rows: { rowNumber: number; cells: unknown[] }[],
): { records: ImportRecord[]; issues: RecordIssue[] } {
  const records: ImportRecord[] = [];
  const issues: RecordIssue[] = [];
  const cell = (r: { cells: unknown[] }, f: AttendanceImportField) =>
    m[f] === undefined ? undefined : r.cells[m[f]!];
  for (const r of rows) {
    const person = normalizePersonId(cell(r, "person"));
    if (!person) {
      issues.push({ row: r.rowNumber, message: "No employee code or machine ID" });
      continue;
    }
    if (format === "punches") {
      const dt =
        m.dateTime !== undefined
          ? parseDateTimeCell(cell(r, "dateTime"))
          : (() => {
              const date = parseDateCell(cell(r, "date"));
              const time = parseTimeCell(cell(r, "time"));
              return date && time ? { date, time } : null;
            })();
      if (!dt) {
        issues.push({ row: r.rowNumber, message: "Couldn't read the date and time" });
        continue;
      }
      records.push([
        r.rowNumber,
        person,
        dt.date,
        dt.time,
        parseDirection(cell(r, "direction")) ?? "",
      ]);
    } else {
      const date = parseDateCell(cell(r, "date"));
      if (!date) {
        issues.push({ row: r.rowNumber, message: "Couldn't read the date" });
        continue;
      }
      const inRaw = cell(r, "inTime");
      const outRaw = cell(r, "outTime");
      const inT = parseTimeCell(inRaw);
      const outT = parseTimeCell(outRaw);
      const unreadable = (raw: unknown, t: string | null) =>
        t === null &&
        raw !== undefined &&
        String(raw).trim() !== "" &&
        !/^[-–:]+$/.test(String(raw).trim());
      if (unreadable(inRaw, inT) || unreadable(outRaw, outT)) {
        issues.push({ row: r.rowNumber, message: "Couldn't read the in or out time" });
        continue;
      }
      if (!inT && !outT) continue; // an absent day: nothing to add
      records.push([r.rowNumber, person, date, inT ?? "", outT ?? ""]);
    }
  }
  return { records, issues };
}

const hhmm = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]);
export const attendanceImportPayloadSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  format: z.enum(ATTENDANCE_IMPORT_FORMATS),
  /** Header names per field, remembered for next time. */
  columns: z.record(z.string(), z.string().max(100)).default({}),
  records: z
    .array(
      z.tuple([
        z.number().int().min(1),
        z.string().trim().min(1).max(40),
        isoDateSchema,
        hhmm,
        z.union([hhmm, z.enum(["in", "out"])]),
      ]),
    )
    .min(1, "Nothing to import")
    .max(MAX_ATTENDANCE_IMPORT_ROWS),
});
export type AttendanceImportPayload = z.infer<typeof attendanceImportPayloadSchema>;

/* ─────────────────────────────── Planning ─────────────────────────────── */

export type ImportPerson = {
  id: string;
  name: string;
  code: string;
  biometricId: string | null;
  dateOfJoining: string;
  dateOfLeaving: string | null;
  shift: { startTime: string; endTime: string };
};

export type PlannedPunch = { at: Date; kind: "in" | "out" };
export type GroupedDay = { employeeId: string; date: string; punches: PlannedPunch[] };

export type GroupResult = {
  days: Map<string, GroupedDay>; // key: `${employeeId}:${date}`
  unknown: { person: string; rows: number }[];
  issues: RecordIssue[];
  from: string | null;
  to: string | null;
  people: number;
};

export const dayKey = (employeeId: string, date: string) => `${employeeId}:${date}`;

/** Matches people (machine ID first, then employee code) and builds each day's punches. */
export function groupRecords(
  format: AttendanceImportFormat,
  records: ImportRecord[],
  people: ImportPerson[],
  now: Date,
): GroupResult {
  const byBio = new Map<string, ImportPerson>();
  const byCode = new Map<string, ImportPerson>();
  for (const p of people) {
    if (p.biometricId) byBio.set(normalizePersonId(p.biometricId), p);
    byCode.set(normalizePersonId(p.code), p);
  }
  const unknown = new Map<string, number>();
  const issues: RecordIssue[] = [];
  const raw = new Map<
    string,
    { person: ImportPerson; date: string; items: { at: Date; dir: string; row: number }[] }
  >();
  const dailySeen = new Map<string, number>();

  const add = (person: ImportPerson, date: string, at: Date, dir: string, row: number) => {
    const k = dayKey(person.id, date);
    const e = raw.get(k) ?? { person, date, items: [] };
    e.items.push({ at, dir, row });
    raw.set(k, e);
  };

  for (const [row, rawId, date, a, b] of records) {
    // Normalised here too: the payload comes from the browser.
    const personId = normalizePersonId(rawId);
    const person = byBio.get(personId) ?? byCode.get(personId);
    if (!person) {
      unknown.set(personId, (unknown.get(personId) ?? 0) + 1);
      continue;
    }
    if (format === "punches") {
      const at = istInstant(date, a);
      if (at > now) {
        issues.push({ row, message: "This punch is in the future" });
        continue;
      }
      const day = attendanceDateFor(at, person.shift);
      if (day < person.dateOfJoining || (person.dateOfLeaving && day > person.dateOfLeaving)) {
        issues.push({ row, message: `${person.name} wasn't working here on that day` });
        continue;
      }
      add(person, day, at, b, row);
    } else {
      if (date < person.dateOfJoining || (person.dateOfLeaving && date > person.dateOfLeaving)) {
        issues.push({ row, message: `${person.name} wasn't working here on that day` });
        continue;
      }
      const k = dayKey(person.id, date);
      const earlier = dailySeen.get(k);
      if (earlier !== undefined) {
        issues.push({ row, message: `Same person and day as row ${earlier}; this row is used` });
        raw.delete(k);
      }
      dailySeen.set(k, row);
      const inAt = a ? istInstant(date, a) : null;
      const outAt = b
        ? istInstant(a && toMinutes(b) <= toMinutes(a) ? addDays(date, 1) : date, b)
        : null;
      if ((inAt && inAt > now) || (outAt && outAt > now)) {
        issues.push({ row, message: "This time is in the future" });
        continue;
      }
      if (!inAt) {
        issues.push({ row, message: "Out time without an in time" });
        continue;
      }
      add(person, date, inAt, "in", row);
      if (outAt) add(person, date, outAt, "out", row);
    }
  }

  const days = new Map<string, GroupedDay>();
  const ids = new Set<string>();
  let from: string | null = null;
  let to: string | null = null;
  for (const [k, e] of raw) {
    const sorted = e.items.sort((x, y) => x.at.getTime() - y.at.getTime());
    const kept: typeof sorted = [];
    for (const it of sorted) {
      const last = kept.at(-1);
      if (last && it.at.getTime() - last.at.getTime() < DUPLICATE_PUNCH_SECONDS * 1000) continue;
      kept.push(it);
    }
    let punches: PlannedPunch[];
    if (format === "daily" || kept.some((x) => x.dir === "in" || x.dir === "out")) {
      // Directions known: keep them (an unmarked punch in a marked day alternates).
      punches = kept.map((x, i) => ({
        at: x.at,
        kind: x.dir === "in" || x.dir === "out" ? x.dir : i % 2 === 0 ? "in" : "out",
      }));
    } else {
      // No directions: first punch is the check-in, last the check-out.
      punches = [{ at: kept[0]!.at, kind: "in" }];
      if (kept.length > 1) punches.push({ at: kept.at(-1)!.at, kind: "out" });
    }
    days.set(k, { employeeId: e.person.id, date: e.date, punches });
    ids.add(e.person.id);
    if (!from || e.date < from) from = e.date;
    if (!to || e.date > to) to = e.date;
  }
  return {
    days,
    unknown: [...unknown]
      .map(([person, rows]) => ({ person, rows }))
      .sort((x, y) => y.rows - x.rows),
    issues,
    from,
    to,
    people: ids.size,
  };
}

export type ExistingDay = { override: boolean; manual: boolean; imported: boolean; web: boolean };

export type ImportPlan = {
  write: GroupedDay[];
  stats: {
    punches: number;
    days: number;
    newDays: number;
    replacedDays: number;
    mergedDays: number;
    skippedMarked: number;
    skippedCorrected: number;
  };
};

/**
 * Decides per day: a manager's marking or an approved correction is never touched; an
 * earlier import of the same day is replaced; phone check-ins stay alongside.
 */
export function planDays(
  grouped: Map<string, GroupedDay>,
  existing: Map<string, ExistingDay>,
): ImportPlan {
  const stats = {
    punches: 0,
    days: 0,
    newDays: 0,
    replacedDays: 0,
    mergedDays: 0,
    skippedMarked: 0,
    skippedCorrected: 0,
  };
  const write: GroupedDay[] = [];
  for (const [k, d] of grouped) {
    const ex = existing.get(k);
    if (ex?.override) {
      stats.skippedMarked++;
      continue;
    }
    if (ex?.manual) {
      stats.skippedCorrected++;
      continue;
    }
    write.push(d);
    stats.days++;
    stats.punches += d.punches.length;
    if (!ex || (!ex.imported && !ex.web)) stats.newDays++;
    if (ex?.imported) stats.replacedDays++;
    if (ex?.web) stats.mergedDays++;
  }
  return { write, stats };
}
