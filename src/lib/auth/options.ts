import "server-only";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider, { type GoogleProfile } from "next-auth/providers/google";
import { z } from "zod";
import { env, googleEnabled } from "@/lib/env";
import { connectDb } from "@/lib/db/connect";
import { rateLimit } from "@/lib/rate-limit";
import {
  checkCredentials,
  resolveGoogleUser,
  userIdForGoogleAccount,
} from "@/server/services/auth";

/** Error codes surfaced to the login page (as `?error=` or signIn().error). */
export const AUTH_ERRORS = {
  EmailNotVerified: "EmailNotVerified",
  RateLimited: "RateLimited",
  AccountDisabled: "AccountDisabled",
  GoogleEmailNotVerified: "GoogleEmailNotVerified",
} as const;

const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

let cached: NextAuthOptions | undefined;

export function getAuthOptions(): NextAuthOptions {
  if (cached) return cached;
  const e = env();

  const providers: NextAuthOptions["providers"] = [
    CredentialsProvider({
      name: "Email",
      credentials: { email: { type: "email" }, password: { type: "password" } },
      async authorize(raw, req) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;

        await connectDb();
        const fwd = req.headers?.["x-forwarded-for"];
        const ip = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim() ?? "unknown";
        const [byEmail, byIp] = await Promise.all([
          rateLimit("login", `email:${email}`),
          rateLimit("login", `ip:${ip}`),
        ]);
        if (!byEmail || !byIp) throw new Error(AUTH_ERRORS.RateLimited);

        const res = await checkCredentials(email, password);
        if (res.ok) return res.user;
        if (res.reason === "unverified") throw new Error(AUTH_ERRORS.EmailNotVerified);
        if (res.reason === "disabled") throw new Error(AUTH_ERRORS.AccountDisabled);
        return null; // → "CredentialsSignin"
      },
    }),
  ];

  if (googleEnabled()) {
    providers.push(
      GoogleProvider({
        clientId: e.GOOGLE_CLIENT_ID!,
        clientSecret: e.GOOGLE_CLIENT_SECRET!,
      }),
    );
  }

  cached = {
    secret: e.NEXTAUTH_SECRET,
    session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
    pages: { signIn: "/login", error: "/login" },
    providers,
    callbacks: {
      async signIn({ account, profile }) {
        if (account?.provider !== "google") return true;
        const g = profile as GoogleProfile | undefined;
        if (!g?.sub) return `/login?error=${AUTH_ERRORS.GoogleEmailNotVerified}`;
        const res = await resolveGoogleUser({
          sub: g.sub,
          email: g.email,
          emailVerified: g.email_verified === true,
          name: g.name,
          image: g.picture,
        });
        return res.ok ? true : `/login?error=${res.reason}`;
      },
      async jwt({ token, user, account }) {
        if (account?.provider === "credentials" && user) token.uid = user.id;
        if (account?.provider === "google") {
          token.uid = (await userIdForGoogleAccount(account.providerAccountId)) ?? undefined;
        }
        return token;
      },
      async session({ session, token }) {
        if (token.uid) session.user = { ...session.user, id: token.uid };
        return session;
      },
    },
  };
  return cached;
}
