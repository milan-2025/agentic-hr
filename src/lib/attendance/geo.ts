/**
 * PURE location checks for check-in. The phone only sends coordinates and their accuracy;
 * the decision "inside or outside the branch" is always made here, on the server.
 */

export type LatLng = { lat: number; lng: number };
export type LocationReading = LatLng & { accuracyM: number };
export type BranchGeo = LatLng & { radiusM: number };

/** Readings rougher than this (Wi-Fi/IP guesses) are not trusted either way. */
export const MAX_ACCURACY_M = 150;
/** At most this much of a reading's uncertainty is given in the employee's favour. */
export const ACCURACY_ALLOWANCE_M = 50;

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle (haversine) distance in metres. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type LocationCheck =
  | { result: "inside"; distanceM: number }
  | { result: "outside"; distanceM: number }
  | { result: "too_rough"; accuracyM: number }
  | { result: "no_location" };

/**
 * Inside when the distance is within the radius, plus up to 50 m of the reading's own
 * uncertainty (indoor GPS drifts 20–100 m; nobody should be refused at the showroom door).
 * A reading worse than 150 m is "too rough": ask them to switch on GPS and retry.
 */
export function checkLocation(office: BranchGeo, reading: LocationReading | null): LocationCheck {
  if (!reading) return { result: "no_location" };
  if (!(reading.accuracyM >= 0) || reading.accuracyM > MAX_ACCURACY_M) {
    return { result: "too_rough", accuracyM: Math.round(reading.accuracyM) };
  }
  const distanceM = Math.round(distanceMeters(office, reading));
  const allowance = Math.min(reading.accuracyM, ACCURACY_ALLOWANCE_M);
  return distanceM <= office.radiusM + allowance
    ? { result: "inside", distanceM }
    : { result: "outside", distanceM };
}

/** "320 m" / "1.2 km". */
export function formatDistance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`;
}

/**
 * Coordinates from what HR pastes: "30.9010, 75.8573" or a full Google Maps link
 * (…/@30.9010,75.8573,17z, …?q=30.9010,75.8573, …!3d30.9010!4d75.8573).
 * Short links (maps.app.goo.gl) hide the coordinates, so they return null.
 */
export function parseCoordinates(input: string): LatLng | null {
  const text = decodeURIComponent(input.trim());
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, // place pin (most precise)
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

export function mapsLink({ lat, lng }: LatLng): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}
