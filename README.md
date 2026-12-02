# Wayly NYC MVP

Wayly is a mobile-first trip-planning preview for short New York City visits. It preserves the original Wayly interaction design while using an English-only interface, a USD planning budget, and a source-linked NYC catalog.

## Current scope

- Browse 1000 currently published NYC places across all five boroughs with search, category filters, source-linked details, and favorites saved in this browser for the signed-in account. Ten paused or duplicate records remain in the catalog for provenance.
- On first entry, swipe through three illustrated introduction pages. Completion is remembered in this browser.
- Edit the profile name and preset avatar, plus default trip budget, group size, interests, and travel preferences. The profile and defaults are saved separately to the signed-in account.
- When the itinerary or Costs page has no plan yet, show a short animated prompt linking back to planning.
- Build a short NYC itinerary from the published catalog, including a place chosen as planning inspiration. When published candidates are insufficient and Geoapify is configured, up to three separately labeled live map listings may join the candidate shortlist.
- **Ask Wayly** tab (`/api/ask`, `lib/nyc-ask.ts`): chat about the current route — swap a stop, shorten the day, change the budget or re-plan. Code builds the allowed options (stops, affordable catalog replacements); DeepSeek may only pick among them and is validated; without a model a rule parser answers. Every change is a proposal card and runs through `/api/plan` only when the user taps Apply. 20 turns per account per 10 minutes; shares the daily model-call cap.
- **Costs** tab: budget breakdown and source links for the route on one page (the former Budget and Sources tabs).
- **Adjust route**: the itinerary header button, a quick-action row (Swap a stop · Shorter day · Change budget) and the tappable stop/hours/budget cards all open the adjust screen with that option preselected.
- Collect date, an optional chosen start time, available hours, party size, total USD budget, interests, free-text intent with #tags (the interest filter — recognised tags turn blue, typing `#` suggests tags), transportation preference, walking pace, dining preference, and an accessibility request.
- Show place details, a credited reference image when available or a local category illustration, a primary place source, static route estimates, and explicit planning limitations.
- Support itinerary adjustment, signed-in feedback, and profile editing. Open per-leg directions in Google Maps and Apple Maps with the chosen travel mode; Citymapper chooses its own mode. A whole-route Google Maps link opens the walking route, and itinerary sharing sends text rather than a public page.

## Boundary

Wayly does not provide live hours, ticket inventory, reservation status, live traffic or transit times, ride hailing, payment, or accessibility certification. Catalog stops link to their recorded source; optional Geoapify/OpenStreetMap stops are marked as unreviewed live listings with source links and category-based cost estimates. Travelers must confirm current conditions before departure.

## Run locally

```bash
cp .env.example .env.local   # configure Supabase; add optional Geoapify, MapTiler, and DeepSeek keys
npm install
npm run dev
```

Use Node.js 22.13 or newer. Planning requires Supabase account configuration and a signed-in user; apply [`supabase/schema.nyc.sql`](./supabase/schema.nyc.sql) to the intended Supabase project alongside the shared `profiles` and `user_roles` tables. Without a DeepSeek key, planning uses the rule-based route. Without a Geoapify key, live listings and street-route validation are unavailable; the map can use the keyless OpenFreeMap basemap.

## How a plan is made (ported from Wayly MVP v2)

Code finds the eligible set and builds a rule-based route. When DeepSeek is configured and the daily call cap allows it, the model chooses one route from the bounded shortlist; code re-checks its output and falls back to the rule-based route on failure.

1. **Curated eligibility** (`lib/nyc-candidate-filtering.ts`): published, complete source, affordable for the whole party, not on a verified fixed closing day, and — when verified weekly hours exist — open at some point during the trip window. Unknown hours never exclude a place.
1b. **#tag filter** (`lib/nyc-hashtags.ts`): `#history #food …` in the request keeps only places carrying one of those tags (named places, and food when a dining preference is set, stay eligible). 15 tags: landmarks, museums, parks, waterfront, food, coffee, libraries, shopping, views, architecture, history, art, science, shows, family. With no #tags the saved default interests are used as a soft preference.
2. **Explicit refusals**: requests to skip source review, a must-include place that isn't in the catalog, places too far apart for the time, activities outside NYC → a clear explanation instead of a route.
3. **Scoring**: interest match +50, a place the user named +200 (aliases such as "the Met", "MoMA"), theme words (skyline, art, history, bridges…) +60 each, budget wording favours cheaper places.
3b. **Weather** (`lib/nyc-weather.ts`): `/api/plan` and `/api/ask` fetch the Open-Meteo daily forecast for the trip date (next 16 days only, 2.5 s timeout, 30-min cache; any failure → no forecast). On a wet day (rain/snow/storm or ≥ 50% precipitation), Auto gives matched places indoor +20, mixed +5, outdoor −20; an explicit "Prefer indoor" keeps the stronger +60 / +15 / −60 preference. The plan carries `itinerary.weather` and warns when an outdoor stop remains.
4. **Spatial coherence** around the top anchor (4.5–12 km by pace/duration), then a **shortlist of ≤ 8** that keeps one candidate per selected interest.
5. **Live listings** (`lib/nyc-realtime-poi.ts`): when published candidates are insufficient and Geoapify is available, up to 3 Geoapify/OpenStreetMap places may join the shortlist. Some public-space or `fee=no` listings receive a $0 planning allowance; other categories use fixed per-person estimates shown as "~$" and "Live listing — not reviewed". These are not verified prices or access conditions.
6. **Rules** shared by both paths: stop count (`lib/nyc-stop-count-policy.ts`), start time (`lib/nyc-time-window.ts`), budget feasibility with up to 5 feasible examples (`lib/nyc-planner.ts`).
6b. **Verified opening hours** (`lib/nyc-opening-hours.ts`, scheduling in `lib/nyc-route-quality.ts`): every stop with verified hours is scheduled inside an open interval. A stop may wait ≤ 30 min for opening (the first stop may start up to 60 min later), or be shortened to end at closing; otherwise the rule path reorders the route, then swaps or drops that stop for the next shortlisted candidate. A model route that visits a place outside its verified hours fails validation (repair → rule fallback); the model sees each candidate's hours for the trip date. Every stop carries `hoursStatus` (`within_hours` / `unknown`) and an `hoursNote`; unknown-hours stops are allowed but labeled "Hours not verified". Replacements never suggest a place closed at that stop's slot.
7. **DeepSeek** (`lib/nyc-model-planner.ts`): must call `calculate_route_metrics` exactly once with one ordered route from the shortlist, then return strict JSON with the same IDs plus one short reason per stop. IDs, count, budget, sources, walking limits and verified opening hours are validated; one repair per stage; reasons that promise tickets/hours/prices are dropped. Any failure → the rule-based route with a warning.
8. **Adjustments** are deterministic (only affected stops change). **Route validation** uses Geoapify per leg (walk / drive / approximated transit).

