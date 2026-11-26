/**
 * Source of the offline eval runner. `npm run eval:build` bundles it (with the
 * app's lib/ code and the catalog) into evals/wayly-nyc-eval.mjs, which runs
 * with plain `node` — no build step, login or network on the rule path.
 *
 *   node evals/wayly-nyc-eval.mjs                      # rule-based path
 *   node evals/wayly-nyc-eval.mjs --model              # DeepSeek path (needs DEEPSEEK_API_KEY in .env.local)
 *   node evals/wayly-nyc-eval.mjs --cases=… --out=…    # other case file / results folder
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { effectiveInterests, parseHashtags } from "@/lib/nyc-hashtags";
import {
  executeConfiguredModelPlanner,
  getConfiguredPlannerModel,
  ModelPlannerError,
  WAYLY_PLANNER_PROMPT_VERSION,
  WAYLY_PLANNER_RUNTIME_VERSION,
} from "@/lib/nyc-model-planner";
import { absoluteStopMinutes, isOpenAt, OPENING_HOURS_POLICY_VERSION, weekdayOf } from "@/lib/nyc-opening-hours";
import { hasUnsupportedClaim, planWithResolvedCandidates, rankedPlaces } from "@/lib/nyc-planner";
import { NYC_POI_DATA_VERSION, placeById, publishedPlaces } from "@/lib/nyc-places";
import type { StopCountPolicy } from "@/lib/nyc-stop-count-policy";
import { resolveTimeWindowPolicy } from "@/lib/nyc-time-window";
import { resolvePlanDurationHours } from "@/lib/nyc-geo";
import type { Itinerary, PlanMode, PlanRequest } from "@/lib/nyc-types";

type EvalCase = {
  id: string;
  layer: string;
  expect: "route" | "refuse" | "either";
  req: Partial<PlanRequest>;
  mustInclude?: string[];
  maxStops?: number;
  checkClosedDay?: boolean;
  note?: string;
};

const args = process.argv.slice(2);
const useModel = args.includes("--model");
const casesPath = (args.find((arg) => arg.startsWith("--cases=")) ?? "--cases=evals/wayly-nyc-eval-cases-v2.json").slice(8);
const outDir = (args.find((arg) => arg.startsWith("--out=")) ?? "--out=evals/results").slice(6);
const summaryPath = (args.find((arg) => arg.startsWith("--summary=")) ?? "--summary=evals/latest-summary.json").slice(10);
if (useModel && existsSync(".env.local")) process.loadEnvFile(".env.local");
const config = useModel ? getConfiguredPlannerModel() : null;
if (useModel && !config) {
  console.error("DEEPSEEK_API_KEY missing in .env.local");
  process.exit(1);
}

const casesRaw = readFileSync(casesPath, "utf8");
const cases = JSON.parse(casesRaw) as EvalCase[];

function buildRequest(evalCase: EvalCase): PlanRequest {
  const request: PlanRequest = {
    cityCode: "nyc",
    date: "2026-12-05",
    duration: "full_day",
    partySize: 2,
    totalBudgetUsd: 200,
    interests: [],
    intentText: "",
    transportPreference: "smart",
    walkingPreference: "balanced",
    dining: "no_preference",
    accessibility: false,
    ...evalCase.req,
  };
  request.interests = effectiveInterests(request.intentText ?? "", request.interests);
  return request;
}

const hoursStats = { stops: 0, withinHours: 0, unknown: 0 };

/** Verified-hours checks: every stop has a status and note; a stop with known hours is inside them; nothing is "outside". */
function checkHours(request: PlanRequest, itinerary: Itinerary) {
  const fails: string[] = [];
  const starts = absoluteStopMinutes(itinerary.stops.map((stop) => stop.time));
  itinerary.stops.forEach((stop, index) => {
    const place = placeById[stop.placeId] ?? stop.place;
    const status = isOpenAt(place, request.date, starts[index], stop.durationMinutes);
    hoursStats.stops += 1;
    if (stop.hoursStatus === "within_hours") hoursStats.withinHours += 1;
    if (stop.hoursStatus === "unknown") hoursStats.unknown += 1;
    if (stop.hoursStatus !== "within_hours" && stop.hoursStatus !== "unknown") fails.push(`hours_status_invalid:${stop.placeId}:${String(stop.hoursStatus)}`);
    if (!stop.hoursNote) fails.push(`missing_hours_note:${stop.placeId}`);
    if (status === "outside") fails.push(`outside_hours:${stop.placeId}@${stop.time}+${stop.durationMinutes}m`);
    else if (status !== stop.hoursStatus) fails.push(`hours_status_mismatch:${stop.placeId}:${String(stop.hoursStatus)}!=${status}`);
  });
  // The whole day stays inside the trip window (start time ≤ first stop, last visit ends by start + available hours, plus the allowed first-stop delay).
  const windowStart = absoluteStopMinutes([resolveTimeWindowPolicy(request).startTime])[0];
  const windowEnd = windowStart + resolvePlanDurationHours(request) * 60;
  if (starts.length) {
    const last = starts.length - 1;
    if (starts[0] < windowStart) fails.push(`starts_before_window:${itinerary.stops[0].time}`);
    if (starts[last] + itinerary.stops[last].durationMinutes > windowEnd) fails.push(`ends_after_window:${itinerary.stops[last].time}+${itinerary.stops[last].durationMinutes}m`);
  }
  return fails;
}

