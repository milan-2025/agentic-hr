import { LinkIcon } from "lucide-react";
import type { Metadata } from "next";
import { DocumentsPanel } from "@/components/documents/documents-panel";
import { OnboardingForm } from "@/components/onboarding/onboarding-form";
import { Logo } from "@/components/shared/logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { ONBOARDING_DOCUMENT_TYPES } from "@/lib/documents/rules";
import { consentNotice } from "@/lib/employees/consent";
import { formatDate } from "@/lib/format";
import { listDocuments } from "@/server/services/documents";
import { openOnboardingLink } from "@/server/services/onboarding";

// The token is a secret: never index this page or leak it in the Referer header.
export const metadata: Metadata = {
  title: "Your joining details",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function OnboardPage({ params }: PageProps<"/onboard/[token]">) {
  const { token } = await params;
  const s = await openOnboardingLink(token);

  return (
    <div className="mx-auto grid min-h-dvh w-full max-w-2xl content-start gap-5 px-4 py-4 sm:px-6">
      <div className="flex items-center justify-between">
        <Logo href={null} />
        <ThemeToggle />
      </div>

      {!s ? (
        <div className="ahr-fade-up mt-10 grid place-items-center gap-3 rounded-2xl border bg-card p-8 text-center">
          <LinkIcon className="size-10 text-muted-foreground" />
          <h1 className="text-xl font-semibold">This link isn&apos;t active anymore</h1>
          <p className="max-w-sm text-sm text-muted-foreground">
            It may have expired, or your details were already sent. If you need to add or change
            something, ask your HR team for a new link.
          </p>
        </div>
      ) : (
        <OnboardingBody token={token} session={s} />
      )}
    </div>
  );
}

async function OnboardingBody({
  token,
  session: s,
}: {
  token: string;
  session: NonNullable<Awaited<ReturnType<typeof openOnboardingLink>>>;
}) {
  const docs = (await listDocuments(s.companyId, s.employeeId)).filter(
    (d) => d.source === "onboarding",
  );
  const target = { token };

  return (
    <>
      <header className="ahr-fade-up">
        <p className="text-sm text-muted-foreground">{s.companyName}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Welcome, {s.firstName}! 👋</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Please fill in your details so we can set up your salary, PF and tax. It takes about 5
          minutes. Keep your PAN card and bank passbook handy. This link works once and is valid
          until <span className="num">{formatDate(s.expiresAt)}</span>.
        </p>
      </header>

      <OnboardingForm
        token={token}
        firstName={s.firstName}
        companyName={s.companyName}
        prefill={s.prefill}
        consent={consentNotice(s.companyName)}
        documents={
          <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
            <div>
              <h2 className="font-medium">Documents</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                A clear phone photo is fine. Upload one at a time; you can add more before sending.
              </p>
            </div>
            <DocumentsPanel
              initial={docs.map((d) => ({
                ...d,
                uploadedAt: d.uploadedAt ? formatDate(d.uploadedAt) : null,
              }))}
              target={target}
              types={[...ONBOARDING_DOCUMENT_TYPES, "other"]}
              deletable="onboarding"
              canUpload
              variant="onboarding"
            />
          </section>
        }
      />
    </>
  );
}
