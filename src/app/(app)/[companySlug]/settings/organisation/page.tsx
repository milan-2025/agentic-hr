import type { Metadata } from "next";
import { OrgManager } from "@/components/org/org-manager";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { connectDb } from "@/lib/db/connect";
import { Company } from "@/lib/db/models";
import type { StateCode } from "@/lib/india/states";
import { listOrg } from "@/server/services/org";

export const metadata: Metadata = { title: "Organisation" };

export default async function OrganisationPage({
  params,
}: PageProps<"/[companySlug]/settings/organisation">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "org:write")) return <AccessDenied what="the organisation settings" />;

  await connectDb();
  const [data, company] = await Promise.all([
    listOrg(ctx),
    Company.findById(ctx.companyId).select("state").lean(),
  ]);

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Organisation</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Branches, departments and job titles at {ctx.companyName}. You&apos;ll pick from these
          when adding employees.
        </p>
      </header>
      <OrgManager
        companySlug={ctx.companySlug}
        data={data}
        canEdit
        defaultState={(company?.state ?? "PB") as StateCode}
      />
    </div>
  );
}
