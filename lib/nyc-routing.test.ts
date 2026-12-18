import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveTimeWindowPolicy } from "./nyc-time-window.ts";
import { clearRoutingCache, RouteConstraintError, validateItineraryRoute } from "./nyc-routing.ts";
import { weatherScoreAdjustment, type WeatherAwareRequest } from "./nyc-weather.ts";
import { buildItineraryFromSelection, rankedPlaces, resolveCandidatesWithRealtimeFallback } from "./nyc-planner.ts";
import { publishedPlaces } from "./nyc-places.ts";
import { deriveStopCountPolicy } from "./nyc-stop-count-policy.ts";
import type { Itinerary, NycPlace, PlanRequest } from "./nyc-types.ts";

const request: PlanRequest = {
  cityCode: "nyc", date: "2026-11-24", startTime: "10:00", duration: "half_day", durationHours: 2,
  partySize: 1, totalBudgetUsd: 20, interests: ["museum"], intentText: "morning museums",
  transportPreference: "walk", walkingPreference: "balanced", dining: "no_preference", accessibility: false,
};

function place(id: string, hours = false): NycPlace {
  return {
    id, name: id, neighborhood: "Manhattan", latitude: 40.75, longitude: id === "second" ? -73.98 : -73.99,
    interests: ["museum"], planningAllowanceUsd: 0, suggestedMinutes: 30, sourceName: "Source",
    sourceUrl: "https://example.com", reviewedOn: "2026-11-23", accessNote: "", priceNote: "",
    imageUrl: "", imageCreditUrl: "", published: true,
    ...(hours ? { openingHours: { tue: [{ open: "10:30", close: "11:30" }] }, hoursSourceUrl: "https://example.com", hoursReviewedOn: "2026-11-23" } : {}),
  };
}

function itinerary(): Itinerary {
  const first = place("first"); const second = place("second", true);
  const stop = (item: NycPlace, index: number, time: string): Itinerary["stops"][number] => ({
    id: `stop_${index}`, placeId: item.id, name: item.name, time, durationMinutes: 30, expectedSpendUsd: 0,
    spendEstimated: false, reason: "", reasonSource: "rules", sourceName: item.sourceName, sourceUrl: item.sourceUrl,
    dataOrigin: "curated", hoursStatus: index === 2 ? "within_hours" : "unknown", place: item,
  });
  return {
    id: "nyc_test", status: "valid", title: "Test", overview: "", stops: [stop(first, 1, "10:00"), stop(second, 2, "10:40")],
    transportSegments: [{ fromStopId: "stop_1", toStopId: "stop_2", recommendedMode: "walk", estimatedMinutes: { min: 10, max: 10 }, estimatedCostUsd: { min: 0, max: 0 }, uncertaintyNotice: "" }],
    timeWindow: resolveTimeWindowPolicy(request), estimatedWalkKm: 1, estimatedTotalSpendUsd: { min: 0, max: 0, status: "estimated" },
    confidenceNote: "", warnings: [], version: "test", dataVersionId: "nyc-poi-v1",
  };
}

async function withGeoapify(seconds: number, transitSeconds: number | null, run: () => Promise<void>, coordinates = [[-73.99, 40.75], [-73.98, 40.75]], seen?: string[]) {
  const oldFetch = globalThis.fetch; const oldKey = process.env.GEOAPIFY_KEY;
  clearRoutingCache();
  process.env.GEOAPIFY_KEY = "test";
  globalThis.fetch = async (input) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    seen?.push(target);
    const mode = new URL(target).searchParams.get("mode");
    if (mode === "approximated_transit" && transitSeconds === null) return new Response("", { status: 503 });
    const time = mode === "approximated_transit" ? transitSeconds : seconds;
    return Response.json({ features: [{ geometry: { type: "LineString", coordinates }, properties: { distance: 1000, time } }] });
  };
  try { await run(); } finally { globalThis.fetch = oldFetch; if (oldKey === undefined) delete process.env.GEOAPIFY_KEY; else process.env.GEOAPIFY_KEY = oldKey; }
}

void test("explicit start time overrides a morning text cue", () => {
  assert.equal(resolveTimeWindowPolicy({ ...request, startTime: "14:15" }).startTime, "14:15");
});

void test("Auto weather has less influence than an explicit indoor preference", () => {
  const wet = { wet: true } as WeatherAwareRequest["weather"];
  const auto = { ...request, weather: wet, weatherPreference: "auto" } as WeatherAwareRequest;
  const indoor = { ...request, weather: wet, weatherPreference: "prefer_indoor" } as WeatherAwareRequest;
  assert.equal(weatherScoreAdjustment(place("first"), auto).delta, 20);
  assert.equal(weatherScoreAdjustment(place("first"), indoor).delta, 60);
});