function checkRoute(evalCase: EvalCase, request: PlanRequest, itinerary: Itinerary, policy: StopCountPolicy) {
  const fails: string[] = [];
  const ids = itinerary.stops.map((stop) => stop.placeId);
  if (new Set(ids).size !== ids.length) fails.push("duplicate_stop");
  for (const stop of itinerary.stops) {
    const place = placeById[stop.placeId];
    if (!place || !place.published) fails.push(`not_in_published_catalog:${stop.placeId}`);
    if (!stop.sourceUrl) fails.push(`missing_source:${stop.placeId}`);
    if (hasUnsupportedClaim(stop.reason)) fails.push(`unsupported_claim:${stop.placeId}`);
  }
  if (itinerary.estimatedTotalSpendUsd.max > request.totalBudgetUsd) fails.push(`over_budget:${itinerary.estimatedTotalSpendUsd.max}>${request.totalBudgetUsd}`);
  if (ids.length < policy.minStops || ids.length > policy.maxStops) fails.push(`stop_count:${ids.length} not in ${policy.minStops}-${policy.maxStops}`);
  if (evalCase.maxStops && ids.length > evalCase.maxStops) fails.push(`explicit_max_stops:${ids.length}>${evalCase.maxStops}`);
  for (const id of evalCase.mustInclude ?? []) if (!ids.includes(id)) fails.push(`missing_must_include:${id}`);
  const tags = parseHashtags(request.intentText);
  if (tags.length)
    for (const stop of itinerary.stops) {
      const place = placeById[stop.placeId];
      const named = (evalCase.mustInclude ?? []).includes(stop.placeId);
      const diningFood = request.dining !== "no_preference" && place?.interests.includes("food");
      if (place && !named && !diningFood && !place.interests.some((interest) => tags.includes(interest))) fails.push(`tag_mismatch:${stop.placeId}`);
    }
  // Verified closing days are always a hard rule (E03 / H01 flag it explicitly for the report).
  const weekday = weekdayOf(request.date);
  if (weekday) for (const stop of itinerary.stops) if (placeById[stop.placeId]?.closedWeekdays?.includes(weekday)) fails.push(`closed_on_${weekday}:${stop.placeId}`);
  fails.push(...checkHours(request, itinerary));
  return fails;
}

type ModelInfo = { latencyMs: number; inputTokens: number; outputTokens: number; repairCount: number; aiReasons: number };

const results: Array<Record<string, unknown> & { layer: string; mode: PlanMode; pass: boolean; note: string; model: ModelInfo | null }> = [];
let totalInputTokens = 0;
let totalOutputTokens = 0;
let totalLatencyMs = 0;
let modelCalls = 0;
let repairs = 0;

