# Wayly NYC MVP1 Specification

## System of Interest

Wayly NYC accepts a signed-in visitor's short-trip request and returns a
constrained NYC itinerary. It starts with a published curated catalog and may
add up to three unreviewed Geoapify/OpenStreetMap listings to the candidate
shortlist when that service is configured.

The system of interest includes the web client, account-backed plan API,
rule-based planner, optional DeepSeek route selection, Geoapify candidate and
street-routing adapters, and the published catalog. Official place sites,
ticket sellers, live traffic and transit services, and payments are external
systems. Their current conditions are not certified by Wayly.

The source register for all 1000 published places is
`data/sources/nyc-published-1000-sources-2026-11-23.csv`.

## Primary operational concept

1. A visitor enters a date, optional chosen start time, available hours, number of travelers, USD total
   budget, free-text intent and optional `#` interest tags; without tags, saved
   or default interests apply.
2. After sign-in, the client submits the request to `POST /api/plan`.
3. The API checks the account, validates the request, and builds a bounded
   shortlist from eligible published records. Configured Geoapify listings may
   join it if they pass source, distance, duplicate, and budget checks.
4. The rule-based planner builds a feasible route. When configured and within
   the daily call cap, DeepSeek may select one route from the shortlist; code
   validates the result and falls back to the rule-based route on failure.
5. The client shows stops, USD planning estimates, source links, provenance
   labels, and limitations. The visitor confirms current travel details.

## Requirements

| ID | Requirement | Acceptance criterion |
| --- | --- | --- |
| RQ-PLAN-01 | The client shall collect date, optional chosen start time, available hours, party size, USD total budget, and trip intent; explicit `#` interests are optional. | A signed-in valid request from `/` reaches `POST /api/plan`; an invalid authenticated request receives HTTP 400 with an English error. |
| RQ-PLAN-02 | The plan API shall accept only an NYC request. | `cityCode` is constrained to `nyc` by `lib/nyc-plan-contract.ts`. |
| RQ-PLAN-03 | Curated stops shall come from published catalog records; optional live listings shall be identified separately. | `lib/nyc-places.ts` filters `published` records; live stops carry `dataOrigin: realtime_geoapify` and are labeled unreviewed. |
| RQ-PLAN-04 | The planner shall reject an itinerary when place allowances plus the minimum static transport estimate exceed the submitted USD budget. | `lib/nyc-planner.ts` checks this condition before returning an itinerary; the client labels the resulting total as an estimate. |
| RQ-PLAN-05 | Each returned stop shall expose its source link and planning limitation. | The API returns source data; the client renders source links and limitation notes. |
| RQ-PLAN-06 | The operations preview shall display curated catalog records and their publication status to authorized operators. | `/ops` gates access to `admin` and `super_admin` accounts and lists all 1010 records, including the 1000 currently published, with category, source name, USD allowance, review date, and status. |

## Non-goals

- Live traffic or transit times, in-app turn-by-turn navigation, or exact route optimization. Map links hand directions to third-party apps; Geoapify street geometry can improve route estimates but does not verify current travel conditions.
- Ticket purchases, reservations, payment, or availability confirmation.
- Claims that a catalog source validates every current operating condition.
- Personalized safety, medical, or accessibility advice.