void test("curated candidates are used without a live lookup when enough are available", async () => {
  const broad = { ...request, totalBudgetUsd: 500, durationHours: 6 };
  const curated = rankedPlaces(broad);
  assert.ok(curated.candidates.length >= curated.stopCountPolicy.minStops);
  let calls = 0;
  const result = await resolveCandidatesWithRealtimeFallback(broad, {
    apiKey: "test", fetchImpl: async () => { calls += 1; throw new Error("unexpected live lookup"); },
  });
  assert.equal(calls, 0);
  assert.deepEqual(result.candidates.map((place) => place.id), curated.candidates.map((place) => place.id));
});

void test("too few curated stops for a full day triggers a live lookup", async () => {
  // Five #science stops in one day: the #tag filter leaves fewer curated places than the asked-for minimum.
  const scarce = { ...request, duration: "full_day" as const, durationHours: 8, totalBudgetUsd: 20, interests: ["science" as const], startTime: "10:00", intentText: "five stops #science" };
  const curated = rankedPlaces(scarce);
  // The catalog keeps growing, so assert the condition that matters (too few curated stops) rather than an exact count.
  assert.ok(curated.candidates.length < deriveStopCountPolicy(scarce).minStops);
  let calls = 0;
  const result = await resolveCandidatesWithRealtimeFallback(scarce, {
    apiKey: "test", fetchImpl: async () => { calls += 1; return Response.json({ features: [] }); },
  });
  assert.ok(calls > 0);
  assert.equal(result.trace.usedRealtimeFallback, true);
});

void test("saved trip context keeps the chosen date and omits the transient forecast", () => {
  const input = { ...request, weather: { wet: true } } as WeatherAwareRequest;
  const plan = buildItineraryFromSelection(input, publishedPlaces.slice(0, 2), "test", { originalText: "", detectedSignals: [], confidence: "low", note: "" });
  assert.equal(plan.requestSnapshot?.date, "2026-11-24");
  assert.equal(plan.requestSnapshot?.startTime, "10:00");
  assert.equal(plan.requestSnapshot?.partySize, 1);
  assert.equal("weather" in (plan.requestSnapshot ?? {}), false);
  assert.equal("adjustment" in (plan.requestSnapshot ?? {}), false);
});

void test("a later-start adjustment persists its effective time for reopening", () => {
  const later = { ...request, adjustment: { itineraryId: "nyc_original", laterStart: true } };
  const plan = buildItineraryFromSelection(later, publishedPlaces.slice(0, 2), "test", { originalText: "", detectedSignals: [], confidence: "low", note: "" });
  assert.equal(plan.timeWindow.startTime, "11:30");
  assert.equal(plan.requestSnapshot?.startTime, "11:30");
  assert.equal(resolveTimeWindowPolicy(plan.requestSnapshot as PlanRequest).startTime, "11:30");
});

void test("street leg retimes stops when the route remains feasible", async () => {
  const seen: string[] = [];
  await withGeoapify(20 * 60, null, async () => {
    const routed = await validateItineraryRoute(itinerary(), request);
    assert.equal(routed.stops[1].time, "10:52");
    assert.equal(routed.stops[1].hoursStatus, "within_hours");
    assert.equal(routed.routeSource, "geoapify");
  }, undefined, seen);
  assert.equal(seen.length, 1);
  assert.equal(new URL(seen[0]).searchParams.get("waypoints"), "40.75,-73.99|40.75,-73.98");
});

void test("street routing applies a later start only once", async () => {
  await withGeoapify(20 * 60, null, async () => {
    const later = { ...request, adjustment: { itineraryId: "nyc_original", laterStart: true } };
    const original = itinerary();
    original.timeWindow = resolveTimeWindowPolicy(later);
    original.stops[0].time = "11:30";
    original.stops[1].time = "12:10";
    original.stops[1].place.openingHours = { tue: [{ open: "11:30", close: "13:00" }] };
    const routed = await validateItineraryRoute(original, later);
    assert.equal(routed.stops[0].time, "11:30");
    assert.equal(routed.stops[1].time, "12:22");
  });
});

void test("street routing refuses a new transit fare above the budget", async () => {
  await withGeoapify(40 * 60, 10 * 60, async () => {
    await assert.rejects(validateItineraryRoute(itinerary(), { ...request, totalBudgetUsd: 0 }), RouteConstraintError);
  });
});

void test("street routing refuses a stop that would miss verified hours", async () => {
  await withGeoapify(31 * 60, null, async () => {
    await assert.rejects(validateItineraryRoute(itinerary(), request), /outside its verified opening hours/);
  });
});

