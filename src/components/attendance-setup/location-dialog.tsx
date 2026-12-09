"use client";

import { Crosshair, ExternalLink, Loader2, MapPin } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { SelectField } from "@/components/employees/form-layout";
import { ActionForm } from "@/components/shared/action-form";
import { FormField } from "@/components/shared/form-field";
import { FormMessage } from "@/components/shared/form-message";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionToast } from "@/components/shared/use-action-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { mapsLink, type LatLng } from "@/lib/attendance/geo";
import { GEOFENCE_MODES, GEOFENCE_MODE_LABELS, type BranchGeoInput } from "@/lib/attendance/schema";
import { saveBranchLocationAction } from "@/server/actions/attendance-setup";
import { idleState, type ActionState } from "@/server/actions/types";

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function LocationDialog({
  companySlug,
  branch,
  trigger,
}: {
  companySlug: string;
  branch: { id: string; name: string; geo: BranchGeoInput | null };
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<(LatLng & { accuracyM?: number }) | null>(
    branch.geo ? { lat: branch.geo.lat, lng: branch.geo.lng } : null,
  );
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [state, action] = useActionState(async (prev: ActionState, fd: FormData) => {
    const res = await saveBranchLocationAction(prev, fd);
    if (res.status === "success") setOpen(false);
    return res;
  }, idleState);
  useActionToast(state);
  const e = state.fieldErrors ?? {};

  function locate() {
    if (!("geolocation" in navigator)) {
      setGeoError("This browser can't share its location. Paste the location below instead.");
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setPoint({
          lat: round(pos.coords.latitude),
          lng: round(pos.coords.longitude),
          accuracyM: Math.round(pos.coords.accuracy),
        });
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Location permission was refused. Allow it in the browser, or paste the location below."
            : "Couldn't get your location. Try again near a window, or paste it below.",
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setPoint(branch.geo ? { lat: branch.geo.lat, lng: branch.geo.lng } : null);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Office location · {branch.name}</DialogTitle>
          <DialogDescription>
            Staff checking in here must be within this distance of the office.
          </DialogDescription>
        </DialogHeader>
        <ActionForm key={String(open)} action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="companySlug" value={companySlug} />
          <input type="hidden" name="branchId" value={branch.id} />
          <input type="hidden" name="lat" value={point?.lat ?? ""} />
          <input type="hidden" name="lng" value={point?.lng ?? ""} />

          <div className="grid gap-2 rounded-xl border p-3">
            <p className="text-sm">
              Standing in the office? Use your phone&apos;s location. It&apos;s the most accurate.
            </p>
            <Button type="button" variant="outline" onClick={locate} disabled={locating}>
              {locating ? <Loader2 className="animate-spin" /> : <Crosshair />}
              {locating ? "Finding you…" : "Use my current location"}
            </Button>
            {geoError ? (
              <p className="text-xs text-negative" role="alert">
                {geoError}
              </p>
            ) : null}
            {point ? (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <MapPin className="size-4 text-positive" />
                <span className="num">
                  {point.lat}, {point.lng}
                </span>
                {point.accuracyM ? (
                  <span className="text-xs text-muted-foreground">(±{point.accuracyM} m)</span>
                ) : null}
                <a
                  href={mapsLink(point)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs underline underline-offset-4"
                >
                  View on map <ExternalLink className="size-3" />
                </a>
              </p>
            ) : null}
            {point?.accuracyM && point.accuracyM > 100 ? (
              <p className="text-xs text-review">
                That reading is rough. Switch on GPS and try again, or paste the location.
              </p>
            ) : null}
          </div>

          <FormField
            label="…or paste a location"
            name="place"
            placeholder="30.9010, 75.8573 or a Google Maps link"
            hint="In Google Maps, long-press the building and copy the numbers shown."
            errors={e.place}
          />
          <FormField
            label="Allowed distance (metres)"
            name="radiusM"
            type="number"
            inputMode="numeric"
            min={50}
            max={2000}
            step={10}
            defaultValue={branch.geo?.radiusM ?? 200}
            hint="200 m suits most showrooms. Bigger for large yards or service centres."
            errors={e.radiusM}
          />
          <SelectField
            label="Checking in from further away"
            name="mode"
            defaultValue={branch.geo?.mode ?? "flag"}
            errors={e.mode}
          >
            {GEOFENCE_MODES.map((m) => (
              <option key={m} value={m}>
                {GEOFENCE_MODE_LABELS[m]}
              </option>
            ))}
          </SelectField>
          <FormMessage
            status={state.status === "error" ? "error" : "idle"}
            message={state.message}
          />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <SubmitButton>Save location</SubmitButton>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
