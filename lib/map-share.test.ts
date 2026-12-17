/**
 * Sanity tests for map-links.ts and share-itinerary.ts.
 * Run: npx tsx --test lib/map-share.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { appleMapsDirectionsUrl, citymapperDirectionsUrl, formatCoord, googleMapsDirectionsUrl, googleMapsFromCurrentLocationUrl, googleMapsPlaceUrl, googleMapsRouteUrl } from "./map-links.ts";
import { buildItineraryShareText, buildStopShareText, deliverShare } from "./share-itinerary.ts";
import type { Itinerary, ItineraryStop } from "./nyc-types.ts";

const met = { latitude: 40.779437, longitude: -73.963244, name: "The Met" };
const park = { latitude: 40.7812, longitude: -73.9665, name: "Central Park & Lake" };

void test("formatCoord trims to 6 decimals", () => {
  assert.equal(formatCoord({ latitude: 40.12345678, longitude: -73.5 }), "40.123457,-73.5");
});

void test("Google Maps directions map Wayly modes", () => {
  assert.equal(googleMapsDirectionsUrl(met, park, "walk"), "https://www.google.com/maps/dir/?api=1&origin=40.779437,-73.963244&destination=40.7812,-73.9665&travelmode=walking");
  assert.match(googleMapsDirectionsUrl(met, park, "public_transit"), /travelmode=transit$/);
  assert.match(googleMapsDirectionsUrl(met, park, "taxi"), /travelmode=driving$/);
});

void test("first-stop directions let the map app use current location", () => {
  const url = new URL(googleMapsFromCurrentLocationUrl(met));
  assert.equal(url.searchParams.get("origin"), null);
  assert.equal(url.searchParams.get("destination"), "40.779437,-73.963244");
  assert.equal(url.searchParams.get("travelmode"), "walking");
});

void test("Apple Maps directions use dirflg", () => {
  assert.equal(appleMapsDirectionsUrl(met, park, "public_transit"), "https://maps.apple.com/?saddr=40.779437,-73.963244&daddr=40.7812,-73.9665&dirflg=r");
  assert.match(appleMapsDirectionsUrl(met, park, "walk"), /dirflg=w$/);
  assert.match(appleMapsDirectionsUrl(met, park, "taxi"), /dirflg=d$/);
});

void test("Citymapper encodes names", () => {
  assert.equal(citymapperDirectionsUrl(met, park), "https://citymapper.com/directions?startcoord=40.779437,-73.963244&endcoord=40.7812,-73.9665&startname=The%20Met&endname=Central%20Park%20%26%20Lake");
});

void test("whole route uses waypoints and caps them at 9", () => {
  const stops = Array.from({ length: 13 }, (_, index) => ({ latitude: 40.7 + index / 100, longitude: -74 }));
  const url = googleMapsRouteUrl(stops);
  assert.ok(url);
  const params = new URL(url).searchParams;
  assert.equal(params.get("origin"), "40.7,-74");
  assert.equal(params.get("destination"), "40.82,-74");
  assert.equal(params.get("waypoints")?.split("|").length, 9);
  assert.equal(params.get("travelmode"), "walking");
  assert.equal(googleMapsRouteUrl(stops.slice(0, 2))?.includes("waypoints"), false);
  assert.equal(googleMapsRouteUrl(stops.slice(0, 1)), null);
  assert.equal(googleMapsRouteUrl([{ latitude: Number.NaN, longitude: 0 }, met]), null);
});

void test("place search link", () => {
  assert.equal(googleMapsPlaceUrl(met), "https://www.google.com/maps/search/?api=1&query=40.779437,-73.963244");
});

const place = (name: string, latitude: number, longitude: number) => ({ id: name, name, neighborhood: "Upper East Side", latitude, longitude, interests: ["museum"], planningAllowanceUsd: 30, suggestedMinutes: 90, sourceName: "Official site", sourceUrl: "https://example.org", reviewedOn: "2026-11-01", accessNote: "", priceNote: "", imageUrl: "", imageCreditUrl: "", published: true }) as ItineraryStop["place"];
const stop = (id: string, name: string, time: string, latitude: number, longitude: number) => ({ id, placeId: id, name, time, durationMinutes: 90, expectedSpendUsd: 30, spendEstimated: false, reason: "", reasonSource: "rules", sourceName: "Official site", sourceUrl: "https://example.org/" + id, dataOrigin: "curated", place: place(name, latitude, longitude) }) as ItineraryStop;
const itinerary = { id: "it1", title: "Museum Mile morning", stops: [stop("a", "The Met", "10:00", met.latitude, met.longitude), stop("b", "Guggenheim", "12:00", 40.783, -73.959), stop("c", "Central Park", "14:00", park.latitude, park.longitude)], estimatedTotalSpendUsd: { min: 60, max: 75, status: "estimated" } } as unknown as Itinerary;

void test("itinerary share text", () => {
  const { title, text } = buildItineraryShareText(itinerary, { date: "2026-11-28", partySize: 2 });
  assert.equal(title, "Museum Mile morning");
  assert.match(text, /Sat, Nov 28, 2026/);
  assert.match(text, /1\. 10:00 AM · The Met \(Upper East Side\)/);
  assert.match(text, /3\. 2:00 PM · Central Park/);
  assert.match(text, /Estimated total spend for 2 people: \$60–\$75 \(estimate, not a quote\)/);
  assert.match(text, /https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=40\.779437,-73\.963244&destination=40\.7812,-73\.9665&travelmode=walking&waypoints=40\.783,-73\.959/);
  console.log(`\n${text}\n`);
});

void test("stop share text", () => {
  const { title, text } = buildStopShareText(itinerary.stops[0], { endTime: "11:30" });
  assert.equal(title, "The Met");
  assert.match(text, /10:00 – 11:30 AM · Upper East Side/);
  assert.match(text, /Estimated group spend: \$30 \(not a quote\)/);
  assert.match(text, /Source: https:\/\/example\.org\/a/);
  assert.match(text, /query=40\.779437,-73\.963244/);
});

void test("stop sharing does not present unreviewed zero allowance as free", () => {
  const base = itinerary.stops[0];
  const live = { ...base, dataOrigin: "realtime_geoapify", expectedSpendUsd: 0, place: { ...base.place, expectedSpendSemantics: "free" } } as ItineraryStop;
  assert.match(buildStopShareText(live).text, /\nEstimated group spend: Likely free · verify\n/);
  assert.match(buildStopShareText({ ...live, place: { ...live.place, expectedSpendSemantics: "unknown" } }).text, /\nEstimated group spend: Price unknown\n/);
  assert.match(buildStopShareText({ ...base, expectedSpendUsd: 0 }).text, /\nEstimated group spend: Free\n/);
  assert.match(buildStopShareText({ ...live, expectedSpendUsd: 25, spendEstimated: true }).text, /\nEstimated group spend: ~\$25 \(not a quote\)\n/);
});

void test("deliverShare: native, cancelled, clipboard fallback", async () => {
  const payload = { title: "t", text: "x" };
  assert.equal(await deliverShare(payload, { share: async () => {} }), "shared");
  const abort = Object.assign(new Error("cancelled"), { name: "AbortError" });
  assert.equal(await deliverShare(payload, { share: async () => { throw abort; }, clipboard: { writeText: async () => {} } }), "cancelled");
  let copied = "";
  assert.equal(await deliverShare(payload, { clipboard: { writeText: async (value) => { copied = value; } } }), "copied");
  assert.equal(copied, "x");
  assert.equal(await deliverShare(payload, { share: async () => { throw new Error("NotAllowedError"); }, clipboard: { writeText: async () => {} } }), "copied");
  assert.equal(await deliverShare(payload, {}), "failed");
});
