import { Types } from "mongoose";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditLog, Company, Employee, EmployeeDocument, OnboardingLink } from "@/lib/db/models";
import { onboardingSubmitSchema } from "@/lib/employees/onboarding-schema";
import type { TenantContext } from "@/lib/tenant";
import { DomainError } from "@/server/errors";
import type { DocActor } from "@/server/services/documents";
import { setupTestDb } from "../helpers/mongo";

setupTestDb();

// In-memory stand-in for R2: tests "upload" by writing into `objects` directly.
const h = vi.hoisted(() => ({
  objects: new Map<string, { size: number; contentType: string }>(),
  sent: [] as { to: string; subject: string; text: string }[],
}));
vi.mock("@/lib/storage", () => ({
  storage: () => ({
    kind: "local",
    presignUpload: async (key: string, contentType: string) => ({
      url: `https://uploads.test/${key}`,
      method: "PUT",
      headers: { "content-type": contentType },
    }),
    presignDownload: async (key: string) => `https://uploads.test/${key}?signed`,
    head: async (key: string) => h.objects.get(key) ?? null,
    remove: async (key: string) => void h.objects.delete(key),
  }),
}));
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: { to: string; subject: string; text: string }) => void h.sent.push(m),
}));

beforeAll(() => {
  process.env.MONGODB_URI = "mongodb://unused-in-tests";
  process.env.NEXTAUTH_SECRET = "x".repeat(40);
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
});

const { createCompany } = await import("@/server/services/company");
const emp = await import("@/server/services/employees");
const docs = await import("@/server/services/documents");
const onb = await import("@/server/services/onboarding");

const job = {
  dateOfJoining: "2026-12-01",
  employmentType: "full_time",
  status: "onboarding",
} as const;
const pdf = { type: "pan_card", fileName: "pan.pdf", contentType: "application/pdf", size: 2048 };

let owner: TenantContext;

async function makeCompany(slug: string): Promise<TenantContext> {
  const userId = new Types.ObjectId();
  await createCompany({ id: userId }, { name: `Co ${slug}`, slug, state: "PB" });
  const c = await Company.findOne({ slug }).lean();
  return { companyId: c!._id, companySlug: slug, companyName: `Co ${slug}`, userId, role: "owner" };
}

beforeEach(async () => {
  h.objects.clear();
  h.sent.length = 0;
  owner = await makeCompany("demo-motors");
});

const member = (ctx: TenantContext): DocActor => ({
  kind: "member",
  companyId: ctx.companyId,
  userId: ctx.userId,
});

/** Simulates the browser PUT to the signed URL. */
async function uploadFor(actor: DocActor, employeeId: string, file = pdf) {
  const { documentId } = await docs.requestUpload(
    actor,
    employeeId,
    file as Parameters<typeof docs.requestUpload>[2],
  );
  const row = await EmployeeDocument.findOne({ companyId: actor.companyId, _id: documentId });
  h.objects.set(row!.storageKey, { size: file.size, contentType: file.contentType });
  await docs.confirmUpload(actor, employeeId, documentId);
  return documentId;
}

describe("documents", () => {
  it("stores under a random company/employee key, lists, opens and deletes (audited)", async () => {
    const e = await emp.createEmployee(owner, { ...job, firstName: "Aman" });
    const id = await uploadFor(member(owner), e.id);

    const row = await EmployeeDocument.findOne({ companyId: owner.companyId, _id: id }).lean();
    expect(row!.storageKey).toMatch(
      new RegExp(`^companies/${owner.companyId}/employees/${e.id}/[0-9a-f-]{36}\\.pdf$`),
    );
    expect(row!.storageKey).not.toContain("pan.pdf"); // user file names never become keys

    const list = await docs.listDocuments(owner.companyId, e.id);
    expect(list.map((d) => [d.type, d.fileName, d.source])).toEqual([
      ["pan_card", "pan.pdf", "hr"],
    ]);

    const dl = await docs.documentDownloadUrl(owner.companyId, id);
    expect(dl.employeeId).toBe(e.id);

    await docs.deleteDocument(member(owner), e.id, id);
    expect(await docs.listDocuments(owner.companyId, e.id)).toEqual([]);
    expect(h.objects.size).toBe(0);
    const actions = (
      await AuditLog.find({ companyId: owner.companyId, entityId: e.id }).lean()
    ).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["document.uploaded", "document.deleted"]));
  });

  it("an unconfirmed (pending) upload is not listed", async () => {
    const e = await emp.createEmployee(owner, { ...job, firstName: "Aman" });
    await docs.requestUpload(member(owner), e.id, pdf as never);
    expect(await docs.listDocuments(owner.companyId, e.id)).toEqual([]);
  });

  it("rejects a confirm when nothing arrived, and deletes a file that doesn't match", async () => {
    const e = await emp.createEmployee(owner, { ...job, firstName: "Aman" });
    const { documentId } = await docs.requestUpload(member(owner), e.id, pdf as never);
    await expect(docs.confirmUpload(member(owner), e.id, documentId)).rejects.toThrow(
      "didn't arrive",
    );

    const row = await EmployeeDocument.findOne({ companyId: owner.companyId, _id: documentId });
    h.objects.set(row!.storageKey, { size: 9_999_999, contentType: "application/pdf" }); // swapped
    await expect(docs.confirmUpload(member(owner), e.id, documentId)).rejects.toThrow(
      "didn't match",
    );
    expect(h.objects.has(row!.storageKey)).toBe(false);
    expect(await docs.listDocuments(owner.companyId, e.id)).toEqual([]);
  });

  it("can't touch another company's employee or document", async () => {
    const other = await makeCompany("other-co");
    const e = await emp.createEmployee(owner, { ...job, firstName: "Aman" });
    const id = await uploadFor(member(owner), e.id);

    await expect(docs.requestUpload(member(other), e.id, pdf as never)).rejects.toThrow(
      DomainError,
    );
    await expect(docs.documentDownloadUrl(other.companyId, id)).rejects.toThrow(DomainError);
    await expect(docs.deleteDocument(member(other), e.id, id)).rejects.toThrow(DomainError);
    expect(await docs.listDocuments(other.companyId, e.id)).toEqual([]);
  });
});