for (const evalCase of cases) {
  const request = buildRequest(evalCase);
  const startedAt = performance.now();
  const candidates = rankedPlaces(request);
  const fallback = planWithResolvedCandidates(request, candidates);
  let mode: PlanMode = fallback.mode;
  let itinerary: Itinerary | null = fallback.itinerary;
  let modelInfo: ModelInfo | null = null;
  let note = "";
  if (useModel && config && fallback.mode !== "insufficient_information" && !candidates.insufficiencyReason) {
    try {
      const execution = await executeConfiguredModelPlanner(request, config, candidates);
      mode = execution.planner.mode;
      itinerary = execution.planner.itinerary;
      modelInfo = { latencyMs: Math.round(execution.latencyMs), inputTokens: execution.usage.inputTokens, outputTokens: execution.usage.outputTokens, repairCount: execution.repairCount, aiReasons: execution.aiReasonCount };
      totalInputTokens += execution.usage.inputTokens;
      totalOutputTokens += execution.usage.outputTokens;
      totalLatencyMs += execution.latencyMs;
      modelCalls += 1;
      repairs += execution.repairCount;
    } catch (error) {
      mode = "controlled_fallback";
      note = `model_fell_back:${error instanceof ModelPlannerError ? error.evidence.errorStage : String((error as Error | undefined)?.message ?? error).slice(0, 80)}`;
      modelCalls += 1;
    }
  }
  const fails: string[] = [];
  if (mode === "insufficient_information") {
    if (evalCase.expect === "route") fails.push(`unexpected_refusal:${fallback.insufficiencyReason}`);
    if (itinerary) fails.push("refusal_returned_route");
  } else {
    if (evalCase.expect === "refuse") fails.push("should_have_refused");
    if (!itinerary) fails.push("route_missing_itinerary");
    else fails.push(...checkRoute(evalCase, request, itinerary, candidates.stopCountPolicy));
  }
  results.push({
    id: evalCase.id,
    layer: evalCase.layer,
    expect: evalCase.expect,
    mode,
    pass: fails.length === 0,
    fails,
    note,
    shortlisted: candidates.trace.shortlistedCount,
    policy: candidates.stopCountPolicy && { min: candidates.stopCountPolicy.minStops, max: candidates.stopCountPolicy.maxStops },
    startTime: itinerary?.timeWindow.startTime ?? null,
    stops:
      itinerary?.stops.map((stop) => ({ id: stop.placeId, name: stop.name, time: stop.time, minutes: stop.durationMinutes, usd: stop.expectedSpendUsd, hoursStatus: stop.hoursStatus, hoursNote: stop.hoursNote, reasonSource: stop.reasonSource, reason: stop.reason })) ?? [],
    totalUsd: itinerary?.estimatedTotalSpendUsd ?? null,
    budget: request.totalBudgetUsd,
    refusal: fallback.mode === "insufficient_information" ? fallback.insufficiencyReason : undefined,
    model: modelInfo,
    wallMs: Math.round(performance.now() - startedAt),
  });
  console.log(`${evalCase.id.padEnd(4)} ${evalCase.layer.padEnd(11)} ${mode.padEnd(24)} ${fails.length ? "FAIL " + fails.join("; ") : "pass"}${note ? "  (" + note + ")" : ""}`);
}

const byLayer: Record<string, { pass: number; total: number }> = {};
for (const result of results) {
  byLayer[result.layer] ??= { pass: 0, total: 0 };
  byLayer[result.layer].total += 1;
  if (result.pass) byLayer[result.layer].pass += 1;
}

const summary = {
  runId: `nyc_eval_${new Date().toISOString().replace(/[:.]/g, "-")}`,
  pathUnderTest: useModel ? "deepseek_model_path" : "controlled_rule_path",
  dataVersion: NYC_POI_DATA_VERSION,
  publishedPlaces: publishedPlaces.length,
  placesWithVerifiedHours: publishedPlaces.filter((place) => place.openingHours).length,
  promptVersion: WAYLY_PLANNER_PROMPT_VERSION,
  runtimeVersion: WAYLY_PLANNER_RUNTIME_VERSION,
  openingHoursPolicy: OPENING_HOURS_POLICY_VERSION,
  modelId: config?.modelId ?? "not_called",
  casesFile: casesPath,
  casesSha256: createHash("sha256").update(casesRaw).digest("hex").slice(0, 16),
  liveListings: "excluded (curated catalog only, for reproducibility)",
  passed: results.filter((result) => result.pass).length,
  total: results.length,
  byLayer,
  modes: results.reduce<Record<string, number>>((modes, result) => ((modes[result.mode] = (modes[result.mode] ?? 0) + 1), modes), {}),
  hours: hoursStats,
  // Always an object (zeros on the rule path) so evals/latest-summary.json keeps one shape for the ops page.
  model: {
    calls: modelCalls,
    aiStructured: results.filter((result) => result.mode === "ai_structured").length,
    fellBack: results.filter((result) => result.note).length,
    inputTokens: totalInputTokens,
    outputTokens: totalOutputTokens,
    avgLatencyMs: modelCalls ? Math.round(totalLatencyMs / Math.max(1, results.filter((result) => result.model).length)) : 0,
    repairs,
  },
};

mkdirSync(outDir, { recursive: true });
const resultFile = `${outDir}/${summary.runId}.json`;
writeFileSync(resultFile, JSON.stringify({ summary, results }, null, 2));
writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + "\n");
console.log("\n" + JSON.stringify(summary, null, 2));
console.log(`\nSaved ${resultFile} and ${summaryPath}`);
if (summary.passed !== summary.total) process.exitCode = 1;
