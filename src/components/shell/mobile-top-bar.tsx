"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { initials } from "@/lib/initials";
import type { Nav } from "@/lib/nav";
import { CompanySwitcher, type SwitcherCompany } from "./company-switcher";
import { NavList } from "./nav-list";
import { UserMenu, type ShellUser } from "./user-menu";

/** Top bar below lg. Admins get a slide-in drawer; employees use the bottom tabs instead. */
export function MobileTopBar({
  nav,
  company,
  companies,
  user,
}: {
  nav: Nav;
  company: SwitcherCompany;
  companies: SwitcherCompany[];
  user: ShellUser;
}) {
  const pathname = usePathname();
  // Remember which page the drawer was opened on: any navigation (incl. back/forward)
  // changes the pathname, so the drawer closes without an effect.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const setOpen = (next: boolean) => setOpenedOn(next ? pathname : null);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background px-2 lg:hidden">
      {nav.mode === "admin" ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <Menu className="size-5" />
            </Button>
          </SheetTrigger>
          <SheetContent
            side="left"
            className="flex w-[85vw] max-w-80 flex-col gap-0 bg-sidebar p-0 text-sidebar-foreground"
          >
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <div className="p-3 pr-12">
              <CompanySwitcher current={company} companies={companies} />
            </div>
            <div className="flex-1 overflow-y-auto px-3 pb-6">
              <NavList nav={nav} layoutId="drawer-active" onNavigate={() => setOpen(false)} />
            </div>
          </SheetContent>
        </Sheet>
      ) : (
        <span className="ml-2 grid size-8 place-items-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
          {initials(company.name)}
        </span>
      )}
      <p className="min-w-0 flex-1 truncate text-sm font-semibold">{company.name}</p>
      <UserMenu user={user} compact />
    </header>
  );
}
