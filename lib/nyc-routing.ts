import { describeHours } from "@/lib/nyc-opening-hours";
import { distanceKm, resolvePlanDurationHours } from "@/lib/nyc-geo";
import { planVisitSchedule } from "@/lib/nyc-route-quality";
import type { Itinerary, PlanRequest, TransportSegment } from "@/lib/nyc-types";

/**
 * Final-itinerary route validation with the Geoapify Routing API (the NYC
 * counterpart of mvp2's Amap Direction check). Runs on the server after a route
 * is chosen — never during candidate search — one request per leg:
 * walk → mode=walk, taxi → mode=drive, transit → mode=approximated_transit.
 * Each leg is isolated: a failure keeps that leg's static estimate. Fares are
 * not provided by Geoapify, so transit/taxi costs stay planning estimates.
 * Geoapify bills 1 credit per leg; results are cached in memory.
 */
export const ROUTE_VALIDATION_VERSION = "route-validation-geoapify-v2";

export class RouteConstraintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteConstraintError";
  }
}

type Leg = { coordinates: [number, number][]; meters: number; seconds: number };
type GeoapifyRoute = { features?: Array<{ geometry?: { type: string; coordinates: number[][][] | number[][] }; properties?: { distance?: number; time?: number } }> };

const ROUTING_URL = "https://api.geoapify.com/v1/routing";
const TIMEOUT_MS = 4500;
const cache = new Map<string, Leg>();

/** Clears cached legs between deterministic checks. */
export function clearRoutingCache() { cache.clear(); }

function routingKey() {
  return process.env.GEOAPIFY_KEY || process.env.NEXT_PUBLIC_GEOAPIFY_KEY || "";
}

const MODE: Record<TransportSegment["recommendedMode"], string> = { walk: "walk", taxi: "drive", public_transit: "approximated_transit" };
const LABEL: Record<TransportSegment["recommendedMode"], string> = { walk: "walking", taxi: "driving", public_transit: "approximate transit" };

