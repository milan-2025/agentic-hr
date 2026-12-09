"use client";

import { Briefcase, Home, LogIn, LogOut, MapPin, Navigation } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DAY_MODE_LABELS,
  workedMinutes,
  type DayMode,
  type DayStatus,
} from "@/lib/attendance/day-status";
import { formatMinutes, formatTime } from "@/lib/format";
import { punchAction } from "@/server/actions/attendance";
import { StatusChip } from "./status";

export type CheckInCardData = {
  /** When the server built this (ISO): the timer starts from here so hydration matches. */
  renderedAt: string;
  dateLabel: string;
  shift: { name: string; startTime: string; endTime: string };
  mode: DayMode;
  kindLabel: string | null; // "Weekly off" / "Holiday" when it isn't a working day
  status: DayStatus;
  lateMinutes: number;
  checkedIn: boolean;
  wantsLocation: boolean;
  geofenced: boolean;
  review: "none" | "pending" | "approved" | "rejected";
  punches: { at: string; kind: "in" | "out"; note: string | null }[];
};

const MODE_ICON: Record<DayMode, typeof Home> = {
  office: Briefcase,
  wfh: Home,
  field: Navigation,
  remote: Home,
};

type Reading = { lat: number; lng: number; accuracyM: number };

/** One fresh GPS reading, or null if the phone can't or won't give one (the server decides). */
function readLocation(): Promise<Reading | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracyM: Math.round(p.coords.accuracy),
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

export function CheckInCard({ companySlug, data }: { companySlug: string; data: CheckInCardData }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"idle" | "locating" | "saving">("idle");
  const [now, setNow] = useState(() => Date.parse(data.renderedAt));

  // Live "worked so far" while checked in.
  useEffect(() => {
    if (!data.checkedIn) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [data.checkedIn]);

  const punches = data.punches.map((p) => ({ at: new Date(p.at), kind: p.kind }));
  const worked = workedMinutes(punches, new Date(Math.max(now, Date.parse(data.renderedAt))));
  const kind = data.checkedIn ? "out" : "in";
  const ModeIcon = MODE_ICON[data.mode];
  const busy = pending || step !== "idle";

  function go() {
    startTransition(async () => {
      let location: Reading | null = null;
      if (data.wantsLocation) {
        setStep("locating");
        location = await readLocation();
      }
      setStep("saving");
      const res = await punchAction({ companySlug, kind, location });
      setStep("idle");
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      if (res.flagged) toast.warning(res.message, { duration: 8000 });
      else toast.success(res.message);
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="today-heading"
      className="grid gap-4 rounded-2xl border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="today-heading" className="text-lg font-semibold">
            {data.dateLabel}
          </h2>
          <p className="text-sm text-muted-foreground">
            {data.shift.name} · {data.shift.startTime}–{data.shift.endTime}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-6 items-center gap-1.5 rounded-full border px-2 text-xs">
            <ModeIcon className="size-3.5" aria-hidden />
            {DAY_MODE_LABELS[data.mode]}
          </span>
          {data.kindLabel ? (
            <span className="inline-flex min-h-6 items-center rounded-full bg-muted px-2 text-xs text-muted-foreground">
              {data.kindLabel}
            </span>
          ) : null}
          <StatusChip status={data.status} />
        </div>
      </div>

      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs text-muted-foreground">Worked today</p>
          <p className="num text-3xl font-semibold tracking-tight" aria-live="polite">
            {formatMinutes(worked)}
          </p>
          {data.lateMinutes > 0 ? (
            <p className="text-xs text-review">Late by {formatMinutes(data.lateMinutes)}</p>
          ) : null}
        </div>
        {data.review === "pending" ? (
          <span className="rounded-full bg-review/15 px-2 py-1 text-xs text-review">
            Waiting for manager review
          </span>
        ) : data.review === "rejected" ? (
          <span className="rounded-full bg-negative/15 px-2 py-1 text-xs text-negative">
            Check-in rejected
          </span>
        ) : null}
      </div>

      <Button
        size="lg"
        onClick={go}
        disabled={busy}
        variant={kind === "in" ? "default" : "outline"}
        className="h-14 w-full text-base"
      >
        {kind === "in" ? <LogIn /> : <LogOut />}
        {step === "locating"
          ? "Finding your location…"
          : step === "saving"
            ? "Saving…"
            : kind === "in"
              ? "Check in"
              : "Check out"}
      </Button>
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {data.mode === "wfh" || data.mode === "remote"
          ? "Working from home today: your location is not asked for or saved."
          : data.mode === "field"
            ? "Field day: your location is saved with the check-in, not matched to the office."
            : data.geofenced
              ? "Your location is checked against your branch, only when you check in or out."
              : "Your branch's location isn't set, so no distance check today."}
      </p>

      {data.punches.length > 0 ? (
        <ol className="grid gap-1 border-t pt-3 text-sm">
          {data.punches.map((p) => (
            <li key={p.at} className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="text-muted-foreground">
                {p.kind === "in" ? "Checked in" : "Checked out"}
              </span>
              <span className="num font-medium">
                {formatTime(new Date(p.at))}
                {p.note ? (
                  <span className="ml-2 text-xs font-normal text-review">{p.note}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
