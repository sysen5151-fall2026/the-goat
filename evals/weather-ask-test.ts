/**
 * Offline checks for weather-aware planning and multi-proposal Ask Wayly (no network: fetch is mocked).
 *
 *   npx esbuild evals/weather-ask-test.ts --bundle --platform=node --format=esm --outfile=/tmp/wayly-weather-test.mjs && node /tmp/wayly-weather-test.mjs
 */
import assert from "node:assert/strict";
import { askOptions, rulesAsk, validateModelAnswer, type AskAction, type AskStop } from "@/lib/nyc-ask";
import { placeById, publishedPlaces } from "@/lib/nyc-places";
import { planWithResolvedCandidates, rankedPlaces } from "@/lib/nyc-planner";
import type { NycPlace, PlanRequest, WeatherSummary } from "@/lib/nyc-types";
import {
  clearForecastCache, conditionForWmoCode, fetchNycForecast, forecastUrl, isForecastable, placeSetting,
  summarizeOpenMeteoDaily, weatherChipText, weatherScoreAdjustment, withWeather, type WeatherAwareRequest,
} from "@/lib/nyc-weather";

let passed = 0;
const test = async (name: string, run: () => void | Promise<void>) => {
  try { await run(); passed += 1; console.log(`ok   ${name}`); } catch (error) { console.error(`FAIL ${name}`); throw error; }
};

const fixture = (date: string, code: number, probability: number, max = 12, min = 8) => ({
  latitude: 40.71, longitude: -74.0, timezone: "America/New_York",
  daily_units: { time: "iso8601", weather_code: "wmo code", precipitation_probability_max: "%", temperature_2m_max: "°C", temperature_2m_min: "°C" },
  daily: { time: [date], weather_code: [code], precipitation_probability_max: [probability], temperature_2m_max: [max], temperature_2m_min: [min] },
});
const NOW = new Date("2026-11-23T15:00:00Z");
const DATE = "2026-11-25";
const wet = summarizeOpenMeteoDaily(fixture(DATE, 63, 85), DATE, NOW.toISOString()) as WeatherSummary;
const dry = summarizeOpenMeteoDaily(fixture(DATE, 1, 10, 16, 9), DATE, NOW.toISOString()) as WeatherSummary;

const baseRequest: PlanRequest = {
  cityCode: "nyc", date: DATE, duration: "full_day", durationHours: 9, partySize: 2, totalBudgetUsd: 300,
  interests: ["park", "views", "museum", "landmark", "waterfront"], intentText: "", transportPreference: "smart",
  walkingPreference: "balanced", dining: "no_preference", accessibility: false,
};
const withForecast = (request: PlanRequest, weather: WeatherSummary | null): WeatherAwareRequest => ({ ...request, weather });
const settingsOf = (places: NycPlace[]) => places.map((place) => placeSetting(place));
const count = (list: string[], value: string) => list.filter((item) => item === value).length;

await test("WMO codes map to conditions", () => {
  const cases: Array<[number | null, string]> = [[0, "clear"], [1, "clear"], [2, "cloudy"], [3, "cloudy"], [45, "cloudy"], [51, "rain"], [61, "rain"], [67, "rain"], [80, "rain"], [82, "rain"], [71, "snow"], [77, "snow"], [85, "snow"], [95, "storm"], [99, "storm"], [100, "unknown"], [null, "unknown"]];
  for (const [code, condition] of cases) assert.equal(conditionForWmoCode(code), condition, `code ${code}`);
});

await test("daily summary: wet flag, temperatures, note, missing day", () => {
  assert.equal(wet.condition, "rain");
  assert.equal(wet.wet, true);
  assert.equal(wet.temperatureMaxC, 12);
  assert.equal(wet.precipitationProbabilityMax, 85);
  assert.match(wet.note, /Rain likely · 8–12°C/);
  assert.equal(dry.wet, false);
  assert.equal(summarizeOpenMeteoDaily(fixture(DATE, 2, 60), DATE)?.wet, true, "≥50% precipitation counts as wet");
  assert.equal(summarizeOpenMeteoDaily(fixture(DATE, 3, 49), DATE)?.wet, false);
  assert.equal(summarizeOpenMeteoDaily(fixture(DATE, 3, 20), "2026-11-30"), null);
  assert.equal(summarizeOpenMeteoDaily({ error: true }, DATE), null);
  assert.equal(weatherChipText(wet), "🌧 Rain likely · 8–12°C · Open-Meteo forecast");
});

