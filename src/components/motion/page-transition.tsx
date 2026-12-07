import type { ReactNode } from "react";

/**
 * Fade + slight slide for route changes. Use inside a `template.tsx` so it re-mounts on
 * every navigation. Pure CSS, 220ms (≤ 250ms per CLAUDE.md §7).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <div
      className="ahr-fade-up flex min-h-0 flex-1 flex-col"
      style={{ ["--ahr-y" as string]: "6px" }}
    >
      {children}
    </div>
  );
}
