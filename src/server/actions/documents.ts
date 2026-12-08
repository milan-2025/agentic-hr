"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertCan, requireMember } from "@/lib/auth/guards";
import { uploadRequestSchema, type DocumentItem } from "@/lib/documents/rules";
import { formatDate } from "@/lib/format";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import type { UploadTicket } from "@/lib/storage";
import { slugSchema } from "@/lib/tenant/slug";
import { DomainError, ForbiddenError } from "@/server/errors";
import {
  confirmUpload,
  deleteDocument,
  requestUpload,
  type DocActor,
} from "@/server/services/documents";
import { ownEmployeeId } from "@/server/services/employee-queries";
import { openOnboardingLink } from "@/server/services/onboarding";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const token = z.string().min(20).max(100);

export type UploadStart =
  { ok: true; documentId: string; upload: UploadTicket } | { ok: false; message: string };
export type SimpleResult = { ok: true } | { ok: false; message: string };
export type UploadDone = { ok: true; document: DocumentItem } | { ok: false; message: string };

/** Resolves who is uploading: an HR member (session) or an onboarding-link holder. */
async function resolveActor(
  input: unknown,
): Promise<{ actor: DocActor; employeeId: string; revalidate?: string }> {
  // The employee's own record: the employee id is looked up from the session, never sent.
  const asSelf = z.object({ companySlug: slugSchema, self: z.literal(true) }).safeParse(input);
  if (asSelf.success) {
    const ctx = await requireMember(asSelf.data.companySlug);
    assertCan(ctx, "self:write");
    const own = await ownEmployeeId(ctx);
    if (!own) throw new DomainError("Your login isn't linked to an employee record yet.");
    if (!(await rateLimit("upload", `user:${String(ctx.userId)}`))) {
      throw new DomainError("Too many uploads in the last hour. Please try again later.");
    }
    return {
      actor: { kind: "self", companyId: ctx.companyId, userId: ctx.userId },
      employeeId: String(own),
      revalidate: `/${ctx.companySlug}/me`,
    };
  }
  const asMember = z.object({ companySlug: slugSchema, employeeId: objectId }).safeParse(input);
  if (asMember.success) {
    const ctx = await requireMember(asMember.data.companySlug);
    assertCan(ctx, "employees:write");
    if (!(await rateLimit("upload", `company:${String(ctx.companyId)}`))) {
      throw new DomainError("Too many uploads in the last hour. Please try again later.");
    }
    return {
      actor: { kind: "member", companyId: ctx.companyId, userId: ctx.userId },
      employeeId: asMember.data.employeeId,
      revalidate: `/${ctx.companySlug}/employees/${asMember.data.employeeId}`,
    };
  }
  const asLink = z.object({ token }).safeParse(input);
  if (asLink.success) {
    if (!(await rateLimit("onboarding", `ip:${await clientIp()}`))) {
      throw new DomainError("Too many requests. Please wait a few minutes.");
    }
    const s = await openOnboardingLink(asLink.data.token);
    if (!s) throw new DomainError("This link has expired or was already used.");
    return {
      actor: { kind: "onboarding", companyId: s.companyId, linkId: s.linkId },
      employeeId: s.employeeId,
    };
  }
  throw new DomainError("Something went wrong. Please reload the page.");
}

function failure(err: unknown): { ok: false; message: string } {
  if (err instanceof DomainError || err instanceof ForbiddenError) {
    return { ok: false, message: err.message };
  }
  throw err;
}

/** Step 1 of an upload: approve the file and get a signed URL to PUT it to. */
export async function startUploadAction(input: unknown): Promise<UploadStart> {
  try {
    const { actor, employeeId } = await resolveActor(input);
    const file = uploadRequestSchema.safeParse((input as { file?: unknown })?.file);
    if (!file.success) {
      return {
        ok: false,
        message: file.error.issues[0]?.message ?? "This file can't be uploaded.",
      };
    }
    return { ok: true, ...(await requestUpload(actor, employeeId, file.data)) };
  } catch (err) {
    return failure(err);
  }
}

/** Step 2: the browser finished the PUT; check the stored file and make it visible. */
export async function finishUploadAction(input: unknown): Promise<UploadDone> {
  try {
    const { actor, employeeId, revalidate } = await resolveActor(input);
    const documentId = objectId.safeParse((input as { documentId?: unknown })?.documentId);
    if (!documentId.success) return { ok: false, message: "Document not found." };
    const row = await confirmUpload(actor, employeeId, documentId.data);
    if (revalidate) revalidatePath(revalidate);
    return {
      ok: true,
      document: { ...row, uploadedAt: row.uploadedAt ? formatDate(row.uploadedAt) : null },
    };
  } catch (err) {
    return failure(err);
  }
}

export async function deleteDocumentAction(input: unknown): Promise<SimpleResult> {
  try {
    const { actor, employeeId, revalidate } = await resolveActor(input);
    const documentId = objectId.safeParse((input as { documentId?: unknown })?.documentId);
    if (!documentId.success) return { ok: false, message: "Document not found." };
    await deleteDocument(actor, employeeId, documentId.data);
    if (revalidate) revalidatePath(revalidate);
    return { ok: true };
  } catch (err) {
    return failure(err);
  }
}
