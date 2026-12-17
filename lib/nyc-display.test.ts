import assert from "node:assert/strict";
import test from "node:test";
import { formatClock, formatTimeRange, twelveHourText, isAgeRestricted, routeTitle, spendLabel, travelSummary, zeroSpendLabel } from "./nyc-display.ts";
import type { Itinerary, ItineraryStop, NycPlace, TransportSegment } from "./nyc-types.ts";

const place = (name: string, neighborhood: string, interests: NycPlace["interests"]) => ({ name, neighborhood, interests }) as NycPlace;
const stop = (name: string, neighborhood: string, interests: NycPlace["interests"]) => ({ name, place: place(name, neighborhood, interests) }) as ItineraryStop;
const leg = (mode: TransportSegment["recommendedMode"], min: number, max: number) => ({ recommendedMode: mode, estimatedMinutes: { min, max } }) as TransportSegment;

void test("12-hour clock", () => {
  assert.equal(formatClock("14:00"), "2:00 PM");
  assert.equal(formatClock("00:15"), "12:15 AM");
  assert.equal(formatClock("12:00"), "12:00 PM");
  assert.equal(formatTimeRange("14:00", 60), "2:00 – 3:00 PM");
  assert.equal(formatTimeRange("11:30", 90), "11:30 AM – 1:00 PM");
  assert.equal(formatTimeRange("23:30", 60), "11:30 PM – 12:30 AM");
  assert.equal(twelveHourText("Open 10:00–18:00 on Thursdays · checked 2026-11-23"), "Open 10:00 AM–6:00 PM on Thursdays · checked 2026-11-23");
});

void test("route title from content", () => {
  const ues = [stop("The Met", "Upper East Side", ["museum", "art"]), stop("Guggenheim", "Upper East Side", ["museum", "architecture"])];
  assert.equal(routeTitle({ title: "Your NYC half day", stops: ues }), "Upper East Side museum day");
  const mixed = [stop("230 Fifth", "NoMad", ["views"]), stop("Frick", "Upper East Side", ["museum"]), stop("Asia Society", "Upper East Side", ["museum"])];
  assert.equal(routeTitle({ title: "Your NYC day", stops: mixed }), "Upper East Side museum day");
  const split = [stop("Poster House", "Chelsea", ["museum"]), stop("Whitney", "Meatpacking District", ["museum"])];
  assert.equal(routeTitle({ title: "Your NYC day", stops: split }), "Chelsea museum day");
  assert.equal(routeTitle({ title: "Museum Mile morning", stops: ues }), "Museum Mile morning");
});

void test("travel badge never says 0 km walking", () => {
  assert.equal(travelSummary({ transportSegments: [leg("public_transit", 22, 42)], estimatedWalkKm: 0, routeSource: "estimate" }), "Mostly transit · 22–42 min travel · est.");
  assert.equal(travelSummary({ transportSegments: [leg("walk", 7, 12), leg("walk", 5, 8)], estimatedWalkKm: 1.4, routeSource: "geoapify" }), "1.4 km walk · 12–20 min");
  assert.equal(travelSummary({ transportSegments: [leg("walk", 7, 12), leg("public_transit", 20, 30)], estimatedWalkKm: 0.6, routeSource: "partial" }), "0.6 km walk + transit · 27–42 min · est.");
});

void test("age restriction and spend wording", () => {
  assert.equal(isAgeRestricted({ accessNote: "Rooftop bar; 21+ at night", priceNote: "", keywordTags: [] }), true);
  assert.equal(isAgeRestricted({ accessNote: "Family friendly", priceNote: "", keywordTags: [] }), false);
  assert.equal(spendLabel({ planningAllowanceUsd: 35, expectedSpendSemantics: "per_person_reference" }), "~$35 / person (est.)");
  assert.equal(spendLabel({ planningAllowanceUsd: 0 }), "Free");
  assert.equal(spendLabel({ planningAllowanceUsd: 80, expectedSpendSemantics: "group_fixed" }, { short: true }), "~$80 total");
});

void test("zero-allowance stop wording reflects live price evidence", () => {
  assert.equal(zeroSpendLabel({ dataOrigin: "curated", place: { expectedSpendSemantics: "free" } }), "Free");
  assert.equal(zeroSpendLabel({ dataOrigin: "realtime_geoapify", place: { expectedSpendSemantics: "free" } }), "Likely free · verify");
  assert.equal(zeroSpendLabel({ dataOrigin: "realtime_geoapify", place: { expectedSpendSemantics: "unknown" } }), "Price unknown");
  assert.equal(zeroSpendLabel({ dataOrigin: "realtime_geoapify", place: {} }), "Price unknown");
});

void test("itinerary type stays compatible", () => {
  const sample = { title: "", stops: [] } as Pick<Itinerary, "title" | "stops">;
  assert.equal(routeTitle(sample), "Your day in NYC");
});
