import { readFile } from "node:fs/promises";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { decodeLocalTicket, localPath, storageConfigured, writeLocalObject } from "@/lib/storage";

/**
 * DEVELOPMENT-ONLY stand-in for R2 signed URLs (see src/lib/storage). Disabled in
 * production and whenever R2 is configured.
 */
function ticket(req: NextRequest, op: "put" | "get") {
  const e = env();
  if (e.NODE_ENV === "production" || storageConfigured()) return null;
  const t = decodeLocalTicket(req.nextUrl.searchParams.get("t") ?? "", e.NEXTAUTH_SECRET);
  return t && t.op === op ? t : null;
}

export async function PUT(req: NextRequest) {
  const t = ticket(req, "put");
  if (!t) return new NextResponse("Invalid or expired upload link", { status: 403 });
  if (req.headers.get("content-type") !== t.contentType) {
    return new NextResponse("Content type doesn't match", { status: 400 });
  }
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length !== t.size) return new NextResponse("Size doesn't match", { status: 400 });
  await writeLocalObject(t.key, t.contentType, data);
  return new NextResponse(null, { status: 200 });
}

export async function GET(req: NextRequest) {
  const t = ticket(req, "get");
  if (!t) return new NextResponse("Invalid or expired link", { status: 403 });
  try {
    const data = await readFile(localPath(t.key));
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "content-type": t.contentType,
        "content-disposition": `inline; filename="${(t.fileName ?? "file").replace(/[^\w.\- ()]/g, "_")}"`,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
