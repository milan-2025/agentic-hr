import { CalendarPlus, ChevronLeft, ChevronRight, MapPin, Pencil, Plus, Star } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { HolidayDialog } from "@/components/attendance-setup/holiday-dialog";
import { LocationDialog } from "@/components/attendance-setup/location-dialog";
import { AttendanceSettingsForm } from "@/components/attendance-setup/settings-form";
import { ShiftDialog } from "@/components/attendance-setup/shift-dialog";
import { ProfileTabs } from "@/components/employees/profile-parts";
import { AccessDenied } from "@/components/shared/access-denied";
import { ActionButton } from "@/components/shared/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { istDateOf, WEEKDAY_SHORT, weekdayOf } from "@/lib/attendance/dates";
import { formatDistance, mapsLink } from "@/lib/attendance/geo";
import { describeWeeklyOff } from "@/lib/attendance/schedule";
import { GEOFENCE_MODE_LABELS } from "@/lib/attendance/schema";
import { formatIsoDate } from "@/lib/format";
import {
  addNationalHolidaysAction,
  archiveShiftAction,
  deleteHolidayAction,
  saveBranchLocationAction,
  setDefaultShiftAction,
} from "@/server/actions/attendance-setup";
import {
  getAttendanceSettings,
  listBranchLocations,
  listHolidays,
  listShifts,
} from "@/server/services/attendance-setup";

export const metadata: Metadata = { title: "Attendance setup" };

