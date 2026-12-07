"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function CompanyError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto grid max-w-sm place-items-center gap-3 py-20 text-center" role="alert">
      <span className="grid size-12 place-items-center rounded-2xl bg-negative/10">
        <TriangleAlert className="size-6 text-negative" />
      </span>
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">
        We couldn&apos;t load this page. Your data is safe. Please try again.
        {error.digest ? (
          <span className="mt-2 block font-mono text-xs">Ref: {error.digest}</span>
        ) : null}
      </p>
      <Button onClick={reset} variant="outline">
        <RotateCcw /> Try again
      </Button>
    </div>
  );
}
