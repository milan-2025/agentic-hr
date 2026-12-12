"use client";

import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Download,
  FileSpreadsheet,
  Link2,
  Loader2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import {
  ATTENDANCE_IMPORT_FIELDS,
  autoMapAttendance,
  detectFormat,
  fixDateTimeColumn,
  MAX_ATTENDANCE_IMPORT_ROWS,
  missingColumns,
  readRecords,
  type AttendanceImportField,
  type AttendanceImportFormat,
  type AttendanceImportPayload,
  type AttendanceMapping,
  type ImportPlan,
  type RecordIssue,
} from "@/lib/attendance/import";
import { formatIsoDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  linkMachineIdAction,
  previewAttendanceImportAction,
  runAttendanceImportAction,
} from "@/server/actions/attendance-import";
import type { AttendanceImportPreview } from "@/server/services/attendance-import";

type Sheet = {
  fileName: string;
  headers: string[];
  rows: { rowNumber: number; cells: unknown[] }[];
};
type Step = "pick" | "map" | "preview" | "done";
type Person = { id: string; name: string; code: string };

const FIELDS_FOR: Record<AttendanceImportFormat, AttendanceImportField[]> = {
  punches: ["person", "dateTime", "date", "time", "direction"],
  daily: ["person", "date", "inTime", "outTime"],
};
const FIELD = Object.fromEntries(ATTENDANCE_IMPORT_FIELDS.map((f) => [f.key, f])) as Record<
  AttendanceImportField,
  (typeof ATTENDANCE_IMPORT_FIELDS)[number]
>;
const FORMAT_INFO: Record<AttendanceImportFormat, { title: string; body: string }> = {
  punches: {
    title: "Punch log",
    body: "One row per punch, as most biometric machines export it.",
  },
  daily: {
    title: "Daily sheet",
    body: "One row per person per day, with in and out times.",
  },
};

/** Reads the first sheet with data. SheetJS loads lazily; text cells stay as typed. */
async function readSheet(file: File): Promise<Sheet> {
  const XLSX = await import("xlsx");
  // raw: CSV / text exports keep "09/12/2026" as text; we read dates day-first ourselves.
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", raw: true });
  const name = wb.SheetNames.find((n) => {
    const ws = wb.Sheets[n];
    return ws && ws["!ref"];
  });
  const ws = name ? wb.Sheets[name] : undefined;
  if (!ws || !ws["!ref"]) throw new Error("This file has no data.");
  const start = XLSX.utils.decode_range(ws["!ref"]).s.r;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    defval: "",
    blankrows: true,
  });
  const filled = (r: unknown[] | undefined) =>
    (r ?? []).filter((c) => String(c ?? "").trim() !== "").length;
  const headerAt = grid.findIndex((r) => filled(r) >= 2);
  if (headerAt < 0) throw new Error("Couldn't find a header row (column names).");
  const headers = (grid[headerAt] ?? []).map((h) => String(h ?? "").trim());
  const rows = grid
    .map((cells, i) => ({ rowNumber: start + i + 1, cells }))
    .slice(headerAt + 1)
    .filter((r) => filled(r.cells) > 0);
  return { fileName: file.name, headers, rows };
}

