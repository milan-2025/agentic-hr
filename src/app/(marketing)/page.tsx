import { ArrowRight, Flame, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { CountUp, FadeIn, Stagger, StaggerItem } from "@/components/motion";
import { Logo } from "@/components/shared/logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { Button } from "@/components/ui/button";

const features = [
  {
    icon: Sparkles,
    title: "Commission without Excel",
    body: "Slabs, targets, streak bonuses and splits, built as rules your HR team controls.",
  },
  {
    icon: Flame,
    title: "Every rupee explained",
    body: "Salespeople see exactly which sale and which rule produced each line of their payslip.",
  },
  {
    icon: ShieldCheck,
    title: "Labour-code ready",
    body: "PF, ESI, PT, LWF and TDS from versioned statutory config, with the 50% wage check built in.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <div className="flex items-center gap-1 sm:gap-2">
          <ThemeToggle />
          <Button variant="ghost" asChild>
            <Link href="/login">Log in</Link>
          </Button>
          <Button asChild className="hidden sm:inline-flex">
            <Link href="/signup">Start free</Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-10 pb-16 sm:px-6 sm:pt-20">
        <FadeIn className="max-w-3xl">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-primary" /> Built for dealerships &amp; sales
            teams
          </p>
          <h1 className="text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl">
            Payroll and commission your salespeople <span className="text-positive">trust</span>.
          </h1>
          <p className="mt-5 max-w-xl text-base text-muted-foreground sm:text-lg">
            AgenticHR calculates basic + commission + bonuses correctly every month, and shows every
            employee exactly where each rupee came from.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button size="lg" asChild>
              <Link href="/signup">
                Create your company <ArrowRight />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/login">I already have an account</Link>
            </Button>
          </div>
        </FadeIn>

        {/* Sample payslip card: money is the hero */}
        <FadeIn delay={0.12} className="mt-14 sm:mt-20">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border bg-card p-5 sm:col-span-2">
              <p className="text-xs tracking-wide text-muted-foreground uppercase">
                Take-home · Nov 2026 · sample
              </p>
              <CountUp
                value={6845000}
                format="paise"
                className="mt-2 block text-4xl font-semibold tracking-tight sm:text-5xl"
              />
              <dl className="mt-6 grid grid-cols-3 gap-4 text-sm">
                <div>
                  <dt className="text-muted-foreground">Fixed pay</dt>
                  <dd className="num mt-1 font-medium">
                    <CountUp value={3200000} format="paise-whole" />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Commission</dt>
                  <dd className="num mt-1 font-medium text-positive">
                    +<CountUp value={4120000} format="paise-whole" />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Deductions</dt>
                  <dd className="num mt-1 font-medium text-negative">
                    −<CountUp value={475000} format="paise-whole" />
                  </dd>
                </div>
              </dl>
            </div>
            <div className="flex flex-col justify-between rounded-2xl border bg-card p-5">
              <p className="text-xs tracking-wide text-muted-foreground uppercase">Target</p>
              <div>
                <p className="text-4xl font-semibold">
                  <CountUp value={34} />
                  <span className="text-lg text-muted-foreground">/30 bikes</span>
                </p>
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-review/15 px-2.5 py-1 text-xs font-medium text-review">
                  🔥 3-month streak
                </p>
              </div>
            </div>
          </div>
        </FadeIn>

        <Stagger className="mt-14 grid gap-3 sm:grid-cols-3">
          {features.map((f) => (
            <StaggerItem key={f.title} className="rounded-2xl border bg-card p-5">
              <f.icon className="size-5 text-positive" />
              <h2 className="mt-4 font-medium">{f.title}</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">{f.body}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </main>

      <footer className="border-t py-6 text-center text-xs text-muted-foreground">
        © 2026 AgenticHR. Made in India.
      </footer>
    </div>
  );
}
