"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeNavKey, type Nav } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { NavIcon } from "./nav-icon";

/** Employee bottom tab bar (below lg). Thumb-friendly 64px targets, safe-area aware. */
export function BottomTabs({ nav }: { nav: Nav }) {
  const pathname = usePathname();
  const active = activeNavKey(nav, pathname);
  if (nav.tabs.length === 0) return null;

  return (
    <nav
      aria-label="Tabs"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-background lg:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {nav.tabs.map((tab) => {
          const isActive = tab.key === active;
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors active:scale-95",
                  isActive ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {isActive ? (
                  <motion.span
                    layoutId="tab-active"
                    className="absolute top-0 h-0.5 w-8 rounded-full bg-primary"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  />
                ) : null}
                <NavIcon icon={tab.icon} className={cn("size-5", isActive && "text-positive")} />
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
