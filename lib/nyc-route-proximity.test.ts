import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveInterests } from "./nyc-hashtags.ts";
import { calculateRouteMetrics, inspectModelSelection, planWithResolvedCandidates, rankedPlaces } from "./nyc-planner.ts";
import { placeById } from "./nyc-places.ts";
import { chooseBestRoute, routeProximityIssue } from "./nyc-route-quality.ts";
import type { PlanRequest } from "./nyc-types.ts";

const intentText = "A relaxed day in Brooklyn with waterfront views and a good lunch.";
const request: PlanRequest = {
  cityCode: "nyc", date: "2026-12-05", duration: "full_day", durationHours: 6,
  partySize: 2, totalBudgetUsd: 200, interests: effectiveInterests(intentText, []),
  intentText, transportPreference: "smart", walkingPreference: "balanced",
  dining: "no_preference", accessibility: false,
};

const places = (ids: string[]) => ids.map((id) => placeById[id]);

void test("a short unnamed route rejects a far leg in both route selection and model validation", () => {
  const far = places(["brooklyn-bridge-park", "waterfront-museum-barge"]);
  assert.ok(routeProximityIssue(far, request, new Set()));

  const pool = places(["brooklyn-bridge-park", "time-out-market-new-york", "brooklyn-bridge", "waterfront-museum-barge"]);
  const chosen = chooseBestRoute(pool, request, { minStops: 3, maxStops: 3 }, new Set(), {
    segmentsFor: (route) => calculateRouteMetrics(request, route.map((place) => place.id)).transportSegments,
    withinBudget: () => true,
    scoreById: new Map(pool.map((place) => [place.id, place.id === "waterfront-museum-barge" ? 10_000 : 200])),
  });
  assert.ok(chosen);
  assert.ok(!chosen.route.some((place) => place.id === "waterfront-museum-barge"));

  const candidates = rankedPlaces(request);
  const selected = ["brooklyn-bridge-park", "waterfront-museum-barge", "restaurant-swoony-s"];
  assert.match(inspectModelSelection(request, selected, candidates).reason ?? "", /too far/i);
});

void test("a nearby Brooklyn route passes the shared distance rule", () => {
  const near = places(["brooklyn-bridge", "brooklyn-bridge-park", "restaurant-swoony-s"]);
  assert.equal(routeProximityIssue(near, request, new Set()), null);
  assert.equal(inspectModelSelection(request, near.map((place) => place.id), rankedPlaces(request)).reason, undefined);
});

void test("two places the user explicitly named may span a longer leg", () => {
  const named = places(["brooklyn-bridge-park", "waterfront-museum-barge"]);
  assert.equal(routeProximityIssue(named, request, new Set(named.map((place) => place.id))), null);
  assert.ok(routeProximityIssue(named, request, new Set([named[0].id])));
});

void test("a meal near either named anchor may bridge two explicitly chosen areas", () => {
  const namedIds = new Set(["moma", "brooklyn-bridge"]);
  assert.equal(routeProximityIssue(places(["moma", "urban-hawker", "brooklyn-bridge"]), request, namedIds), null);
  assert.equal(routeProximityIssue(places(["moma", "time-out-market-new-york", "brooklyn-bridge"]), request, namedIds), null);
  assert.ok(routeProximityIssue(places(["moma", "waterfront-museum-barge", "brooklyn-bridge"]), request, namedIds));
  assert.ok(routeProximityIssue(places(["moma", "urban-hawker", "brooklyn-bridge"]), request, new Set(["moma"])));
});

void test("an Ask adjustment may span distance only when both stops were explicitly chosen", () => {
  const bothExplicit: PlanRequest = {
    ...request,
    adjustment: {
      itineraryId: "uncached-explicit-pair",
      previousPlaceIds: ["brooklyn-bridge-park", "time-out-market-new-york", "brooklyn-bridge"],
      pinnedPlaceIds: ["brooklyn-bridge-park"],
      addPlaceIds: ["domino-park"],
      removePlaceIds: ["time-out-market-new-york", "brooklyn-bridge"],
      fewerStops: true,
    },
  };
  const accepted = planWithResolvedCandidates(bothExplicit, rankedPlaces(bothExplicit));
  assert.equal(accepted.mode, "controlled_fallback");
  assert.deepEqual(new Set(accepted.itinerary?.stops.map((stop) => stop.placeId)), new Set(["brooklyn-bridge-park", "domino-park"]));

  const oneExplicit: PlanRequest = {
    ...request,
    adjustment: {
      itineraryId: "uncached-single-pin",
      previousPlaceIds: ["brooklyn-bridge-park", "domino-park"],
      pinnedPlaceIds: ["brooklyn-bridge-park"],
    },
  };
  const rejected = planWithResolvedCandidates(oneExplicit, rankedPlaces(oneExplicit));
  assert.equal(rejected.mode, "insufficient_information");
  assert.match(rejected.insufficiencyReason ?? "", /too far/i);
});

void test("a nearby Ask restaurant swap still replans successfully", () => {
  const nearSwap: PlanRequest = {
    ...request,
    adjustment: {
      itineraryId: "uncached-near-swap",
      action: "replace",
      targetStopId: "stop_3",
      previousPlaceIds: ["brooklyn-bridge", "brooklyn-bridge-park", "restaurant-swoony-s"],
      addPlaceIds: ["grimaldis-pizzeria"],
    },
  };
  const result = planWithResolvedCandidates(nearSwap, rankedPlaces(nearSwap));
  assert.equal(result.mode, "controlled_fallback");
  assert.ok(result.itinerary?.stops.some((stop) => stop.placeId === "grimaldis-pizzeria"));
});
