/**
 * Deep links into third-party map apps. Pure functions, no DOM access.
 * Wayly only hands off endpoints and a travel mode; the map app owns live
 * routing, fares, and execution. Wayly never starts navigation, rides, or payment.
 */

export type MapPoint = { latitude: number; longitude: number; name?: string };
export type HandoffMode = "walk" | "public_transit" | "taxi";
export type MapProvider = "google" | "apple" | "citymapper";

/** Google Maps directions accept at most 9 intermediate waypoints. */
export const GOOGLE_MAX_WAYPOINTS = 9;

/** "LAT,LNG" with up to 6 decimals (≈0.1 m), trailing zeros trimmed. */
export function formatCoord(point: MapPoint): string {
  const round = (value: number) => String(Number(value.toFixed(6)));
  return `${round(point.latitude)},${round(point.longitude)}`;
}

function isValidPoint(point: MapPoint | null | undefined): point is MapPoint {
  return Boolean(point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude) && Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180);
}

/** Builds a query string. Coordinates stay readable ("40.7,-73.9"); every other character is percent-encoded. */
function buildQuery(params: Array<[string, string]>): string {
  return params.map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%2C/g, ",")}`).join("&");
}

const googleTravelMode: Record<HandoffMode, string> = { walk: "walking", public_transit: "transit", taxi: "driving" };
const appleDirFlag: Record<HandoffMode, string> = { walk: "w", public_transit: "r", taxi: "d" };

export function googleMapsDirectionsUrl(origin: MapPoint, destination: MapPoint, mode: HandoffMode): string {
  return `https://www.google.com/maps/dir/?${buildQuery([["api", "1"], ["origin", formatCoord(origin)], ["destination", formatCoord(destination)], ["travelmode", googleTravelMode[mode]]])}`;
}

/** Omitting origin lets the map app use the traveler's current location. */
export function googleMapsFromCurrentLocationUrl(destination: MapPoint, mode: HandoffMode = "walk"): string {
  return `https://www.google.com/maps/dir/?${buildQuery([["api", "1"], ["destination", formatCoord(destination)], ["travelmode", googleTravelMode[mode]]])}`;
}

export function appleMapsDirectionsUrl(origin: MapPoint, destination: MapPoint, mode: HandoffMode): string {
  return `https://maps.apple.com/?${buildQuery([["saddr", formatCoord(origin)], ["daddr", formatCoord(destination)], ["dirflg", appleDirFlag[mode]]])}`;
}

/** Citymapper picks its own mode mix; names are passed so the trip is readable in the app. */
export function citymapperDirectionsUrl(origin: MapPoint, destination: MapPoint): string {
  const params: Array<[string, string]> = [["startcoord", formatCoord(origin)], ["endcoord", formatCoord(destination)]];
  if (origin.name) params.push(["startname", origin.name]);
  if (destination.name) params.push(["endname", destination.name]);
  return `https://citymapper.com/directions?${buildQuery(params)}`;
}

export function mapDirectionsUrl(provider: MapProvider, origin: MapPoint, destination: MapPoint, mode: HandoffMode): string {
  if (provider === "google") return googleMapsDirectionsUrl(origin, destination, mode);
  if (provider === "apple") return appleMapsDirectionsUrl(origin, destination, mode);
  return citymapperDirectionsUrl(origin, destination);
}

/**
 * Whole route in Google Maps: origin = first stop, destination = last stop,
 * waypoints = middle stops joined by "|". Middle stops beyond the 9-waypoint
 * limit are dropped (origin and destination are always kept). Returns null
 * when fewer than two valid stops remain. Transit is not offered here because
 * Google Maps ignores waypoints for transit directions.
 */
export function googleMapsRouteUrl(stops: MapPoint[], mode: Exclude<HandoffMode, "public_transit"> = "walk"): string | null {
  const valid = stops.filter(isValidPoint);
  if (valid.length < 2) return null;
  const origin = valid[0]; const destination = valid[valid.length - 1];
  const middle = valid.slice(1, -1).slice(0, GOOGLE_MAX_WAYPOINTS);
  const params: Array<[string, string]> = [["api", "1"], ["origin", formatCoord(origin)], ["destination", formatCoord(destination)], ["travelmode", googleTravelMode[mode]]];
  // "|" separates waypoints; it is sent percent-encoded (%7C), as Google recommends.
  if (middle.length) params.push(["waypoints", middle.map(formatCoord).join("|")]);
  return `https://www.google.com/maps/dir/?${buildQuery(params)}`;
}

/** Google Maps place search for a single coordinate. */
export function googleMapsPlaceUrl(point: MapPoint): string {
  return `https://www.google.com/maps/search/?${buildQuery([["api", "1"], ["query", formatCoord(point)]])}`;
}
