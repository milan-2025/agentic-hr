import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Logo } from "@/components/shared/logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { requireMember } from "@/lib/auth/guards";

/** Temporary layout; step 6 replaces this with the full app shell (sidebar/drawer/tabs). */
export default async function CompanyLayout({ children, params }: LayoutProps<"/[companySlug]">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-x-3 border-b px-4 py-2">
        <Logo href={`/${ctx.companySlug}/dashboard`} />
        <span className="hidden truncate text-sm text-muted-foreground sm:inline">
          {ctx.companyName}
        </span>
        <nav className="ml-auto flex items-center gap-1 text-sm">
          <Link className="px-2 py-3" href={`/${ctx.companySlug}/dashboard`}>
            Dashboard
          </Link>
          <Link className="px-2 py-3" href={`/${ctx.companySlug}/settings/members`}>
            Members
          </Link>
          <ThemeToggle />
          <SignOutButton variant="ghost" />
        </nav>
      </header>
      <main className="flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
