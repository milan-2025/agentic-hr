import { cookies } from "next/headers";
import { BottomTabs } from "@/components/shell/bottom-tabs";
import { MobileTopBar } from "@/components/shell/mobile-top-bar";
import { SIDEBAR_COOKIE } from "@/components/shell/prefs";
import { Sidebar } from "@/components/shell/sidebar";
import { requireMember } from "@/lib/auth/guards";
import { requireUser } from "@/lib/auth/session";
import { buildNav } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { listMyCompanies } from "@/server/services/company";
import { ownEmployeeId } from "@/server/services/employee-queries";

/**
 * App shell for everything under /<companySlug>:
 * desktop → collapsible sidebar; mobile → top bar + drawer (admins) or bottom tabs (employees).
 */
export default async function CompanyLayout({ children, params }: LayoutProps<"/[companySlug]">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  const [user, companies, cookieStore] = await Promise.all([
    requireUser(),
    listMyCompanies(ctx.userId),
    cookies(),
  ]);
  const nav = buildNav(ctx.role, ctx.companySlug, {
    hasEmployeeRecord: ctx.role === "employee" || (await ownEmployeeId(ctx)) !== null,
  });
  const company = { slug: ctx.companySlug, name: ctx.companyName, role: ctx.role };
  const shellUser = { name: user.name, email: user.email };

  return (
    <div className="flex min-h-dvh">
      <Sidebar
        nav={nav}
        company={company}
        companies={companies}
        user={shellUser}
        defaultCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar nav={nav} company={company} companies={companies} user={shellUser} />
        <main
          id="main"
          className={cn(
            "flex flex-1 flex-col px-4 pt-5 pb-8 sm:px-6 lg:px-10 lg:pt-8",
            nav.mode === "employee" && "pb-28 lg:pb-8",
          )}
        >
          {children}
        </main>
      </div>
      <BottomTabs nav={nav} />
    </div>
  );
}