Guards: 8 plans per client per 10 minutes in instance memory, 20 Ask Wayly turns per account per 10 minutes in instance memory, and a daily cap on real model calls (`DAILY_MODEL_CALL_LIMIT`, default 50). The daily cap is shared across instances only when its Supabase RPC works; otherwise it falls back to instance memory. These limits are not a durable production rate-control guarantee.

## Maps and routing

- The itinerary map uses [MapLibre GL JS](https://maplibre.org/) with a Geoapify vector basemap (`positron`), recolored to the Wayly palette in `components/route-map.tsx`.
- Basemap provider is configurable in `lib/map-config.ts` via `NEXT_PUBLIC_MAP_PROVIDER` (`geoapify`, `maptiler`, or the keyless `openfreemap`). If the provider key is missing or rejected, the map falls back to OpenFreeMap.
- `/api/plan` validates each leg with the Geoapify Routing API on the server (walk / drive / approximated transit) to draw street-following lines and replace straight-line times. Results are cached in memory. Network failures keep the planner's estimates; a measured route that breaks the budget, hours, or time window returns a planning conflict.
- Attribution ("Powered by Geoapify", © OpenStreetMap) lives in the map's compact attribution control: it starts folded behind the (i) button and expands on tap. Do not remove the control.
- MapLibre's web worker is copied to `public/maplibre/` by `scripts/copy-maplibre-worker.mjs` on install, dev, and build.

Open the local URL printed by the dev server.

## Verify

```bash
npm run lint
npm run verify:catalog
npx tsc --noEmit
npm run build
```

The catalog check validates local field presence, IDs, publication status, and planning allowances; it does not open source URLs or verify current travel conditions. The build validates that the application routes compile. There is no automated end-to-end test script in this repository.

## Data

[`data/nyc-poi-v1.json`](./data/nyc-poi-v1.json) is the versioned curated catalog used by the planner and Explore page. It retains 1010 records; 1000 are currently published, while ten paused or duplicate records are excluded from planning and Explore. Published records have a source URL, reviewed-on date, USD planning allowance, coordinates, and access note. Each published place has a row in the [1000-place source register](./data/sources/nyc-published-1000-sources-2026-11-23.csv); this round's 500 additions also have a [separate source register](./data/sources/nyc-added-500-sources-2026-11-23.csv). A direct image with credit or a Wikipedia title may supply a photo; otherwise the UI uses a local category illustration. Optional live listings are not written into this file.

Verified opening hours (`openingHours`, `hoursSourceUrl`, `hoursReviewedOn`), `closedWeekdays` and `setting` (indoor / outdoor / mixed) can be merged from research patch files. Individual corrections are recorded in the JSON with their source and review date:

```bash
node scripts/apply-hours-patches.mjs --dry-run /path/to/part1.json /path/to/part2.json   # report only
node scripts/apply-hours-patches.mjs /path/to/part*.json                                  # validate + merge (idempotent)
npm run verify:catalog && npm run eval:build && npm run eval                             # the eval bundle embeds the catalog: rebuild it
```

Each patch file is a JSON array of `{ id, openingHours?, hoursSourceUrl?, hoursReviewedOn?, closedWeekdays?, setting?, notes? }`. Entries are validated strictly (known id, `HH:MM` with open < close or close `24:00`, weekday codes, https source, `YYYY-MM-DD` date, setting enum); the hours fields are merged all-or-nothing and need a source and date; `notes` are printed in the report, never written. A weekday with `[]` is closed and is kept in `closedWeekdays`; a missing weekday means unknown.

The retained JSON store now has a release gate: `npm run dev` and `npm run build`
verify the catalog and `data/nyc-catalog-release.json` before starting. Any data
change requires source review and matching release metadata. Restart the dev
server after catalog edits. The planning API reports the bundle's release ID and
fingerprint in `versions`; live Geoapify listings remain separate.

Run `npm run test:catalog`, `npm run test:risk` and `npm run build` for the release
checks. With the current lockfile, use `npm ci --legacy-peer-deps` for a clean
install. See [the storage decision](docs/ADR-001-bundled-json-catalog.md) and
[its verification record](docs/LAB11_VERIFICATION.md) for the measured trade,
release/restore procedure and test boundaries.

See [`docs/README.md`](./docs/README.md) for the NYC MVP documentation index.

## Team

Cornell SYSEN 5151 — Yuzheng Liu, Jingbo He, and Siyuan Chen, Yunkuan Liu, Qinyue Xie.
