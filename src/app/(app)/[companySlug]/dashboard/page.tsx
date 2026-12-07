import type { Metadata } from "next";
import { requireMember } from "@/lib/auth/guards";
import { ROLE_LABELS } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ params }: PageProps<"/[companySlug]/dashboard">) {
  const { companySlug } = await params;
  const ctx = await requireMember(companySlug);
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">{ctx.companyName}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        You&apos;re signed in as {ROLE_LABELS[ctx.role]}.
      </p>
    </div>
  );
}
