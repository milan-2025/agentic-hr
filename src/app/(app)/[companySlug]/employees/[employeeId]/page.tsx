import { ArrowLeft, ClipboardCheck, KeyRound, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentsPanel } from "@/components/documents/documents-panel";
import { OnboardingCard } from "@/components/employees/onboarding-card";
import { PortalAccessCard, type PortalAccessView } from "@/components/employees/portal-access-card";
import { Field, ProfileCard, ProfileTabs } from "@/components/employees/profile-parts";
import { RevealValue } from "@/components/employees/reveal-value";
import { EmployeeStatusBadge } from "@/components/employees/status-badge";
import { Badge } from "@/components/ui/badge";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { DOCUMENT_TYPES } from "@/lib/documents/rules";
import { EMPLOYMENT_TYPE_LABELS, GENDER_LABELS } from "@/lib/employees/constants";
import { formatDate, formatIsoDate } from "@/lib/format";
import { formatAddress } from "@/lib/india/address";
import { WEEKDAY_SHORT } from "@/lib/attendance/dates";
import { WORK_MODE_LABELS } from "@/lib/attendance/schema";
import { initials } from "@/lib/initials";
import { employeeActivity, getEmployeeProfile } from "@/server/services/employee-queries";
import { listDocuments } from "@/server/services/documents";
import { onboardingStatus } from "@/server/services/onboarding";
import { portalAccessStatus, type PortalAccess } from "@/server/services/portal-access";

export const metadata: Metadata = { title: "Employee" };

