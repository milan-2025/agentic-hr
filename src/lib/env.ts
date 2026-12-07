import "server-only";
import { z } from "zod";

/**
 * Server environment, validated with Zod on first use (not at import time, so `next build`
 * works without secrets). Missing optional integrations degrade gracefully:
 * - no GOOGLE_* → "Continue with Google" is hidden
 * - no BREVO_API_KEY → emails are printed to the server console in dev; sending fails in production
 */
const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  MONGODB_DB: z.string().default("agentichr"),
  NEXTAUTH_URL: z.url().default("http://localhost:3000"),
  NEXTAUTH_SECRET: z.string().min(32, "NEXTAUTH_SECRET must be at least 32 characters"),
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  BREVO_API_KEY: optional,
  EMAIL_FROM: z.string().default("AgenticHR <no-reply@agentichr.local>"),
  ANTHROPIC_API_KEY: optional,
  AI_MODEL: optional,
  /** base64 of 32 random bytes; encrypts PAN/bank details. Losing it makes them unreadable. */
  FIELD_ENCRYPTION_KEY: optional,
  R2_ACCOUNT_ID: optional,
  R2_BUCKET: optional,
  R2_ACCESS_KEY_ID: optional,
  R2_SECRET_ACCESS_KEY: optional,
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${issues.join("\n")}\nSee .env.example.`);
  }
  cached = parsed.data;
  return cached;
}

export function googleEnabled(): boolean {
  const e = env();
  return Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
}