const TABS = [
  { key: "rules", label: "Rules" },
  { key: "shifts", label: "Shifts" },
  { key: "holidays", label: "Holidays" },
  { key: "locations", label: "Office locations" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const hoursText = (m: number) => `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;

export default async function AttendanceSetupPage({
  params,
  searchParams,
}: PageProps<"/[companySlug]/settings/attendance">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "org:write")) return <AccessDenied what="the attendance setup" />;

  const sp = await searchParams;
  const requested = one(sp.tab);
  const tab: Tab = TABS.some((t) => t.key === requested) ? (requested as Tab) : "rules";
  const today = istDateOf(new Date());
  const thisYear = Number(today.slice(0, 4));
  const yearParam = Number(one(sp.year));
  const year =
    Number.isInteger(yearParam) && yearParam >= 2020 && yearParam <= 2100 ? yearParam : thisYear;
  const base = `/${ctx.companySlug}/settings/attendance`;
  const fields = (id: string) => ({ companySlug: ctx.companySlug, id });

  let body: React.ReactNode = null;
  if (tab === "rules") {
    body = (
      <AttendanceSettingsForm
        companySlug={ctx.companySlug}
        settings={await getAttendanceSettings(ctx)}
      />
    );
  } else if (tab === "shifts") {
    const shifts = await listShifts(ctx);
    const live = shifts.filter((s) => !s.archived);
    const archived = shifts.filter((s) => s.archived);
    body = (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Everyone is on the <b>default</b> shift unless their profile says otherwise.
          </p>
          <ShiftDialog
            companySlug={ctx.companySlug}
            trigger={
              <Button>
                <Plus /> Add shift
              </Button>
            }
          />
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {live.map((s) => (
            <li key={s.id} className="grid content-start gap-3 rounded-2xl border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-medium">{s.name}</h2>
                  <p className="num text-2xl font-semibold tracking-tight">
                    {s.startTime}–{s.endTime}
                  </p>
                </div>
                {s.isDefault ? (
                  <Badge>
                    <Star /> Default
                  </Badge>
                ) : null}
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Full day</dt>
                <dd>{hoursText(s.fullDayMinutes)}</dd>
                <dt className="text-muted-foreground">Half day</dt>
                <dd>{hoursText(s.halfDayMinutes)}</dd>
                <dt className="text-muted-foreground">Grace</dt>
                <dd>{s.graceMinutes} min</dd>
                <dt className="text-muted-foreground">Weekly off</dt>
                <dd>
                  {s.weeklyOffs.length ? s.weeklyOffs.map(describeWeeklyOff).join(", ") : "None"}
                </dd>
                <dt className="text-muted-foreground">People</dt>
                <dd className="num">{s.employeeCount}</dd>
              </dl>
              {s.endTime < s.startTime ? (
                <p className="text-xs text-muted-foreground">Ends the next morning.</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <ShiftDialog
                  companySlug={ctx.companySlug}
                  shift={s}
                  trigger={
                    <Button variant="outline" size="sm">
                      <Pencil /> Edit
                    </Button>
                  }
                />
                {!s.isDefault ? (
                  <>
                    <ActionButton
                      action={setDefaultShiftAction}
                      fields={fields(s.id)}
                      variant="ghost"
                      size="sm"
                    >
                      Make default
                    </ActionButton>
                    <ActionButton
                      action={archiveShiftAction}
                      fields={{ ...fields(s.id), archived: "true" }}
                      variant="ghost"
                      size="sm"
                    >
                      Archive
                    </ActionButton>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {archived.length ? (
          <details className="rounded-2xl border p-4 text-sm">
            <summary className="cursor-pointer font-medium">Archived · {archived.length}</summary>
            <ul className="mt-3 grid gap-2">
              {archived.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {s.name} ·{" "}
                    <span className="num">
                      {s.startTime}–{s.endTime}
                    </span>
                  </span>
                  <ActionButton
                    action={archiveShiftAction}
                    fields={{ ...fields(s.id), archived: "false" }}
                    variant="ghost"
                    size="sm"
                  >
                    Restore
                  </ActionButton>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    );
  } else if (tab === "holidays") {
    const [holidays, branches] = await Promise.all([
      listHolidays(ctx, year),
      listBranchLocations(ctx),
    ]);
    const branchOptions = branches.map((b) => ({ id: b.id, name: b.name }));
    const yearHref = (y: number) => `${base}?tab=holidays&year=${y}`;
    body = (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" asChild>
              <Link href={yearHref(year - 1)} aria-label="Previous year" scroll={false}>
                <ChevronLeft />
              </Link>
            </Button>
            <h2 className="num min-w-14 text-center text-lg font-semibold">{year}</h2>
            <Button variant="ghost" size="icon" asChild>
              <Link href={yearHref(year + 1)} aria-label="Next year" scroll={false}>
                <ChevronRight />
              </Link>
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              action={addNationalHolidaysAction}
              fields={{ companySlug: ctx.companySlug, year: String(year) }}
              variant="outline"
            >
              <CalendarPlus /> Add national holidays
            </ActionButton>
            <HolidayDialog
              companySlug={ctx.companySlug}
              branches={branchOptions}
              defaultDate={year === thisYear ? today : `${year}-01-01`}
              trigger={
                <Button>
                  <Plus /> Add holiday
                </Button>
              }
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          National holidays are the fixed-date ones (26 Jan, 15 Aug, 2 Oct). Festival dates change
          every year and differ by state, so add those yourself.
        </p>
        {holidays.length === 0 ? (
          <div className="grid place-items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
            <CalendarPlus className="size-8 text-muted-foreground" />
            <p className="font-medium">No holidays for {year} yet</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Start with the national holidays, then add your festival holidays.
            </p>
          </div>
        ) : (
          <ul className="grid divide-y overflow-hidden rounded-2xl border bg-card">
            {holidays.map((h) => (
              <li key={h.id} className="flex min-h-14 flex-wrap items-center gap-3 px-4 py-2">
                <span className="grid w-14 shrink-0 text-center">
                  <span className="num text-lg leading-none font-semibold">{h.date.slice(8)}</span>
                  <span className="text-xs text-muted-foreground">
                    {WEEKDAY_SHORT[weekdayOf(h.date)]}
                  </span>
                </span>
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{h.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {formatIsoDate(h.date)} ·{" "}
                    {h.branches.length ? h.branches.map((b) => b.name).join(", ") : "All branches"}
                  </span>
                </span>
                {h.optional ? <Badge variant="outline">Optional</Badge> : null}
                <span className="flex gap-1">
                  <HolidayDialog
                    companySlug={ctx.companySlug}
                    branches={branchOptions}
                    holiday={{ ...h, branchIds: h.branches.map((b) => b.id) }}
                    defaultDate={h.date}
                    trigger={
                      <Button variant="ghost" size="sm" aria-label={`Edit ${h.name}`}>
                        <Pencil />
                      </Button>
                    }
                  />
                  <ActionButton
                    action={deleteHolidayAction}
                    fields={fields(h.id)}
                    confirmText={`Remove ${h.name} (${formatIsoDate(h.date)})?`}
                    variant="ghost"
                    size="sm"
                  >
                    Remove
                  </ActionButton>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  } else {
    const branches = await listBranchLocations(ctx);
    body = (
      <div className="grid gap-3">
        <p className="text-sm text-muted-foreground">
          Where each branch is, so check-ins can be matched to it. Location is read only at check-in
          and check-out, never tracked through the day. Staff set to <b>Remote</b> or <b>Field</b>,
          and hybrid staff on their home days, are not checked.
        </p>
        {branches.length === 0 ? (
          <div className="grid place-items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
            <MapPin className="size-8 text-muted-foreground" />
            <p className="font-medium">No branches yet</p>
            <Button variant="outline" asChild>
              <Link href={`/${ctx.companySlug}/settings/organisation`}>Add branches</Link>
            </Button>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {branches.map((b) => (
              <li key={b.id} className="grid content-start gap-2 rounded-2xl border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate font-medium">{b.name}</h2>
                    {b.city ? <p className="text-sm text-muted-foreground">{b.city}</p> : null}
                  </div>
                  {b.geo ? (
                    <Badge variant="secondary">
                      <MapPin /> {formatDistance(b.geo.radiusM)}
                    </Badge>
                  ) : (
                    <Badge variant="outline">Not set</Badge>
                  )}
                </div>
                {b.geo ? (
                  <p className="text-sm">
                    <a
                      href={mapsLink(b.geo)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="num underline underline-offset-4"
                    >
                      {b.geo.lat}, {b.geo.lng}
                    </a>
                    <span className="block text-xs text-muted-foreground">
                      Further away: {GEOFENCE_MODE_LABELS[b.geo.mode].toLowerCase()}
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Check-ins here are recorded without a distance check.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <LocationDialog
                    companySlug={ctx.companySlug}
                    branch={b}
                    trigger={
                      <Button variant={b.geo ? "outline" : "default"} size="sm">
                        <MapPin /> {b.geo ? "Change location" : "Set location"}
                      </Button>
                    }
                  />
                  {b.geo ? (
                    <ActionButton
                      action={saveBranchLocationAction}
                      fields={{ companySlug: ctx.companySlug, branchId: b.id, clear: "true" }}
                      confirmText={`Remove ${b.name}'s location? Check-ins there won't be distance-checked.`}
                      variant="ghost"
                      size="sm"
                    >
                      Remove
                    </ActionButton>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Attendance setup</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Shifts, weekly offs, holidays and check-in rules at {ctx.companyName}.
        </p>
      </header>
      <ProfileTabs
        active={tab}
        tabs={TABS.map((t) => ({
          key: t.key,
          label: t.label,
          href: t.key === "rules" ? base : `${base}?tab=${t.key}`,
        }))}
      />
      <div key={tab} className="ahr-fade-up grid grid-cols-1 gap-4">
        {body}
      </div>
    </div>
  );
}
