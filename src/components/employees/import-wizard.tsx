"use client";

import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Download,
  FileSpreadsheet,
  Loader2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import {
  autoMap,
  cellToText,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  type ColumnMapping,
  type ImportFieldKey,
  type ImportPayload,
  type ImportPlan,
  type PlannedRow,
} from "@/lib/employees/import";
import { cn } from "@/lib/utils";
import { previewImportAction, runImportAction } from "@/server/actions/employee-import";

type Sheet = {
  fileName: string;
  headers: string[];
  rows: { rowNumber: number; cells: unknown[] }[];
};
type Step = "pick" | "map" | "preview" | "done";

const FIELD_LABEL = Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, f.label])) as Record<
  ImportFieldKey | "row",
  string
>;

/** Reads the first sheet with data (prefers one named "Employees"). SheetJS loads lazily. */
async function readSheet(file: File): Promise<Sheet> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const name = wb.SheetNames.find((n) => n.toLowerCase() === "employees") ?? wb.SheetNames[0];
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

export function ImportWizard({ companySlug }: { companySlug: string }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("pick");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [created, setCreated] = useState(0);
  const [reading, setReading] = useState(false);
  const [pending, start] = useTransition();
  const base = `/${companySlug}/employees`;

  async function pick(file: File) {
    setReading(true);
    try {
      const s = await readSheet(file);
      if (s.rows.length === 0) throw new Error("The sheet has column names but no employees.");
      if (s.rows.length > MAX_IMPORT_ROWS) {
        throw new Error(
          `Up to ${MAX_IMPORT_ROWS} employees per file. Split it into smaller files.`,
        );
      }
      setSheet(s);
      setMapping(autoMap(s.headers));
      setPlan(null);
      setStep("map");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't read this file.");
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const payload = useMemo<ImportPayload | null>(() => {
    if (!sheet) return null;
    return {
      fileName: sheet.fileName,
      rows: sheet.rows.map((r) => {
        const values: Partial<Record<ImportFieldKey, string>> = {};
        for (const [field, col] of Object.entries(mapping) as [ImportFieldKey, number][]) {
          const text = cellToText(field, r.cells[col]);
          if (text) values[field] = text.slice(0, 300);
        }
        return { rowNumber: r.rowNumber, values };
      }),
    };
  }, [sheet, mapping]);

  const missing = [
    mapping.dateOfJoining === undefined ? "Date of joining" : null,
    mapping.firstName === undefined && mapping.fullName === undefined ? "a name column" : null,
  ].filter(Boolean);

  function check() {
    if (!payload) return;
    start(async () => {
      const res = await previewImportAction({ companySlug, payload });
      if (!res.ok) return void toast.error(res.message);
      setPlan(res.plan);
      setStep("preview");
      window.scrollTo({ top: 0 });
    });
  }

  function runImport() {
    if (!payload) return;
    start(async () => {
      const res = await runImportAction({ companySlug, payload });
      if (!res.ok) {
        toast.error(res.message);
        return check(); // show what changed (e.g. someone added the same code meanwhile)
      }
      setCreated(res.created);
      setStep("done");
      window.scrollTo({ top: 0 });
    });
  }

  const fileInput = (
    <input
      ref={inputRef}
      id={`${id}-file`}
      type="file"
      accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
      className="sr-only"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) void pick(f);
      }}
    />
  );

  if (step === "done") {
    return (
      <div className="ahr-fade-up grid place-items-center gap-3 rounded-2xl border bg-card p-8 text-center">
        <CircleCheck className="size-12 text-positive" />
        <h2 className="text-xl font-semibold">
          {created} {created === 1 ? "employee" : "employees"} added
        </h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Next, invite them to log in so they can see their payslips and attendance. For details
          that are still missing, send an onboarding link from their profile (Documents tab).
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href={`${base}/logins`}>Invite them to log in</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href={base}>Go to employees</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      <ol className="flex gap-2 text-xs text-muted-foreground" aria-label="Steps">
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
        <div className="ahr-fade-up grid gap-4 md:grid-cols-2">
          <section className="grid content-start gap-3 rounded-2xl border bg-card p-4 sm:p-5">
            <h2 className="font-medium">1. Get the template (optional)</h2>
            <p className="text-sm text-muted-foreground">
              It has the right columns, text-formatted cells for numbers like bank accounts, and
              your branches and designations on the Help sheet. Already have your own Excel? Use it
              as it is; you&apos;ll match the columns next.
            </p>
            <Button variant="outline" asChild className="w-fit">
              <a href={`${base}/import/template`} download>
                <Download /> Download template
              </a>
            </Button>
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
              {reading ? "Reading the file…" : "2. Choose your Excel or CSV file"}
            </span>
            <span className="text-xs text-muted-foreground">
              .xlsx, .xls or .csv · up to {MAX_IMPORT_ROWS.toLocaleString("en-IN")} employees · read
              on your device
            </span>
            {fileInput}
          </label>
        </div>
      ) : null}

      {step === "map" && sheet ? (
        <section className="ahr-fade-up grid gap-4 rounded-2xl border bg-card p-4 sm:p-5">
          <div>
            <h2 className="font-medium">Match your columns</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{sheet.fileName}</span> ·{" "}
              {sheet.rows.length} {sheet.rows.length === 1 ? "row" : "rows"}. We guessed from the
              column names; fix anything that&apos;s wrong. Columns set to “Not in file” are left
              blank.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {IMPORT_FIELDS.map((f) => {
              const col = mapping[f.key];
              const sample = col !== undefined ? cellToText(f.key, sheet.rows[0]?.cells[col]) : "";
              return (
                <div key={f.key} className="grid min-w-0 gap-1">
                  <label htmlFor={`${id}-${f.key}`} className="text-sm font-medium">
                    {f.label}
                    {"required" in f && f.required ? (
                      <span className="text-negative"> *</span>
                    ) : null}
                  </label>
                  <NativeSelect
                    id={`${id}-${f.key}`}
                    value={col ?? ""}
                    onChange={(e) =>
                      setMapping((m) => {
                        const next = { ...m };
                        if (e.target.value === "") delete next[f.key];
                        else next[f.key] = Number(e.target.value);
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
                        e.g.{" "}
                        <span className="num">
                          {f.key === "bankAccount" || f.key === "pan"
                            ? `••••${sample.slice(-4)}`
                            : sample}
                        </span>
                      </>
                    ) : "hint" in f ? (
                      f.hint
                    ) : (
                      " "
                    )}
                  </p>
                </div>
              );
            })}
          </div>
          {missing.length > 0 ? (
            <p role="alert" className="text-sm text-negative">
              Pick a column for {missing.join(" and ")}.
            </p>
          ) : null}
          <div className="pb-safe sticky bottom-0 z-20 -mx-4 flex gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
            <Button variant="ghost" onClick={() => setStep("pick")}>
              <ArrowLeft /> Back
            </Button>
            <Button
              className="flex-1 sm:flex-none"
              onClick={check}
              disabled={pending || missing.length > 0}
            >
              {pending ? <Loader2 className="animate-spin" /> : null} Check {sheet.rows.length} rows
            </Button>
          </div>
        </section>
      ) : null}

      {step === "preview" && plan ? (
        <Preview
          plan={plan}
          pending={pending}
          onBack={() => setStep("map")}
          onImport={runImport}
          chooseAnother={
            <Button variant="outline" asChild>
              <label htmlFor={`${id}-file`} className="cursor-pointer">
                <Upload /> Upload the fixed file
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
  plan,
  pending,
  onBack,
  onImport,
  chooseAnother,
}: {
  plan: ImportPlan;
  pending: boolean;
  onBack: () => void;
  onImport: () => void;
  chooseAnother: ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const problems = plan.rows.filter((r) => r.issues.length > 0);
  const good = plan.rows.filter((r) => r.issues.length === 0);
  const shownGood = showAll ? good : good.slice(0, 30);
  const warned = good.filter((r) => r.warnings.length > 0).length;

  return (
    <div className="ahr-fade-up grid grid-cols-1 gap-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Ready to import" value={plan.ready} tone="positive" />
        <Stat
          label="Need fixing"
          value={plan.withIssues}
          tone={plan.withIssues ? "negative" : "muted"}
        />
        <Stat label="With a warning" value={warned} tone={warned ? "review" : "muted"} />
      </div>

      {problems.length > 0 ? (
        <section className="grid grid-cols-1 gap-2">
          <div className="flex items-start gap-2 rounded-2xl border border-negative/30 bg-negative/10 p-3 text-sm">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-negative" />
            <p>
              Nothing has been imported. Fix{" "}
              {problems.length === 1 ? "this row" : `these ${problems.length} rows`} in your file
              and upload it again; we import all employees together, or none.
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-2">
            {problems.map((r) => (
              <RowCard key={r.rowNumber} row={r} />
            ))}
          </ul>
        </section>
      ) : null}

      {good.length > 0 ? (
        <section className="grid grid-cols-1 gap-2">
          <h2 className="font-medium">
            {problems.length > 0 ? "These rows are fine" : `All ${good.length} rows look good`}
          </h2>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {shownGood.map((r) => (
              <RowCard key={r.rowNumber} row={r} />
            ))}
          </ul>
          {good.length > shownGood.length ? (
            <Button variant="ghost" className="w-fit" onClick={() => setShowAll(true)}>
              Show all {good.length}
            </Button>
          ) : null}
        </section>
      ) : null}

      <div className="pb-safe sticky bottom-0 z-20 -mx-4 flex flex-wrap gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <Button variant="ghost" onClick={onBack} disabled={pending}>
          <ArrowLeft /> Columns
        </Button>
        {problems.length > 0 ? (
          chooseAnother
        ) : (
          <Button className="flex-1 sm:flex-none" onClick={onImport} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Import {plan.ready} {plan.ready === 1 ? "employee" : "employees"}
          </Button>
        )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  className,
}: {
  label: string;
  value: number;
  tone: "positive" | "negative" | "review" | "muted";
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 rounded-2xl border bg-card p-3", className)}>
      <p
        className={cn(
          "num text-2xl font-semibold",
          tone === "positive" && "text-positive",
          tone === "negative" && "text-negative",
          tone === "review" && "text-review",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {value}
      </p>
      <p className="text-xs leading-tight text-muted-foreground">{label}</p>
    </div>
  );
}

function RowCard({ row }: { row: PlannedRow }) {
  const bad = row.issues.length > 0;
  return (
    <li
      className={cn(
        "grid min-w-0 gap-1 rounded-2xl border bg-card p-3 text-sm",
        bad && "border-negative/40",
      )}
    >
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <span className="truncate font-medium">{row.name}</span>
        <span className="num shrink-0 text-xs text-muted-foreground">Row {row.rowNumber}</span>
      </div>
      {!bad ? (
        <p className="truncate text-xs text-muted-foreground">
          {[
            row.employeeCode ?? "Code: auto",
            row.designation,
            row.branch,
            row.manager ? `reports to ${row.manager}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {row.issues.map((i, n) => (
        <p key={n} className="flex gap-1.5 text-negative">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>
            <span className="font-medium">{FIELD_LABEL[i.field] ?? "Row"}:</span> {i.message}
          </span>
        </p>
      ))}
      {row.warnings.map((w, n) => (
        <p key={n} className="flex gap-1.5 text-review">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>{w}</span>
        </p>
      ))}
    </li>
  );
}
