import type { Itinerary, ItineraryStop, NycPlace, PlaceCategory } from "./nyc-types.ts";

/**
 * Display helpers shared by the itinerary, detail, costs, explore and share
 * surfaces. Pure functions only — the planner keeps 24h "HH:MM" internally;
 * these turn it into what a US visitor expects to read.
 */

function minutesOf(time: string) {
  const [hours, mins] = time.split(":").map(Number);
  return Number.isFinite(hours) && Number.isFinite(mins) ? hours * 60 + mins : null;
}

function parts(totalMinutes: number) {
  const total = ((totalMinutes % 1440) + 1440) % 1440;
  const hours24 = Math.floor(total / 60);
  return { hour: hours24 % 12 === 0 ? 12 : hours24 % 12, minute: String(total % 60).padStart(2, "0"), period: hours24 < 12 ? "AM" : "PM" };
}

/** "14:00" → "2:00 PM". Unparseable input is returned unchanged. */
export function formatClock(time: string) {
  const total = minutesOf(time);
  if (total === null) return time;
  const { hour, minute, period } = parts(total);
  return `${hour}:${minute} ${period}`;
}

/** Rewrites every 24h "HH:MM" in a sentence as 12h ("Open 10:00–18:00" → "Open 10:00 AM–6:00 PM"). */
export function twelveHourText(text: string) {
  return text.replace(/\b([01]\d|2[0-4]):([0-5]\d)\b/g, (match) => formatClock(match === "24:00" ? "00:00" : match));
}

/** "14:00" + 60 → "2:00 – 3:00 PM"; "11:30" + 90 → "11:30 AM – 1:00 PM". */
export function formatTimeRange(start: string, durationMinutes: number) {
  const total = minutesOf(start);
  if (total === null) return start;
  const from = parts(total);
  const to = parts(total + durationMinutes);
  const left = `${from.hour}:${from.minute}${from.period === to.period ? "" : ` ${from.period}`}`;
  return `${left} – ${to.hour}:${to.minute} ${to.period}`;
}

/** Adds minutes to "HH:MM" and returns "HH:MM" (24h, wraps at midnight). */
export function addClockMinutes(time: string, minutes: number) {
  const total = minutesOf(time);
  if (total === null) return time;
  const next = ((total + minutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
}

const DAY_NOUN: Record<PlaceCategory, string> = {
  landmark: "landmarks", museum: "museum day", park: "park day", waterfront: "waterfront day", food: "food day",
  views: "views", architecture: "architecture walk", history: "history day", art: "art day", science: "science day",
  performance: "shows & music", family: "family day", coffee: "coffee crawl", library: "library day", shopping: "shopping day",
};

const GENERIC_TITLES = new Set(["", "your nyc day", "your nyc half day", "your day in nyc", "my day in nyc"]);

/**
 * A route title built from what is actually in the route, e.g.
 * "Upper East Side museum day" (the most visited neighbourhood plus the main kind of stop).
 * A specific title from the planner (not one of the generic defaults) wins.
 */
export function routeTitle(itinerary: Pick<Itinerary, "title" | "stops">) {
  if (itinerary.title && !GENERIC_TITLES.has(itinerary.title.trim().toLowerCase())) return itinerary.title;
  const stops = itinerary.stops;
  if (!stops.length) return "Your day in NYC";
  const counts = new Map<PlaceCategory, number>();
  for (const stop of stops) {
    const primary = stop.place?.interests?.[0];
    if (primary) counts.set(primary, (counts.get(primary) ?? 0) + 1);
  }
  const [topCategory] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  const noun = topCategory ? DAY_NOUN[topCategory] : "day";
  const areas = stops.map((stop) => stop.place?.neighborhood?.split(",")[0]?.trim()).filter((area): area is string => Boolean(area));
  if (!areas.length) return `NYC ${noun}`;
  // The most visited neighbourhood (ties → where the day starts) keeps the title to one short line.
  const areaCounts = new Map<string, number>();
  for (const area of areas) areaCounts.set(area, (areaCounts.get(area) ?? 0) + 1);
  const [mainArea] = [...areaCounts.entries()].sort((a, b) => b[1] - a[1] || areas.indexOf(a[0]) - areas.indexOf(b[0]))[0];
  return `${mainArea} ${noun}`;
}

/**
 * The map badge: total travel between stops instead of a bare "0 km walking"
 * when the day is mostly transit or taxi.
 */
export function travelSummary(itinerary: Pick<Itinerary, "transportSegments" | "estimatedWalkKm" | "routeSource">) {
  const segments = itinerary.transportSegments;
  const estimated = itinerary.routeSource === "geoapify" ? "" : " · est.";
  if (!segments.length) return `Single area · no travel${estimated}`;
  const min = segments.reduce((sum, segment) => sum + segment.estimatedMinutes.min, 0);
  const max = segments.reduce((sum, segment) => sum + segment.estimatedMinutes.max, 0);
  const minutes = min === max ? `~${min} min` : `${min}–${max} min`;
  const walking = segments.filter((segment) => segment.recommendedMode === "walk").length;
  if (walking === 0 || itinerary.estimatedWalkKm < 0.1) {
    const mainlyTaxi = segments.every((segment) => segment.recommendedMode === "taxi");
    return `${mainlyTaxi ? "By taxi" : "Mostly transit"} · ${minutes} travel${estimated}`;
  }
  if (walking === segments.length) return `${itinerary.estimatedWalkKm} km walk · ${minutes}${estimated}`;
  return `${itinerary.estimatedWalkKm} km walk + transit · ${minutes}${estimated}`;
}

/** True when the record says the venue is 21+ (bars, some rooftops). */
export function isAgeRestricted(place: Pick<NycPlace, "accessNote" | "priceNote" | "keywordTags">) {
  const text = `${place.accessNote ?? ""} ${place.priceNote ?? ""} ${(place.keywordTags ?? []).join(" ")}`;
  return /\b21\s?\+|\b21 and over\b|\bages? 21\b|\bover 21\b/i.test(text);
}

/** "~$35 / person (est.)", "~$80 total (est.)" or "Free" — instead of "planning allowance". */
export function spendLabel(place: Pick<NycPlace, "planningAllowanceUsd" | "expectedSpendSemantics">, options: { short?: boolean } = {}) {
  if (place.expectedSpendSemantics === "free" || place.planningAllowanceUsd === 0) return "Free";
  const suffix = options.short ? "" : " (est.)";
  if (place.expectedSpendSemantics === "group_fixed") return `~$${place.planningAllowanceUsd} total${suffix}`;
  return `~$${place.planningAllowanceUsd} / person${suffix}`;
}

/** A zero planning allowance on an unreviewed live listing is not a verified price. */
export function zeroSpendLabel(stop: Pick<ItineraryStop, "dataOrigin"> & { place?: Pick<NycPlace, "expectedSpendSemantics"> }) {
  if (stop.dataOrigin !== "realtime_geoapify") return "Free";
  return stop.place?.expectedSpendSemantics === "free" ? "Likely free · verify" : "Price unknown";
}
