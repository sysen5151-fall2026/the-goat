import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectModelSelection, planWithResolvedCandidates, rankedPlaces } from "./nyc-planner.ts";
import { isFoodVenue } from "./nyc-route-quality.ts";
import type { PlanRequest } from "./nyc-types.ts";

const request: PlanRequest = {
  cityCode: "nyc", date: "2026-11-23", startTime: "10:00", duration: "half_day", durationHours: 4,
  partySize: 2, totalBudgetUsd: 220, interests: ["landmark", "architecture", "museum"],
  intentText: "Art and a relaxed lunch in Midtown", transportPreference: "smart", walkingPreference: "balanced",
  dining: "no_preference", accessibility: false, weatherPreference: "auto",
};

void test("a relaxed art-and-lunch request keeps a dedicated meal stop", () => {
  const candidates = rankedPlaces(request);
  assert.equal(candidates.stopCountPolicy.maxStops, 2);
  const result = planWithResolvedCandidates(request, candidates);
  assert.equal(result.mode, "controlled_fallback");
  assert.equal(result.itinerary.stops.length, 2);
  assert.ok(result.itinerary.stops.some((stop) => isFoodVenue(stop.place)));
  assert.ok(result.itinerary.stops.some((stop) => !isFoodVenue(stop.place)));
  assert.ok(result.itinerary.stops.some((stop) => isFoodVenue(stop.place) && stop.durationMinutes >= 45));
  assert.ok(result.itinerary.estimatedTotalSpendUsd.max <= request.totalBudgetUsd);
});

void test("the model cannot omit an available requested meal stop", () => {
  const candidates = rankedPlaces(request);
  assert.match(inspectModelSelection(request, ["moma", "rockefeller-center"], candidates).reason ?? "", /meal stop is missing/);
  assert.match(inspectModelSelection(request, ["moma", "halal-guys"], candidates).reason ?? "", /at least 45 minutes/);
});
