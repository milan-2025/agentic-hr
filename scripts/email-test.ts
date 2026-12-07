/**
 * Sends one test email through the real email path: `pnpm email:test you@example.com`
 * Uses BREVO_API_KEY + EMAIL_FROM from .env.local.
 */
import { sendEmail } from "@/lib/email/send";
import { verifyEmailMessage } from "@/lib/email/templates";

async function main() {
  const to = process.argv[2];
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    throw new Error("Usage: pnpm email:test you@example.com");
  }
  if (!process.env.BREVO_API_KEY) throw new Error("BREVO_API_KEY is not set in .env.local");
  const base = process.env.NEXTAUTH_URL ?? "http://localhost:3000";
  const msg = verifyEmailMessage(
    to,
    "there",
    `${base}/verify-email?token=TEST-ONLY-NOT-A-REAL-TOKEN`,
  );
  await sendEmail({ ...msg, subject: `[Test] ${msg.subject}` });
  console.log(`Sent test email to ${to}. Check the inbox (and the spam folder).`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
