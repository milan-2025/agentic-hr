"use client";

import { Check, ChevronsUpDown, Plus } from "lucide-react";
import Link from "next/link";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABELS, type Role } from "@/lib/auth/roles";
import { initials } from "@/lib/initials";
import { showCreateInSwitcher } from "@/lib/create-company-prompt";
import { buildNav } from "@/lib/nav";
import { cn } from "@/lib/utils";

export type SwitcherCompany = { slug: string; name: string; role: Role };

export function CompanySwitcher({
  current,
  companies,
  collapsed = false,
}: {
  current: SwitcherCompany;
  companies: SwitcherCompany[];
  collapsed?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex min-h-12 w-full items-center gap-3 rounded-xl p-2 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50",
          collapsed && "justify-center",
        )}
        aria-label={`Current company: ${current.name}. Switch company`}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
          {initials(current.name)}
        </span>
        {!collapsed ? (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{current.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {ROLE_LABELS[current.role]}
              </span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Companies</DropdownMenuLabel>
        {companies.map((c) => (
          <DropdownMenuItem key={c.slug} asChild className="min-h-11">
            <Link href={buildNav(c.role, c.slug).homeHref}>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{c.name}</span>
                <span className="text-xs text-muted-foreground">{ROLE_LABELS[c.role]}</span>
              </span>
              {c.slug === current.slug ? <Check className="size-4 text-positive" /> : null}
            </Link>
          </DropdownMenuItem>
        ))}
        {showCreateInSwitcher(companies.map((c) => c.role)) ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/onboarding">
                <Plus className="size-4" /> Create a company
              </Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
