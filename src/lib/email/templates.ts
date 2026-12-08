import type { EmailMessage } from "./send";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(title: string, body: string, cta?: { label: string; url: string }): string {
  const button = cta
    ? `<p style="margin:28px 0"><a href="${esc(cta.url)}" style="background:#C6F432;color:#0B0D17;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block">${esc(cta.label)}</a></p>
       <p style="color:#6b7280;font-size:12px">Or paste this link into your browser:<br><span style="word-break:break-all">${esc(cta.url)}</span></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#0B0D17">
  <div style="max-width:480px;margin:0 auto;padding:32px 20px">
    <p style="font-weight:700;font-size:18px;margin:0 0 24px">Agentic<span style="color:#4d7c0f">HR</span></p>
    <div style="background:#fff;border:1px solid #e1e4ec;border-radius:16px;padding:28px">
      <h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
      ${body}
      ${button}
    </div>
    <p style="color:#9ca3af;font-size:12px;margin-top:20px">If you didn't expect this email, you can safely ignore it.</p>
  </div></body></html>`;
}

export function verifyEmailMessage(to: string, name: string, url: string): EmailMessage {
  return {
    to,
    subject: "Verify your email for AgenticHR",
    html: layout(
      "Confirm your email",
      `<p>Hi ${esc(name)}, please confirm this is your email address. The link works for 24 hours.</p>`,
      { label: "Verify email", url },
    ),
    text: `Hi ${name},\n\nConfirm your email for AgenticHR (link valid for 24 hours):\n${url}\n`,
  };
}

export function resetPasswordMessage(to: string, url: string): EmailMessage {
  return {
    to,
    subject: "Reset your AgenticHR password",
    html: layout(
      "Reset your password",
      `<p>We received a request to reset your password. The link works for 1 hour and can be used once.</p>`,
      { label: "Choose a new password", url },
    ),
    text: `Reset your AgenticHR password (link valid for 1 hour):\n${url}\n`,
  };
}

export function accountExistsMessage(to: string, loginUrl: string): EmailMessage {
  return {
    to,
    subject: "You already have an AgenticHR account",
    html: layout(
      "You already have an account",
      `<p>Someone (hopefully you) tried to sign up with this email. You can log in, or reset your password if you've forgotten it.</p>`,
      { label: "Log in", url: loginUrl },
    ),
    text: `You already have an AgenticHR account. Log in here: ${loginUrl}\n`,
  };
}

export function inviteMessage(
  to: string,
  inviterName: string,
  companyName: string,
  roleLabel: string,
  url: string,
): EmailMessage {
  return {
    to,
    subject: `${inviterName} invited you to ${companyName} on AgenticHR`,
    html: layout(
      `Join ${companyName}`,
      `<p>${esc(inviterName)} invited you to join <b>${esc(companyName)}</b> on AgenticHR as <b>${esc(roleLabel)}</b>. The invite works for 7 days.</p>`,
      { label: "Accept invite", url },
    ),
    text: `${inviterName} invited you to join ${companyName} on AgenticHR as ${roleLabel}.\nAccept (valid 7 days): ${url}\n`,
  };
}

/** Invite for an employee to their own self-service login (payslips, attendance, sales). */
export function portalInviteMessage(
  to: string,
  firstName: string,
  companyName: string,
  url: string,
): EmailMessage {
  return {
    to,
    subject: `${companyName}: set up your AgenticHR login`,
    html: layout(
      `Your ${companyName} login`,
      `<p>Hi ${esc(firstName)}, ${esc(companyName)} uses AgenticHR for salary, attendance and leave. Set up your login to see your payslips, check in from your phone and keep your details up to date. The link works for 7 days.</p>`,
      { label: "Set up my login", url },
    ),
    text: `Hi ${firstName}, set up your ${companyName} login on AgenticHR to see your payslips and attendance.
Set up (valid 7 days): ${url}
`,
  };
}

export function onboardingMessage(
  to: string,
  firstName: string,
  companyName: string,
  url: string,
): EmailMessage {
  return {
    to,
    subject: `${companyName}: please fill in your joining details`,
    html: layout(
      `Welcome to ${companyName}`,
      `<p>Hi ${esc(firstName)}, please fill in your personal, bank and tax details and upload your documents for HR. It takes about 10 minutes and works on your phone. The link works for 7 days.</p>`,
      { label: "Fill in my details", url },
    ),
    text: `Hi ${firstName},\n\nWelcome to ${companyName}. Please fill in your joining details (link valid for 7 days):\n${url}\n`,
  };
}
