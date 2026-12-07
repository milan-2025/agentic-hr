import type { Metadata } from "next";
import { EmployeeJobForm } from "@/components/employees/job-form";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { managerOptions, nextCodePreview, orgOptions } from "@/server/services/employee-queries";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage({
  params,
}: PageProps<"/[companySlug]/employees/new">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "employees:write")) return <AccessDenied what="adding employees" />;
  const [options, managers, codeHint] = await Promise.all([
    orgOptions(ctx),
    managerOptions(ctx),
    nextCodePreview(ctx),
  ]);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Add employee</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Start with the basics. Personal, bank and tax details can be added on their profile, or
          the employee can fill them in through an onboarding link.
        </p>
      </header>
      <EmployeeJobForm
        companySlug={ctx.companySlug}
        options={options}
        managers={managers}
        codeHint={codeHint}
        cancelHref={`/${ctx.companySlug}/employees`}
      />
    </div>
  );
}
