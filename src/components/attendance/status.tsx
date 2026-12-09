import { DAY_STATUS_CODES, DAY_STATUS_LABELS, type DayStatus } from "@/lib/attendance/day-status";
import { cn } from "@/lib/utils";

/** Colour per status: lime = paid/worked, amber = needs attention, coral = loss of pay. */
export const STATUS_TONE: Record<DayStatus, string> = {
  present: "bg-positive/15 text-positive border-positive/30",
  in_progress: "bg-positive/10 text-positive border-positive/40 border-dashed",
  half_day: "bg-review/15 text-review border-review/30",
  missing_punch: "bg-review/15 text-review border-review/40",
  absent: "bg-negative/15 text-negative border-negative/30",
  leave: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30",
  weekly_off: "bg-muted text-muted-foreground border-transparent",
  holiday: "bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30",
  upcoming: "border-transparent text-muted-foreground",
  not_employed: "border-transparent text-muted-foreground/50",
};

export function StatusChip({ status, className }: { status: DayStatus; className?: string }) {
  if (status === "upcoming" || status === "not_employed") return null;
  return (
    <span
      className={cn(
        "inline-flex min-h-6 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap",
        STATUS_TONE[status],
        className,
      )}
    >
      {DAY_STATUS_LABELS[status]}
    </span>
  );
}

export function StatusCode({ status }: { status: DayStatus }) {
  return (
    <span
      title={DAY_STATUS_LABELS[status]}
      className={cn(
        "grid size-8 place-items-center rounded-lg border text-[11px] font-semibold",
        STATUS_TONE[status],
      )}
    >
      {DAY_STATUS_CODES[status]}
    </span>
  );
}

export function StatusLegend() {
  const shown: DayStatus[] = [
    "present",
    "half_day",
    "absent",
    "missing_punch",
    "leave",
    "weekly_off",
    "holiday",
  ];
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
      {shown.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <span className={cn("size-3 rounded-sm border", STATUS_TONE[s])} />
          {DAY_STATUS_LABELS[s]}
        </li>
      ))}
    </ul>
  );
}
