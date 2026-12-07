import Link from "next/link";
import { cn } from "@/lib/utils";

/** Brand mark. Pass `href={null}` for a plain, non-link logo (e.g. public token pages). */
export function Logo({ href = "/", className }: { href?: string | null; className?: string }) {
  const classes = cn(
    "inline-flex min-h-11 items-center gap-2 font-semibold tracking-tight",
    className,
  );
  const content = (
    <>
      <span className="grid size-7 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
        A
      </span>
      <span>
        Agentic<span className="text-positive">HR</span>
      </span>
    </>
  );
  return href === null ? (
    <span className={classes}>{content}</span>
  ) : (
    <Link href={href} className={classes}>
      {content}
    </Link>
  );
}
