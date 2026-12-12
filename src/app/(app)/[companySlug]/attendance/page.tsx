import { Check, ChevronLeft, ChevronRight, MapPin, PenLine, Upload, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { MarkDayDialog } from "@/components/attendance/mark-day-dialog";
import { requestSummary } from "@/components/attendance/request-list";
import { StatusChip, StatusCode, StatusLegend } from "@/components/attendance/status";
import { ProfileTabs } from "@/components/employees/profile-parts";
import { AccessDenied } from "@/components/shared/access-denied";
import { ActionButton } from "@/components/shared/action-button";
import { ReturnTimesheetDialog } from "@/components/timesheet/return-dialog";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import {
  addDays,
  addMonths,
  istDateOf,
  monthLabel,
  parseIsoDate,
  parseMonth,
  WEEKDAY_SHORT,
  weekdayOf,
} from "@/lib/attendance/dates";
import { DAY_MODE_LABELS, type DayStatus } from "@/lib/attendance/day-status";
import { formatIsoDate, formatMinutes, formatTime } from "@/lib/format";
import { decideRequestAction, decideReviewAction } from "@/server/actions/attendance";
import { decideTimesheetAction } from "@/server/actions/timesheets";
import {
  pendingReviews,
  selfExcluded,
  teamDay,
  teamMonth,
  type ResolvedDay,
} from "@/server/services/attendance";
import { listPendingRequests } from "@/server/services/attendance-requests";
import { listPendingTimesheets } from "@/server/services/timesheets";

export const metadata: Metadata = { title: "Attendance" };

const VIEWS = ["day", "month", "review"] as const;
type View = (typeof VIEWS)[number];
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Day summary buckets, in the order HR reads them. */
const SUMMARY: { label: string; statuses: DayStatus[]; tone: string }[] = [
  { label: "Present", statuses: ["present", "in_progress"], tone: "text-positive" },
  { label: "Half day", statuses: ["half_day"], tone: "text-review" },
  { label: "Absent", statuses: ["absent"], tone: "text-negative" },
  { label: "No check-out", statuses: ["missing_punch"], tone: "text-review" },
  { label: "On leave", statuses: ["leave"], tone: "text-sky-500" },
];

/** Only working days that have happened can be marked. */
const markable = (d: ResolvedDay, today: string) =>
  d.date <= today && !["weekly_off", "holiday", "not_employed", "leave"].includes(d.status);

export default async function AttendancePage({
  params,
  searchParams,
}: PageProps<"/[companySlug]/attendance">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "employees:read") && !can(ctx.role, "attendance:approve")) {
    return <AccessDenied what="team attendance" />;
  }
  const canDecide = can(ctx.role, "attendance:approve");

  const sp = await searchParams;
  const now = new Date();
  const today = istDateOf(now);
  const requested = one(sp.view);
  const view: View = VIEWS.includes(requested as View) ? (requested as View) : "day";
  const thisMonth = today.slice(0, 7);
  // No future days or months: there's nothing to see yet.
  const date = [parseIsoDate(one(sp.date), today), today].sort()[0]!;
  const month = [parseMonth(one(sp.month), thisMonth), thisMonth].sort()[0]!;
  const base = `/${ctx.companySlug}/attendance`;
  const own = await selfExcluded(ctx);
  const isOwn = (id: string) => own != null && String(own) === id;

  const [reviews, requests, timesheets] = canDecide
    ? [
        await pendingReviews(ctx),
        await listPendingRequests(ctx),
        await listPendingTimesheets(ctx, now),
      ]
    : [[], [], []];
  const waiting = reviews.length + requests.length + timesheets.length;
  const tabs = [
    { key: "day", label: "Day", href: `${base}?view=day&date=${date}` },
    { key: "month", label: "Month", href: `${base}?view=month&month=${month}` },
    ...(canDecide
      ? [
          {
            key: "review",
            label: waiting ? `To review (${waiting})` : "To review",
            href: `${base}?view=review`,
          },
        ]
      : []),
  ];

  let body: React.ReactNode;
  if (view === "day") {
    const rows = await teamDay(ctx, date, now);
    const pager = (
      <div className="flex items-center gap-1">
        <Button asChild variant="ghost" size="icon" aria-label="Previous day">
          <Link href={`${base}?view=day&date=${addDays(date, -1)}`} scroll={false}>
            <ChevronLeft />
          </Link>
        </Button>
        <span className="min-w-36 text-center font-medium">
          {date === today ? "Today" : `${WEEKDAY_SHORT[weekdayOf(date)]}, ${formatIsoDate(date)}`}
        </span>
        {date < today ? (
          <Button asChild variant="ghost" size="icon" aria-label="Next day">
            <Link href={`${base}?view=day&date=${addDays(date, 1)}`} scroll={false}>
              <ChevronRight />
            </Link>
          </Button>
        ) : (
          <span className="size-9" />
        )}
      </div>
    );
    body = (
      <div className="grid grid-cols-1 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {pager}
          <dl className="flex flex-wrap gap-2">
            {SUMMARY.map((s) => {
              const n = rows.filter((r) => s.statuses.includes(r.day.status)).length;
              return (
                <div
                  key={s.label}
                  className="flex items-baseline gap-1.5 rounded-xl bg-muted/60 px-3 py-1.5"
                >
                  <dd className={`num font-semibold ${n ? s.tone : ""}`}>{n}</dd>
                  <dt className="text-xs text-muted-foreground">{s.label}</dt>
                </div>
              );
            })}
          </dl>
        </div>
        {rows.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            Nobody to show for this day.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {rows.map((r, i) => (
              <li
                key={r.employeeId}
                className="ahr-fade-up ahr-stagger-item grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-3 sm:grid-cols-[minmax(10rem,1.4fr)_8rem_minmax(0,1fr)_auto]"
                style={{ "--ahr-i": Math.min(i, 12) } as CSSProperties}
              >
                <div className="min-w-0">
                  <Link
                    href={`/${ctx.companySlug}/employees/${r.employeeId}`}
                    className="block truncate font-medium hover:underline"
                  >
                    {r.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {r.employeeCode}
                    {r.day.status !== "weekly_off" && r.day.status !== "holiday"
                      ? ` · ${DAY_MODE_LABELS[r.day.mode]}`
                      : ""}
                  </p>
                </div>
                <div className="justify-self-end sm:justify-self-start">
                  <StatusChip status={r.day.status} />
                </div>
                <p className="num col-span-2 flex flex-wrap gap-x-3 text-sm text-muted-foreground sm:col-span-1">
                  {r.day.firstIn ? <span>In {formatTime(r.day.firstIn)}</span> : null}
                  {r.day.lastOut ? <span>Out {formatTime(r.day.lastOut)}</span> : null}
                  {r.day.workedMinutes > 0 ? (
                    <span>{formatMinutes(r.day.workedMinutes)}</span>
                  ) : null}
                  {r.day.lateMinutes > 0 ? (
                    <span className="text-review">Late {formatMinutes(r.day.lateMinutes)}</span>
                  ) : null}
                  {r.day.review === "pending" ? (
                    <span className="inline-flex items-center gap-1 text-review">
                      <MapPin className="size-3.5" /> Outside office
                    </span>
                  ) : null}
                  {r.day.overridden ? <span>Marked by hand</span> : null}
                </p>
                <div className="col-span-2 justify-self-end sm:col-span-1">
                  {canDecide && markable(r.day, today) && !isOwn(r.employeeId) ? (
                    <MarkDayDialog
                      companySlug={ctx.companySlug}
                      employeeId={r.employeeId}
                      name={r.name}
                      date={date}
                      overridden={r.day.overridden}
                      trigger={
                        <Button variant="ghost" size="sm">
                          <PenLine /> Mark
                        </Button>
                      }
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  } else if (view === "month") {
    const rows = await teamMonth(ctx, month, now);
    const dates = rows[0]?.days.map((d) => d.date) ?? [];
    body = (
      <div className="grid grid-cols-1 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <Button asChild variant="ghost" size="icon" aria-label="Previous month">
              <Link href={`${base}?view=month&month=${addMonths(month, -1)}`} scroll={false}>
                <ChevronLeft />
              </Link>
            </Button>
            <span className="min-w-28 text-center font-medium">{monthLabel(month)}</span>
            {month < thisMonth ? (
              <Button asChild variant="ghost" size="icon" aria-label="Next month">
                <Link href={`${base}?view=month&month=${addMonths(month, 1)}`} scroll={false}>
                  <ChevronRight />
                </Link>
              </Button>
            ) : (
              <span className="size-9" />
            )}
          </div>
          <StatusLegend />
        </div>
        {rows.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            Nobody to show for this month.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border bg-card">
            <table className="w-max border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-medium">
                    Name
                  </th>
                  {dates.map((d) => (
                    <th key={d} className="px-0.5 py-2 text-center font-normal">
                      <span className="num block">{Number(d.slice(8))}</span>
                      <span className="block text-[10px]">
                        {WEEKDAY_SHORT[weekdayOf(d)]!.slice(0, 2)}
                      </span>
                    </th>
                  ))}
                  <th className="px-2 py-2 font-medium" title="Present">
                    P
                  </th>
                  <th className="px-2 py-2 font-medium" title="Half days">
                    ½
                  </th>
                  <th className="px-2 py-2 font-medium" title="Absent">
                    A
                  </th>
                  <th className="px-2 py-2 font-medium" title="Late marks">
                    Late
                  </th>
                  <th className="px-2 py-2 font-medium" title="Loss of pay days">
                    LOP
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.employeeId} className="border-t">
                    <th className="sticky left-0 z-10 max-w-40 truncate border-t bg-card px-3 py-1 text-left font-medium">
                      {r.name}
                    </th>
                    {r.days.map((d) => (
                      <td key={d.date} className="border-t px-0.5 py-1">
                        {d.status === "upcoming" || d.status === "not_employed" ? (
                          <span className="block size-8" />
                        ) : (
                          <Link
                            href={`${base}?view=day&date=${d.date}`}
                            aria-label={`${r.name}, ${formatIsoDate(d.date)}`}
                          >
                            <StatusCode status={d.status} />
                          </Link>
                        )}
                      </td>
                    ))}
                    <td className="num border-t px-2 text-center">{r.totals.present}</td>
                    <td className="num border-t px-2 text-center">{r.totals.halfDay}</td>
                    <td className="num border-t px-2 text-center">{r.totals.absent}</td>
                    <td className="num border-t px-2 text-center">{r.totals.late}</td>
                    <td
                      className={`num border-t px-2 text-center font-semibold ${r.totals.lop ? "text-negative" : ""}`}
                    >
                      {r.totals.lop}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  } else {
    const decide = (approve: boolean) => ({ decision: approve ? "approve" : "reject" });
    body = (
      <div className="grid grid-cols-1 gap-6">
        <section aria-labelledby="reviews-heading" className="grid grid-cols-1 gap-3">
          <div>
            <h2 id="reviews-heading" className="font-semibold">
              Check-ins from outside the office
            </h2>
            <p className="text-sm text-muted-foreground">
              Accept if they were working (e.g. at a customer&apos;s place). Reject to count the day
              as absent.
            </p>
          </div>
          {reviews.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
              All clear.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-2">
              {reviews.map((r) => (
                <li
                  key={`${r.employeeId}:${r.date}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatIsoDate(r.date)} · in at {formatTime(r.at)} ·{" "}
                      <span className="text-review">
                        {r.result === "outside" && r.distance
                          ? `${r.distance} from the office`
                          : r.result === "too_rough"
                            ? "Location too rough"
                            : "No location shared"}
                      </span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <ActionButton
                      action={decideReviewAction}
                      fields={{
                        companySlug: ctx.companySlug,
                        employeeId: r.employeeId,
                        date: r.date,
                        ...decide(false),
                      }}
                      variant="outline"
                      size="sm"
                    >
                      <X /> Reject
                    </ActionButton>
                    <ActionButton
                      action={decideReviewAction}
                      fields={{
                        companySlug: ctx.companySlug,
                        employeeId: r.employeeId,
                        date: r.date,
                        ...decide(true),
                      }}
                      size="sm"
                    >
                      <Check /> Accept
                    </ActionButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="timesheets-heading" className="grid grid-cols-1 gap-3">
          <div>
            <h2 id="timesheets-heading" className="font-semibold">
              Timesheets
            </h2>
            <p className="text-sm text-muted-foreground">
              Approving a week also approves the check-out times in it, so those days stop counting
              as loss of pay.
            </p>
          </div>
          {timesheets.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
              No timesheets waiting.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-2">
              {timesheets.map((t) => (
                <li key={t.id} className="grid gap-3 rounded-2xl border bg-card p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">{t.name}</p>
                      <p className="text-sm text-muted-foreground">
                        Week of {formatIsoDate(t.weekStart)} ·{" "}
                        <span className="num">{formatMinutes(t.totalMinutes)}</span> logged
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <ReturnTimesheetDialog
                        companySlug={ctx.companySlug}
                        id={t.id}
                        name={t.name}
                      />
                      <ActionButton
                        action={decideTimesheetAction}
                        fields={{ companySlug: ctx.companySlug, id: t.id, decision: "approve" }}
                        size="sm"
                      >
                        <Check /> Approve
                      </ActionButton>
                    </div>
                  </div>
                  <ul className="grid gap-2 border-t pt-3">
                    {t.days.map((d) => (
                      <li key={d.date} className="grid gap-1 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="font-medium">
                            {WEEKDAY_SHORT[weekdayOf(d.date)]}, {formatIsoDate(d.date)} ·{" "}
                            {DAY_MODE_LABELS[d.day.mode]}
                          </span>
                          <span className="num text-xs text-muted-foreground">
                            Logged {formatMinutes(d.loggedMinutes)}
                            {d.workedMinutes > 0
                              ? ` · checked in ${formatMinutes(d.workedMinutes)}`
                              : ""}
                          </span>
                        </div>
                        {d.leftAt ? (
                          <p className="text-review">
                            Forgot to check out: says they left at {d.leftAt}
                          </p>
                        ) : null}
                        <ul className="text-muted-foreground">
                          {d.entries.map((e) => (
                            <li key={e.id}>
                              {e.category} · <span className="num">{formatMinutes(e.minutes)}</span>
                              {e.note ? ` · ${e.note}` : ""}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="requests-heading" className="grid grid-cols-1 gap-3">
          <h2 id="requests-heading" className="font-semibold">
            Requests
          </h2>
          {requests.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
              No requests waiting.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-2">
              {requests.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-sm">{requestSummary(r)}</p>
                    <p className="text-sm text-muted-foreground">&ldquo;{r.reason}&rdquo;</p>
                  </div>
                  <div className="flex gap-2">
                    <ActionButton
                      action={decideRequestAction}
                      fields={{ companySlug: ctx.companySlug, id: r.id, ...decide(false) }}
                      variant="outline"
                      size="sm"
                    >
                      <X /> Reject
                    </ActionButton>
                    <ActionButton
                      action={decideRequestAction}
                      fields={{ companySlug: ctx.companySlug, id: r.id, ...decide(true) }}
                      size="sm"
                    >
                      <Check /> Approve
                    </ActionButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-5">
      <header className="ahr-fade-up flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Attendance</h1>
          <p className="text-sm text-muted-foreground">
            {can(ctx.role, "employees:read") ? "Everyone in the company." : "Your team."} Times are
            India time.
          </p>
        </div>
        {can(ctx.role, "employees:write") ? (
          <Button asChild variant="outline">
            <Link href={`${base}/import`}>
              <Upload /> Import
            </Link>
          </Button>
        ) : null}
      </header>
      <ProfileTabs tabs={tabs} active={view} />
      <div className="ahr-fade-up min-w-0">{body}</div>
    </div>
  );
}
