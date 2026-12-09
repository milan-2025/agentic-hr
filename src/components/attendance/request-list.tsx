import { ActionButton } from "@/components/shared/action-button";
import { formatIsoDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cancelRequestAction } from "@/server/actions/attendance";
import type { RequestRow } from "@/server/services/attendance-requests";

const STATUS_STYLE: Record<RequestRow["status"], string> = {
  pending: "bg-review/15 text-review",
  approved: "bg-positive/15 text-positive",
  rejected: "bg-negative/15 text-negative",
  cancelled: "bg-muted text-muted-foreground",
};

export function requestSummary(r: RequestRow): string {
  const what =
    r.kind === "regularize"
      ? `Fix times: ${r.inTime}–${r.outTime}`
      : r.kind === "wfh"
        ? "Work from home"
        : "On field / on duty";
  return `${what} · ${formatIsoDate(r.date)}`;
}

/** The employee's own requests, newest first; pending ones can be cancelled. */
export function MyRequestList({ companySlug, rows }: { companySlug: string; rows: RequestRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
        No requests yet. Forgot to check out, or working from home? Ask your manager from here.
      </p>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-2">
      {rows.map((r) => (
        <li key={r.id} className="grid gap-1 rounded-2xl border bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">{requestSummary(r)}</span>
            <span
              className={cn("rounded-full px-2 py-0.5 text-xs capitalize", STATUS_STYLE[r.status])}
            >
              {r.status}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">{r.reason}</p>
          {r.decisionNote ? (
            <p className="text-xs text-muted-foreground">Manager: {r.decisionNote}</p>
          ) : null}
          {r.status === "pending" ? (
            <div className="justify-self-end">
              <ActionButton
                action={cancelRequestAction}
                fields={{ companySlug, id: r.id }}
                confirmText="Cancel this request?"
                variant="ghost"
                size="sm"
              >
                Cancel request
              </ActionButton>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
