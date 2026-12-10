import { ArrowLeft, ChevronLeft, ChevronRight, Send, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { StatusChip } from "@/components/attendance/status";
import { NotLinked } from "@/components/me/not-linked";
import { AccessDenied } from "@/components/shared/access-denied";
import { ActionButton } from "@/components/shared/action-button";
import { TimesheetEntryForm } from "@/components/timesheet/entry-form";
import { LeftAtForm } from "@/components/timesheet/left-at-form";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import {
  addDays,
  fromMinutes,
  istDateOf,
  istMinutesOf,
  parseIsoDate,
  WEEKDAY_SHORT,
  weekdayOf,
} from "@/lib/attendance/dates";
import { DAY_MODE_LABELS, DAY_STATUS_LABELS } from "@/lib/attendance/day-status";
import { weekStartOf } from "@/lib/attendance/timesheet";
import { formatIsoDate, formatMinutes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { removeTimesheetEntryAction, submitTimesheetAction } from "@/server/actions/timesheets";
import { myTimesheetWeek, type TimesheetDay } from "@/server/services/timesheets";

export const metadata: Metadata = { title: "My timesheet" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const dayLabel = (date: string) => `${WEEKDAY_SHORT[weekdayOf(date)]}, ${formatIsoDate(date)}`;

/** Why a day has no timesheet, in a few words. */
function notNeeded(d: TimesheetDay, today: string): string {
  if (d.date > today) return "Not yet";
  if (["present", "half_day", "in_progress"].includes(d.day.status)) {
    return `${DAY_MODE_LABELS[d.day.mode]} day: no timesheet needed`;
  }
  return DAY_STATUS_LABELS[d.day.status];
}

/** Rest of the day's attendance not yet logged, rounded to 15 minutes, for the duration picker. */
function suggested(d: TimesheetDay): number {
  const rest = Math.round((d.day.workedMinutes - d.loggedMinutes) / 15) * 15;
  return rest >= 15 ? Math.min(rest, 720) : 60;
}

const STATUS_NOTE = {
  draft: null,
  submitted: { tone: "border-review/40 bg-review/10", text: "Sent. Waiting for your manager." },
  approved: { tone: "border-positive/40 bg-positive/10", text: "Approved by your manager." },
  returned: { tone: "border-negative/40 bg-negative/10", text: "Sent back by your manager." },
} as const;

export default async function MyTimesheetPage({
  params,
  searchParams,
}: PageProps<"/[companySlug]/me/timesheet">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "self:read")) return <AccessDenied what="your timesheet" />;

  const now = new Date();
  const today = istDateOf(now);
  const sp = await searchParams;
  const asked = parseIsoDate(one(sp.week), today);
  const week = await myTimesheetWeek(ctx, asked > today ? today : asked, now);
  if (!week) return <NotLinked companyName={ctx.companyName} />;

  const base = `/${ctx.companySlug}/me/timesheet`;
  const thisWeek = weekStartOf(today);
  const header = (
    <header className="ahr-fade-up grid gap-1">
      <Link
        href={`/${ctx.companySlug}/me/attendance`}
        className="inline-flex min-h-11 w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Attendance
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Timesheet</h1>
      <p className="text-sm text-muted-foreground">
        What you worked on, day by day. Send the week to your manager from Saturday.
      </p>
    </header>
  );

  if (week.mode === "off") {
    return (
      <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5">
        {header}
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {ctx.companyName} doesn&apos;t use timesheets. Your check-ins are enough.
        </p>
      </div>
    );
  }

  const note = STATUS_NOTE[week.status];
  const problemsBy = new Map<string, string[]>();
  for (const p of week.problems) {
    problemsBy.set(p.date, [...(problemsBy.get(p.date) ?? []), p.message]);
  }
  const anyRequired = week.days.some((d) => d.required);

  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5 pb-28 lg:pb-0">
      {header}

      <div className="flex items-center justify-between gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Previous week">
          <Link href={`${base}?week=${addDays(week.weekStart, -7)}`} scroll={false}>
            <ChevronLeft />
          </Link>
        </Button>
        <div className="text-center">
          <h2 className="font-semibold">
            {formatIsoDate(week.weekStart)} – {formatIsoDate(addDays(week.weekStart, 6))}
          </h2>
          <p className="num text-sm text-muted-foreground">
            {formatMinutes(week.totalMinutes)} logged
          </p>
        </div>
        {week.weekStart < thisWeek ? (
          <Button asChild variant="ghost" size="icon" aria-label="Next week">
            <Link href={`${base}?week=${addDays(week.weekStart, 7)}`} scroll={false}>
              <ChevronRight />
            </Link>
          </Button>
        ) : (
          <span className="size-9" />
        )}
      </div>

      {note ? (
        <div role="status" className={cn("rounded-xl border p-3 text-sm", note.tone)}>
          <p className="font-medium">{note.text}</p>
          {week.comment ? <p className="mt-1">&ldquo;{week.comment}&rdquo;</p> : null}
        </div>
      ) : null}

      <ol className="grid grid-cols-1 gap-3">
        {week.days.map((d, i) =>
          d.required ? (
            <li
              key={d.date}
              className="ahr-fade-up ahr-stagger-item grid gap-3 rounded-2xl border bg-card p-4"
              style={{ "--ahr-i": i } as CSSProperties}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">{dayLabel(d.date)}</h3>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    {DAY_MODE_LABELS[d.day.mode]}
                    {d.day.workedMinutes > 0
                      ? ` · ${formatMinutes(d.day.workedMinutes)} checked in`
                      : ""}
                  </span>
                  <StatusChip status={d.day.status} />
                </div>
              </div>

              {d.missingCheckOut ? (
                <LeftAtForm
                  companySlug={ctx.companySlug}
                  date={d.date}
                  checkedInAt={d.day.firstIn ? fromMinutes(istMinutesOf(d.day.firstIn)) : null}
                  value={d.leftAt}
                  disabled={!week.editable}
                />
              ) : null}

              {d.entries.length > 0 ? (
                <ul className="grid gap-1">
                  {d.entries.map((e) => (
                    <li
                      key={e.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{e.category}</p>
                        {e.note ? (
                          <p className="truncate text-xs text-muted-foreground">{e.note}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="num text-sm">{formatMinutes(e.minutes)}</span>
                        {week.editable ? (
                          <ActionButton
                            action={removeTimesheetEntryAction}
                            fields={{ companySlug: ctx.companySlug, date: d.date, id: e.id }}
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove ${e.category}`}
                          >
                            <Trash2 />
                          </ActionButton>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {week.editable ? (
                <TimesheetEntryForm
                  companySlug={ctx.companySlug}
                  date={d.date}
                  categories={week.categories}
                  suggestedMinutes={suggested(d)}
                />
              ) : null}

              {problemsBy.get(d.date)?.map((m) => (
                <p key={m} className="text-sm text-negative">
                  {m}
                </p>
              ))}
            </li>
          ) : (
            <li
              key={d.date}
              className="flex items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-2.5 text-sm text-muted-foreground"
            >
              <span>{dayLabel(d.date)}</span>
              <span className="text-right text-xs">{notNeeded(d, today)}</span>
            </li>
          ),
        )}
      </ol>

      {week.editable && anyRequired ? (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0">
          <div className="mx-auto grid max-w-3xl gap-1">
            <ActionButton
              action={submitTimesheetAction}
              fields={{ companySlug: ctx.companySlug, weekStart: week.weekStart }}
              disabled={!week.submittable}
              className="h-12 w-full lg:w-auto lg:justify-self-end"
            >
              <Send /> {week.status === "returned" ? "Send again" : "Send to manager"}
            </ActionButton>
            {!week.submittable ? (
              <p className="text-center text-xs text-muted-foreground lg:text-right">
                {week.tooEarly
                  ? "You can send the week from Saturday."
                  : "Fill in the days marked in red first."}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
