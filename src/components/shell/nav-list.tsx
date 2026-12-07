"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { activeNavKey, type Nav } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { NavIcon } from "./nav-icon";

/**
 * Grouped nav links with an animated active pill (shared layoutId → transform-only).
 * `collapsed` shows icons only with tooltips (desktop sidebar).
 */
export function NavList({
  nav,
  collapsed = false,
  layoutId,
  onNavigate,
}: {
  nav: Nav;
  collapsed?: boolean;
  /** Distinct per instance (sidebar vs drawer) so pills don't fly between them. */
  layoutId: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active = activeNavKey(nav, pathname);

  return (
    <nav aria-label="Main" className="grid gap-5">
      {nav.groups.map((group) => (
        <div key={group.label} className="grid gap-0.5">
          <p
            className={cn(
              "px-3 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground/80 uppercase",
              collapsed && "sr-only",
            )}
          >
            {group.label}
          </p>
          {group.items.map((item) => {
            const isActive = item.key === active;
            const link = (
              <Link
                key={item.key}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                  isActive
                    ? "text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                  collapsed && "justify-center px-0",
                )}
              >
                {isActive ? (
                  <motion.span
                    layoutId={layoutId}
                    className="absolute inset-0 rounded-xl bg-sidebar-accent"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  />
                ) : null}
                <NavIcon
                  icon={item.icon}
                  className={cn("relative size-[18px] shrink-0", isActive && "text-positive")}
                />
                <span className={cn("relative truncate", collapsed && "sr-only")}>
                  {item.label}
                </span>
              </Link>
            );
            return collapsed ? (
              <Tooltip key={item.key}>
                <TooltipTrigger asChild>{link}</TooltipTrigger>
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            ) : (
              link
            );
          })}
        </div>
      ))}
    </nav>
  );
}
