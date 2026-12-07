import { Pencil } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A read-only card on the profile, with an optional Edit link. */
export function ProfileCard({
  title,
  editHref,
  children,
  className,
}: {
  title: string;
  editHref?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border bg-card p-4 sm:p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">{title}</h2>
        {editHref ? (
          <Button variant="ghost" size="sm" asChild>
            <Link href={editHref}>
              <Pencil /> Edit
            </Link>
          </Button>
        ) : null}
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

export function Field({
  label,
  children,
  wide,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const empty = children === null || children === undefined || children === "";
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-sm break-words", empty && "text-muted-foreground")}>
        {empty ? "Not added" : children}
      </dd>
    </div>
  );
}

/** Server-rendered tab bar (plain links, so it works before hydration). */
export function ProfileTabs({
  tabs,
  active,
}: {
  tabs: { key: string; label: string; href: string }[];
  active: string;
}) {
  return (
    <nav
      aria-label="Profile sections"
      className="-mx-4 [scrollbar-width:none] overflow-x-auto px-4 sm:mx-0 sm:px-0"
    >
      <ul className="flex w-max gap-1 rounded-xl bg-muted p-1">
        {tabs.map((t) => (
          <li key={t.key}>
            <Link
              href={t.href}
              scroll={false}
              aria-current={t.key === active ? "page" : undefined}
              className={cn(
                "flex min-h-10 items-center rounded-lg px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                t.key === active && "bg-background font-medium text-foreground shadow-sm",
              )}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
