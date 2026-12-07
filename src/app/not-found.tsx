import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 py-4">
      <Logo />
      <div className="grid flex-1 place-content-center gap-3 text-center">
        <p className="num text-6xl font-semibold text-positive">404</p>
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="text-sm text-muted-foreground">
          This page doesn&apos;t exist, or you don&apos;t have access to it.
        </p>
        <Button asChild className="mt-2">
          <Link href="/home">Go to my companies</Link>
        </Button>
      </div>
    </div>
  );
}
