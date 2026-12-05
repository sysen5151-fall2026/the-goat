# ADR-002: Record the as-built Wayly integration boundaries

- Date: December 5, 2026
- Status: Recorded against the final application baseline
- Baseline: `f1c76dad13c81714848e7098a4ae38798b6375e2`
- Innoslate: SYSEN 5151 Wayly, project 718, integration sequence `INT.13`

## Catalog release

Retain [ADR-001](ADR-001-bundled-json-catalog.md). `D.L11.1` compared the
alternatives with 340 places. The implementation still uses the selected
`C.2.5-ALT-A` bundled JSON design. The active release, `nyc-poi-v1-2026-11-29`,
contains 1,010 records, 1,000 of which are published. Any active-release
description under `C.2.5` or `IO.12` that uses 340 is stale. Keep that figure
in `D.L11.1` as the original workload. The build gate verifies the current
release using `data/nyc-catalog-release.json` and `scripts/verify-nyc-catalog.mjs`.

## Identity and account data

Use the shared Wayly Supabase service for identities, account status and roles.
The plan API validates the session and reads `profiles` and `user_roles` on the
server. This preserves a shared Wayly account across the applications. The NYC
catalog stays under `C.2.5` in the application bundle.

The older `C.2` context views that omit `X.4` are stale for account access.
Logical Connection `1.3.7` is the current link from `C.2 Wayly System` to
`X.4 Supabase Service`. The implementation is in `lib/auth.ts`,
`lib/supabase.ts` and `app/api/plan/route.ts`.

## Weather adapter

Use Open-Meteo to inform the itinerary's ranking and display. The adapter reads
a day-specific NYC forecast with a 2.5-second timeout. Missing, unavailable or
out-of-range forecast data leaves planning available. Forecast is a preference
signal. Catalog eligibility, hours and budget retain their existing checks.

The `C.2` asset-context view spanning `X.1` through `X.7`, reproduced as
poster Figure 1, omits Open-Meteo. That view covers a subset of providers.
Use `lib/nyc-weather.ts` and `app/api/plan/route.ts` when reconciling the full
external-provider inventory. Record the provider as an optional input when
revising the context view.

## Eligibility acceptance evidence

Use the active `TC-W03` Actual Result as the verification source for the nine
controlled candidate eligibility fixtures. `TC-W03` is Passed and 100%
complete for that scope. Older rationale under `1.4.1.1.3 Select Eligible POI
Candidates` and the `TC-W03` entry in the Requirements Verification Traceability
Matrix (RVTM) still say Not Run. Those entries are stale. The active test record
and `tests/acceptance/tc-w03.test.ts` give the result and its test conditions.
