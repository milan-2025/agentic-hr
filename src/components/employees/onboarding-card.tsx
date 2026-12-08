"use client";

import { Loader2, Send, ShieldCheck, UserPlus } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { ActionForm } from "@/components/shared/action-form";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { ShareLinkBox } from "./share-link-box";
import { sendOnboardingLinkAction, verifyOnboardingAction } from "@/server/actions/onboarding";
import { idleState } from "@/server/actions/types";

export type OnboardingCardProps = {
  companySlug: string;
  companyName: string;
  employeeId: string;
  firstName: string;
  phone: string | null;
  state: "not_sent" | "sent" | "submitted" | "verified";
  /** Pre-formatted on the server (DD MMM YYYY). */
  submittedOn: string | null;
  verifiedOn: string | null;
  lastLink: { sentTo: string | null; expiresOn: string; live: boolean } | null;
  /** Email a portal invite would go to, when they have no login yet and HR may invite. */
  inviteEmail: string | null;
};

const COPY: Record<OnboardingCardProps["state"], { title: string; body: string }> = {
  not_sent: {
    title: "Ask them to fill in their details",
    body: "Send a one-time link. They add their address, emergency contact, PAN, bank account and documents from their phone; no login needed.",
  },
  sent: {
    title: "Waiting for their details",
    body: "The link works once and expires after 7 days. Sending a new link stops the old one.",
  },
  submitted: {
    title: "Details received: please check them",
    body: "Look through the Personal and Bank & tax tabs and the documents below. When everything is right, mark it verified.",
  },
  verified: {
    title: "Details verified",
    body: "HR has checked this employee's details and documents.",
  },
};

export function OnboardingCard(p: OnboardingCardProps) {
  const [link, setLink] = useState<{ url: string; emailedTo: string | null } | null>(null);
  const [sending, startSend] = useTransition();
  const [verifyState, verify] = useActionState(verifyOnboardingAction, idleState);
  const text = COPY[p.state];

  function send() {
    startSend(async () => {
      const res = await sendOnboardingLinkAction({
        companySlug: p.companySlug,
        employeeId: p.employeeId,
      });
      if (!res.ok) return void toast.error(res.message);
      setLink({ url: res.url, emailedTo: res.emailedTo });
      toast.success(res.emailedTo ? `Link emailed to ${res.emailedTo}` : "Link created");
    });
  }

  return (
    <section
      className={
        p.state === "submitted"
          ? "grid gap-3 rounded-2xl border border-review/50 bg-review/10 p-4 sm:p-5"
          : "grid gap-3 rounded-2xl border bg-card p-4 sm:p-5"
      }
    >
      <div className="flex items-start gap-3">
        {p.state === "verified" ? (
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-positive" />
        ) : (
          <Send className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0">
          <h2 className="font-medium">{text.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{text.body}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {p.state === "verified" && p.verifiedOn ? `Verified on ${p.verifiedOn}` : null}
            {p.state === "submitted" && p.submittedOn ? `Submitted on ${p.submittedOn}` : null}
            {p.state === "sent" && p.lastLink
              ? p.lastLink.live
                ? `Link ${p.lastLink.sentTo ? `sent to ${p.lastLink.sentTo}, ` : ""}valid until ${p.lastLink.expiresOn}`
                : "The last link has expired. Send a new one."
              : null}
          </p>
        </div>
      </div>

      {link ? (
        <ShareLinkBox
          url={link.url}
          intro={
            link.emailedTo
              ? `Emailed to ${link.emailedTo}. You can also share it:`
              : "No email on file. Share this link with them:"
          }
          phone={p.phone}
          whatsappText={`Hi ${p.firstName}, please fill in your joining details for ${p.companyName} here (works once, valid for 7 days): ${link.url}`}
        />
      ) : null}

      <div className="flex flex-wrap gap-2">
        {p.state === "submitted" ? (
          <ActionForm action={verify} className="grid w-full gap-3">
            <input type="hidden" name="companySlug" value={p.companySlug} />
            <input type="hidden" name="employeeId" value={p.employeeId} />
            {p.inviteEmail ? (
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border bg-background p-3 text-sm">
                <input
                  type="checkbox"
                  name="invite"
                  defaultChecked
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-medium">
                    <UserPlus className="size-4" /> Also invite {p.firstName} to log in
                  </span>
                  <span className="block break-words text-muted-foreground">
                    We&apos;ll email {p.inviteEmail} a link to set up their login, so they can see
                    payslips and mark attendance.
                  </span>
                </span>
              </label>
            ) : null}
            <SubmitButton className="w-fit">
              <ShieldCheck /> Mark verified
            </SubmitButton>
          </ActionForm>
        ) : null}
        {p.state !== "verified" ? (
          <Button
            type="button"
            variant={p.state === "not_sent" ? "default" : "outline"}
            onClick={send}
            disabled={sending}
          >
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
            {p.state === "not_sent" ? "Send onboarding link" : "Send a new link"}
          </Button>
        ) : null}
      </div>
      <FormMessage status={verifyState.status} message={verifyState.message} />
    </section>
  );
}
