# Wayly NYC MVP documentation

## Product boundary

The NYC MVP plans short visits from 1000 published places in a 1010-record, source-linked curated catalog. Its rule-based planner builds a route that can be inspected locally. When configured, DeepSeek selects from code-approved candidates; Geoapify/OpenStreetMap may supply up to three clearly labeled, unreviewed live listings when published candidates are insufficient.

## Evidence available in the repository

- `data/nyc-poi-v1.json`: 1010 curated NYC records, 1000 currently published; `data/README.md` explains paused records, fields, and image fallback.
- `data/sources/nyc-published-1000-sources-2026-11-23.csv`: one row of research and source links for each published place.
- `lib/nyc-plan-contract.ts`: input contract and validation boundary.
- `lib/nyc-planner.ts`, `lib/nyc-realtime-poi.ts`, and `lib/nyc-model-planner.ts`: candidate selection, optional live listings, controlled route construction, and optional model selection with validation and fallback. Accessibility and vegetarian requests currently return an evidence limitation instead of a certified route.
- `app/page.tsx`: the mobile-first user flow, place detail view, adjustment flow, feedback and profile interfaces, map-app handoff, and text sharing.
- `app/ops/page.tsx`: an operator-gated preview console with a local catalog check and feedback view; it is not a production release workflow.
- `supabase/schema.nyc.sql`: NYC account data tables and the shared daily model-call budget function, to be applied in a Supabase project with the existing shared account tables.

## Documents

- `SPEC.md`: current system boundary and requirements.
- `MILESTONE_1_TRACEABILITY.md`: course trace and demonstration steps.
- `DATA_PROVENANCE.md`: current catalog provenance boundary, the 1000-place source register, and historical source summary.
- `DATA_COLLECTION_SPEC.md`: collection guidance, distinguishing current fields from proposed future fields.
- `AI_PROVENANCE.md`: AI assistance and human review boundary.

## Evidence boundary

Run the verification commands in the root README to establish local field and build checks. They do not prove real-world place availability, live transit performance, ticket inventory, source URL validity, or user outcomes.

## Course project context

This repository began as a technology-neutral scaffold for the Cornell SYSEN 5151 team project. The current Wayly NYC MVP is the implemented application; course planning and demonstration material remains under [`jingbo-plan/`](./jingbo-plan/).
