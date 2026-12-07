import { beforeAll, describe, expect, it, vi } from "vitest";
import { consumeAuthToken, issueAuthToken, TOKEN_TTL_MS } from "@/lib/auth/tokens";
import { Account, User } from "@/lib/db/models";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  delete process.env.BREVO_API_KEY;
});

// Capture outgoing emails instead of printing them.
const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => {
    sent.push(m);
  },
}));

const svc = await import("@/server/services/auth");

function tokenFrom(text: string): string {
  const m = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!m?.[1]) throw new Error("no token in email");
  return m[1];
}

describe("auth tokens", () => {
  it("are single-use", async () => {
    const u = await User.create({ email: "a@x.com", name: "A" });
    const raw = await issueAuthToken(u._id, "verify_email");
    expect(String(await consumeAuthToken(raw, "verify_email"))).toBe(String(u._id));
    expect(await consumeAuthToken(raw, "verify_email")).toBeNull();
  });

  it("expire", async () => {
    const u = await User.create({ email: "a@x.com", name: "A" });
    const t0 = new Date("2026-12-01T00:00:00Z");
    const raw = await issueAuthToken(u._id, "reset_password", t0);
    const later = new Date(t0.getTime() + TOKEN_TTL_MS.reset_password + 1);
    expect(await consumeAuthToken(raw, "reset_password", later)).toBeNull();
  });

  it("can't be used for a different purpose", async () => {
    const u = await User.create({ email: "a@x.com", name: "A" });
    const raw = await issueAuthToken(u._id, "verify_email");
    expect(await consumeAuthToken(raw, "reset_password")).toBeNull();
  });

  it("issuing a new token invalidates the previous one", async () => {
    const u = await User.create({ email: "a@x.com", name: "A" });
    const first = await issueAuthToken(u._id, "reset_password");
    await issueAuthToken(u._id, "reset_password");
    expect(await consumeAuthToken(first, "reset_password")).toBeNull();
  });
});

