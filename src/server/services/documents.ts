import "server-only";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { appendAudit } from "@/lib/audit";
import { connectDb } from "@/lib/db/connect";
import { Employee, EmployeeDocument } from "@/lib/db/models";
import {
  ALLOWED_CONTENT_TYPES,
  type DocumentSource,
  type DocumentType,
  type UploadRequest,
} from "@/lib/documents/rules";
import { storage, type UploadTicket } from "@/lib/storage";
import { DomainError } from "@/server/errors";

/**
 * Who is uploading. Members come from the session (permission already checked by the
 * caller); onboarding comes from a valid onboarding-link token and is limited to ONE
 * employee. Either way, `companyId` and `employeeId` are fixed server-side.
 */
export type DocActor =
  | { kind: "member"; companyId: Types.ObjectId; userId: Types.ObjectId }
  | { kind: "onboarding"; companyId: Types.ObjectId; linkId: Types.ObjectId }
  /** The signed-in employee, for their OWN record only (employeeId resolved server-side). */
  | { kind: "self"; companyId: Types.ObjectId; userId: Types.ObjectId };

const MAX_DOCS_PER_EMPLOYEE = 40;

function actorUserId(actor: DocActor): Types.ObjectId | null {
  return actor.kind === "onboarding" ? null : actor.userId;
}

function auditMeta(actor: DocActor): Record<string, unknown> {
  if (actor.kind === "onboarding") return { via: "onboarding_link", linkId: String(actor.linkId) };
  if (actor.kind === "self") return { via: "self_service" };
  return {};
}

const SOURCE: Record<DocActor["kind"], DocumentSource> = {
  member: "hr",
  onboarding: "onboarding",
  self: "self",
};

function oid(id: string, what = "Document"): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw new DomainError(`${what} not found.`);
  return new Types.ObjectId(id);
}

/** Object key: company/employee folders, random name (never the user's file name). */
export function storageKeyFor(
  companyId: Types.ObjectId,
  employeeId: Types.ObjectId,
  contentType: keyof typeof ALLOWED_CONTENT_TYPES,
): string {
  return `companies/${companyId}/employees/${employeeId}/${randomUUID()}.${ALLOWED_CONTENT_TYPES[contentType]}`;
}

/** Step 1: record the intended upload and hand back a short-lived signed PUT URL. */
export async function requestUpload(
  actor: DocActor,
  employeeId: string,
  req: UploadRequest,
): Promise<{ documentId: string; upload: UploadTicket }> {
  await connectDb();
  const empId = oid(employeeId, "Employee");
  const employee = await Employee.findOne({ companyId: actor.companyId, _id: empId })
    .select("_id")
    .lean();
  if (!employee) throw new DomainError("Employee not found.");
  const count = await EmployeeDocument.countDocuments({
    companyId: actor.companyId,
    employeeId: empId,
    deletedAt: null,
  });
  if (count >= MAX_DOCS_PER_EMPLOYEE) {
    throw new DomainError("This employee already has the maximum number of documents.");
  }
  const storageKey = storageKeyFor(actor.companyId, empId, req.contentType);
  const doc = await new EmployeeDocument({
    companyId: actor.companyId,
    createdBy: actorUserId(actor),
    employeeId: empId,
    type: req.type,
    fileName: req.fileName,
    contentType: req.contentType,
    size: req.size,
    storageKey,
    source: SOURCE[actor.kind],
  }).save();
  const upload = await storage().presignUpload(storageKey, req.contentType, req.size);
  return { documentId: String(doc._id), upload };
}

/**
 * Step 2: after the browser's PUT, check the stored object is exactly what we approved
 * (same size and type). Anything else is deleted.
 */
