import assert from "node:assert/strict";
import { test } from "node:test";
import { nycPlanRequestSchema } from "./nyc-plan-contract.ts";

const request = {
  cityCode: "nyc", date: "2028-02-29", duration: "full_day", durationHours: 8,
  partySize: 2, totalBudgetUsd: 350, interests: ["art"], intentText: "Chelsea art",
  transportPreference: "smart", walkingPreference: "balanced", dining: "no_preference", accessibility: false,
};

void test("W01: a valid leap-day request and its revision retain submitted limits", () => {
  const first = nycPlanRequestSchema.parse(request);
  const revised = nycPlanRequestSchema.parse({ ...first, totalBudgetUsd: 240, adjustment: { itineraryId: "nyc_1", fewerStops: true } });
  assert.equal(first.date, "2028-02-29");
  assert.equal(revised.totalBudgetUsd, 240);
  assert.equal(revised.durationHours, 8);
  assert.equal(revised.partySize, 2);
  assert.deepEqual(revised.adjustment, { itineraryId: "nyc_1", fewerStops: true });
});

void test("W01: nonexistent calendar dates are rejected instead of normalized", () => {
  for (const date of ["2026-02-29", "2026-02-30", "2026-04-31"]) {
    const parsed = nycPlanRequestSchema.safeParse({ ...request, date });
    assert.equal(parsed.success, false, date);
    if (!parsed.success) assert.ok(parsed.error.issues.some((issue) => issue.path[0] === "date"));
  }
});

void test("W01: each missing required field and invalid boundary has an actionable field path", () => {
  for (const field of ["date", "duration", "partySize", "totalBudgetUsd", "intentText", "transportPreference", "walkingPreference", "dining", "accessibility"] as const) {
    const input: Record<string, unknown> = { ...request };
    delete input[field];
    const parsed = nycPlanRequestSchema.safeParse(input);
    assert.equal(parsed.success, false, field);
    if (!parsed.success) assert.ok(parsed.error.issues.some((issue) => issue.path[0] === field), field);
  }
  for (const [field, value] of [["durationHours", 0], ["partySize", 9], ["totalBudgetUsd", -1], ["date", "tomorrow"]] as const) {
    const parsed = nycPlanRequestSchema.safeParse({ ...request, [field]: value });
    assert.equal(parsed.success, false, `${field}=${value}`);
    if (!parsed.success) assert.ok(parsed.error.issues.some((issue) => issue.path[0] === field), field);
  }
});

void test("W01: valid lower and upper limit values are accepted; adjacent values are rejected", () => {
  for (const input of [
    { ...request, durationHours: 1, partySize: 1, totalBudgetUsd: 0 },
    { ...request, durationHours: 24, partySize: 8, totalBudgetUsd: 10_000 },
  ]) {
    const parsed = nycPlanRequestSchema.parse(input);
    assert.equal(parsed.durationHours, input.durationHours);
    assert.equal(parsed.partySize, input.partySize);
    assert.equal(parsed.totalBudgetUsd, input.totalBudgetUsd);
  }
  for (const [field, value] of [["durationHours", 0], ["durationHours", 25], ["partySize", 0], ["partySize", 9], ["totalBudgetUsd", -1], ["totalBudgetUsd", 10_001]] as const) {
    const parsed = nycPlanRequestSchema.safeParse({ ...request, [field]: value });
    assert.equal(parsed.success, false, `${field}=${value}`);
  }
});
