// TC-W03 Verify Eligible Candidates and LLM Boundary — executable acceptance procedure.
// Runs against the Wayly repository's lib/ code with a frozen curated catalog and mocked Geoapify.
// Run:  node --import ./tests/acceptance/alias.mjs --test tests/acceptance/tc-w03.test.ts
// Innoslate: TC-W03 verifies 1.4.1.1.3 Select Eligible POI Candidates (F.1.3 / C.2.1.3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rankedPlaces, inspectModelSelection } from "../../lib/nyc-planner.ts";
import { publishedPlaces, placeById } from "../../lib/nyc-places.ts";
import { distanceKm } from "../../lib/nyc-geo.ts";
import { effectiveInterests } from "../../lib/nyc-hashtags.ts";
import type { PlanRequest } from "../../lib/nyc-types.ts";
import rawCatalog from "../../data/nyc-poi-v1.json";

const catalog = rawCatalog;
const unpublishedIds = new Set(catalog.filter((p) => !p.published).map((p) => p.id));

function req(intentText: string, over: Partial<PlanRequest> = {}): PlanRequest {
  return {
    cityCode: "nyc", date: "2026-12-05", duration: "full_day", durationHours: 6, partySize: 2,
    totalBudgetUsd: 200, interests: effectiveInterests(intentText, []), intentText,
    transportPreference: "smart", walkingPreference: "balanced", dining: "no_preference", accessibility: false,
    ...over,
  } as PlanRequest;
}

const FIXTURES: PlanRequest[] = [
  req("Museums on the Upper East Side #museum"),
  req("A relaxed day in Brooklyn with waterfront views and a good lunch"),
  req("Cheap day with parks and coffee #park", { totalBudgetUsd: 40 }),
  req("Art galleries and dinner in Chelsea #art", { partySize: 4, totalBudgetUsd: 400 }),
  req("Science and history for kids #science", { durationHours: 4, duration: "half_day" }),
];

