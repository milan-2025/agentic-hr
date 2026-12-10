import {
  CalendarCheck,
  ChevronRight,
  CircleCheck,
  IndianRupee,
  TrendingUp,
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import { ProgressRing } from "@/components/motion";
import { NotLinked } from "@/components/me/not-linked";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { profileCompleteness } from "@/lib/employees/completeness";
import { formatIsoDate, istGreeting } from "@/lib/format";
import { initials } from "@/lib/initials";
import { listDocuments } from "@/server/services/documents";
import { getMyProfile } from "@/server/services/employee-queries";
import { myTimesheetNudge } from "@/server/services/timesheets";

export const metadata: Metadata = { title: "My space" };

/** What's coming to this page in later phases: honest "soon" cards, not fake numbers. */
const SOON = [
  {
    key: "payslips",
    icon: IndianRupee,
    title: "This month's pay",
    body: "Your salary and commission, explained line by line, once payroll runs.",
  },
  {
    key: "sales",
    icon: TrendingUp,
    title: "Sales & targets",
    body: "Every sale, the commission it earned, and how close you are to the next slab.",
  },
] as const;

export default async function MyHomePage({ params }: PageProps<"/[companySlug]/me">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "self:read")) return <AccessDenied what="your space" />;
  const me = await getMyProfile(ctx);
  if (!me) return <NotLinked companyName={ctx.companyName} />;

  const docs = await listDocuments(ctx.companyId, me.id);
  const nudge = await myTimesheetNudge(ctx, new Date());
  const { items, percent } = profileCompleteness({
    dateOfBirth: me.personal?.dateOfBirth ?? null,
    currentAddress: me.personal?.currentAddress ?? null,
    emergencyContact: me.personal?.emergencyContact ?? null,
    panLast4: me.statutory?.panLast4 ?? null,
    aadhaarLast4: me.statutory?.aadhaarLast4 ?? null,
    bankAccountLast4: me.bank?.accountLast4 ?? null,
    documentTypes: docs.map((d) => d.type),
  });
  const missing = items.filter((i) => !i.done);
  const base = `/${ctx.companySlug}/me`;

  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <header className="ahr-fade-up flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground">
          {initials(me.name)}
        </span>
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{istGreeting(new Date())},</p>
          <h1 className="truncate text-2xl font-semibold tracking-tight">{me.firstName}</h1>
          <p className="truncate text-sm text-muted-foreground">
            {[me.designation?.name, me.branch?.name, me.employeeCode].filter(Boolean).join(" · ")}
          </p>
        </div>
      </header>

      <section
        aria-labelledby="profile-heading"
        className="ahr-fade-up ahr-stagger-item grid gap-4 rounded-2xl border bg-card p-4 sm:p-5"
        style={{ "--ahr-i": 1 } as CSSProperties}
      >
        <div className="flex items-center gap-4">
          <ProgressRing value={percent / 100} label={`Profile ${percent}% complete`}>
            {percent === 100 ? (
              <CircleCheck className="size-6 text-positive" />
            ) : (
              <span className="num text-sm font-semibold">{percent}%</span>
            )}
          </ProgressRing>
          <div className="min-w-0">
            <h2 id="profile-heading" className="font-medium">
              {percent === 100 ? "Your profile is complete" : "Complete your profile"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {percent === 100
                ? "Everything payroll needs is in place."
                : "Payroll needs these details to pay you correctly and on time."}
            </p>
          </div>
        </div>
        {missing.length > 0 ? (
          <ul className="grid gap-1 sm:grid-cols-2">
            {missing.map((m) => (
              <li key={m.key}>
                {m.by === "you" ? (
                  <Link
                    href={`${base}/profile`}
                    className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-sm hover:bg-accent"
                  >
                    <span>Add your {m.label.toLowerCase()}</span>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                ) : (
                  <span className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-sm text-muted-foreground">
                    <span>{m.label}</span>
                    <span className="text-xs">HR adds this</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Link
          href={`${base}/${nudge?.returned || nudge?.missingDays ? "timesheet" : "attendance"}`}
          className="ahr-fade-up ahr-stagger-item grid content-start gap-2 rounded-2xl border bg-card p-4 transition-colors hover:bg-accent/50"
          style={{ "--ahr-i": 2 } as CSSProperties}
        >
          <span className="flex items-center justify-between">
            <CalendarCheck className="size-5 text-positive" />
            {nudge?.returned || nudge?.missingDays ? (
              <span className="rounded-full bg-review/15 px-2 py-0.5 text-[11px] text-review">
                To do
              </span>
            ) : null}
          </span>
          <span className="font-medium">Attendance</span>
          <span className="text-sm text-muted-foreground">
            {nudge?.returned
              ? "Your manager sent this week's timesheet back. Have a look."
              : nudge?.missingDays
                ? `Fill your timesheet: ${nudge.missingDays} day${nudge.missingDays === 1 ? "" : "s"} this week still empty.`
                : "Check in, see your month, and ask your manager for fixes."}
          </span>
        </Link>
        {SOON.map((c, i) => (
          <Link
            key={c.key}
            href={`${base}/${c.key}`}
            className="ahr-fade-up ahr-stagger-item grid content-start gap-2 rounded-2xl border bg-card p-4 transition-colors hover:bg-accent/50"
            style={{ "--ahr-i": i + 3 } as CSSProperties}
          >
            <span className="flex items-center justify-between">
              <c.icon className="size-5 text-positive" />
              <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                Coming soon
              </span>
            </span>
            <span className="font-medium">{c.title}</span>
            <span className="text-sm text-muted-foreground">{c.body}</span>
          </Link>
        ))}
      </div>

      <section
        className="ahr-fade-up ahr-stagger-item grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2 sm:p-5"
        style={{ "--ahr-i": 5 } as CSSProperties}
      >
        <div className="flex items-center gap-3">
          <UserRound className="size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">You report to</p>
            <p className="truncate font-medium">{me.manager?.name ?? "Not set yet"}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <CalendarCheck className="size-5 shrink-0 text-muted-foreground" />
          <div>
            <p className="text-xs text-muted-foreground">Joined {ctx.companyName} on</p>
            <p className="num font-medium">{formatIsoDate(me.dateOfJoining)}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