const TABS = [
  { key: "overview", label: "Overview", full: false },
  { key: "personal", label: "Personal", full: true },
  { key: "bank-tax", label: "Bank & tax", full: true },
  { key: "documents", label: "Documents", full: true },
  { key: "activity", label: "Activity", full: true },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const ACTION_LABELS: Record<string, string> = {
  "employee.created": "Added the employee",
  "employee.updated": "Updated details",
  "employee.verified": "Verified the employee's details",
  "employee.portal_invited": "Sent a login invite",
  "employee.login_linked": "Login set up",
  "employee.portal_access_removed": "Switched off their login",
  "onboarding.link_sent": "Sent an onboarding link",
  "onboarding.submitted": "Submitted their details through the onboarding link",
  "document.uploaded": "Uploaded a document",
  "document.deleted": "Removed a document",
};
const SECTION_LABELS: Record<string, string> = {
  job: "job details",
  personal: "personal details",
  statutory: "tax & statutory IDs",
  bank: "bank details",
};

function portalView(a: PortalAccess): PortalAccessView {
  switch (a.state) {
    case "active":
      return {
        state: "active",
        email: a.email,
        roleLabel: ROLE_LABELS[a.role],
        isEmployeeRole: a.role === "employee",
        lastLoginOn: a.lastLoginAt ? formatDate(a.lastLoginAt) : null,
      };
    case "invited":
      return {
        state: "invited",
        email: a.email,
        sentOn: formatDate(a.sentAt),
        expiresOn: formatDate(a.expiresAt),
        expired: a.expired,
        emails: a.emails,
      };
    default:
      return a;
  }
}

export default async function EmployeeProfilePage({
  params,
  searchParams,
}: PageProps<"/[companySlug]/employees/[employeeId]">) {
  const { companySlug, employeeId } = await params;
  const ctx = await requireMember(companySlug);
  const e = await getEmployeeProfile(ctx, employeeId);
  if (!e) notFound();

  const sp = await searchParams;
  const visibleTabs = TABS.filter((t) => !t.full || e.access === "full");
  const requested = (Array.isArray(sp.tab) ? sp.tab[0] : sp.tab) as TabKey | undefined;
  const tab: TabKey = visibleTabs.some((t) => t.key === requested) ? requested! : "overview";
  const base = `/${ctx.companySlug}/employees/${e.id}`;
  const canEdit = can(ctx.role, "employees:write");
  const canReveal = can(ctx.role, "employees:sensitive");
  const edit = (section: string) => (canEdit ? `${base}/edit/${section}` : undefined);
  const [activity, onboarding, documents, portal] = await Promise.all([
    tab === "activity" ? employeeActivity(ctx, e.id) : [],
    e.access === "full" ? onboardingStatus(ctx, e.id) : null,
    tab === "documents" ? listDocuments(ctx.companyId, e.id) : [],
    e.access === "full" ? portalAccessStatus(ctx, e.id) : null,
  ]);
  const canInvite = canEdit && can(ctx.role, "members:invite");
  const portalCard = portal ? (
    <PortalAccessCard
      companySlug={ctx.companySlug}
      companyName={ctx.companyName}
      employeeId={e.id}
      firstName={e.firstName}
      phone={e.phone}
      access={portalView(portal)}
      canInvite={canInvite}
      canRemove={canEdit && can(ctx.role, "members:manage")}
      editHref={edit("job") ?? null}
    />
  ) : null;
  const docTarget = { companySlug: ctx.companySlug, employeeId: e.id };

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-5">
      <Link
        href={`/${ctx.companySlug}/employees`}
        className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {e.access === "full" ? "Employees" : "My team"}
      </Link>

      <header className="flex items-start gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground sm:size-16">
          {initials(e.name)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight break-words sm:text-2xl">{e.name}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {[e.designation?.name, e.branch?.name].filter(Boolean).join(" · ") ||
              "No designation yet"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="num">
              {e.employeeCode}
            </Badge>
            <EmployeeStatusBadge status={e.status} />
            {e.hasLogin ? (
              <Badge variant="outline" title="Can log in to AgenticHR">
                <KeyRound /> Has app login
              </Badge>
            ) : null}
          </div>
        </div>
      </header>

      {onboarding?.state === "submitted" && tab !== "documents" && canEdit ? (
        <Link
          href={`${base}?tab=documents`}
          className="flex min-h-11 items-center gap-3 rounded-2xl border border-review/50 bg-review/10 p-3 text-sm hover:bg-review/15"
        >
          <ClipboardCheck className="size-4 shrink-0 text-review" />
          <span>
            <span className="font-medium">{e.firstName} sent their details.</span>{" "}
            <span className="text-muted-foreground">Check them and mark verified →</span>
          </span>
        </Link>
      ) : null}

      <ProfileTabs
        active={tab}
        tabs={visibleTabs.map((t) => ({
          key: t.key,
          label: t.label,
          href: t.key === "overview" ? base : `${base}?tab=${t.key}`,
        }))}
      />

      <div key={tab} className="ahr-fade-up grid gap-4">
        {tab === "overview" ? (
          <>
            <ProfileCard title="Job" editHref={edit("job")}>
              <Field label="Designation">{e.designation?.name}</Field>
              <Field label="Department">{e.department?.name}</Field>
              <Field label="Branch">{e.branch?.name}</Field>
              <Field label="Reports to">
                {e.manager ? (
                  e.access === "full" ? (
                    <Link
                      href={`/${ctx.companySlug}/employees/${e.manager.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {e.manager.name}
                    </Link>
                  ) : (
                    e.manager.name
                  )
                ) : null}
              </Field>
              <Field label="Joined on">
                <span className="num">{formatIsoDate(e.dateOfJoining)}</span>
              </Field>
              <Field label="Employment type">{EMPLOYMENT_TYPE_LABELS[e.employmentType]}</Field>
              {e.dateOfLeaving ? (
                <Field label="Last working day">
                  <span className="num">{formatIsoDate(e.dateOfLeaving)}</span>
                </Field>
              ) : null}
            </ProfileCard>
            <ProfileCard title="Contact" editHref={edit("job")}>
              <Field label="Mobile">
                {e.phone ? (
                  <a href={`tel:+91${e.phone}`} className="num underline-offset-4 hover:underline">
                    {e.phone}
                  </a>
                ) : null}
              </Field>
              <Field label="Work email">{e.workEmail}</Field>
            </ProfileCard>
            <ProfileCard title="Shift & work mode" editHref={edit("work")}>
              <Field label="Shift">
                {e.work.shift ? (
                  <>
                    {e.work.shift.name}{" "}
                    <span className="num text-muted-foreground">
                      {e.work.shift.startTime}–{e.work.shift.endTime}
                    </span>
                    {e.work.shift.isOwn ? null : (
                      <span className="block text-xs text-muted-foreground">Company default</span>
                    )}
                  </>
                ) : null}
              </Field>
              <Field label="Works">
                {WORK_MODE_LABELS[e.work.mode].label}
                {e.work.mode === "hybrid" && e.work.wfhDays.length ? (
                  <span className="block text-xs text-muted-foreground">
                    Home on {e.work.wfhDays.map((d) => WEEKDAY_SHORT[d]).join(", ")}
                  </span>
                ) : null}
              </Field>
              <Field label="Machine ID">{e.work.biometricId ?? "Not set"}</Field>
            </ProfileCard>
            {portalCard}
            {e.directReports.length > 0 ? (
              <ProfileCard title={`Team · ${e.directReports.length}`}>
                <div className="grid gap-1 sm:col-span-2">
                  {e.directReports.map((r) => (
                    <Link
                      key={r.id}
                      href={`/${ctx.companySlug}/employees/${r.id}`}
                      className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 text-sm hover:bg-accent"
                    >
                      <span className="truncate">{r.name}</span>
                      <span className="num text-xs text-muted-foreground">{r.employeeCode}</span>
                    </Link>
                  ))}
                </div>
              </ProfileCard>
            ) : null}
          </>
        ) : null}

        {tab === "personal" && e.personal ? (
          <>
            <ProfileCard title="About" editHref={edit("personal")}>
              <Field label="Date of birth">
                {e.personal.dateOfBirth ? (
                  <span className="num">{formatIsoDate(e.personal.dateOfBirth)}</span>
                ) : null}
              </Field>
              <Field label="Gender">
                {e.personal.gender
                  ? GENDER_LABELS[e.personal.gender as keyof typeof GENDER_LABELS]
                  : null}
              </Field>
              <Field label="Personal email" wide>
                {e.personal.personalEmail}
              </Field>
            </ProfileCard>
            <ProfileCard title="Addresses" editHref={edit("personal")}>
              <Field label="Current address" wide>
                {formatAddress(e.personal.currentAddress)}
              </Field>
              <Field label="Permanent address" wide>
                {formatAddress(e.personal.permanentAddress)}
              </Field>
            </ProfileCard>
            <ProfileCard title="Emergency contact" editHref={edit("personal")}>
              <Field label="Name">
                {e.personal.emergencyContact?.name
                  ? `${e.personal.emergencyContact.name}${e.personal.emergencyContact.relation ? ` (${e.personal.emergencyContact.relation})` : ""}`
                  : null}
              </Field>
              <Field label="Mobile">
                {e.personal.emergencyContact?.phone ? (
                  <span className="num">{e.personal.emergencyContact.phone}</span>
                ) : null}
              </Field>
            </ProfileCard>
          </>
        ) : null}

        {tab === "bank-tax" && e.bank && e.statutory ? (
          <>
            {e.bank.sharedWith.length > 0 ? (
              <div
                role="alert"
                className="flex gap-3 rounded-2xl border border-review/50 bg-review/10 p-4 text-sm"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-review" />
                <p>
                  <span className="font-medium">Same bank account as </span>
                  {e.bank.sharedWith.map((o, i) => (
                    <span key={o.id}>
                      {i > 0 ? ", " : ""}
                      <Link
                        href={`/${ctx.companySlug}/employees/${o.id}?tab=bank-tax`}
                        className="underline underline-offset-4"
                      >
                        {o.name} ({o.employeeCode})
                      </Link>
                    </span>
                  ))}
                  . Please check this is correct before running payroll.
                </p>
              </div>
            ) : null}
            <ProfileCard title="Salary bank account" editHref={edit("bank")}>
              <Field label="Account number">
                {e.bank.accountLast4 ? (
                  canReveal ? (
                    <RevealValue
                      companySlug={ctx.companySlug}
                      employeeId={e.id}
                      field="bankAccount"
                      masked={`•••• ${e.bank.accountLast4}`}
                      label="account number"
                    />
                  ) : (
                    <span className="num">•••• {e.bank.accountLast4}</span>
                  )
                ) : null}
              </Field>
              <Field label="IFSC">
                {e.bank.ifsc ? <span className="num">{e.bank.ifsc}</span> : null}
              </Field>
              <Field label="Account holder">{e.bank.holderName}</Field>
              <Field label="Bank">{e.bank.bankName}</Field>
            </ProfileCard>
            <ProfileCard title="Tax & statutory IDs" editHref={edit("statutory")}>
              <Field label="PAN">
                {e.statutory.panLast4 ? (
                  canReveal ? (
                    <RevealValue
                      companySlug={ctx.companySlug}
                      employeeId={e.id}
                      field="pan"
                      masked={`••••••${e.statutory.panLast4}`}
                      label="PAN"
                    />
                  ) : (
                    <span className="num">••••••{e.statutory.panLast4}</span>
                  )
                ) : null}
              </Field>
              <Field label="Income-tax regime">
                {e.statutory.taxRegime === "old" ? "Old regime" : "New regime"}
              </Field>
              <Field label="UAN (PF)">
                {e.statutory.uan ? <span className="num">{e.statutory.uan}</span> : null}
              </Field>
              <Field label="ESI number">
                {e.statutory.esiNumber ? (
                  <span className="num">{e.statutory.esiNumber}</span>
                ) : null}
              </Field>
              <Field label="Aadhaar">
                {e.statutory.aadhaarLast4 ? (
                  <span className="num">•••• •••• {e.statutory.aadhaarLast4}</span>
                ) : null}
              </Field>
            </ProfileCard>
          </>
        ) : null}

        {tab === "documents" ? (
          <>
            {canEdit && onboarding ? (
              <OnboardingCard
                companySlug={ctx.companySlug}
                companyName={ctx.companyName}
                employeeId={e.id}
                firstName={e.firstName}
                phone={e.phone}
                state={onboarding.state}
                submittedOn={onboarding.submittedAt ? formatDate(onboarding.submittedAt) : null}
                verifiedOn={onboarding.verifiedAt ? formatDate(onboarding.verifiedAt) : null}
                lastLink={
                  onboarding.lastLink
                    ? {
                        sentTo: onboarding.lastLink.sentTo,
                        expiresOn: formatDate(onboarding.lastLink.expiresAt),
                        live: onboarding.lastLink.live,
                      }
                    : null
                }
                inviteEmail={
                  canInvite && portal?.state === "not_invited" ? portal.emails[0]! : null
                }
              />
            ) : null}
            {onboarding?.state === "verified" ? portalCard : null}
            <DocumentsPanel
              initial={documents.map((d) => ({
                ...d,
                uploadedAt: d.uploadedAt ? formatDate(d.uploadedAt) : null,
              }))}
              target={docTarget}
              types={DOCUMENT_TYPES}
              defaultType="offer_letter"
              viewHref={`${base}/documents`}
              deletable={canEdit ? "all" : "none"}
              canUpload={canEdit}
              variant="hr"
            />
          </>
        ) : null}

        {tab === "activity" ? (
          activity.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              No activity yet.
            </p>
          ) : (
            <ol className="grid gap-2">
              {activity.map((a) => {
                const section =
                  typeof a.meta?.section === "string" ? SECTION_LABELS[a.meta.section] : null;
                const label =
                  a.action === "employee.updated" && section
                    ? `Updated ${section}`
                    : a.action === "employee.sensitive_viewed"
                      ? `Viewed the full ${a.meta?.field === "pan" ? "PAN" : "bank account number"}`
                      : (ACTION_LABELS[a.action] ?? a.action);
                return (
                  <li
                    key={a.id}
                    className="flex items-start justify-between gap-3 rounded-2xl border bg-card p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{a.actorName}</span>{" "}
                      <span className="text-muted-foreground">
                        {label.charAt(0).toLowerCase() + label.slice(1)}
                      </span>
                    </span>
                    <time className="num shrink-0 text-xs text-muted-foreground">
                      {formatDate(a.at)}
                    </time>
                  </li>
                );
              })}
            </ol>
          )
        ) : null}
      </div>
    </div>
  );
}
