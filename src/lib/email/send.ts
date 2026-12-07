import "server-only";
import { Resend } from "resend";
import { env } from "@/lib/env";

export type EmailMessage = { to: string; subject: string; html: string; text: string };

let client: Resend | undefined;

/**
 * Sends via Resend. Without RESEND_API_KEY (dev/test only; production throws),
 * the email is printed to the server console so flows can be tested locally.
 */
export async function sendEmail(msg: EmailMessage): Promise<void> {
  const e = env();
  if (!e.RESEND_API_KEY) {
    if (e.NODE_ENV === "production")
      throw new Error("RESEND_API_KEY is required to send email in production.");
    console.info(
      `\n──── 📧 DEV EMAIL (no RESEND_API_KEY) ────\nTo: ${msg.to}\nSubject: ${msg.subject}\n\n${msg.text}\n──────────────────────────────────────────\n`,
    );
    return;
  }
  client ??= new Resend(e.RESEND_API_KEY);
  const { error } = await client.emails.send({
    from: e.EMAIL_FROM,
    to: msg.to,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
  });
  if (error) throw new Error(`Email send failed: ${error.message}`);
}
