import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ImportWizard } from "@/components/employees/import-wizard";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";

export const metadata: Metadata = { title: "Import employees" };

export default async function ImportEmployeesPage({
  params,
}: PageProps<"/[companySlug]/employees/import">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "employees:write")) return <AccessDenied what="importing employees" />;
  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <Link
        href={`/${ctx.companySlug}/employees`}
        className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Employees
      </Link>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Import employees from Excel</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Add your whole team at once. You&apos;ll see every row checked before anything is saved.
        </p>
      </header>
      <ImportWizard companySlug={ctx.companySlug} />
    </div>
  );
}
