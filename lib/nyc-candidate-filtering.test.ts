import assert from "node:assert/strict";
import { test } from "node:test";
import { parseIntent, placeMentionedInText } from "./nyc-candidate-filtering.ts";
import { distanceKm } from "./nyc-geo.ts";
import { effectiveInterests } from "./nyc-hashtags.ts";
import { planWithResolvedCandidates, rankedPlaces } from "./nyc-planner.ts";
import { placeById } from "./nyc-places.ts";
import { isFoodVenue } from "./nyc-route-quality.ts";
import type { PlanRequest } from "./nyc-types.ts";

const museum = placeById["waterfront-museum-barge"];

void test("a waterfront preference does not name Waterfront Museum", () => {
  const text = "A relaxed day in Brooklyn with waterfront views and a good lunch.";
  assert.equal(placeMentionedInText(museum, text.toLowerCase()), false);
  assert.deepEqual(parseIntent(text, [museum]).detectedSignals, []);
});

void test("the full Waterfront Museum name still counts as a named place", () => {
  const text = "Visit Waterfront Museum in Brooklyn.";
  assert.equal(placeMentionedInText(museum, text.toLowerCase()), true);
  assert.deepEqual(parseIntent(text, [museum]).detectedSignals, [museum.name]);
});

void test("a named cross-area route keeps a nearby relaxed lunch option", () => {
  const intentText = "Visit MoMA and Brooklyn Bridge with a relaxed lunch";
  const request: PlanRequest = {
    cityCode: "nyc", date: "2026-12-05", duration: "full_day", durationHours: 6,
    partySize: 2, totalBudgetUsd: 200, interests: effectiveInterests(intentText, []), intentText,
    transportPreference: "smart", walkingPreference: "balanced", dining: "no_preference", accessibility: false,
  };
  const candidates = rankedPlaces(request);
  const named = [placeById.moma, placeById["brooklyn-bridge"]];
  assert.ok(candidates.candidates.some((place) => isFoodVenue(place) && place.suggestedMinutes >= 45
    && named.some((anchor) => distanceKm(anchor, place) <= 2.5)));
  const result = planWithResolvedCandidates(request, candidates);
  assert.ok(result.itinerary, result.insufficiencyReason);
  const meal = result.itinerary.stops.find((stop) => isFoodVenue(stop.place) && stop.durationMinutes >= 45);
  assert.ok(meal);
  assert.ok(named.some((anchor) => distanceKm(anchor, meal.place) <= 2.5));
  assert.ok(named.every((place) => result.itinerary?.stops.some((stop) => stop.placeId === place.id)));
});