describe("email + password flow", () => {
  it("signup → cannot log in until verified → verify → log in", async () => {
    sent.length = 0;
    await svc.registerUser({ name: "Ravi", email: "Ravi@Dealer.in", password: "correct-horse" });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("ravi@dealer.in");

    expect(await svc.checkCredentials("ravi@dealer.in", "correct-horse")).toEqual({
      ok: false,
      reason: "unverified",
    });

    expect(await svc.verifyEmailToken(tokenFrom(sent[0]!.text))).toBe(true);
    const res = await svc.checkCredentials("RAVI@dealer.in", "correct-horse");
    expect(res.ok).toBe(true);
  });

  it("wrong password and unknown email give the same answer", async () => {
    await User.create({ email: "a@x.com", name: "A", emailVerifiedAt: new Date() });
    expect(await svc.checkCredentials("a@x.com", "nope")).toEqual({ ok: false, reason: "invalid" });
    expect(await svc.checkCredentials("ghost@x.com", "nope")).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("signing up with an existing verified email doesn't create a duplicate", async () => {
    sent.length = 0;
    await User.create({ email: "a@x.com", name: "A", emailVerifiedAt: new Date() });
    await svc.registerUser({ name: "Imposter", email: "a@x.com", password: "whatever123" });
    expect(await User.countDocuments({ email: "a@x.com" })).toBe(1);
    expect(sent[0]?.subject).toMatch(/already have/);
  });

  it("password reset works once and sets the new password", async () => {
    sent.length = 0;
    await svc.registerUser({ name: "B", email: "b@x.com", password: "old-password" });
    await svc.verifyEmailToken(tokenFrom(sent[0]!.text));
    await svc.requestPasswordReset("b@x.com");
    const token = tokenFrom(sent[1]!.text);
    expect(await svc.resetPassword(token, "new-password")).toBe(true);
    expect(await svc.resetPassword(token, "again-password")).toBe(false);
    expect((await svc.checkCredentials("b@x.com", "new-password")).ok).toBe(true);
    expect((await svc.checkCredentials("b@x.com", "old-password")).ok).toBe(false);
  });

  it("disabled users cannot log in", async () => {
    sent.length = 0;
    await svc.registerUser({ name: "C", email: "c@x.com", password: "password1" });
    await svc.verifyEmailToken(tokenFrom(sent[0]!.text));
    await User.updateOne({ email: "c@x.com" }, { disabledAt: new Date() });
    expect(await svc.checkCredentials("c@x.com", "password1")).toEqual({
      ok: false,
      reason: "disabled",
    });
  });
});

describe("Google sign-in linking", () => {
  const base = { sub: "g-123", name: "Priya", image: undefined };

  it("refuses an unverified Google email", async () => {
    const res = await svc.resolveGoogleUser({ ...base, email: "p@x.com", emailVerified: false });
    expect(res).toEqual({ ok: false, reason: "GoogleEmailNotVerified" });
    expect(await User.countDocuments()).toBe(0);
  });

  it("links to an existing account with the same verified email", async () => {
    const existing = await User.create({ email: "p@x.com", name: "Priya" });
    const res = await svc.resolveGoogleUser({ ...base, email: "P@x.com", emailVerified: true });
    expect(res.ok && String(res.userId)).toBe(String(existing._id));
    expect(await Account.countDocuments({ userId: existing._id })).toBe(1);
    // Google proved the email, so the account is now verified.
    expect((await User.findById(existing._id))?.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it("creates a new verified user when the email is new", async () => {
    const res = await svc.resolveGoogleUser({ ...base, email: "new@x.com", emailVerified: true });
    expect(res.ok).toBe(true);
    const u = await User.findOne({ email: "new@x.com" });
    expect(u?.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it("uses the linked account on later sign-ins, even if the Google email changed", async () => {
    const first = await svc.resolveGoogleUser({ ...base, email: "p@x.com", emailVerified: true });
    const again = await svc.resolveGoogleUser({
      ...base,
      email: "other@x.com",
      emailVerified: true,
    });
    expect(first.ok && again.ok && String(again.userId)).toBe(first.ok && String(first.userId));
    expect(await User.countDocuments()).toBe(1);
  });
});

describe("login rate limiting", () => {
  async function verifiedUser(email: string, password: string) {
    const { hashPassword } = await import("@/lib/auth/password");
    await User.create({
      email,
      name: "U",
      emailVerifiedAt: new Date(),
      passwordHash: await hashPassword(password),
    });
  }

  it("successful logins from one shared IP never hit the limit", async () => {
    await verifiedUser("staff@dealer.in", "right-pass");
    for (let i = 0; i < 15; i++) {
      const res = await svc.attemptPasswordLogin("staff@dealer.in", "right-pass", "10.0.0.1");
      expect(res.ok).toBe(true);
    }
  });

  it("locks an email after 10 failed attempts, even with the right password", async () => {
    await verifiedUser("target@dealer.in", "right-pass");
    for (let i = 0; i < 10; i++) {
      const res = await svc.attemptPasswordLogin("target@dealer.in", "guess", `10.0.1.${i}`);
      expect(res).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await svc.attemptPasswordLogin("target@dealer.in", "right-pass", "10.0.9.9")).toEqual({
      ok: false,
      reason: "rate_limited",
    });
    // Other accounts are unaffected.
    await verifiedUser("other@dealer.in", "right-pass");
    expect((await svc.attemptPasswordLogin("other@dealer.in", "right-pass", "10.0.9.9")).ok).toBe(
      true,
    );
  });

  it("locks an IP after 100 failed attempts across many emails", async () => {
    const { recordAttempt } = await import("@/lib/rate-limit");
    for (let i = 0; i < 100; i++) await recordAttempt("loginIp", "ip:10.0.2.1");
    await verifiedUser("fine@dealer.in", "right-pass");
    expect(await svc.attemptPasswordLogin("fine@dealer.in", "right-pass", "10.0.2.1")).toEqual({
      ok: false,
      reason: "rate_limited",
    });
    expect((await svc.attemptPasswordLogin("fine@dealer.in", "right-pass", "10.0.2.2")).ok).toBe(
      true,
    );
  });
});
