import { NextResponse } from "next/server";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { DomainError } from "@/server/errors";
import { documentDownloadUrl } from "@/server/services/documents";
import { ownEmployeeId } from "@/server/services/employee-queries";

/** Opens one of the signed-in employee's OWN documents (60-second signed URL). */
export async function GET(
  _req: Request,
  { params }: RouteContext<"/[companySlug]/me/documents/[documentId]">,
) {
  const { companySlug, documentId } = await params;
  const ctx = await requireMember(companySlug);
  const own = can(ctx.role, "self:read") ? await ownEmployeeId(ctx) : null;
  if (!own) return new NextResponse("Not found", { status: 404 });
  try {
    const doc = await documentDownloadUrl(ctx.companyId, documentId);
    if (doc.employeeId !== String(own)) return new NextResponse("Not found", { status: 404 });
    const res = NextResponse.redirect(doc.url, 303);
    res.headers.set("cache-control", "no-store");
    res.headers.set("referrer-policy", "no-referrer");
    return res;
  } catch (err) {
    if (err instanceof DomainError) return new NextResponse(err.message, { status: 404 });
    throw err;
  }
}
