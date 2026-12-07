import { Skeleton } from "@/components/ui/skeleton";

/** Shown inside the shell while a page streams in. Never a blank screen. */
export default function Loading() {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6" aria-busy="true" aria-label="Loading">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}
