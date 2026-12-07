import { ArrowRight, Check, Circle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CountUp, Stagger, StaggerItem } from "@/components/motion";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { navAllows } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { getDashboardStats } from "@/server/services/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" })
      .format(now)
      .replace(/\D/g, ""),
  );
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export default async function DashboardPage({ params }: PageProps<"/[companySlug]/dashboard">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (ctx.role === "employee") redirect(`/${ctx.companySlug}/me`);
  if (!navAllows(ctx.role, "dashboard")) return <AccessDenied what="the dashboard" />;

  const stats = await getDashboardStats(ctx);
  const base = `/${ctx.companySlug}`;
  const canInvite = can(ctx.role, "members:invite");

  const kpis = [
    { label: "Team members", value: stats.members, hint: "People who can log in" },
    { label: "Pending invites", value: stats.pendingInvites, hint: "Waiting to be accepted" },
    stats.trialDaysLeft != null
      ? { label: "Trial days left", value: stats.trialDaysLeft, hint: "Free trial" }
      : { label: "Plan", value: null, hint: "Active subscription" },
  ];

  const checklist = [
    { done: true, label: "Create your company", href: null, phase: null },
    {
      done: stats.members > 1 || stats.pendingInvites > 0,
      label: "Invite HR, payroll admin or managers",
      href: canInvite ? `${base}/settings/members` : null,
      phase: null,
    },
    { done: false, label: "Add employees (or import from Excel)", href: null, phase: 1 },
    { done: false, label: "Set up salary plans", href: null, phase: 3 },
    { done: false, label: "Build commission rules", href: null, phase: 4 },
    { done: false, label: "Run your first payroll", href: null, phase: 3 },
  ];
  const doneCount = checklist.filter((c) => c.done).length;

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-8">
      <header>
        <p className="text-sm text-muted-foreground">{greeting(new Date())}</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{ctx.companyName}</h1>
      </header>

      <Stagger className="grid gap-3 sm:grid-cols-3">
        {kpis.map((k) => (
          <StaggerItem key={k.label} className="rounded-2xl border bg-card p-5">
            <p className="text-xs tracking-wide text-muted-foreground uppercase">{k.label}</p>
            <p className="mt-2 text-4xl font-semibold tracking-tight">
              {k.value == null ? "—" : <CountUp value={k.value} />}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{k.hint}</p>
          </StaggerItem>
        ))}
      </Stagger>

      <section className="rounded-2xl border bg-card p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-medium">Get set up</h2>
          <p className="num text-sm text-muted-foreground">
            {doneCount}/{checklist.length} done
          </p>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
          <div
            className="ahr-grow-x h-full origin-left rounded-full bg-primary"
            style={{ transform: `scaleX(${doneCount / checklist.length})` }}
          />
        </div>
        <ul className="mt-4 grid gap-1">
          {checklist.map((item) => {
            const content = (
              <>
                {item.done ? (
                  <span className="grid size-6 place-items-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                ) : (
                  <Circle className="size-6 text-muted-foreground/50" />
                )}
                <span
                  className={cn(
                    "flex-1 text-sm",
                    item.done && "text-muted-foreground line-through",
                  )}
                >
                  {item.label}
                </span>
                {item.phase && !item.done ? (
                  <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                    Phase {item.phase}
                  </span>
                ) : null}
                {item.href && !item.done ? (
                  <ArrowRight className="size-4 text-muted-foreground" />
                ) : null}
              </>
            );
            return (
              <li key={item.label}>
                {item.href && !item.done ? (
                  <Link
                    href={item.href}
                    className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-accent"
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="flex min-h-11 items-center gap-3 px-2">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
