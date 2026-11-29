# AI-Assisted Work Record

## Scope of assistance

An AI coding assistant was used to help translate the existing product concept
into an English-only NYC MVP, draft the rule-based planner code, structure
the catalog schema, and write first-pass documentation. The current code also
contains optional DeepSeek route selection and Geoapify/OpenStreetMap candidate
lookup; this record does not certify their live behavior or attribute every
later edit to a particular author.

## Human review still required

- Confirm every catalog source URL, coordinate, access note, image right, and
  planning allowance before a production claim. The local catalog check only
  validates field presence and basic values.
- Decide which requirements and stakeholder needs are accepted in the course
  model before claiming a baseline.
- Run the listed verification commands and conduct the live demonstration.
- Do not present the 1010-record catalog (1000 published) or live map listings
  as proof of current travel conditions or user outcomes.

## Constraint used during implementation

Curated stops must come from the published catalog. Optional map listings must
be visibly marked as unreviewed and carry a source link. The product must show
USD planning estimates and must not claim live ticketing, availability,
accessibility certification, or opening-hour confirmation. Geoapify may supply
street-route estimates, but these are not live traffic or transit guarantees.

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
