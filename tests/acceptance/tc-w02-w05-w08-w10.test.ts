import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveInterests } from "../../lib/nyc-hashtags.ts";
import { buildItineraryFromSelection, inspectModelSelection, planWithResolvedCandidates, rankedPlaces } from "../../lib/nyc-planner.ts";
import type { PlanRequest } from "../../lib/nyc-types.ts";

const request: PlanRequest = {
  cityCode: "nyc", date: "2026-12-19", duration: "full_day", durationHours: 8,
  partySize: 2, totalBudgetUsd: 350, interests: ["art"], intentText: "Art galleries in Chelsea #art",
  transportPreference: "smart", walkingPreference: "balanced", dining: "no_preference", accessibility: false,
};

void test("W02: a revised #tag changes the downstream candidate category while hard limits stay fixed", () => {
  const revised = { ...request, intentText: "Chelsea museums #museums" };
  revised.interests = effectiveInterests(revised.intentText, revised.interests);
  assert.deepEqual(revised.interests, ["museum"]);
  assert.equal(revised.durationHours, request.durationHours);
  assert.equal(revised.partySize, request.partySize);
  assert.equal(revised.totalBudgetUsd, request.totalBudgetUsd);
  const candidates = rankedPlaces(revised).candidates;
  assert.ok(candidates.length > 0);
  assert.ok(candidates.every((place) => place.interests.includes("museum")));
});

