"use client";

import { LogOut, Moon, Sun } from "lucide-react";
import { signOut } from "next-auth/react";
import { useTheme } from "next-themes";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";

export type ShellUser = { name: string; email: string };

export function UserMenu({
  user,
  collapsed = false,
  compact = false,
}: {
  user: ShellUser;
  collapsed?: boolean;
  /** Avatar only (mobile top bar). */
  compact?: boolean;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const iconOnly = collapsed || compact;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex min-h-11 min-w-0 items-center gap-3 rounded-xl p-1.5 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50",
          !compact && "w-full",
          collapsed && "justify-center",
        )}
        aria-label="Account menu"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold">
          {initials(user.name)}
        </span>
        {!iconOnly ? (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{user.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side={compact ? "bottom" : "top"} className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate">{user.name}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">
            {user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="min-h-11"
          onSelect={(e) => {
            e.preventDefault();
            setTheme(resolvedTheme === "dark" ? "light" : "dark");
          }}
        >
          <Sun className="hidden size-4 dark:block" />
          <Moon className="size-4 dark:hidden" />
          <span className="dark:hidden">Dark mode</span>
          <span className="hidden dark:inline">Light mode</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="min-h-11"
          onSelect={() => void signOut({ callbackUrl: "/login" })}
        >
          <LogOut className="size-4" /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
