import type { Metadata } from "next";
import { EmployeePersonalForm } from "@/components/employees/personal-form";
import { NotLinked } from "@/components/me/not-linked";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { getMyProfile } from "@/server/services/employee-queries";

export const metadata: Metadata = { title: "Edit my details" };

export default async function EditMyProfilePage({
  params,
}: PageProps<"/[companySlug]/me/profile/edit">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "self:write")) return <AccessDenied what="editing your details" />;
  const me = await getMyProfile(ctx);
  if (!me?.personal) return <NotLinked companyName={ctx.companyName} />;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Edit my details</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Keep your address and emergency contact up to date. HR can see every change.
        </p>
      </header>
      <EmployeePersonalForm
        companySlug={ctx.companySlug}
        personal={me.personal}
        cancelHref={`/${ctx.companySlug}/me/profile`}
        self
      />
    </div>
  );
}