/** A blank file with the right columns, made in the browser. */
async function downloadSample(format: AttendanceImportFormat) {
  const XLSX = await import("xlsx");
  const header =
    format === "punches"
      ? ["Employee code", "Date & time", "In / Out"]
      : ["Employee code", "Date", "In time", "Out time"];
  const ws = XLSX.utils.aoa_to_sheet([header]);
  // Text cells, so Excel keeps "007" and "09/12/2026 09:30" as typed.
  for (let r = 1; r <= 500; r++) {
    header.forEach((_, c) => {
      ws[XLSX.utils.encode_cell({ r, c })] = { t: "s", v: "", z: "@" };
    });
  }
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 500, c: header.length - 1 } });
  ws["!cols"] = header.map((h) => ({ wch: Math.max(16, h.length + 4) }));
  const help = XLSX.utils.aoa_to_sheet([
    ["How to fill it in"],
    [],
    ["Employee code", "Their employee code, or the ID they use on the biometric machine."],
    format === "punches"
      ? ["Date & time", "Like 09/12/2026 09:32 (day first). One row per punch."]
      : ["Date", "Like 09/12/2026 (day first). One row per person per day."],
    format === "punches"
      ? [
          "In / Out",
          "Optional. Leave empty: the first punch is the check-in, the last the check-out.",
        ]
      : ["In time / Out time", "Like 09:30 or 6:15 PM. Leave both empty for an absent day."],
  ]);
  help["!cols"] = [{ wch: 20 }, { wch: 80 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Attendance");
  XLSX.utils.book_append_sheet(wb, help, "Help");
  XLSX.writeFile(wb, `attendance-${format === "punches" ? "punch-log" : "daily-sheet"}.xlsx`);
}

export function AttendanceImportWizard({
  companySlug,
  savedColumns,
  unlinkedPeople,
}: {
  companySlug: string;
  savedColumns: Partial<Record<AttendanceImportField, string>>;
  unlinkedPeople: Person[];
}) {
  const id = useId();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("pick");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [format, setFormat] = useState<AttendanceImportFormat>("punches");
  const [mapping, setMapping] = useState<AttendanceMapping>({});
  const [payload, setPayload] = useState<AttendanceImportPayload | null>(null);
  const [localIssues, setLocalIssues] = useState<RecordIssue[]>([]);
  const [preview, setPreview] = useState<AttendanceImportPreview | null>(null);
  const [done, setDone] = useState<{ stats: ImportPlan["stats"]; from: string | null } | null>(
    null,
  );
  const [people, setPeople] = useState(unlinkedPeople);
  const [reading, setReading] = useState(false);
  const [pending, start] = useTransition();
  const base = `/${companySlug}/attendance`;

  async function pick(file: File) {
    setReading(true);
    try {
      const s = await readSheet(file);
      if (s.rows.length === 0) throw new Error("The sheet has column names but no rows.");
      if (s.rows.length > MAX_ATTENDANCE_IMPORT_ROWS) {
        throw new Error(
          `Up to ${MAX_ATTENDANCE_IMPORT_ROWS.toLocaleString("en-IN")} rows per file. Split it by month or by branch.`,
        );
      }
      const m = fixDateTimeColumn(
        autoMapAttendance(s.headers, savedColumns),
        s.rows.slice(0, 5).map((r) => r.cells),
      );
      setSheet(s);
      setMapping(m);
      setFormat(detectFormat(m));
      setPreview(null);
      setStep("map");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't read this file.");
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const fields = FIELDS_FOR[format];
  const missing = missingColumns(format, mapping);

  function buildPayload(): AttendanceImportPayload | null {
    if (!sheet) return null;
    const used: AttendanceMapping = {};
    const columns: Record<string, string> = {};
    for (const f of fields) {
      const col = mapping[f];
      if (col === undefined) continue;
      used[f] = col;
      if (sheet.headers[col]) columns[f] = sheet.headers[col]!.slice(0, 100);
    }
    const { records, issues } = readRecords(format, used, sheet.rows);
    setLocalIssues(issues);
    if (records.length === 0) {
      toast.error(
        issues.length
          ? `None of the rows could be read (for example row ${issues[0]!.row}: ${issues[0]!.message}). Check the columns.`
          : "There are no check-ins in this file.",
      );
      return null;
    }
    return { fileName: sheet.fileName.slice(0, 200), format, columns, records };
  }

  function check(p: AttendanceImportPayload | null = payload) {
    if (!p) return;
    start(async () => {
      const res = await previewAttendanceImportAction({ companySlug, payload: p });
      if (!res.ok) return void toast.error(res.message);
      setPayload(p);
      setPreview(res.preview);
      setStep("preview");
    });
  }

  function runImport() {
    if (!payload) return;
    start(async () => {
      const res = await runAttendanceImportAction({ companySlug, payload });
      if (!res.ok) {
        toast.error(res.message);
        return check(payload);
      }
      setDone({ stats: res.stats, from: preview?.from ?? null });
      setStep("done");
      window.scrollTo({ top: 0 });
      router.refresh(); // the import history below
    });
  }

  function link(machineId: string, employeeId: string) {
    start(async () => {
      const res = await linkMachineIdAction({ companySlug, employeeId, machineId });
      if (!res.ok) return void toast.error(res.message);
      const who = people.find((p) => p.id === employeeId);
      toast.success(`Machine ID ${machineId} linked to ${who?.name ?? "the employee"}.`);
      setPeople((ps) => ps.filter((p) => p.id !== employeeId));
      const again = await previewAttendanceImportAction({ companySlug, payload });
      if (again.ok) setPreview(again.preview);
    });
  }

  function reset() {
    setStep("pick");
    setSheet(null);
    setPayload(null);
    setPreview(null);
    setDone(null);
  }

  const fileInput = (
    <input
      ref={inputRef}
      id={`${id}-file`}
      type="file"
      accept=".xlsx,.xls,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/plain"
      className="sr-only"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) void pick(f);
      }}
    />
  );

  if (step === "done" && done) {
    const s = done.stats;
    return (
      <div className="ahr-fade-up grid place-items-center gap-3 rounded-2xl border bg-card p-8 text-center">
        <CircleCheck className="size-12 text-positive" />
        <h2 className="text-xl font-semibold">
          {s.days} {s.days === 1 ? "day" : "days"} imported
        </h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          {s.punches} punches saved.
          {s.skippedMarked + s.skippedCorrected > 0
            ? ` ${s.skippedMarked + s.skippedCorrected} days were left as they were, because a manager marked or corrected them.`
            : ""}{" "}
          Changed your mind? Undo it from the list below.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href={`${base}?view=month${done.from ? `&month=${done.from.slice(0, 7)}` : ""}`}>
              See the month
            </Link>
          </Button>
          <Button variant="outline" onClick={reset}>
            Import another file
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      <ol className="flex flex-wrap gap-2 text-xs text-muted-foreground" aria-label="Steps">
        {(["pick", "map", "preview"] as const).map((s, i) => (
          <li
            key={s}
            aria-current={step === s ? "step" : undefined}
            className={cn(
              "rounded-full border px-3 py-1",
              step === s && "border-primary bg-primary/10 font-medium text-foreground",
            )}
          >
            {i + 1}. {s === "pick" ? "File" : s === "map" ? "Columns" : "Check & import"}
          </li>
        ))}
      </ol>

      {step === "pick" ? (
        <div className="ahr-fade-up grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="grid content-start gap-3 rounded-2xl border bg-card p-4 sm:p-5">
            <h2 className="font-medium">Which file works?</h2>
            <p className="text-sm text-muted-foreground">
              The export from your biometric machine, or your own Excel. We match people by the
              machine ID on their profile, or by employee code. Not sure of the columns? Start from
              a blank file:
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void downloadSample("punches")}>
                <Download /> Punch log
              </Button>
              <Button variant="outline" size="sm" onClick={() => void downloadSample("daily")}>
                <Download /> Daily sheet
              </Button>
            </div>
          </section>
          <label
            htmlFor={`${id}-file`}
            className="grid min-h-44 cursor-pointer place-items-center gap-2 rounded-2xl border border-dashed bg-card p-6 text-center transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:bg-accent/50"
          >
            {reading ? (
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            ) : (
              <FileSpreadsheet className="size-8 text-muted-foreground" />
            )}
            <span className="font-medium">
              {reading ? "Reading the file…" : "Choose the Excel, CSV or machine export"}
            </span>
            <span className="text-xs text-muted-foreground">
              .xlsx, .xls, .csv or .txt · up to {MAX_ATTENDANCE_IMPORT_ROWS.toLocaleString("en-IN")}{" "}
              rows · read on your device
            </span>
            {fileInput}
          </label>
        </div>
      ) : null}

      {step === "map" && sheet ? (
        <section className="ahr-fade-up grid grid-cols-1 gap-4 rounded-2xl border bg-card p-4 sm:p-5">
          <div className="min-w-0">
            <h2 className="font-medium">Match your columns</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              <span className="font-medium break-all text-foreground">{sheet.fileName}</span> ·{" "}
              {sheet.rows.length.toLocaleString("en-IN")} rows. We guessed from the column names;
              fix anything that&apos;s wrong.
            </p>
          </div>
          <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">What does one row hold?</legend>
            {(["punches", "daily"] as const).map((f) => (
              <label
                key={f}
                className={cn(
                  "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm",
                  format === f && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name={`${id}-format`}
                  value={f}
                  checked={format === f}
                  onChange={() => setFormat(f)}
                  className="mt-0.5 accent-primary"
                />
                <span>
                  <span className="font-medium">{FORMAT_INFO[f].title}</span>
                  <span className="block text-muted-foreground">{FORMAT_INFO[f].body}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {fields.map((key) => {
              const col = mapping[key];
              const raw = col !== undefined ? sheet.rows[0]?.cells[col] : undefined;
              const sample = raw === undefined || raw === "" ? "" : String(raw);
              return (
                <div key={key} className="grid min-w-0 gap-1">
                  <label htmlFor={`${id}-${key}`} className="text-sm font-medium">
                    {FIELD[key].label}
                  </label>
                  <NativeSelect
                    id={`${id}-${key}`}
                    value={col ?? ""}
                    onChange={(e) =>
                      setMapping((m) => {
                        const next = { ...m };
                        if (e.target.value === "") delete next[key];
                        else next[key] = Number(e.target.value);
                        return next;
                      })
                    }
                  >
                    <option value="">Not in file</option>
                    {sheet.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </NativeSelect>
                  <p className="truncate text-xs text-muted-foreground">
                    {sample ? (
                      <>
                        e.g. <span className="num">{sample.slice(0, 40)}</span>
                      </>
                    ) : (
                      " "
                    )}
                  </p>
                </div>
              );
            })}
          </div>
          {format === "punches" ? (
            <p className="text-xs text-muted-foreground">
              Without an In / Out column, a person&apos;s first punch of the day is the check-in and
              the last is the check-out. Night shifts count for the day they started.
            </p>
          ) : null}
          {missing.length > 0 ? (
            <p role="alert" className="text-sm text-negative">
              Pick a column for: {missing.join("; ")}.
            </p>
          ) : null}
          <div className="pb-safe sticky bottom-0 z-20 -mx-4 flex gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
            <Button variant="ghost" onClick={() => setStep("pick")}>
              <ArrowLeft /> Back
            </Button>
            <Button
              className="flex-1 sm:flex-none"
              onClick={() => check(buildPayload())}
              disabled={pending || missing.length > 0}
            >
              {pending ? <Loader2 className="animate-spin" /> : null} Check{" "}
              {sheet.rows.length.toLocaleString("en-IN")} rows
            </Button>
          </div>
        </section>
      ) : null}

      {step === "preview" && preview ? (
        <Preview
          preview={preview}
          localIssues={localIssues}
          people={people}
          pending={pending}
          onLink={link}
          onBack={() => setStep("map")}
          onImport={runImport}
          chooseAnother={
            <Button variant="outline" asChild>
              <label htmlFor={`${id}-file`} className="cursor-pointer">
                <Upload /> Another file
                {fileInput}
              </label>
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

function Preview({
  preview,
  localIssues,
  people,
  pending,
  onLink,
  onBack,
  onImport,
  chooseAnother,
}: {
  preview: AttendanceImportPreview;
  localIssues: RecordIssue[];
  people: Person[];
  pending: boolean;
  onLink: (machineId: string, employeeId: string) => void;
  onBack: () => void;
  onImport: () => void;
  chooseAnother: ReactNode;
}) {
  const s = preview.stats;
  const issues = [...localIssues, ...preview.issues].sort((a, b) => a.row - b.row);
  const issueCount = localIssues.length + preview.issueCount;
  const unknownRows = preview.unknown.reduce((n, u) => n + u.rows, 0);
  const kept = s.skippedMarked + s.skippedCorrected;

  return (
    <div className="ahr-fade-up grid grid-cols-1 gap-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Days to save" value={s.days} tone={s.days ? "positive" : "muted"} />
        <Stat label="People" value={preview.people} tone="muted" />
        <Stat
          label="Rows skipped"
          value={issueCount + unknownRows}
          tone={issueCount + unknownRows ? "review" : "muted"}
        />
      </div>

      <section className="grid gap-1.5 rounded-2xl border bg-card p-4 text-sm">
        <p className="font-medium">
          {preview.from && preview.to
            ? `${formatIsoDate(preview.from)} – ${formatIsoDate(preview.to)}`
            : "No days found"}
          <span className="font-normal text-muted-foreground"> · {s.punches} punches</span>
        </p>
        <ul className="grid gap-1 text-muted-foreground">
          {s.newDays ? <li>{s.newDays} new days</li> : null}
          {s.replacedDays ? (
            <li>{s.replacedDays} days replace what an earlier import saved</li>
          ) : null}
          {s.mergedDays ? <li>{s.mergedDays} days join phone check-ins already there</li> : null}
          {kept ? (
            <li className="text-foreground">
              {kept} {kept === 1 ? "day stays" : "days stay"} as they are: a manager marked or
              corrected {kept === 1 ? "it" : "them"}
            </li>
          ) : null}
        </ul>
      </section>

      {preview.unknown.length > 0 ? (
        <section className="grid grid-cols-1 gap-2">
          <h2 className="font-medium">Who are these IDs?</h2>
          <p className="text-sm text-muted-foreground">
            No employee has these codes or machine IDs, so their rows are skipped. Link an ID to
            someone and we&apos;ll remember it for every future file.
          </p>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {preview.unknown.map((u) => (
              <UnknownId
                key={u.person}
                machineId={u.person}
                rows={u.rows}
                people={people}
                pending={pending}
                onLink={onLink}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {issueCount > 0 ? (
        <section className="grid grid-cols-1 gap-2">
          <h2 className="font-medium">
            {issueCount} {issueCount === 1 ? "row needs" : "rows need"} a look
          </h2>
          <p className="text-sm text-muted-foreground">
            These rows are skipped; everything else can still be imported.
          </p>
          <ul className="grid grid-cols-1 gap-1 rounded-2xl border bg-card p-3 text-sm">
            {issues.slice(0, 100).map((i, n) => (
              <li key={n} className="flex min-w-0 gap-2">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-review" />
                <span className="num shrink-0 text-muted-foreground">Row {i.row}</span>
                <span className="min-w-0">{i.message}</span>
              </li>
            ))}
            {issueCount > 100 ? (
              <li className="text-muted-foreground">…and {issueCount - 100} more</li>
            ) : null}
          </ul>
        </section>
      ) : null}

      <div className="pb-safe sticky bottom-0 z-20 -mx-4 flex flex-wrap gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <Button variant="ghost" onClick={onBack} disabled={pending}>
          <ArrowLeft /> Columns
        </Button>
        {s.days === 0 ? (
          chooseAnother
        ) : (
          <Button className="flex-1 sm:flex-none" onClick={onImport} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Import {s.days} {s.days === 1 ? "day" : "days"}
          </Button>
        )}
      </div>
    </div>
  );
}

function UnknownId({
  machineId,
  rows,
  people,
  pending,
  onLink,
}: {
  machineId: string;
  rows: number;
  people: Person[];
  pending: boolean;
  onLink: (machineId: string, employeeId: string) => void;
}) {
  const id = useId();
  const [employeeId, setEmployeeId] = useState("");
  return (
    <li className="grid min-w-0 gap-2 rounded-2xl border bg-card p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="num min-w-0 truncate font-medium">ID {machineId}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {rows} {rows === 1 ? "row" : "rows"}
        </span>
      </div>
      {people.length > 0 ? (
        <div className="flex min-w-0 gap-2">
          <label htmlFor={id} className="sr-only">
            Employee for ID {machineId}
          </label>
          <NativeSelect
            id={id}
            className="min-w-0 flex-1"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
          >
            <option value="">Who is this?</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code})
              </option>
            ))}
          </NativeSelect>
          <Button
            variant="outline"
            disabled={!employeeId || pending}
            onClick={() => onLink(machineId, employeeId)}
          >
            <Link2 /> Link
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Everyone already has a machine ID. Check this one on the machine.
        </p>
      )}
    </li>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "positive" | "review" | "muted";
}) {
  return (
    <div className="min-w-0 rounded-2xl border bg-card p-3">
      <p
        className={cn(
          "num text-2xl font-semibold",
          tone === "positive" && "text-positive",
          tone === "review" && "text-review",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {value.toLocaleString("en-IN")}
      </p>
      <p className="text-xs leading-tight text-muted-foreground">{label}</p>
    </div>
  );
}
