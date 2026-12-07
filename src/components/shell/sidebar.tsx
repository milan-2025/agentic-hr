"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Nav } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { SIDEBAR_COOKIE } from "./prefs";
import { CompanySwitcher, type SwitcherCompany } from "./company-switcher";
import { NavList } from "./nav-list";
import { UserMenu, type ShellUser } from "./user-menu";

/**
 * Desktop sidebar (≥ lg). Collapsed state lives in a cookie so the server renders the
 * right width on first paint (no layout jump). Width switches instantly (we only animate
 * transform/opacity); labels fade.
 */
export function Sidebar({
  nav,
  company,
  companies,
  user,
  defaultCollapsed,
}: {
  nav: Nav;
  company: SwitcherCompany;
  companies: SwitcherCompany[];
  user: ShellUser;
  defaultCollapsed: boolean;
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground lg:flex",
        collapsed ? "w-[76px]" : "w-64",
      )}
    >
      <div className="p-3">
        <CompanySwitcher current={company} companies={companies} collapsed={collapsed} />
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <NavList nav={nav} collapsed={collapsed} layoutId="sidebar-active" />
      </div>
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] gap-1 border-t p-3",
          collapsed && "justify-items-center",
        )}
      >
        <UserMenu user={user} collapsed={collapsed} />
        <Button
          variant="ghost"
          size="sm"
          onClick={toggle}
          className={cn("h-10 justify-start text-muted-foreground", collapsed && "justify-center")}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          {!collapsed ? <span>Collapse</span> : null}
        </Button>
      </div>
    </aside>
  );
}
