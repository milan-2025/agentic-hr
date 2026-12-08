import { Lock } from "lucide-react";
import type { Metadata } from "next";
import { DocumentsPanel } from "@/components/documents/documents-panel";
import { Field, ProfileCard } from "@/components/employees/profile-parts";
import { NotLinked } from "@/components/me/not-linked";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { SELF_DOCUMENT_TYPES } from "@/lib/documents/rules";
import { EMPLOYMENT_TYPE_LABELS, GENDER_LABELS } from "@/lib/employees/constants";
import { formatDate, formatIsoDate } from "@/lib/format";
import { formatAddress } from "@/lib/india/address";
import { initials } from "@/lib/initials";
import { listDocuments } from "@/server/services/documents";
import { getMyProfile } from "@/server/services/employee-queries";

export const metadata: Metadata = { title: "My profile" };

export default async function MyProfilePage({ params }: PageProps<"/[companySlug]/me/profile">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "self:read")) return <AccessDenied what="your profile" />;
  const me = await getMyProfile(ctx);
  if (!me || !me.personal || !me.statutory || !me.bank) {
    return <NotLinked companyName={ctx.companyName} />;
  }
  const docs = await listDocuments(ctx.companyId, me.id);
  const canEdit = can(ctx.role, "self:write");
  const p = me.personal;
  const base = `/${ctx.companySlug}/me`;

  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-4">
      <header className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground">
          {initials(me.name)}
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{me.name}</h1>
          <p className="num text-sm text-muted-foreground">{me.employeeCode}</p>
        </div>
      </header>

      <ProfileCard
        title="Personal & contact"
        editHref={canEdit ? `${base}/profile/edit` : undefined}
      >
        <Field label="Date of birth">
          {p.dateOfBirth ? <span className="num">{formatIsoDate(p.dateOfBirth)}</span> : null}
        </Field>
        <Field label="Gender">
          {p.gender ? GENDER_LABELS[p.gender as keyof typeof GENDER_LABELS] : null}
        </Field>
        <Field label="Personal email" wide>
          {p.personalEmail}
        </Field>
        <Field label="Current address" wide>
          {formatAddress(p.currentAddress)}
        </Field>
        <Field label="Permanent address" wide>
          {formatAddress(p.permanentAddress)}
        </Field>
        <Field label="Emergency contact">
          {p.emergencyContact?.name
            ? `${p.emergencyContact.name}${p.emergencyContact.relation ? ` (${p.emergencyContact.relation})` : ""}`
            : null}
        </Field>
        <Field label="Emergency mobile">
          {p.emergencyContact?.phone ? (
            <span className="num">{p.emergencyContact.phone}</span>
          ) : null}
        </Field>
      </ProfileCard>

      <ProfileCard title="Job">
        <Field label="Designation">{me.designation?.name}</Field>
        <Field label="Branch">{me.branch?.name}</Field>
        <Field label="Department">{me.department?.name}</Field>
        <Field label="Reports to">{me.manager?.name}</Field>
        <Field label="Joined on">
          <span className="num">{formatIsoDate(me.dateOfJoining)}</span>
        </Field>
        <Field label="Employment type">{EMPLOYMENT_TYPE_LABELS[me.employmentType]}</Field>
        <Field label="Work email">{me.workEmail}</Field>
        <Field label="Mobile">{me.phone ? <span className="num">{me.phone}</span> : null}</Field>
      </ProfileCard>

      <ProfileCard title="Salary account & tax IDs">
        <Field label="Bank account">
          {me.bank.accountLast4 ? (
            <span className="num">
              •••• {me.bank.accountLast4}
              {me.bank.ifsc ? ` · ${me.bank.ifsc}` : ""}
            </span>
          ) : null}
        </Field>
        <Field label="PAN">
          {me.statutory.panLast4 ? (
            <span className="num">••••••{me.statutory.panLast4}</span>
          ) : null}
        </Field>
        <Field label="UAN (PF)">
          {me.statutory.uan ? <span className="num">{me.statutory.uan}</span> : null}
        </Field>
        <Field label="Income-tax regime">
          {me.statutory.taxRegime === "old" ? "Old regime" : "New regime"}
        </Field>
        <p className="flex items-start gap-2 text-xs text-muted-foreground sm:col-span-2">
          <Lock className="mt-0.5 size-3.5 shrink-0" />
          To protect your salary, only HR can change your bank account and tax details. Ask them if
          anything here is wrong.
        </p>
      </ProfileCard>

      <section className="rounded-2xl border bg-card p-4 sm:p-5">
        <DocumentsPanel
          initial={docs.map((d) => ({
            ...d,
            uploadedAt: d.uploadedAt ? formatDate(d.uploadedAt) : null,
          }))}
          target={{ companySlug: ctx.companySlug, self: true }}
          types={SELF_DOCUMENT_TYPES}
          defaultType="photo"
          viewHref={`${base}/documents`}
          deletable="self"
          canUpload={canEdit}
          variant="hr"
        />
      </section>
    </div>
  );
}