await test("forecast window is today + 15 days (NYC time)", () => {
  assert.equal(isForecastable("2026-11-23", NOW), true);
  assert.equal(isForecastable("2026-12-08", NOW), true);
  assert.equal(isForecastable("2026-12-09", NOW), false);
  assert.equal(isForecastable("2026-11-22", NOW), false);
  assert.equal(isForecastable("not-a-date", NOW), false);
  assert.match(forecastUrl(DATE), /latitude=40\.7128&longitude=-74\.006&daily=weather_code%2Cprecipitation_probability_max%2Ctemperature_2m_max%2Ctemperature_2m_min&timezone=America%2FNew_York&start_date=2026-11-25&end_date=2026-11-25/);
});

await test("fetchNycForecast: mocked fetch, cache, failures → null", async () => {
  clearForecastCache();
  let calls = 0;
  const ok = (async () => { calls += 1; return new Response(JSON.stringify(fixture(DATE, 63, 85))); }) as typeof fetch;
  const first = await fetchNycForecast(DATE, { fetchImpl: ok, now: () => NOW });
  assert.equal(first?.wet, true);
  await fetchNycForecast(DATE, { fetchImpl: ok, now: () => NOW });
  assert.equal(calls, 1, "second call is served from cache");
  clearForecastCache();
  assert.equal(await fetchNycForecast(DATE, { fetchImpl: (async () => { throw new Error("offline"); }) as typeof fetch, now: () => NOW }), null);
  clearForecastCache();
  assert.equal(await fetchNycForecast(DATE, { fetchImpl: (async () => new Response("nope", { status: 500 })) as typeof fetch, now: () => NOW }), null);
  clearForecastCache();
  const hang = ((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
  assert.equal(await fetchNycForecast(DATE, { fetchImpl: hang, now: () => NOW, timeoutMs: 30 }), null, "timeout → null");
  let farCalls = 0;
  assert.equal(await fetchNycForecast("2027-02-01", { fetchImpl: (async () => { farCalls += 1; return new Response("{}"); }) as typeof fetch, now: () => NOW }), null);
  assert.equal(farCalls, 0, "dates beyond 16 days never fetch");
});

await test("placeSetting: record value wins, else primary interest", () => {
  const sample = publishedPlaces[0];
  assert.equal(placeSetting({ ...sample, interests: ["park"], setting: "indoor" }), "indoor");
  assert.equal(placeSetting({ interests: ["museum", "park"] }), "indoor");
  assert.equal(placeSetting({ interests: ["performance"] }), "indoor");
  assert.equal(placeSetting({ interests: ["food"] }), "indoor");
  assert.equal(placeSetting({ interests: ["science"] }), "indoor");
  assert.equal(placeSetting({ interests: ["park", "museum"] }), "outdoor");
  assert.equal(placeSetting({ interests: ["waterfront"] }), "outdoor");
  assert.equal(placeSetting({ interests: ["views"] }), "outdoor");
  assert.equal(placeSetting({ interests: ["landmark"] }), "mixed");
  assert.equal(placeSetting({ interests: [] }), "mixed");
});

await test("scoring: a wet day ranks indoor candidates higher (real catalog)", () => {
  const dryRank = rankedPlaces(withForecast(baseRequest, dry));
  const wetRank = rankedPlaces(withForecast(baseRequest, wet));
  const drySettings = settingsOf(dryRank.candidates);
  const wetSettings = settingsOf(wetRank.candidates);
  console.log(`     shortlist dry: ${drySettings.join(",")}\n     shortlist wet: ${wetSettings.join(",")}`);
  assert.ok(count(wetSettings, "indoor") > count(drySettings, "indoor"), "more indoor candidates on a wet day");
  assert.ok(count(wetSettings, "outdoor") < count(drySettings, "outdoor"), "fewer outdoor candidates on a wet day");
  assert.equal(placeSetting(wetRank.candidates[0]), "indoor", "top candidate is indoor on a wet day");
  const dryPlan = planWithResolvedCandidates(withForecast(baseRequest, dry), dryRank);
  const wetPlan = planWithResolvedCandidates(withForecast(baseRequest, wet), wetRank);
  assert.ok(dryPlan.itinerary && wetPlan.itinerary);
  const dryStops = settingsOf(dryPlan.itinerary.stops.map((stop) => stop.place));
  const wetStops = settingsOf(wetPlan.itinerary.stops.map((stop) => stop.place));
  console.log(`     route dry: ${dryPlan.itinerary.stops.map((stop) => `${stop.name} (${placeSetting(stop.place)})`).join(" → ")}\n     route wet: ${wetPlan.itinerary.stops.map((stop) => `${stop.name} (${placeSetting(stop.place)})`).join(" → ")}`);
  assert.ok(count(wetStops, "outdoor") < count(dryStops, "outdoor") || count(wetStops, "indoor") > count(dryStops, "indoor"), "wet route is more indoor than the dry route");
  // "ignore" = no weather effect; "prefer_indoor" works without a forecast.
  assert.deepEqual(rankedPlaces(withForecast({ ...baseRequest, weatherPreference: "ignore" }, wet)).candidates.map((place) => place.id), dryRank.candidates.map((place) => place.id));
  const preferIndoor = { ...baseRequest, weatherPreference: "prefer_indoor" as const };
  assert.deepEqual(rankedPlaces(withForecast(preferIndoor, null)).candidates.map((place) => place.id), rankedPlaces(withForecast(preferIndoor, wet)).candidates.map((place) => place.id));
  const indoor = publishedPlaces.find((place) => placeSetting(place) === "indoor")!;
  assert.equal(weatherScoreAdjustment(indoor, withForecast(baseRequest, wet)).delta, 20);
  assert.equal(weatherScoreAdjustment(indoor, withForecast(preferIndoor, null)).delta, 60);
  assert.ok(wetRank.trace.rankingReasons.some((item) => item.reasons.some((reason) => reason.startsWith("Indoors"))));
});

await test("scoring: a named outdoor place (+200) still wins on a wet day", () => {
  const park = publishedPlaces.find((place) => /central park/i.test(place.name) && placeSetting(place) === "outdoor") ?? publishedPlaces.find((place) => placeSetting(place) === "outdoor")!;
  const request = withForecast({ ...baseRequest, intentText: `I want to visit ${park.name}` }, wet);
  const ranked = rankedPlaces(request);
  assert.equal(ranked.candidates[0].id, park.id);
  const plan = planWithResolvedCandidates(request, ranked);
  assert.ok(plan.itinerary?.stops.some((stop) => stop.placeId === park.id));
  const decorated = withWeather(plan.itinerary!, wet, request);
  assert.equal(decorated.weather?.wet, true);
  assert.match(decorated.warnings[0], new RegExp(`Rain is likely — .*${park.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.* outdoors`));
  assert.equal(withWeather(plan.itinerary!, dry, request).warnings.length, plan.itinerary!.warnings.length, "no warning on a dry day");
});

// A route with outdoor stops, for the Ask tests.
const dryPlan = planWithResolvedCandidates(withForecast(baseRequest, dry), rankedPlaces(withForecast(baseRequest, dry)));
const stops: AskStop[] = dryPlan.itinerary!.stops.map((stop) => ({ id: stop.id, placeId: stop.placeId, name: stop.name }));
const outdoorStops = stops.filter((stop) => placeSetting(placeById[stop.placeId]) === "outdoor");

await test("rulesAsk: wet day → one indoor swap per outdoor stop + re-plan for indoors", () => {
  assert.ok(outdoorStops.length > 0, "sample route has an outdoor stop");
  const answer = rulesAsk("It's raining, swap outdoor stops for indoor ones", baseRequest, stops, wet);
  const actions = answer.actions ?? [];
  console.log(`     reply: ${answer.reply}\n     actions: ${actions.map((action) => action.type === "replace" ? `${action.targetStopId}→${action.placeName}` : action.type).join(" | ")}`);
  assert.deepEqual(answer.action, actions[0]);
  assert.equal(actions[actions.length - 1].type, "indoor");
  const swaps = actions.filter((action): action is Extract<AskAction, { type: "replace" }> => action.type === "replace");
  assert.equal(swaps.length, outdoorStops.length);
  assert.deepEqual(swaps.map((swap) => swap.targetStopId), outdoorStops.map((stop) => stop.id));
  assert.equal(new Set(swaps.map((swap) => swap.placeId)).size, swaps.length, "distinct replacements");
  for (const swap of swaps) {
    assert.equal(placeSetting(placeById[swap.placeId]), "indoor");
    assert.ok(!stops.some((stop) => stop.placeId === swap.placeId), "not already in the route");
  }
  assert.match(answer.reply, /Rain likely/);
});

await test("rulesAsk: 'swap stop 2 for #food' → 3 options for that stop", () => {
  const answer = rulesAsk("Swap stop 2 for #food", baseRequest, stops, null);
  const actions = answer.actions ?? [];
  assert.equal(actions.length, 3);
  assert.ok(actions.every((action) => action.type === "replace" && action.targetStopId === "stop_2"));
  assert.equal(new Set(actions.map((action) => action.type === "replace" ? action.placeId : "")).size, 3);
  assert.ok(actions.every((action) => action.type === "replace" && placeById[action.placeId].interests.includes("food")));
  assert.match(answer.reply, /Here are 3 options/);
});

await test("rulesAsk: dry forecast question → no swaps; no-route indoor ask → indoor plan", () => {
  const answer = rulesAsk("What's the weather like?", baseRequest, stops, dry);
  assert.equal(answer.action.type, "none");
  assert.equal(answer.actions, undefined);
  assert.match(answer.reply, /Mostly clear/);
  const noRoute = rulesAsk("Plan an indoor day", baseRequest, [], null);
  assert.equal(noRoute.action.type, "indoor");
  const beyond = rulesAsk("Will it rain?", { ...baseRequest, date: "2027-03-01" }, stops, null);
  assert.match(beyond.reply, /next 16 days/);
  // Existing single-proposal behaviour is unchanged.
  assert.ok((rulesAsk("What if it rains?", baseRequest, stops, null).actions ?? []).some((action) => action.type === "indoor"), "unknown forecast + rain wording → indoor proposals");
  assert.equal(rulesAsk("Make it shorter", baseRequest, stops, wet).action.type, "shorten");
  assert.equal(rulesAsk("Make it cheaper", baseRequest, stops, wet).action.type, "budget");
});

await test("validateModelAnswer: every proposal is checked against code-owned options", () => {
  const options = askOptions("it's raining, anything indoors?", stops, baseRequest, wet);
  const target = outdoorStops[0];
  const indoor = options[target.id].find((place) => placeSetting(place) === "indoor");
  assert.ok(indoor, "indoor options offered for an outdoor stop");
  const good = validateModelAnswer(JSON.stringify({ reply: "Rain is likely — here's an indoor swap.", actions: [{ type: "replace", targetStopId: target.id, placeId: indoor.id }, { type: "indoor" }] }), stops, options);
  assert.equal(good?.actions?.length, 2);
  assert.equal(good?.action.type, "replace");
  const legacy = validateModelAnswer(JSON.stringify({ reply: "Shorter it is.", action: { type: "shorten" } }), stops, options);
  assert.equal(legacy?.action.type, "shorten");
  const invented = validateModelAnswer(JSON.stringify({ reply: "Try this.", actions: [{ type: "indoor" }, { type: "replace", targetStopId: target.id, placeId: "made-up-place" }] }), stops, options);
  assert.equal(invented, null, "one invalid proposal rejects the whole answer");
  const tooMany = validateModelAnswer(JSON.stringify({ reply: "Lots.", actions: Array.from({ length: 7 }, () => ({ type: "indoor" })) }), stops, options);
  assert.equal(tooMany, null);
});

console.log(`\n${passed} checks passed`);
