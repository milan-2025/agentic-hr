import { ArrowLeft, Undo2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AttendanceImportWizard } from "@/components/attendance/import-wizard";
import { AccessDenied } from "@/components/shared/access-denied";
import { ActionButton } from "@/components/shared/action-button";
import { requireMember } from "@/lib/auth/guards";
import { can } from "@/lib/auth/rbac";
import { formatDate, formatIsoDate, formatTime } from "@/lib/format";
import { undoAttendanceImportAction } from "@/server/actions/attendance-import";
import {
  listAttendanceImports,
  peopleWithoutMachineId,
  savedImportColumns,
} from "@/server/services/attendance-import";

export const metadata: Metadata = { title: "Import attendance" };

export default async function ImportAttendancePage({
  params,
}: PageProps<"/[companySlug]/attendance/import">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  if (!can(ctx.role, "employees:write")) return <AccessDenied what="importing attendance" />;
  const [saved, people, history] = [
    await savedImportColumns(ctx),
    await peopleWithoutMachineId(ctx),
    await listAttendanceImports(ctx),
  ];

  return (
    <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">
      <Link
        href={`/${ctx.companySlug}/attendance`}
        className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Attendance
      </Link>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Import attendance</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          From your biometric machine or an Excel sheet. You&apos;ll see what changes before
          anything is saved, and you can undo an import later. Days a manager marked or corrected
          are never touched.
        </p>
      </header>
      <AttendanceImportWizard
        companySlug={ctx.companySlug}
        savedColumns={saved}
        unlinkedPeople={people}
      />

      <section className="grid grid-cols-1 gap-2" aria-labelledby="import-history">
        <h2 id="import-history" className="font-medium">
          Recent imports
        </h2>
        {history.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
            Nothing imported yet.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {history.map((h) => (
              <li
                key={h.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border bg-card p-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{h.fileName}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatIsoDate(h.from)} – {formatIsoDate(h.to)} · {h.people} people · {h.days}{" "}
                    days
                    {h.skipped ? ` · ${h.skipped} kept as marked` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {h.by ?? "Someone"} · {formatDate(h.at)}, {formatTime(h.at)}
                  </p>
                </div>
                {h.undoneAt ? (
                  <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
                    Undone {formatDate(h.undoneAt)}
                  </span>
                ) : (
                  <ActionButton
                    action={undoAttendanceImportAction}
                    fields={{ companySlug: ctx.companySlug, importId: h.id }}
                    confirmText={`Undo "${h.fileName}"? Its punches are removed. Days it replaced are not brought back.`}
                    variant="outline"
                    size="sm"
                  >
                    <Undo2 /> Undo
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
