# AI-Assisted Work Record

## Scope of assistance

An AI coding assistant was used to help translate the existing product concept
into an English-only NYC MVP, draft the deterministic planner code, structure
the catalog schema, and write first-pass documentation.

## Human review still required

- Confirm every source URL, coordinate, access note, and planning allowance.
- Decide which requirements and stakeholder needs are accepted in the course
  model before claiming a baseline.
- Run the listed verification commands and conduct the live demonstration.
- Do not present this seed catalog as proof of live travel conditions or user outcomes.

## Constraint used during implementation

The product must plan only from the published catalog. It must show USD planning
allowances and source links, and it must not claim live ticketing, availability,
directions, accessibility, or opening-hour confirmation.

## Lab 12 assistance

An assistant inspected the existing guardrails, drafted `docs/risks.md`, wrote
offline adversarial tests and added earlier publication/source-evidence rejection.
The requester confirmed the five risks' ratings, owners and P1 priority on
November 19, 2026. The remaining three owners and risk ratings were supplied by
the team on November 21 and are now recorded in `risks.md` and RM.L12.
See `LAB12_VERIFICATION.md` for local test results and excluded deployment checks.
The current code also allows explicitly offered, sourced Geoapify live listings;
tests preserve their unreviewed label rather than treating them as curated records.

## Lab 11 implementation follow-up

On November 21, an assistant helped add the JSON release gate, release metadata,
API provenance fields, failure tests and ADR-001. The team had confirmed that
database migration was genuinely considered and that the trade selected JSON.
The test results are recorded in LAB11_VERIFICATION.md. GitHub merge status and
cloud deployment are separate evidence; neither is inferred from a local pass.