describe("onboarding link", () => {
  const rawFrom = (url: string) => url.split("/onboard/")[1]!;

  const form = (extra: Record<string, unknown> = {}) =>
    onboardingSubmitSchema.parse({
      consent: "on",
      dateOfBirth: "1998-05-04",
      personalEmail: "aman.personal@example.com",
      currentAddress: { line1: "12 Model Town", city: "Ludhiana", state: "PB", pincode: "141002" },
      permanentSameAsCurrent: "on",
      emergencyContact: { name: "Raj", relation: "Father", phone: "9876543210" },
      pan: "ABCDE1234F",
      uan: "",
      esiNumber: "",
      aadhaarLast4: "4321",
      taxRegime: "new",
      bank: {
        holderName: "Aman Singh",
        ifsc: "SBIN0001234",
        accountNumber: "123456789012",
        confirmAccountNumber: "123456789012",
      },
      ...extra,
    });

  it("full flow: send → open → upload → submit → verify", async () => {
    const e = await emp.createEmployee(owner, {
      ...job,
      firstName: "Aman",
      workEmail: "aman@demo.in",
    });
    const now = new Date("2026-12-07T10:00:00Z");
    const link = await onb.createOnboardingLink(owner, e.id, now);
    expect(link.emailedTo).toBe("aman@demo.in");
    expect(h.sent[0]?.text).toContain(link.url);
    const raw = rawFrom(link.url);

    // Only the hash is stored.
    const stored = await OnboardingLink.findOne({ companyId: owner.companyId }).lean();
    expect(stored!.tokenHash).not.toContain(raw);

    const s = await onb.openOnboardingLink(raw, now);
    expect(s).toMatchObject({ employeeId: e.id, firstName: "Aman", companyName: "Co demo-motors" });
    expect(s!.prefill.panSaved).toBe(false);

    // The employee uploads through the link.
    const linkActor: DocActor = {
      kind: "onboarding",
      companyId: s!.companyId,
      linkId: s!.linkId,
    };
    const docId = await uploadFor(linkActor, e.id, { ...pdf, type: "aadhaar_masked" });
    const upAudit = await AuditLog.findOne({
      companyId: owner.companyId,
      action: "document.uploaded",
    }).lean();
    expect(upAudit!.actorUserId).toBeNull();
    expect(upAudit!.meta).toMatchObject({ via: "onboarding_link" });

    await onb.submitOnboarding(raw, form(), now);
    const saved = await Employee.findOne({ companyId: owner.companyId, _id: e.id })
      .select("+statutory.pan.enc +bank.account.enc")
      .lean();
    expect(saved!.onboarding?.state).toBe("submitted");
    expect(saved!.consent?.version).toBe("2026-12-v1");
    expect(saved!.permanentAddress?.city).toBe("Ludhiana");
    expect(saved!.statutory?.pan?.last4).toBe("234F");
    expect(saved!.statutory?.pan?.enc).not.toContain("ABCDE1234F"); // encrypted
    expect(saved!.bank?.account?.last4).toBe("9012");

    // The audit records which fields, never the values.
    const subAudit = await AuditLog.findOne({
      companyId: owner.companyId,
      action: "onboarding.submitted",
    }).lean();
    expect(JSON.stringify(subAudit)).not.toContain("ABCDE1234F");
    expect(JSON.stringify(subAudit)).not.toContain("123456789012");
    expect(subAudit!.meta).toMatchObject({ via: "onboarding_link" });

    // The profile's Activity tab names the employee as the actor (no login, null user).
    const q = await import("@/server/services/employee-queries");
    const activity = await q.employeeActivity(owner, e.id);
    expect(activity.find((a) => a.action === "onboarding.submitted")?.actorName).toBe(
      "The employee",
    );

    // Link is now closed: no reuse, no more uploads.
    expect(await onb.openOnboardingLink(raw, now)).toBeNull();
    await expect(onb.submitOnboarding(raw, form(), now)).rejects.toThrow(DomainError);

    // The employee's upload stays; HR verifies → active.
    expect((await docs.listDocuments(owner.companyId, e.id)).map((d) => d.id)).toEqual([docId]);
    await onb.verifyOnboarding(owner, e.id, now);
    const done = await Employee.findOne({ companyId: owner.companyId, _id: e.id }).lean();
    expect(done!.onboarding?.state).toBe("verified");
    expect(done!.status).toBe("active");
    await expect(onb.createOnboardingLink(owner, e.id, now)).rejects.toThrow("already verified");
  });

  it("a new link stops the old one; links expire after 7 days", async () => {
    const e = await emp.createEmployee(owner, { ...job, firstName: "Aman" });
    const now = new Date("2026-12-07T10:00:00Z");
    const first = rawFrom((await onb.createOnboardingLink(owner, e.id, now)).url);
    const second = rawFrom((await onb.createOnboardingLink(owner, e.id, now)).url);
    expect(h.sent).toHaveLength(0); // no email on file → HR shares it by hand

    expect(await onb.openOnboardingLink(first, now)).toBeNull();
    expect(await onb.openOnboardingLink(second, now)).not.toBeNull();
    const later = new Date(now.getTime() + onb.ONBOARDING_LINK_TTL_MS + 1);
    expect(await onb.openOnboardingLink(second, later)).toBeNull();
  });

  it("unknown or malformed tokens open nothing", async () => {
    expect(await onb.openOnboardingLink("not-a-real-token-but-long-enough")).toBeNull();
    expect(await onb.openOnboardingLink("../../etc")).toBeNull();
  });

  it("an onboarding link can only remove the employee's own uploads", async () => {
    const e = await emp.createEmployee(owner, { ...job, firstName: "Aman" });
    const hrDoc = await uploadFor(member(owner), e.id, { ...pdf, type: "offer_letter" });
    const raw = rawFrom((await onb.createOnboardingLink(owner, e.id)).url);
    const s = await onb.openOnboardingLink(raw);
    const actor: DocActor = { kind: "onboarding", companyId: s!.companyId, linkId: s!.linkId };
    await expect(docs.deleteDocument(actor, e.id, hrDoc)).rejects.toThrow("Only HR");
  });

  it("blank PAN and bank keep what HR already saved; duplicate PAN is refused", async () => {
    const a = await emp.createEmployee(owner, { ...job, firstName: "Aman" });
    const b = await emp.createEmployee(owner, { ...job, firstName: "Ritu" });
    await emp.updateEmployeeStatutory(owner, a.id, { pan: "ABCDE1234F", taxRegime: "new" });

    const rawB = rawFrom((await onb.createOnboardingLink(owner, b.id)).url);
    await expect(onb.submitOnboarding(rawB, form())).rejects.toThrow(DomainError);

    const rawA = rawFrom((await onb.createOnboardingLink(owner, a.id)).url);
    expect((await onb.openOnboardingLink(rawA))!.prefill.panSaved).toBe(true);
    await onb.submitOnboarding(
      rawA,
      form({ pan: "", bank: { holderName: "", ifsc: "", accountNumber: "" } }),
    );
    const saved = await Employee.findOne({ companyId: owner.companyId, _id: a.id }).lean();
    expect(saved!.statutory?.pan?.last4).toBe("234F");
    expect(saved!.bank?.account?.last4 ?? null).toBeNull();
  });

  it("needs consent, and bank details all-or-nothing with a matching confirm", () => {
    const base = form();
    expect(onboardingSubmitSchema.safeParse({ ...base, consent: undefined }).success).toBe(false);
    const r = onboardingSubmitSchema.safeParse({
      ...base,
      bank: {
        holderName: "Aman",
        ifsc: "SBIN0001234",
        accountNumber: "123456789012",
        confirmAccountNumber: "123456789013",
      },
    });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0]!.path).toEqual(["bank", "confirmAccountNumber"]);
    const partial = onboardingSubmitSchema.safeParse({ ...base, bank: { ifsc: "SBIN0001234" } });
    expect(partial.success).toBe(false);
  });
});