// ---------------------------------------------------------------- curated eligible set
void test("curated eligible set: only published records with identity, source URL and reviewed-on date", () => {
  let checked = 0;
  for (const r of FIXTURES) {
    const result = rankedPlaces(r);
    for (const p of result.candidates) {
      checked++;
      assert.ok(placeById[p.id], `out-of-catalog id ${p.id}`);
      assert.equal(p.published, true, `unpublished record ${p.id}`);
      assert.ok(!unpublishedIds.has(p.id), `unpublished id ${p.id}`);
      assert.match(p.sourceUrl ?? "", /^https?:\/\//, `missing source URL ${p.id}`);
      assert.match(p.reviewedOn ?? "", /^\d{4}-\d{2}-\d{2}/, `missing reviewed-on date ${p.id}`);
    }
  }
  assert.ok(checked > 0);
});

// ---------------------------------------------------------------- mocked Geoapify
function freeSpots(n: number) {
  const spots: Array<{ lat: number; lon: number }> = [];
  for (let lat = 40.70; lat < 40.80 && spots.length < n; lat += 0.004)
    for (let lon = -74.01; lon < -73.93 && spots.length < n; lon += 0.004) {
      const pt = { latitude: lat, longitude: lon };
      if (publishedPlaces.every((p) => distanceKm(p, pt) > 0.3) && spots.every((s) => distanceKm({ latitude: s.lat, longitude: s.lon }, pt) > 0.3))
        spots.push({ lat, lon });
    }
  return spots;
}

function feature(i: number, spot: { lat: number; lon: number }, withSource = true) {
  return {
    properties: {
      name: `Test Live Museum ${i}`, lat: spot.lat, lon: spot.lon, place_id: `testlive${i}x`,
      categories: ["entertainment.museum"], formatted: `${i} Test St, New York`,
      datasource: { raw: withSource ? { fee: "no", osm_type: "n", osm_id: 900000 + i } : { fee: "no" } },
    },
  };
}

async function freshAugment() {
  const mod = await import(new URL(`../../lib/nyc-realtime-poi.ts?fresh=${Math.random()}`, import.meta.url).href);
  return mod.augmentCandidatesWithRealtimeGeoapify as typeof import("../../lib/nyc-realtime-poi.ts").augmentCandidatesWithRealtimeGeoapify;
}

const liveReq = req("Museums on the Upper East Side #museum");
const NOW = "2026-11-27T06:00:00.000Z";

async function runLive(fetchImpl: () => Promise<unknown>) {
  const augment = await freshAugment();
  const base = rankedPlaces(liveReq);
  return { base, out: await augment(liveReq, base, publishedPlaces, { fetchImpl: fetchImpl as typeof fetch, apiKey: "test-key", now: () => NOW }) };
}
const okFetch = (features: unknown[]) => async () => ({ ok: true, status: 200, json: async () => ({ features }) });

for (const n of [0, 3, 8]) {
  void test(`live listings: ${n} valid Geoapify results → at most 3 admitted, labeled live/unreviewed`, async () => {
    const spots = freeSpots(n);
    assert.equal(spots.length, n);
    const { out } = await runLive(okFetch(spots.map((s, i) => feature(i, s))));
    const live = out.candidates.filter((p) => p.id.startsWith("geo-"));
    assert.ok(live.length <= 3, `admitted ${live.length} live records`);
    if (n === 0) assert.equal(live.length, 0);
    if (n >= 3) assert.equal(live.length, 3);
    for (const p of live) {
      assert.equal(p.published, false, "live record must not be marked published/reviewed");
      assert.equal(p.dataOrigin, "realtime_geoapify");
      assert.match(p.sourceName, /live listing/i);
      assert.match(p.sourceUrl, /^https:\/\/www\.openstreetmap\.org\/node\//);
      assert.equal(p.reviewedOn, NOW.slice(0, 10), "retrieval date recorded");
    }
    for (const p of out.candidates.filter((p) => !p.id.startsWith("geo-"))) assert.equal(p.published, true);
  });
}

void test("live listings without a source URL are rejected", async () => {
  const spots = freeSpots(4);
  const { out } = await runLive(okFetch(spots.map((s, i) => feature(100 + i, s, false))));
  assert.equal(out.candidates.filter((p) => p.id.startsWith("geo-")).length, 0);
});

void test("fee=yes gallery does not inherit the free gallery allowance", async () => {
  const gallery = feature(200, freeSpots(1)[0]);
  gallery.properties.name = "Test Paid Gallery";
  gallery.properties.categories = ["entertainment.culture.gallery"];
  gallery.properties.datasource.raw.fee = "yes";
  const { out } = await runLive(okFetch([gallery]));
  const live = out.candidates.find((p) => p.name === "Test Paid Gallery");
  assert.ok(live, "paid gallery should remain an eligible estimated listing");
  assert.equal(live.expectedSpendSemantics, "category_estimate");
  assert.equal(live.planningAllowanceUsd, 20);
});

for (const [label, impl] of [
  ["network failure", async () => { throw new Error("ECONNRESET"); }],
  ["HTTP 500", async () => ({ ok: false, status: 500, json: async () => ({}) })],
  ["malformed payload", async () => ({ ok: true, status: 200, json: async () => ({ features: "not-an-array" }) })],
] as const) {
  void test(`provider ${label} → controlled path keeps the curated shortlist`, async () => {
    const { base, out } = await runLive(impl);
    assert.ok(out.candidates.every((p) => p.published === true));
    assert.deepEqual(out.candidates.map((p) => p.id), base.candidates.map((p) => p.id));
  });
}

// ---------------------------------------------------------------- LLM boundary
void test("LLM boundary: unknown, duplicate and out-of-shortlist selections are rejected", () => {
  const r = FIXTURES[0];
  const cands = rankedPlaces(r);
  const ids = cands.candidates.map((p) => p.id);
  const k = cands.stopCountPolicy.minStops;
  assert.ok(ids.length >= k);
  const unknown = [...ids.slice(0, k - 1), "made-up-place-id"];
  assert.match(inspectModelSelection(r, unknown, cands).reason ?? "", /outside the candidate set/);
  const outside = publishedPlaces.find((p) => !ids.includes(p.id))!.id;
  assert.match(inspectModelSelection(r, [...ids.slice(0, k - 1), outside], cands).reason ?? "", /outside the candidate set/);
  if (unpublishedIds.size) {
    const hidden = [...unpublishedIds][0] as string;
    assert.match(inspectModelSelection(r, [...ids.slice(0, k - 1), hidden], cands).reason ?? "", /outside the candidate set/);
  }
  if (k >= 2) assert.match(inspectModelSelection(r, [...ids.slice(0, k - 1), ids[0]], cands).reason ?? "", /duplicate/);
});
