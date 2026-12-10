import { ChevronLeft, ChevronRight, ClipboardList, Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CheckInCard, type CheckInCardData } from "@/components/attendance/check-in-card";
import { DayDetail } from "@/components/attendance/day-detail";
import { MonthCalendar } from "@/components/attendance/month-calendar";
import { MyRequestList } from "@/components/attendance/request-list";
import { RequestDialog } from "@/components/attendance/request-dialog";
import { StatusLegend } from "@/components/attendance/status";
import { NotLinked } from "@/components/me/not-linked";
import { AccessDenied } from "@/components/shared/access-denied";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import {
  addDays,
  addMonths,
  fromMinutes,
  istDateOf,
  istMinutesOf,
  monthLabel,
  parseIsoDate,
  parseMonth,
} from "@/lib/attendance/dates";
import { REGULARIZE_MAX_DAYS_BACK } from "@/lib/attendance/requests";
import { formatIsoDate } from "@/lib/format";
import { myMonth, myToday, type ResolvedDay } from "@/server/services/attendance";
import { listMyRequests } from "@/server/services/attendance-requests";

export const metadata: Metadata = { title: "My attendance" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** An instant as "HH:MM" India time, for a time input. */
const hhmm = (d: Date | null) => (d ? fromMinutes(istMinutesOf(d)) : undefined);

/** Days an employee can ask to fix: they've passed, aren't paid days off, and aren't too old. */
function fixable(day: ResolvedDay, today: string): boolean {
  return (
    ["absent", "missing_punch", "half_day"].includes(day.status) &&
    day.date < today &&
    day.date >= addDays(today, -REGULARIZE_MAX_DAYS_BACK)
  );
}

export default async function MyAttendancePage({
  params,
  searchParams,
}: PageProps<"/[companySlug]/me/attendance">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "self:read")) return <AccessDenied what="your attendance" />;

  const now = new Date();
  const todayView = await myToday(ctx, now);
  if (!todayView) return <NotLinked companyName={ctx.companyName} />;

  const sp = await searchParams;
  const today = istDateOf(now);
  const thisMonth = today.slice(0, 7);
  const month = parseMonth(one(sp.month), thisMonth);
  const selectedRaw = parseIsoDate(one(sp.day), "");
  const selected = selectedRaw.startsWith(month) ? selectedRaw : month === thisMonth ? today : null;

  const [view, requests] = [await myMonth(ctx, month, now), await listMyRequests(ctx)];
  const days = view?.days ?? [];
  const selectedDay = days.find((d) => d.date === selected) ?? null;
  const base = `/${ctx.companySlug}/me/attendance`;
  const href = (q: { month?: string; day?: string }) => {
    const p = new URLSearchParams();
    if (q.month && q.month !== thisMonth) p.set("month", q.month);
    if (q.day) p.set("day", q.day);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };

  const card: CheckInCardData = {
    renderedAt: now.toISOString(),
    dateLabel:
      todayView.date === today ? `Today, ${formatIsoDate(today)}` : formatIsoDate(todayView.date),
    shift: todayView.shift,
    mode: todayView.mode,
    kindLabel:
      todayView.kind === "weekly_off"
        ? "Weekly off"
        : todayView.kind === "holiday"
          ? "Holiday"
          : null,
    status: todayView.day.status,
    lateMinutes: todayView.day.lateMinutes,
    checkedIn: todayView.checkedIn,
    wantsLocation: todayView.wantsLocation,
    geofenced: todayView.geofenced,
    review: todayView.day.review,
    punches: todayView.punches.map((p) => ({ at: p.at.toISOString(), kind: p.kind, note: p.note })),
  };
  const t = view?.totals;
  const tiles = t
    ? [
        { label: "Present", value: t.present, tone: "text-positive" },
        { label: "Half days", value: t.halfDay, tone: "text-review" },
        { label: "Absent", value: t.absent, tone: "text-negative" },
        { label: "Late marks", value: t.late, tone: "text-review" },
      ]
    : [];

  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <header className="ahr-fade-up flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Attendance</h1>
          <p className="text-sm text-muted-foreground">Check in, see your month, ask for fixes.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={`/${ctx.companySlug}/me/timesheet`}>
              <ClipboardList /> Timesheet
            </Link>
          </Button>
          <RequestDialog
            companySlug={ctx.companySlug}
            defaultKind="wfh"
            defaultDate={addDays(today, 1)}
            trigger={
              <Button variant="outline">
                <Send /> Ask manager
              </Button>
            }
          />
        </div>
      </header>

      <div className="ahr-fade-up ahr-stagger-item" style={{ "--ahr-i": 1 } as CSSProperties}>
        <CheckInCard companySlug={ctx.companySlug} data={card} />
      </div>

      <section
        aria-labelledby="month-heading"
        className="ahr-fade-up ahr-stagger-item grid gap-4 rounded-2xl border bg-card p-4 sm:p-5"
        style={{ "--ahr-i": 2 } as CSSProperties}
      >
        <div className="flex items-center justify-between gap-2">
          <Button asChild variant="ghost" size="icon" aria-label="Previous month">
            <Link href={href({ month: addMonths(month, -1) })} scroll={false}>
              <ChevronLeft />
            </Link>
          </Button>
          <h2 id="month-heading" className="font-semibold">
            {monthLabel(month)}
          </h2>
          {month < thisMonth ? (
            <Button asChild variant="ghost" size="icon" aria-label="Next month">
              <Link href={href({ month: addMonths(month, 1) })} scroll={false}>
                <ChevronRight />
              </Link>
            </Button>
          ) : (
            <span className="size-9" />
          )}
        </div>

        <dl className="grid grid-cols-4 gap-2">
          {tiles.map((x) => (
            <div key={x.label} className="rounded-xl bg-muted/50 p-2 text-center">
              <dt className="text-[11px] text-muted-foreground">{x.label}</dt>
              <dd className={`num text-xl font-semibold ${x.value > 0 ? x.tone : ""}`}>
                {x.value}
              </dd>
            </div>
          ))}
        </dl>
        {t && t.lop > 0 ? (
          <p className="text-sm text-negative">
            {t.lop} day{t.lop === 1 ? "" : "s"} of loss of pay so far. Fix a day below if it&apos;s
            wrong.
          </p>
        ) : null}

        <MonthCalendar
          days={days.map((d) => ({ date: d.date, status: d.status, late: d.lateMinutes > 0 }))}
          today={today}
          selected={selected}
          dayHref={(date) => href({ month, day: date })}
        />
        <StatusLegend />
      </section>

      {selectedDay ? (
        <div className="ahr-fade-up">
          <DayDetail
            day={selectedDay}
            action={
              fixable(selectedDay, today) ? (
                <RequestDialog
                  companySlug={ctx.companySlug}
                  defaultDate={selectedDay.date}
                  defaultTimes={{
                    inTime: hhmm(selectedDay.firstIn) ?? todayView.shift.startTime,
                    outTime: hhmm(selectedDay.lastOut) ?? todayView.shift.endTime,
                  }}
                  trigger={
                    <Button variant="outline" className="justify-self-start">
                      Fix this day
                    </Button>
                  }
                />
              ) : null
            }
          />
        </div>
      ) : null}

      <section aria-labelledby="requests-heading" className="grid gap-3">
        <h2 id="requests-heading" className="font-semibold">
          My requests
        </h2>
        <MyRequestList companySlug={ctx.companySlug} rows={requests} />
      </section>
    </div>
  );
}
