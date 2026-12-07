import { NextResponse } from "next/server";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { DomainError } from "@/server/errors";
import { documentDownloadUrl } from "@/server/services/documents";

/**
 * Opens one employee document: checks the session + permission, then redirects to a
 * 60-second signed URL. The link itself is safe to put in the page: it's useless
 * without a session that may see this employee's documents.
 */
export async function GET(
  _req: Request,
  { params }: RouteContext<"/[companySlug]/employees/[employeeId]/documents/[documentId]">,
) {
  const { companySlug, employeeId, documentId } = await params;
  const ctx = await requireMember(companySlug);
  // Documents are personal data: owner / HR / payroll only (managers see the team, not files).
  if (!can(ctx.role, "employees:read")) {
    return new NextResponse("You don't have permission to see this document.", { status: 403 });
  }
  try {
    const doc = await documentDownloadUrl(ctx.companyId, documentId);
    if (doc.employeeId !== employeeId) return new NextResponse("Not found", { status: 404 });
    const res = NextResponse.redirect(doc.url, 303);
    res.headers.set("cache-control", "no-store");
    res.headers.set("referrer-policy", "no-referrer");
    return res;
  } catch (err) {
    if (err instanceof DomainError) return new NextResponse(err.message, { status: 404 });
    throw err;
  }
}
