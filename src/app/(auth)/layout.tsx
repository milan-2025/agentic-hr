import { FadeIn } from "@/components/motion";
import { Logo } from "@/components/shared/logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
      {/* Brand panel (desktop only) */}
      <aside className="relative hidden overflow-hidden border-r bg-card lg:flex lg:flex-col lg:justify-between lg:p-10">
        <Logo />
        <div className="max-w-md">
          <p className="text-3xl leading-tight font-semibold tracking-tight">
            Commission maths your salespeople can check for themselves.
          </p>
          <p className="mt-4 text-sm text-muted-foreground">
            Payroll + commission for Indian sales teams. Every rupee explained.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3 text-sm">
          {[
            ["0", "Excel sheets"],
            ["100%", "rules versioned"],
            ["₹ to the paisa", "explanations"],
          ].map(([k, v]) => (
            <div key={v} className="rounded-2xl border p-4">
              <p className="num font-semibold text-positive">{k}</p>
              <p className="mt-1 text-xs text-muted-foreground">{v}</p>
            </div>
          ))}
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute -top-40 -right-40 size-120 rounded-full bg-primary/10 blur-3xl"
        />
      </aside>

      <main className="flex flex-col px-4 py-4 sm:px-8">
        <div className="flex items-center justify-between lg:justify-end">
          <Logo className="lg:hidden" />
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-8">
          <FadeIn className="w-full max-w-sm">{children}</FadeIn>
        </div>
      </main>
    </div>
  );
}
