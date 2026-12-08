import { ChevronLeft, ChevronRight, FileSpreadsheet, KeyRound, Plus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DirectoryFilters } from "@/components/employees/directory-filters";
import { EmployeeList } from "@/components/employees/employee-list";
import { AccessDenied } from "@/components/shared/access-denied";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { employeeStatusSchema } from "@/lib/employees/constants";
import { formatDisplay } from "@/lib/format";
import { navAllows } from "@/lib/nav";
import { listEmployees, orgOptions } from "@/server/services/employee-queries";
import { listUninvited } from "@/server/services/portal-access";

export const metadata: Metadata = { title: "Employees" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function EmployeesPage({
  params,
  searchParams,
}: PageProps<"/[companySlug]/employees">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!navAllows(ctx.role, "employees")) return <AccessDenied what="the employee list" />;

  const sp = await searchParams;
  const rawStatus = one(sp.status);
  const status =
    rawStatus === "all"
      ? "all"
      : (employeeStatusSchema.safeParse(rawStatus).data ?? ("current" as const));
  const q = one(sp.q);
  const canInvite = can(ctx.role, "employees:write") && can(ctx.role, "members:invite");
  const [result, options, uninvited] = await Promise.all([
    listEmployees(ctx, {
      q,
      branchId: one(sp.branch),
      departmentId: one(sp.department),
      designationId: one(sp.designation),
      status,
      page: Number(one(sp.page)) || 1,
    }),
    orgOptions(ctx),
    canInvite ? listUninvited(ctx) : null,
  ]);
  const toInvite = uninvited?.ready.length ?? 0;
  const isTeamView = !can(ctx.role, "employees:read");
  const canAdd = can(ctx.role, "employees:write");
  const base = `/${ctx.companySlug}/employees`;
  const pageHref = (p: number) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const val = one(v);
      if (val && k !== "page") next.set(k, val);
    }
    if (p > 1) next.set("page", String(p));
    return `${base}${next.size ? `?${next}` : ""}`;
  };
  const filtered =
    Boolean(q) || ["branch", "department", "designation", "status"].some((k) => one(sp[k]));

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isTeamView ? "My team" : "Employees"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="num">{formatDisplay(result.total, "number")}</span>{" "}
            {result.total === 1 ? "person" : "people"}
            {filtered ? " match" : isTeamView ? " report to you" : ` at ${ctx.companyName}`}
          </p>
        </div>
        {canAdd ? (
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <Link href={`${base}/import`}>
                <FileSpreadsheet /> Import
              </Link>
            </Button>
            <Button asChild>
              <Link href={`${base}/new`}>
                <Plus /> Add employee
              </Link>
            </Button>
          </div>
        ) : null}
      </header>

      {toInvite > 0 ? (
        <Link
          href={`${base}/logins`}
          className="flex min-h-11 items-center gap-3 rounded-2xl border bg-card p-3 text-sm hover:bg-accent/50"
        >
          <KeyRound className="size-4 shrink-0 text-positive" />
          <span>
            <span className="num font-medium">{toInvite}</span>{" "}
            {toInvite === 1 ? "person can't" : "people can't"} log in yet.{" "}
            <span className="text-muted-foreground">
              Invite them to see payslips and attendance →
            </span>
          </span>
        </Link>
      ) : null}

      <DirectoryFilters options={options} />

      {result.rows.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
          <Users className="size-8 text-muted-foreground" />
          <p className="font-medium">{filtered ? "Nobody matches" : "No employees yet"}</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            {filtered
              ? "Try a different search or clear the filters."
              : isTeamView
                ? "Nobody is set to report to you yet. HR can set managers on each profile."
                : "Add your first employee, or import everyone from Excel."}
          </p>
        </div>
      ) : (
        <EmployeeList rows={result.rows} hrefFor={(id) => `${base}/${id}`} />
      )}

      {result.pages > 1 ? (
        <nav className="flex items-center justify-between gap-2" aria-label="Pages">
          <Button variant="outline" asChild disabled={result.page <= 1}>
            <Link
              href={pageHref(result.page - 1)}
              aria-disabled={result.page <= 1}
              className={result.page <= 1 ? "pointer-events-none opacity-50" : ""}
            >
              <ChevronLeft /> Previous
            </Link>
          </Button>
          <span className="num text-sm text-muted-foreground">
            Page {result.page} of {result.pages}
          </span>
          <Button variant="outline" asChild>
            <Link
              href={pageHref(result.page + 1)}
              aria-disabled={result.page >= result.pages}
              className={result.page >= result.pages ? "pointer-events-none opacity-50" : ""}
            >
              Next <ChevronRight />
            </Link>
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
