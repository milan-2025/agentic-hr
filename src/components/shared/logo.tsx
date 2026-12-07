import Link from "next/link";
import { cn } from "@/lib/utils";

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 font-semibold tracking-tight",
        className,
      )}
    >
      <span className="grid size-7 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
        A
      </span>
      <span>
        Agentic<span className="text-positive">HR</span>
      </span>
    </Link>
  );
}
