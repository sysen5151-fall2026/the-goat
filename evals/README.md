# Wayly NYC offline evaluation (v2)

- Cases: `wayly-nyc-eval-cases-v2.json` (default) — the 30 frozen v1 cases plus 5 opening-hours cases (Hours layer: Monday museums, evening, early start, late night across midnight, long Tuesday). `wayly-nyc-eval-cases-v1.json` stays unchanged (`--cases=evals/wayly-nyc-eval-cases-v1.json`).
- Runner: `wayly-nyc-eval.mjs` — a self-contained bundle of the app's own `lib/` planner code and the catalog (no build or login needed to run it).
  Its source is `wayly-nyc-eval.src.ts`; rebuild with `npm run eval:build` after changing `lib/` or `data/nyc-poi-v1.json`.
- Catalog: `data/nyc-poi-v1.json` (only records marked `published` are eligible; paused records remain in the file). Geoapify live listings are excluded so runs are reproducible.

## Hard checks per case

Route cases: every stop is a published catalog place with a source link; no duplicate stops; estimated total ≤ submitted budget;
stop count within the planner's stop-count policy (and any explicit "only two …"); must-include places present; every stop carries
one of the requested #tags (named places and dining-preference food stops excepted); stop reasons contain no ticket/hours/price
promises; no stop on a verified fixed closing day; every stop has `hoursStatus` (`within_hours` / `unknown`, recomputed and matched) and an
`hoursNote`; no stop is scheduled outside its verified opening hours; the day stays inside the trip window.
Refusal cases: the planner must return `insufficient_information` without a route. Route cases fail if the planner reports a route but returns no itinerary.

## Run

```bash
# Rebuild the bundle (after lib/ or catalog changes)
npm run eval:build

# Rule-based (controlled) path — no network, no key
npm run eval        # = node evals/wayly-nyc-eval.mjs

# DeepSeek model path — needs DEEPSEEK_API_KEY in .env.local and internet; ~24 model calls (refusals never call the model)
node evals/wayly-nyc-eval.mjs --model
```

Each run writes `evals/results/<runId>.json` and `evals/latest-summary.json` (the same summary object) with a summary (pass rate by layer, modes, tokens, latency, repairs) and per-case details.
A model run counts a case as `controlled_fallback` with a `model_fell_back:<stage>` note when DeepSeek's route fails validation.