async function fetchLeg(from: [number, number], to: [number, number], mode: string): Promise<Leg | null> {
  const key = routingKey();
  if (!key) return null;
  const waypoints = `${from[1]},${from[0]}|${to[1]},${to[0]}`;
  const cacheKey = `${mode}|${waypoints}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${ROUTING_URL}?waypoints=${encodeURIComponent(waypoints)}&mode=${mode}&apiKey=${encodeURIComponent(key)}`, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const feature = ((await response.json()) as GeoapifyRoute).features?.[0];
    const geometry = feature?.geometry;
    const seconds = feature?.properties?.time;
    const meters = feature?.properties?.distance;
    if (!geometry || (geometry.type !== "LineString" && geometry.type !== "MultiLineString") ||
        typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0 ||
        typeof meters !== "number" || !Number.isFinite(meters) || meters < 0) return null;
    const lines = (geometry.type === "MultiLineString" ? geometry.coordinates : [geometry.coordinates]) as number[][][];
    const validPoint = (point: unknown): point is [number, number] =>
      Array.isArray(point) && typeof point[0] === "number" && typeof point[1] === "number" &&
      Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
      Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
    if (!Array.isArray(lines) || !lines.length || lines.some((line) =>
      !Array.isArray(line) || line.length < 2 || !line.every(validPoint))) return null;
    const coordinates = lines.flat().map((point) => [point[0], point[1]] as [number, number]);
    const near = (actual: [number, number], expected: [number, number]) =>
      distanceKm({ longitude: actual[0], latitude: actual[1] }, { longitude: expected[0], latitude: expected[1] }) <= 0.3;
    if (coordinates.length < 2 || !near(coordinates[0], from) || !near(coordinates[coordinates.length - 1], to)) return null;
    const leg = { coordinates, meters, seconds };
    if (cache.size > 500) cache.delete(cache.keys().next().value as string);
    cache.set(cacheKey, leg);
    return leg;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const WALK_SWITCH_MINUTES = 30;
const MAX_DAY_WALK_KM = { easy: 5.5, balanced: 12, active: 18 } as const;

export async function validateItineraryRoute(itinerary: Itinerary, request: PlanRequest): Promise<Itinerary> {
  if (itinerary.stops.length < 2) return { ...itinerary, routeSource: "estimate" };
  if (!routingKey()) return { ...itinerary, routeSource: "estimate", warnings: [...itinerary.warnings, "Street routing is unavailable; travel times remain estimates."] };
  if (itinerary.transportSegments.length !== itinerary.stops.length - 1 || itinerary.transportSegments.some((segment, index) =>
    segment.fromStopId !== itinerary.stops[index].id || segment.toStopId !== itinerary.stops[index + 1].id))
    return { ...itinerary, routeSource: "estimate", routeGeometry: undefined, warnings: [...itinerary.warnings, "Street routing could not check every adjacent stop; travel times remain estimates."] };
  const point = (stopId: string): [number, number] | null => {
    const stop = itinerary.stops.find((item) => item.id === stopId);
    return stop ? [stop.place.longitude, stop.place.latitude] : null;
  };
  const legs = await Promise.all(itinerary.transportSegments.map(async (segment) => {
    const from = point(segment.fromStopId);
    const to = point(segment.toStopId);
    if (!from || !to) return { from, to, leg: null, mode: segment.recommendedMode };
    const leg = await fetchLeg(from, to, MODE[segment.recommendedMode]);
    // Straight-line distance can hide a river or a pier: a "short" walk that really takes
    // longer than WALK_SWITCH_MINUTES is re-routed as transit instead of shown as a long walk.
    if (leg && segment.recommendedMode === "walk" && leg.seconds / 60 > WALK_SWITCH_MINUTES) {
      const transit = await fetchLeg(from, to, MODE.public_transit);
      if (transit) return { from, to, leg: transit, mode: "public_transit" as const };
    }
    return { from, to, leg, mode: segment.recommendedMode };
  }));

  let walkMeters = 0;
  const transportSegments: TransportSegment[] = itinerary.transportSegments.map((segment, index) => {
    const { leg, mode } = legs[index];
    if (!leg) {
      if (segment.recommendedMode === "walk") walkMeters += Number.NaN; // mark: fall back to the static estimate below
      return segment;
    }
    if (mode === "walk") walkMeters += leg.meters;
    const minutes = Math.max(1, Math.round(leg.seconds / 60));
    const switched = mode !== segment.recommendedMode;
    return {
      ...segment,
      recommendedMode: mode,
      estimatedMinutes: { min: minutes, max: Math.ceil(minutes * 1.15) },
      ...(switched ? { estimatedCostUsd: { min: 2.9 * request.partySize, max: 5.8 * request.partySize } } : {}),
      uncertaintyNotice: switched
        ? "Walking here takes much longer than the straight-line distance suggests (river or pier in the way), so transit is suggested; time from a Geoapify approximate-transit route."
        : `Time from a Geoapify ${LABEL[mode]} route; live traffic, service changes and fares still need a check.`,
    };
  });
  const extraCost = transportSegments.reduce((total, segment, index) => (segment.recommendedMode !== itinerary.transportSegments[index].recommendedMode ? { min: total.min + (segment.estimatedCostUsd?.min ?? 0), max: total.max + (segment.estimatedCostUsd?.max ?? 0) } : total), { min: 0, max: 0 });
  const estimatedTotalSpendUsd = {
    ...itinerary.estimatedTotalSpendUsd,
    min: Math.ceil(itinerary.estimatedTotalSpendUsd.min + extraCost.min),
    max: Math.ceil(itinerary.estimatedTotalSpendUsd.max + extraCost.max),
  };
  if (estimatedTotalSpendUsd.max > request.totalBudgetUsd)
    throw new RouteConstraintError("Street routing adds transport cost beyond your budget. Increase the budget or choose a shorter route.");
  // Rebuild the visit schedule from the measured legs. Keeping old stop times
  // with new leg durations would make an impossible day look feasible.
  const route = itinerary.stops.map((stop) => stop.place);
  const schedule = planVisitSchedule(request, route, transportSegments);
  if (schedule.hoursConflicts.length)
    throw new RouteConstraintError(`Street travel time puts ${route[schedule.hoursConflicts[0]].name} outside its verified opening hours. Choose another time or fewer stops.`);
  if (!schedule.fits)
    throw new RouteConstraintError(`Street travel time no longer fits your ${resolvePlanDurationHours(request)}-hour day. Add time or choose fewer stops.`);
  const stops = itinerary.stops.map((stop, index) => ({
    ...stop,
    time: schedule.times[index],
    durationMinutes: schedule.visits[index],
    hoursStatus: schedule.hoursStatus[index] === "within_hours" ? "within_hours" as const : "unknown" as const,
    hoursNote: describeHours(stop.place, request.date),
  }));
  const estimatedWalkKm = Number.isFinite(walkMeters) ? Number((walkMeters / 1000).toFixed(1)) : itinerary.estimatedWalkKm;
  if (estimatedWalkKm > MAX_DAY_WALK_KM[request.walkingPreference])
    throw new RouteConstraintError("Street routing makes this walk longer than your selected pace allows. Try an easier route or a different transport preference.");
  const validated = legs.filter((item) => item.leg).length;
  const coordinates: [number, number][] = legs.flatMap(({ from, to, leg }) => (leg ? leg.coordinates : from && to ? [from, to] : []));
  return {
    ...itinerary,
    stops,
    transportSegments,
    estimatedTotalSpendUsd,
    warnings: [
      ...(validated < legs.length ? ["Street routing could not check every adjacent stop; some travel times remain estimates."] : []),
      ...(extraCost.max > 0 ? ["A walking leg was switched to transit after street routing; its fare is included in the estimate."] : []),
      ...(stops.some((stop, index) => stop.durationMinutes < itinerary.stops[index].durationMinutes) ? ["Some visits were shortened after street travel times were checked."] : []),
      ...itinerary.warnings,
    ],
    estimatedWalkKm,
    routeGeometry: validated ? { type: "LineString", coordinates } : undefined,
    routeSource: validated === legs.length ? "geoapify" : validated ? "partial" : "estimate",
  };
}
