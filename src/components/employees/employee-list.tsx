import { ChevronRight, Phone } from "lucide-react";
import Link from "next/link";
import { formatIsoDate } from "@/lib/format";
import { initials } from "@/lib/initials";
import type { EmployeeListRow } from "@/server/services/employee-queries";
import { EmployeeStatusBadge } from "./status-badge";

function Avatar({ name }: { name: string }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold">
      {initials(name)}
    </span>
  );
}

/** Table on desktop, stacked cards on phones (CLAUDE.md §7). */
export function EmployeeList({
  rows,
  hrefFor,
}: {
  rows: EmployeeListRow[];
  hrefFor: (id: string) => string;
}) {
  return (
    <>
      {/* Phones & tablets: cards */}
      <ul className="grid gap-2 lg:hidden">
        {rows.map((r, i) => (
          <li
            key={r.id}
            className="ahr-stagger-item"
            style={{ "--ahr-i": Math.min(i, 12) } as React.CSSProperties}
          >
            <Link
              href={hrefFor(r.id)}
              className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card p-3 transition-colors hover:bg-accent"
            >
              <Avatar name={r.name} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-medium">{r.name}</span>
                  {r.status !== "active" ? <EmployeeStatusBadge status={r.status} /> : null}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[r.designation, r.branch].filter(Boolean).join(" · ") || "No designation yet"}
                </span>
                <span className="num block text-xs text-muted-foreground">{r.employeeCode}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>

      {/* Desktop: table */}
      <div className="hidden overflow-hidden rounded-2xl border lg:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">Name</th>
              <th className="px-4 py-2.5 font-medium">Code</th>
              <th className="px-4 py-2.5 font-medium">Designation</th>
              <th className="px-4 py-2.5 font-medium">Branch</th>
              <th className="px-4 py-2.5 font-medium">Mobile</th>
              <th className="px-4 py-2.5 font-medium">Joined</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className="group relative border-t transition-colors hover:bg-accent/50"
              >
                <td className="px-4 py-2.5">
                  <Link
                    href={hrefFor(r.id)}
                    className="flex items-center gap-3 font-medium after:absolute after:inset-0"
                  >
                    <Avatar name={r.name} />
                    <span className="truncate">{r.name}</span>
                  </Link>
                </td>
                <td className="num px-4 py-2.5 text-muted-foreground">{r.employeeCode}</td>
                <td className="px-4 py-2.5">{r.designation ?? "—"}</td>
                <td className="px-4 py-2.5">{r.branch ?? "—"}</td>
                <td className="num px-4 py-2.5 text-muted-foreground">
                  {r.phone ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="size-3.5" /> {r.phone}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="num px-4 py-2.5 text-muted-foreground">
                  {formatIsoDate(r.dateOfJoining)}
                </td>
                <td className="px-4 py-2.5">
                  <EmployeeStatusBadge status={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
