import type { ReactNode } from "react";
import { DAY_MODE_LABELS } from "@/lib/attendance/day-status";
import { formatIsoDate, formatMinutes, formatTime } from "@/lib/format";
import type { ResolvedDay } from "@/server/services/attendance";
import { StatusChip } from "./status";

/** One day's facts: status, in / out, hours, late, LOP, and any note. */
export function DayDetail({ day, action }: { day: ResolvedDay; action?: ReactNode }) {
  const rows: [string, string][] = [];
  if (day.firstIn) rows.push(["Checked in", formatTime(day.firstIn)]);
  if (day.lastOut) rows.push(["Checked out", formatTime(day.lastOut)]);
  if (day.workedMinutes > 0) rows.push(["Worked", formatMinutes(day.workedMinutes)]);
  if (day.lateMinutes > 0) rows.push(["Late by", formatMinutes(day.lateMinutes)]);
  if (day.status !== "weekly_off" && day.status !== "holiday" && day.status !== "upcoming") {
    rows.push(["Worked from", DAY_MODE_LABELS[day.mode]]);
  }
  if (day.lop > 0) rows.push(["Loss of pay", day.lop === 1 ? "1 day" : `${day.lop} day`]);

  return (
    <section
      aria-label={`Details for ${formatIsoDate(day.date)}`}
      className="grid gap-3 rounded-2xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{formatIsoDate(day.date)}</h3>
        <StatusChip status={day.status} />
      </div>
      {rows.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="num font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          {day.status === "upcoming" ? "Nothing yet." : "No check-ins on this day."}
        </p>
      )}
      {day.note ? <p className="text-sm text-muted-foreground">{day.note}</p> : null}
      {day.overridden ? (
        <p className="text-xs text-muted-foreground">Marked by your manager or HR.</p>
      ) : null}
      {day.review === "pending" ? (
        <p className="text-xs text-review">Check-in from outside the office: waiting for review.</p>
      ) : null}
      {action}
    </section>
  );
}
