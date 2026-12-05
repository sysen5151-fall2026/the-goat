# Chapter 13 prompt and review record

## Preserved source

The earlier project checkout retained `docs/prompt-log.md` through commit
`9ba311158ebb4edad1e6678bd23f4bf10417601f`. The recovered file matched Git blob
`1c9aa280389c2e64ca28f4b2875b9d08ed30e243`. The quotes below reproduce the
three entries that the source labels **Prompt**. The same source contains eight
August–September work summaries and one November preview-integration summary.

## September 20, 2026 — Chapter 2 Walking Skeleton

Tool: Codex. Recorded prompt:

> Update the stubbed end-to-end flow to follow UC.1.1, UC.1.3, UC.1.4, UC.1.5, UC.1.6, UC.1.7, and UC.1.9. Keep all participants local and hard-coded; do not add real model, map, POI, authentication, retry, or logging behavior. Update the tests and walking-skeleton documentation to verify the same order.

Result used: the LLM stub selected from governed candidates before the itinerary
was built. The map stub validated the route afterward. Commit `73d4736` records
the Chapter 2 update under `sc3588-svg`. The log does not name an independent
reviewer. Retaining local stubs was an explicit scope constraint in the prompt.

## November 17, 2026 — Walking Skeleton startup documentation

Tool: Copilot / VS Code. Recorded prompt:

> Update the local demo section in the repo README to use the repository's real startup flow and keep the instructions consistent with the web page and API behavior already in the code.

Result used: the README recorded the working Flask startup commands and the
page behavior at `http://127.0.0.1:8000/`. Commit `1af57a8` identifies Siyuan
Chen as the author of the correction. The log does not name an independent
reviewer. The Flask runtime was checked against the earlier Walking Skeleton.

## November 17, 2026 — Repository documentation alignment

Tool: Cursor. Recorded prompt:

> Make the smallest edits so the Milestone 1 script points at the NYC requirements, the backend README matches the walking-skeleton call order, and unused earlier planner files do not look like a second planner.

Result used: the milestone trace cited the NYC specification, the backend
README was aligned with the stub call order and unused planner references were
removed. The log does not name a reviewer for this entry. The correction
recorded the existing NYC requirements and planner path.

## Chapters 11–12 — Retained human dispositions

The team's [assistance record](AI_PROVENANCE.md) records that the Chapter 11
team considered database migration and selected bundled JSON. On November 19,
the requester confirmed five modeled Chapter 12 risk ratings and owners and
the P1 priority. The team supplied the remaining three owners and ratings on
November 21. [Lab 11](LAB11_VERIFICATION.md) and [Lab 12](LAB12_VERIFICATION.md)
record the associated implementation and verification results. These records
document decisions and outcomes. They do not contain the original prompt text
or identify a reviewer for each generation.

## Coverage and counts

Three verbatim entries survive, clustered in Chapter 2 work and November 17
documentation. No promotion to a new requirement and no rejected generation
are documented in those three entries. This is a count for the recovered
entries. Semester-wide promotion and rejection counts and reviewer assignments
cannot be established from the surviving records. Chapters 3–10 do not have a
continuous original prompt sequence in the recovered material.
