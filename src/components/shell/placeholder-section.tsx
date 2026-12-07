import { FadeIn } from "@/components/motion";
import { AccessDenied } from "@/components/shared/access-denied";
import { requireMember } from "@/lib/auth/guards";
import { navAllows } from "@/lib/nav";
import { NavIcon } from "./nav-icon";
import { SECTIONS, type SectionKey } from "./sections";

/**
 * Placeholder for sections built in later phases. Still enforces access server-side, so
 * typing the URL doesn't bypass the role check.
 */
export async function PlaceholderSection({ slug, section }: { slug: string; section: SectionKey }) {
  const ctx = await requireMember(slug);
  const info = SECTIONS[section];
  if (!navAllows(ctx.role, section)) return <AccessDenied what={info.title.toLowerCase()} />;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">{info.title}</h1>
      <FadeIn
        delay={0.05}
        className="mt-6 grid place-items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center"
      >
        <span className="grid size-14 place-items-center rounded-2xl bg-secondary">
          <NavIcon icon={info.icon} className="size-6 text-positive" />
        </span>
        <p className="max-w-sm text-sm text-muted-foreground">{info.blurb}</p>
        <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
          Coming in Phase {info.phase}
        </span>
      </FadeIn>
    </div>
  );
}
