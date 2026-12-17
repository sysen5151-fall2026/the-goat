/**
 * Plain-text sharing for itineraries and single stops. Wayly has no public
 * pages (a shared link would make the recipient sign in), so we share the
 * content itself. Pure functions; the UI decides between navigator.share and
 * the clipboard.
 */
import type { Itinerary, ItineraryStop } from "./nyc-types.ts";
import { googleMapsPlaceUrl, googleMapsRouteUrl, type HandoffMode } from "./map-links.ts";
import { formatClock, formatTimeRange, routeTitle, zeroSpendLabel } from "./nyc-display.ts";

export type SharePayload = { title: string; text: string };

/** "2026-11-28" → "Sat, Nov 28, 2026"; anything unparseable is returned as-is. */
export function formatShareDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(parsed);
}

export function formatSpendRange(range: { min: number; max: number }): string {
  return range.min === range.max ? `$${range.max}` : `$${range.min}–$${range.max}`;
}

/** Whole itinerary as one Google Maps route (first stop → last stop, middle stops as waypoints). */
export function itineraryRouteUrl(itinerary: Itinerary, mode: Exclude<HandoffMode, "public_transit"> = "walk"): string | null {
  return googleMapsRouteUrl(itinerary.stops.flatMap((stop) => stop.place ? [{ latitude: stop.place.latitude, longitude: stop.place.longitude, name: stop.name }] : []), mode);
}

export function buildItineraryShareText(itinerary: Itinerary, options: { date: string; partySize?: number }): SharePayload {
  const title = routeTitle(itinerary);
  const lines: string[] = [title, formatShareDate(options.date), ""];
  itinerary.stops.forEach((stop, index) => {
    const neighborhood = stop.place?.neighborhood;
    lines.push(`${index + 1}. ${formatClock(stop.time)} · ${stop.name}${neighborhood ? ` (${neighborhood})` : ""}`);
  });
  const party = options.partySize && options.partySize > 1 ? ` for ${options.partySize} people` : "";
  lines.push("", `Estimated total spend${party}: ${formatSpendRange(itinerary.estimatedTotalSpendUsd)} (estimate, not a quote)`);
  const routeUrl = itineraryRouteUrl(itinerary);
  if (routeUrl) lines.push("", `Whole route in Google Maps: ${routeUrl}`);
  lines.push("", "Planned with Wayly. Check opening hours and prices before you go.");
  return { title, text: lines.join("\n") };
}

export function buildStopShareText(stop: ItineraryStop, options: { endTime?: string } = {}): SharePayload {
  const place = stop.place;
  const lines: string[] = [stop.name];
  const when = stop.durationMinutes ? formatTimeRange(stop.time, stop.durationMinutes) : options.endTime ? `${formatClock(stop.time)} – ${formatClock(options.endTime)}` : formatClock(stop.time);
  lines.push(place?.neighborhood ? `${when} · ${place.neighborhood}` : when);
  lines.push(stop.expectedSpendUsd ? `Estimated group spend: ${stop.spendEstimated ? "~" : ""}$${stop.expectedSpendUsd} (not a quote)` : `Estimated group spend: ${zeroSpendLabel(stop)}`);
  if (stop.sourceUrl) lines.push(`Source: ${stop.sourceUrl}`);
  if (place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)) lines.push(`Google Maps: ${googleMapsPlaceUrl({ latitude: place.latitude, longitude: place.longitude })}`);
  return { title: stop.name, text: lines.join("\n") };
}

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";
type ShareCapableNavigator = { share?: (data: { title?: string; text?: string }) => Promise<void>; clipboard?: { writeText: (text: string) => Promise<void> } };

/**
 * Uses the native share sheet when available, otherwise copies to the clipboard.
 * A user cancelling the share sheet (AbortError) is reported as "cancelled" so
 * the caller can stay silent. Other share errors fall back to the clipboard.
 */
export async function deliverShare(payload: SharePayload, nav: ShareCapableNavigator | undefined = typeof navigator === "undefined" ? undefined : navigator): Promise<ShareOutcome> {
  if (nav?.share) {
    try { await nav.share({ title: payload.title, text: payload.text }); return "shared"; }
    catch (error) { if ((error as { name?: string } | null)?.name === "AbortError") return "cancelled"; }
  }
  if (nav?.clipboard) {
    try { await nav.clipboard.writeText(payload.text); return "copied"; } catch { return "failed"; }
  }
  return "failed";
}
