# Milestone 1 Traceability

## Stakeholder need

**Repository-local need (not Innoslate SN.1):** A visitor needs to see a short
NYC plan with source links, clear provenance for any unreviewed live listing,
and a visible USD planning estimate for the group.

## Trace

| Trace element | Evidence |
| --- | --- |
| Stakeholder need | Repository-local need above; map to accepted Innoslate needs before claiming a native trace |
| Requirement | `RQ-PLAN-03`, `RQ-PLAN-04`, and `RQ-PLAN-05` in `SPEC.md` |
| System behavior | `POST /api/plan` validates the request and returns a constrained itinerary |
| Code | `app/api/plan/route.ts`, `lib/nyc-plan-contract.ts`, `lib/nyc-planner.ts`, `lib/nyc-places.ts` |
| User-facing proof | `app/page.tsx` renders stops, source links, group allowances, estimated total, and limitations |
| Deterministic check | `npm run verify:catalog` checks 1010 catalog records, including 1000 currently published, for source and display fields; it does not validate live URLs or a generated itinerary |

## Live demonstration script

1. State the System of Interest: “Wayly NYC creates a short, budget-visible
   itinerary from a published NYC catalog, with optional unreviewed map
   listings; live tickets, hours, and transit conditions remain external.”
2. Sign in to a configured Wayly account. On `/`, enter six hours, two
   travelers, a USD total budget, and two `#` interest tags.
3. Select **Build my NYC plan** and show the returned stops, group allowances,
   estimated total, source links, and any live-listing provenance label.
4. Open `SPEC.md` and trace the repository-local need to `RQ-PLAN-03` through `RQ-PLAN-05`.
5. Open `lib/nyc-places.ts` to show the curated `published` filter and
   `lib/nyc-planner.ts` for the budget guard. Open `data/nyc-poi-v1.json` or
   `/ops` with an operator account to inspect a curated source record.