void test("W04/W08/W10: a fixed curated request yields eligible ordered stops within time and budget with source fields", () => {
  const candidates = rankedPlaces(request);
  const result = planWithResolvedCandidates(request, candidates);
  assert.equal(result.mode, "controlled_fallback");
  if (!result.itinerary) throw new Error("Expected a feasible initial itinerary.");
  const itinerary = result.itinerary;
  const draft = buildItineraryFromSelection(request, itinerary.stops.map((stop) => stop.place), "fixture-draft", candidates.intentParse);
  assert.equal(draft.status, "draft");
  assert.equal(itinerary.status, "valid");
  assert.deepEqual(itinerary.stops.map((stop) => stop.placeId), ["poster-house", "artechouse-nyc", "david-zwirner-chelsea", "hauser-wirth-22nd"]);
  assert.ok(itinerary.stops.every((stop) => candidates.candidates.some((place) => place.id === stop.placeId)));
  assert.ok(itinerary.stops.every((stop) => stop.place.published && /^https?:\/\//.test(stop.sourceUrl) && /^\d{4}-\d{2}-\d{2}$/.test(stop.place.reviewedOn)));
  assert.ok(itinerary.stops.every((stop, index) => index === 0 || stop.time >= itinerary.stops[index - 1].time));
  assert.ok(itinerary.estimatedTotalSpendUsd.max <= request.totalBudgetUsd);
  assert.deepEqual(itinerary.requestSnapshot?.interests, request.interests);
  assert.equal(itinerary.requestSnapshot?.durationHours, request.durationHours);
  assert.equal(itinerary.requestSnapshot?.partySize, request.partySize);
  assert.equal(itinerary.requestSnapshot?.totalBudgetUsd, request.totalBudgetUsd);
});

void test("W04: feasible budget and time boundaries plus revised preference change the draft while preserving limits", () => {
  const base = planWithResolvedCandidates(request, rankedPlaces(request));
  assert.equal(base.mode, "controlled_fallback");
  if (!base.itinerary) throw new Error("Expected a feasible initial draft.");
  const byBudget = { ...request, totalBudgetUsd: 30 };
  const budgetDraft = planWithResolvedCandidates(byBudget, rankedPlaces(byBudget));
  assert.equal(budgetDraft.mode, "controlled_fallback");
  assert.equal(budgetDraft.itinerary?.estimatedTotalSpendUsd.max, 30);
  assert.equal(budgetDraft.itinerary?.requestSnapshot?.totalBudgetUsd, 30);
  const byTime = { ...request, durationHours: 4 };
  const timeDraft = planWithResolvedCandidates(byTime, rankedPlaces(byTime));
  assert.equal(timeDraft.mode, "controlled_fallback");
  assert.ok(timeDraft.itinerary && timeDraft.itinerary.stops.length < base.itinerary.stops.length);
  assert.equal(timeDraft.itinerary.requestSnapshot?.durationHours, 4);
  const museum = { ...request, interests: ["museum" as const], intentText: "Chelsea museums #museums" };
  const revised = planWithResolvedCandidates(museum, rankedPlaces(museum));
  assert.equal(revised.mode, "controlled_fallback");
  assert.ok(revised.itinerary && revised.itinerary.stops.some((stop) => !base.itinerary.stops.some((old) => old.placeId === stop.placeId)));
  assert.ok(revised.itinerary.stops.every((stop) => stop.place.interests.includes("museum")));
  assert.equal(revised.itinerary.requestSnapshot?.totalBudgetUsd, request.totalBudgetUsd);
});

void test("W05: each time, budget, eligibility, source and meal-rule violation is rejected", () => {
  const candidates = rankedPlaces(request);
  const first = planWithResolvedCandidates(request, candidates);
  if (!first.itinerary) throw new Error(first.insufficiencyReason);
  const ids = first.itinerary.stops.map((stop) => stop.placeId);
  assert.equal(inspectModelSelection(request, ids, candidates).reason, undefined);
  const edgeRequest = { ...request, totalBudgetUsd: 30 };
  const edgeCandidates = rankedPlaces(edgeRequest);
  const edge = planWithResolvedCandidates(edgeRequest, edgeCandidates);
  assert.equal(edge.itinerary?.estimatedTotalSpendUsd.max, 30);
  if (!edge.itinerary) throw new Error("Expected a valid exact-budget draft.");
  const accepted = inspectModelSelection(edgeRequest, edge.itinerary.stops.map((stop) => stop.placeId), edgeCandidates);
  assert.equal(accepted.reason, undefined);
  assert.equal(accepted.itinerary?.status, "valid");
  assert.equal(accepted.itinerary?.requestSnapshot?.totalBudgetUsd, 30);
  assert.match(inspectModelSelection({ ...request, durationHours: 1 }, ids, candidates).reason ?? "", /isn't enough/);
  assert.match(inspectModelSelection({ ...request, totalBudgetUsd: 20 }, ids, candidates).reason ?? "", /exceeds the total budget/);
  for (const change of [{ published: false }, { sourceUrl: "" }]) {
    const tainted = { ...candidates, candidates: candidates.candidates.map((place) => place.id === ids[0] ? { ...place, ...change } : place) };
    assert.match(inspectModelSelection(request, ids, tainted).reason ?? "", /published status or complete source evidence/);
  }
  const withFood = { ...candidates, candidates: [...candidates.candidates, { ...candidates.candidates[0], id: "fixture-food", interests: ["food" as const] }] };
  assert.match(inspectModelSelection({ ...request, intentText: "Relaxed lunch in Chelsea" }, ids, withFood).reason ?? "", /requested meal stop is missing/);
});

void test("W08: a Shorten revision removes one stop; unsupported accessibility yields explicit insufficiency", () => {
  const first = planWithResolvedCandidates(request, rankedPlaces(request));
  if (!first.itinerary) throw new Error(first.insufficiencyReason);
  const revised: PlanRequest = { ...request, adjustment: { itineraryId: first.itinerary.id, action: "shorten", fewerStops: true, previousPlaceIds: first.itinerary.stops.map((stop) => stop.placeId) } };
  const second = planWithResolvedCandidates(revised, rankedPlaces(revised));
  assert.equal(second.mode, "controlled_fallback");
  if (!second.itinerary) throw new Error("Expected a feasible shortened itinerary.");
  assert.equal(second.itinerary.stops.length, first.itinerary.stops.length - 1);
  assert.deepEqual(second.itinerary.adjustmentPreservation?.removedPlaceIds, ["hauser-wirth-22nd"]);
  assert.equal(second.itinerary.requestSnapshot?.totalBudgetUsd, request.totalBudgetUsd);
  const impossible = { ...request, accessibility: true };
  const blocked = planWithResolvedCandidates(impossible, rankedPlaces(impossible));
  assert.equal(blocked.mode, "insufficient_information");
  assert.equal(blocked.itinerary, null);
  assert.match(blocked.insufficiencyReason, /verified accessibility evidence/);
});
