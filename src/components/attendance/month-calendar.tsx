import Link from "next/link";
import { DAY_STATUS_CODES, DAY_STATUS_LABELS, type DayStatus } from "@/lib/attendance/day-status";
import { weekdayOf } from "@/lib/attendance/dates";
import { cn } from "@/lib/utils";
import { STATUS_TONE } from "./status";

const HEAD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * A month as a Monday-first calendar. Each day links to its details (`dayHref`), so it
 * works without JavaScript and every cell is a 44px touch target.
 */
export function MonthCalendar({
  days,
  today,
  selected,
  dayHref,
}: {
  days: { date: string; status: DayStatus; late: boolean }[];
  today: string;
  selected: string | null;
  dayHref: (date: string) => string;
}) {
  const first = days[0];
  if (!first) return null;
  const lead = (weekdayOf(first.date) + 6) % 7; // Monday = 0
  return (
    <div className="grid gap-1.5">
      <div className="grid grid-cols-7 gap-1.5 text-center text-xs text-muted-foreground">
        {HEAD.map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
      <ol className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: lead }, (_, i) => (
          <li key={`lead-${i}`} aria-hidden />
        ))}
        {days.map((d) => {
          const n = Number(d.date.slice(8));
          const isToday = d.date === today;
          return (
            <li key={d.date}>
              <Link
                href={dayHref(d.date)}
                scroll={false}
                aria-label={`${d.date}: ${DAY_STATUS_LABELS[d.status]}${d.late ? ", late" : ""}`}
                aria-current={selected === d.date ? "date" : undefined}
                className={cn(
                  "relative grid aspect-square min-h-11 place-items-center rounded-xl border text-sm transition-transform active:scale-95",
                  STATUS_TONE[d.status],
                  isToday && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                  selected === d.date && "outline-2 outline-foreground",
                )}
              >
                <span className="num font-medium">{n}</span>
                {DAY_STATUS_CODES[d.status] && d.status !== "present" ? (
                  <span className="absolute bottom-0.5 text-[9px] leading-none font-semibold opacity-80">
                    {DAY_STATUS_CODES[d.status]}
                  </span>
                ) : null}
                {d.late ? (
                  <span
                    className="absolute top-1 right-1 size-1.5 rounded-full bg-review"
                    aria-hidden
                  />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
