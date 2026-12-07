import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { appendAudit, writeAudit } from "@/lib/audit";
import { connectDb } from "@/lib/db/connect";
import { Company, Employee, OnboardingLink } from "@/lib/db/models";
import { withTransaction } from "@/lib/db/transaction";
import { sendEmail } from "@/lib/email/send";
import { onboardingMessage } from "@/lib/email/templates";
import { CONSENT_VERSION } from "@/lib/employees/consent";
import { INDEX_SCOPE } from "@/lib/employees/constants";
import type { OnboardingSubmitInput } from "@/lib/employees/onboarding-schema";
import { env } from "@/lib/env";
import type { TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";
import { assertPanUnique, seal } from "./employees";

export const ONBOARDING_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

function oid(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new DomainError("Employee not found.");
  return new Types.ObjectId(id);
}

export function onboardingUrl(raw: string): string {
  return new URL(`/onboard/${raw}`, env().NEXTAUTH_URL).toString();
}

/**
 * Creates a new one-time link for an employee (older links stop working). Emails it when
 * an address is known; HR can also copy it or share it on WhatsApp.
 */
export async function createOnboardingLink(
  ctx: TenantContext,
  employeeId: string,
  now: Date = new Date(),
): Promise<{ url: string; emailedTo: string | null; expiresAt: Date }> {
  await connectDb();
  const _id = oid(employeeId);
  const employee = await Employee.findOne({ companyId: ctx.companyId, _id }).lean();
  if (!employee) throw new DomainError("Employee not found.");
  if (employee.status === "exited") throw new DomainError("This person has left the company.");
  if (employee.onboarding?.state === "verified") {
    throw new DomainError("This employee's details are already verified.");
  }

  const raw = randomBytes(32).toString("base64url");
  const email = employee.personalEmail ?? employee.workEmail ?? null;
  const expiresAt = new Date(now.getTime() + ONBOARDING_LINK_TTL_MS);
  await withTransaction(async (session) => {
    await OnboardingLink.updateMany(
      { companyId: ctx.companyId, employeeId: _id, revokedAt: null, submittedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    await new OnboardingLink({
      companyId: ctx.companyId,
      createdBy: ctx.userId,
      employeeId: _id,
      tokenHash: hashToken(raw),
      sentTo: email,
      expiresAt,
    }).save({ session });
    await Employee.updateOne(
      { companyId: ctx.companyId, _id },
      { $set: { "onboarding.state": "sent" } },
      { session },
    );
    await writeAudit(
      ctx,
      {
        action: "onboarding.link_sent",
        entityType: "employee",
        entityId: employeeId,
        meta: { emailed: Boolean(email) },
      },
      { session },
    );
  });
  const url = onboardingUrl(raw);
  if (email) await sendEmail(onboardingMessage(email, employee.firstName, ctx.companyName, url));
  return { url, emailedTo: email, expiresAt };
}

export type OnboardingSession = {
  linkId: Types.ObjectId;
  companyId: Types.ObjectId;
  companyName: string;
  employeeId: string;
  firstName: string;
  expiresAt: Date;
  /** Pre-fill: what HR already entered (never PAN / bank numbers). */
  prefill: {
    dateOfBirth: string | null;
    personalEmail: string | null;
    uan: string | null;
    esiNumber: string | null;
    aadhaarLast4: string | null;
    taxRegime: "new" | "old";
    panSaved: boolean;
    bankSaved: boolean;
  };
};

/** The employee behind a live link, or null if it's unknown, expired, used or revoked. */
export async function openOnboardingLink(
  raw: string,
  now: Date = new Date(),
): Promise<OnboardingSession | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(raw)) return null;
  await connectDb();
  const link = await OnboardingLink.findOne({ tokenHash: hashToken(raw) })
    .setOptions({ skipTenantGuard: true }) // looked up by secret token, then scoped below
    .lean();
  if (!link || link.revokedAt || link.submittedAt || link.expiresAt <= now) return null;
  const [employee, company] = await Promise.all([
    Employee.findOne({ companyId: link.companyId, _id: link.employeeId }).lean(),
    Company.findById(link.companyId).select("name").lean(),
  ]);
  if (!employee || !company || employee.status === "exited") return null;
  return {
    linkId: link._id,
    companyId: link.companyId,
    companyName: company.name,
    employeeId: String(employee._id),
    firstName: employee.firstName,
    expiresAt: link.expiresAt,
    prefill: {
      dateOfBirth: employee.dateOfBirth ?? null,
      personalEmail: employee.personalEmail ?? null,
      uan: employee.statutory?.uan ?? null,
      esiNumber: employee.statutory?.esiNumber ?? null,
      aadhaarLast4: employee.statutory?.aadhaarLast4 ?? null,
      taxRegime: (employee.statutory?.taxRegime as "new" | "old") ?? "new",
      panSaved: Boolean(employee.statutory?.pan?.last4),
      bankSaved: Boolean(employee.bank?.account?.last4),
    },
  };
}

/** Saves the employee's own details + consent, and closes the link. */
export async function submitOnboarding(
  raw: string,
  input: OnboardingSubmitInput,
  now: Date = new Date(),
): Promise<{ companyName: string; firstName: string }> {
  const s = await openOnboardingLink(raw, now);
  if (!s)
    throw new DomainError(
      "This link has expired or was already used. Please ask HR for a new one.",
    );
  const employeeId = new Types.ObjectId(s.employeeId);
  if (input.pan) await assertPanUnique({ companyId: s.companyId }, input.pan, employeeId);

  const set: Record<string, unknown> = {
    dateOfBirth: input.dateOfBirth ?? null,
    gender: input.gender ?? null,
    personalEmail: input.personalEmail ?? null,
    currentAddress: input.currentAddress,
    permanentAddress: input.permanentSameAsCurrent ? input.currentAddress : input.permanentAddress,
    emergencyContact: input.emergencyContact,
    "statutory.uan": input.uan ?? null,
    "statutory.esiNumber": input.esiNumber ?? null,
    "statutory.aadhaarLast4": input.aadhaarLast4 ?? null,
    "statutory.taxRegime": input.taxRegime,
    "consent.version": CONSENT_VERSION,
    "consent.acceptedAt": now,
    "onboarding.state": "submitted",
    "onboarding.submittedAt": now,
  };
  if (input.pan) set["statutory.pan"] = seal(INDEX_SCOPE.pan, input.pan);
  const b = input.bank;
  if (b.accountNumber && b.holderName && b.ifsc) {
    set["bank.holderName"] = b.holderName;
    set["bank.ifsc"] = b.ifsc;
    set["bank.bankName"] = b.bankName ?? null;
    set["bank.account"] = seal(INDEX_SCOPE.bankAccount, b.accountNumber);
  }

  await withTransaction(async (session) => {
    // Claim the link first so a double-submit can't apply twice.
    const claimed = await OnboardingLink.updateOne(
      { companyId: s.companyId, _id: s.linkId, submittedAt: null, revokedAt: null },
      { $set: { submittedAt: now } },
      { session },
    );
    if (claimed.modifiedCount !== 1) {
      throw new DomainError("This link was already used. Please ask HR for a new one.");
    }
    await Employee.updateOne(
      { companyId: s.companyId, _id: employeeId },
      { $set: set },
      { session },
    );
    await appendAudit(
      s.companyId,
      null,
      {
        action: "onboarding.submitted",
        entityType: "employee",
        entityId: s.employeeId,
        // Which fields were provided, never their values.
        meta: {
          via: "onboarding_link",
          linkId: String(s.linkId),
          consentVersion: CONSENT_VERSION,
          provided: Object.keys(set).filter((k) => set[k] != null && !k.startsWith("onboarding.")),
        },
      },
      { session },
    );
  });
  return { companyName: s.companyName, firstName: s.firstName };
}

export type OnboardingStatus = {
  state: "not_sent" | "sent" | "submitted" | "verified";
  submittedAt: Date | null;
  verifiedAt: Date | null;
  consentVersion: string | null;
  lastLink: { sentTo: string | null; expiresAt: Date; createdAt: Date; live: boolean } | null;
};

export async function onboardingStatus(
  ctx: TenantContext,
  employeeId: string,
  now: Date = new Date(),
): Promise<OnboardingStatus | null> {
  await connectDb();
  const _id = oid(employeeId);
  const [e, link] = await Promise.all([
    Employee.findOne({ companyId: ctx.companyId, _id }).select("onboarding consent").lean(),
    OnboardingLink.findOne({ companyId: ctx.companyId, employeeId: _id })
      .sort({ createdAt: -1 })
      .lean(),
  ]);
  if (!e) return null;
  return {
    state: (e.onboarding?.state as OnboardingStatus["state"]) ?? "not_sent",
    submittedAt: e.onboarding?.submittedAt ?? null,
    verifiedAt: e.onboarding?.verifiedAt ?? null,
    consentVersion: e.consent?.version ?? null,
    lastLink: link
      ? {
          sentTo: link.sentTo ?? null,
          expiresAt: link.expiresAt,
          createdAt: link.createdAt as Date,
          live: !link.revokedAt && !link.submittedAt && link.expiresAt > now,
        }
      : null,
  };
}

/** HR has checked the submitted details: mark verified, and activate a new joiner. */
export async function verifyOnboarding(
  ctx: TenantContext,
  employeeId: string,
  now: Date = new Date(),
): Promise<void> {
  await connectDb();
  const _id = oid(employeeId);
  await withTransaction(async (session) => {
    const e = await Employee.findOne({ companyId: ctx.companyId, _id }, null, { session }).lean();
    if (!e) throw new DomainError("Employee not found.");
    if (e.onboarding?.state === "verified") return;
    const set: Record<string, unknown> = {
      "onboarding.state": "verified",
      "onboarding.verifiedAt": now,
      "onboarding.verifiedBy": ctx.userId,
    };
    if (e.status === "onboarding") set.status = "active";
    // Any still-open link is no longer needed.
    await OnboardingLink.updateMany(
      { companyId: ctx.companyId, employeeId: _id, revokedAt: null, submittedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    await Employee.updateOne({ companyId: ctx.companyId, _id }, { $set: set }, { session });
    await writeAudit(
      ctx,
      {
        action: "employee.verified",
        entityType: "employee",
        entityId: employeeId,
        before: { status: e.status },
        after: { status: set.status ?? e.status },
      },
      { session },
    );
  });
}