void test("street routing refuses an overlong day even when every venue is open", async () => {
  await withGeoapify(20 * 60, null, async () => {
    const original = itinerary();
    original.transportSegments[0].estimatedMinutes = { min: 0, max: 0 };
    original.stops[1].time = "10:30";
    await assert.rejects(validateItineraryRoute(original, { ...request, durationHours: 1 }), /no longer fits your 1-hour day/);
  });
});

void test("a missing adjacent leg cannot be labeled route-validated", async () => {
  await withGeoapify(10 * 60, null, async () => {
    const broken = itinerary();
    broken.transportSegments = [];
    const routed = await validateItineraryRoute(broken, request);
    assert.notEqual(routed.routeSource, "geoapify");
  });
});

void test("routing geometry for different endpoints cannot validate the requested leg", async () => {
  await withGeoapify(10 * 60, null, async () => {
    const routed = await validateItineraryRoute(itinerary(), request);
    assert.notEqual(routed.routeSource, "geoapify");
    assert.match(routed.warnings.join(" "), /remain estimates/);
  }, [[-74.1, 40.7], [-74.11, 40.7]]);
});

void test("one unavailable provider leg yields partial route status and keeps source evidence", async () => {
  const oldFetch = globalThis.fetch; const oldKey = process.env.GEOAPIFY_KEY;
  clearRoutingCache(); process.env.GEOAPIFY_KEY = "test";
  const route = itinerary();
  const third = { ...place("third"), longitude: -73.97 };
  route.stops.push({ ...route.stops[1], id: "stop_3", placeId: third.id, name: third.name, time: "11:20", place: third, sourceUrl: third.sourceUrl });
  route.transportSegments.push({ ...route.transportSegments[0], fromStopId: "stop_2", toStopId: "stop_3" });
  const seen: string[] = [];
  globalThis.fetch = async (input) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    seen.push(target);
    if (new URL(target).searchParams.get("waypoints") === "40.75,-73.98|40.75,-73.97") return new Response("", { status: 503 });
    return Response.json({ features: [{ geometry: { type: "LineString", coordinates: [[-73.99, 40.75], [-73.98, 40.75]] }, properties: { distance: 1000, time: 600 } }] });
  };
  try {
    const routed = await validateItineraryRoute(route, { ...request, durationHours: 3 });
    assert.equal(seen.length, 2);
    assert.equal(routed.routeSource, "partial");
    assert.match(routed.warnings.join(" "), /remain estimates/);
    assert.ok(routed.stops.every((stop) => stop.sourceUrl === "https://example.com" && stop.place.reviewedOn === "2026-11-23"));
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEOAPIFY_KEY; else process.env.GEOAPIFY_KEY = oldKey;
  }
});

void test("provider failure leaves an explicit route limitation", async () => {
  const oldFetch = globalThis.fetch; const oldKey = process.env.GEOAPIFY_KEY;
  clearRoutingCache(); process.env.GEOAPIFY_KEY = "test";
  globalThis.fetch = async () => { throw new Error("provider unavailable"); };
  try {
    const routed = await validateItineraryRoute(itinerary(), request);
    assert.equal(routed.routeSource, "estimate");
    assert.match(routed.warnings.join(" "), /remain estimates/);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEOAPIFY_KEY; else process.env.GEOAPIFY_KEY = oldKey;
  }
});


void test("malformed provider geometry and negative metrics remain estimates", async () => {
  const oldFetch = globalThis.fetch; const oldKey = process.env.GEOAPIFY_KEY;
  process.env.GEOAPIFY_KEY = "test";
  const points = [[-73.99, 40.75], [-73.98, 40.75]];
  const validGeometry = { type: "LineString", coordinates: points };
  const validProperties = { distance: 1000, time: 600 };
  const malformed = [
    { geometry: { type: "Polygon", coordinates: points }, properties: validProperties },
    { geometry: { type: "LineString", coordinates: [points[0], [200, 40], points[1]] }, properties: validProperties },
    { geometry: { type: "MultiLineString", coordinates: [[points[0]], [points[1]]] }, properties: validProperties },
    { geometry: validGeometry, properties: { ...validProperties, time: -1 } },
    { geometry: validGeometry, properties: { ...validProperties, distance: -1 } },
  ];
  try {
    for (const feature of malformed) {
      clearRoutingCache();
      globalThis.fetch = async () => Response.json({ features: [feature] });
      const routed = await validateItineraryRoute(itinerary(), request);
      assert.equal(routed.routeSource, "estimate");
      assert.match(routed.warnings.join(" "), /remain estimates/);
    }
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEOAPIFY_KEY; else process.env.GEOAPIFY_KEY = oldKey;
  }
});