export async function confirmUpload(
  actor: DocActor,
  employeeId: string,
  documentId: string,
): Promise<DocumentRow> {
  await connectDb();
  const filter = {
    companyId: actor.companyId,
    employeeId: oid(employeeId, "Employee"),
    _id: oid(documentId),
    deletedAt: null,
  };
  const doc = await EmployeeDocument.findOne(filter).lean();
  if (!doc) throw new DomainError("Document not found.");
  if (doc.status === "uploaded") return toRow(doc);
  const stored = await storage().head(doc.storageKey);
  if (!stored) throw new DomainError("The upload didn't arrive. Please try again.");
  if (stored.size !== doc.size || (stored.contentType && stored.contentType !== doc.contentType)) {
    await storage().remove(doc.storageKey);
    await EmployeeDocument.updateOne(filter, { $set: { deletedAt: new Date() } });
    throw new DomainError("The uploaded file didn't match. Please try again.");
  }
  const uploadedAt = new Date();
  await EmployeeDocument.updateOne(filter, { $set: { status: "uploaded", uploadedAt } });
  await appendAudit(actor.companyId, actorUserId(actor), {
    action: "document.uploaded",
    entityType: "employee",
    entityId: employeeId,
    after: { documentId, type: doc.type, fileName: doc.fileName, size: doc.size },
    meta: auditMeta(actor),
  });
  return toRow({ ...doc, uploadedAt });
}

export type DocumentRow = {
  id: string;
  type: DocumentType;
  fileName: string;
  contentType: string;
  size: number;
  source: DocumentSource;
  uploadedAt: Date | null;
};

export async function listDocuments(
  companyId: Types.ObjectId,
  employeeId: string,
): Promise<DocumentRow[]> {
  await connectDb();
  const rows = await EmployeeDocument.find({
    companyId,
    employeeId: oid(employeeId, "Employee"),
    status: "uploaded",
    deletedAt: null,
  })
    .sort({ uploadedAt: -1 })
    .lean();
  return rows.map(toRow);
}

function toRow(d: {
  _id: unknown;
  type: string;
  fileName: string;
  contentType: string;
  size: number;
  source: string;
  uploadedAt?: Date | null;
}): DocumentRow {
  return {
    id: String(d._id),
    type: d.type as DocumentType,
    fileName: d.fileName,
    contentType: d.contentType,
    size: d.size,
    source: d.source as DocumentSource,
    uploadedAt: d.uploadedAt ?? null,
  };
}

/** A 60-second signed URL to view one document. Caller checks the viewer may see it. */
export async function documentDownloadUrl(
  companyId: Types.ObjectId,
  documentId: string,
): Promise<{ url: string; employeeId: string }> {
  await connectDb();
  const doc = await EmployeeDocument.findOne({
    companyId,
    _id: oid(documentId),
    status: "uploaded",
    deletedAt: null,
  }).lean();
  if (!doc) throw new DomainError("Document not found.");
  const url = await storage().presignDownload(doc.storageKey, doc.fileName, doc.contentType);
  return { url, employeeId: String(doc.employeeId) };
}

export async function deleteDocument(
  actor: DocActor,
  employeeId: string,
  documentId: string,
): Promise<void> {
  await connectDb();
  const filter = {
    companyId: actor.companyId,
    employeeId: oid(employeeId, "Employee"),
    _id: oid(documentId),
    deletedAt: null,
  };
  const doc = await EmployeeDocument.findOne(filter).lean();
  if (!doc) throw new DomainError("Document not found.");
  // Employees may remove only what they uploaded themselves, through the same channel.
  if (actor.kind !== "member" && doc.source !== SOURCE[actor.kind]) {
    throw new DomainError("Only HR can remove this document.");
  }
  await EmployeeDocument.updateOne(filter, { $set: { deletedAt: new Date() } });
  await storage().remove(doc.storageKey);
  await appendAudit(actor.companyId, actorUserId(actor), {
    action: "document.deleted",
    entityType: "employee",
    entityId: employeeId,
    before: { documentId, type: doc.type, fileName: doc.fileName },
    meta: auditMeta(actor),
  });
}
