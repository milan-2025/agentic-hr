import "server-only";
import { env } from "@/lib/env";

export type EmailMessage = { to: string; subject: string; html: string; text: string };

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

/** "AgenticHR <no-reply@x.com>" → { name, email }; a bare address is also accepted. */
export function parseSender(from: string): { name?: string; email: string } {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<\s*([^>\s]+)\s*>\s*$/.exec(from);
  if (m?.[2]) return m[1]?.trim() ? { name: m[1].trim(), email: m[2] } : { email: m[2] };
  return { email: from.trim() };
}

/**
 * Reserved domains that can never receive mail (RFC 2606/6761), e.g. the demo company's
 * `@demo-motors.test` people. Sending would only bounce and hurt the sender reputation.
 */
export function isUndeliverable(address: string): boolean {
  const domain = address.split("@").pop()?.toLowerCase() ?? "";
  return (
    /(^|\.)(test|example|invalid|localhost)$/.test(domain) ||
    /^example\.(com|net|org)$/.test(domain)
  );
}

function printEmail(msg: EmailMessage, reason: string): void {
  console.info(
    `\n──── 📧 EMAIL NOT SENT (${reason}) ────\nTo: ${msg.to}\nSubject: ${msg.subject}\n\n${msg.text}\n──────────────────────────────────────────\n`,
  );
}

/**
 * Sends transactional email via Brevo. Without BREVO_API_KEY (dev/test only; production
 * throws), the email is printed to the server console so flows can be tested locally.
 * The sender (EMAIL_FROM) must be a verified sender or domain in your Brevo account.
 */
export async function sendEmail(msg: EmailMessage): Promise<void> {
  const e = env();
  if (!e.BREVO_API_KEY) {
    if (e.NODE_ENV === "production") {
      throw new Error("BREVO_API_KEY is required to send email in production.");
    }
    return printEmail(msg, "no BREVO_API_KEY");
  }
  if (isUndeliverable(msg.to)) return printEmail(msg, "reserved test domain");

  const res = await fetch(BREVO_ENDPOINT, {
    method: "POST",
    headers: {
      "api-key": e.BREVO_API_KEY,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: parseSender(e.EMAIL_FROM),
      to: [{ email: msg.to }],
      subject: msg.subject,
      htmlContent: msg.html,
      textContent: msg.text,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    // Brevo returns { code, message }. Never log the API key or the email body.
    const detail = await res.text().catch(() => "");
    throw new Error(`Email send failed (Brevo ${res.status}): ${detail.slice(0, 300)}`);
  }
}
