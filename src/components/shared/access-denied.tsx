import { ShieldX } from "lucide-react";

export function AccessDenied({ what = "this page" }: { what?: string }) {
  return (
    <div className="mx-auto grid max-w-sm place-items-center gap-3 py-20 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-secondary">
        <ShieldX className="size-6 text-muted-foreground" />
      </span>
      <h1 className="text-lg font-semibold">You don&apos;t have access</h1>
      <p className="text-sm text-muted-foreground">
        Your role doesn&apos;t allow you to view {what}. Ask your company owner if you need it.
      </p>
    </div>
  );
}
