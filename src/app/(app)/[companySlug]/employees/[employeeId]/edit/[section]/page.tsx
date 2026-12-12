import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeBankForm, EmployeeStatutoryForm } from "@/components/employees/bank-tax-forms";
import { EmployeeJobForm } from "@/components/employees/job-form";
import { EmployeePersonalForm } from "@/components/employees/personal-form";
import { WorkSetupForm } from "@/components/employees/work-setup-form";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { listShifts } from "@/server/services/attendance-setup";
import {
  getEmployeeProfile,
  managerOptions,
  nextCodePreview,
  orgOptions,
} from "@/server/services/employee-queries";

export const metadata: Metadata = { title: "Edit employee" };

const SECTIONS = {
  job: { title: "Edit job & contact", tab: "" },
  personal: { title: "Edit personal details", tab: "?tab=personal" },
  statutory: { title: "Edit tax & statutory IDs", tab: "?tab=bank-tax" },
  bank: { title: "Change bank account", tab: "?tab=bank-tax" },
  work: { title: "Edit shift & work mode", tab: "" },
} as const;

export default async function EditEmployeeSectionPage({
  params,
}: PageProps<"/[companySlug]/employees/[employeeId]/edit/[section]">) {
  const { companySlug, employeeId, section } = await params;
  if (!(section in SECTIONS)) notFound();
  const key = section as keyof typeof SECTIONS;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "employees:write")) return <AccessDenied what="editing employees" />;
  const e = await getEmployeeProfile(ctx, employeeId);
  if (!e || !e.personal || !e.statutory || !e.bank) notFound();

  const back = `/${ctx.companySlug}/employees/${e.id}${SECTIONS[key].tab}`;
  let form: React.ReactNode;
  if (key === "job") {
    const [options, managers, codeHint] = await Promise.all([
      orgOptions(ctx),
      managerOptions(ctx, e.id),
      nextCodePreview(ctx),
    ]);
    form = (
      <EmployeeJobForm
        companySlug={ctx.companySlug}
        employee={e}
        options={options}
        managers={managers}
        codeHint={codeHint}
        cancelHref={back}
      />
    );
  } else if (key === "personal") {
    form = (
      <EmployeePersonalForm
        companySlug={ctx.companySlug}
        employeeId={e.id}
        personal={e.personal}
        cancelHref={back}
      />
    );
  } else if (key === "statutory") {
    form = (
      <EmployeeStatutoryForm
        companySlug={ctx.companySlug}
        employeeId={e.id}
        statutory={e.statutory}
        cancelHref={back}
      />
    );
  } else if (key === "work") {
    const shifts = (await listShifts(ctx)).filter((s) => !s.archived);
    form = (
      <WorkSetupForm
        companySlug={ctx.companySlug}
        employeeId={e.id}
        work={{
          mode: e.work.mode,
          wfhDays: e.work.wfhDays,
          shiftId: e.work.shift?.isOwn ? e.work.shift.id : null,
          biometricId: e.work.biometricId,
        }}
        shifts={shifts}
        cancelHref={back}
      />
    );
  } else {
    form = (
      <EmployeeBankForm
        companySlug={ctx.companySlug}
        employeeId={e.id}
        bank={e.bank}
        cancelHref={back}
      />
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <Link
        href={back}
        className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {e.name}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{SECTIONS[key].title}</h1>
      {form}
    </div>
  );
}
