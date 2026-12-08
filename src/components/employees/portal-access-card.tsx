"use client";

import { KeyRound, Loader2, MailX, Send, UserPlus, UserX } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { ActionForm } from "@/components/shared/action-form";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  cancelPortalInviteAction,
  inviteToPortalAction,
  removePortalAccessAction,
} from "@/server/actions/portal-access";
import { idleState } from "@/server/actions/types";
import { ShareLinkBox } from "./share-link-box";

/** Serialisable version of PortalAccess (dates pre-formatted on the server). */
export type PortalAccessView =
  | {
      state: "active";
      email: string;
      roleLabel: string;
      isEmployeeRole: boolean;
      lastLoginOn: string | null;
    }
  | { state: "disabled"; email: string }
  | {
      state: "invited";
      email: string;
      sentOn: string;
      expiresOn: string;
      expired: boolean;
      emails: string[];
    }
  | { state: "not_invited"; emails: string[] }
  | { state: "no_email" }
  | { state: "exited" };

export function PortalAccessCard({
  companySlug,
  companyName,
  employeeId,
  firstName,
  phone,
  access,
  canInvite,
  canRemove,
  editHref,
}: {
  companySlug: string;
  companyName: string;
  employeeId: string;
  firstName: string;
  phone: string | null;
  access: PortalAccessView;
  canInvite: boolean;
  canRemove: boolean;
  /** Where HR adds an email (job section holds the work email). */
  editHref: string | null;
}) {
  const emails = access.state === "not_invited" || access.state === "invited" ? access.emails : [];
  const [email, setEmail] = useState(access.state === "invited" ? access.email : (emails[0] ?? ""));
  const [link, setLink] = useState<{ url: string; email: string } | null>(null);
  const [sending, startSend] = useTransition();
  const [cancelState, cancel] = useActionState(cancelPortalInviteAction, idleState);
  const [removeState, remove] = useActionState(removePortalAccessAction, idleState);

  function invite() {
    startSend(async () => {
      const res = await inviteToPortalAction({
        companySlug,
        employeeId,
        email: email || undefined,
      });
      if (!res.ok) return void toast.error(res.message);
      if (res.result === "linked") {
        toast.success(`Linked to ${firstName}'s existing login (${res.email})`);
        return;
      }
      setLink({ url: res.url, email: res.email });
      toast.success(`Login invite emailed to ${res.email}`);
    });
  }

  const hidden = (
    <>
      <input type="hidden" name="companySlug" value={companySlug} />
      <input type="hidden" name="employeeId" value={employeeId} />
    </>
  );

  let icon = <KeyRound className="mt-0.5 size-5 shrink-0 text-muted-foreground" />;
  let title: string;
  let body: React.ReactNode;
  switch (access.state) {
    case "active":
      icon = <KeyRound className="mt-0.5 size-5 shrink-0 text-positive" />;
      title = "Can log in";
      body = (
        <>
          Logs in as <b className="break-all">{access.email}</b>
          {access.isEmployeeRole ? null : ` (${access.roleLabel})`}.{" "}
          {access.lastLoginOn ? `Last login ${access.lastLoginOn}.` : null}
        </>
      );
      break;
    case "disabled":
      icon = <UserX className="mt-0.5 size-5 shrink-0 text-muted-foreground" />;
      title = "Login switched off";
      body = (
        <>
          {access.email ? <b className="break-all">{access.email}</b> : "Their login"} was removed
          in{" "}
          <Link href={`/${companySlug}/settings/members`} className="underline underline-offset-4">
            Settings → Members
          </Link>
          .
        </>
      );
      break;
    case "invited":
      icon = <Send className="mt-0.5 size-5 shrink-0 text-review" />;
      title = access.expired ? "Login invite expired" : "Login invite sent";
      body = access.expired ? (
        <>
          The invite to <b className="break-all">{access.email}</b> expired on {access.expiresOn}.
          Send a new one.
        </>
      ) : (
        <>
          Sent to <b className="break-all">{access.email}</b> on {access.sentOn}; works until{" "}
          {access.expiresOn}. They sign up with this email to see their payslips and attendance.
        </>
      );
      break;
    case "not_invited":
      title = "No login yet";
      body = `Invite ${firstName} to set up a login: they'll see their payslips, mark attendance and keep their details up to date from their phone.`;
      break;
    case "no_email":
      icon = <MailX className="mt-0.5 size-5 shrink-0 text-muted-foreground" />;
      title = "No login yet";
      body = (
        <>
          Add a work or personal email for {firstName} to invite them.{" "}
          {editHref && canInvite ? (
            <Link href={editHref} className="underline underline-offset-4">
              Add an email
            </Link>
          ) : null}
        </>
      );
      break;
    case "exited":
      icon = <UserX className="mt-0.5 size-5 shrink-0 text-muted-foreground" />;
      title = "No login";
      body = `${firstName} has left, so they can't be given a login.`;
      break;
  }

  const showInvite = canInvite && (access.state === "not_invited" || access.state === "invited");

  return (
    <section
      aria-labelledby="portal-heading"
      className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        {icon}
        <div className="min-w-0">
          <h2 id="portal-heading" className="font-medium">
            <span className="text-muted-foreground">Portal access · </span>
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{body}</p>
        </div>
      </div>

      {link ? (
        <ShareLinkBox
          url={link.url}
          intro={`Emailed to ${link.email}. You can also share it:`}
          phone={phone}
          whatsappText={`Hi ${firstName}, set up your ${companyName} login on AgenticHR to see your payslips and attendance. Sign up with ${link.email} here (valid for 7 days): ${link.url}`}
        />
      ) : null}

      {showInvite ? (
        <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
          {emails.length > 1 ? (
            <div className="grid gap-1.5 sm:min-w-64">
              <Label htmlFor={`portal-email-${employeeId}`}>Send the invite to</Label>
              <NativeSelect
                id={`portal-email-${employeeId}`}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              >
                {emails.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={access.state === "invited" && !access.expired ? "outline" : "default"}
              onClick={invite}
              disabled={sending}
            >
              {sending ? <Loader2 className="animate-spin" /> : <UserPlus />}
              {access.state === "invited" ? "Send a new invite" : "Invite to log in"}
            </Button>
            {access.state === "invited" && !access.expired ? (
              <ActionForm action={cancel}>
                {hidden}
                <SubmitButton variant="ghost">Cancel invite</SubmitButton>
              </ActionForm>
            ) : null}
          </div>
        </div>
      ) : null}

      {access.state === "active" && canRemove && access.isEmployeeRole ? (
        <ActionForm
          action={(fd) => {
            if (
              confirm(
                `Switch off ${firstName}'s login? Their records stay; you can invite them again later.`,
              )
            ) {
              remove(fd);
            }
          }}
        >
          {hidden}
          <SubmitButton variant="outline">
            <UserX /> Switch off login
          </SubmitButton>
        </ActionForm>
      ) : null}

      <FormMessage status={cancelState.status} message={cancelState.message} />
      <FormMessage status={removeState.status} message={removeState.message} />
    </section>
  );
}
