# Wayly prompt and review log, Chapters 1–12

We used AI for selected drafting, explanation, code assistance and test design.
We compared those suggestions with the course model, the implementation and
our test results. Human decisions recorded below include the system scope,
the catalog trade and the risk ratings. A code contributor or risk owner is
identified as a reviewer only where the evidence shows that person reviewed
the result.

Quotation blocks preserve a recorded request in English. Where the archived
wording needed editing for the report, the entry gives an English rendering
of the same request. Implementation evidence fills out the chapter history
when a prompt transcript is unavailable.

## 1. Modeling a system context

**Retained work record:** Cursor helped create the initial repository layout
on August 27 and advised on repository setup on August 28. The September 19
record describes the scope change to a New York course project and the
documentation of the system context. The team kept the course project focused
on a short NYC planning request. The [current specification](SPEC.md) defines
the system boundary and separates place-source evidence from current ticket,
traffic and availability claims. The archived log summarizes these tasks.
It gives no verbatim instruction or named reviewer for Chapter 1.

## 2. Modeling system behavior

**September 20, Codex. Recorded request:**

> Update the stubbed end-to-end flow to follow UC.1.1, UC.1.3, UC.1.4, UC.1.5, UC.1.6, UC.1.7, and UC.1.9. Keep all participants local and hard-coded; do not add real model, map, POI, authentication, retry, or logging behavior. Update the tests and walking-skeleton documentation to verify the same order.

**Outcome and scope:** The course model supplied the action order. The LLM
stub selected from governed candidates before itinerary construction. The map
stub validated the route afterward. Keeping both services local made the action
order repeatable for the Walking Skeleton. Commit `73d4736` records the
implementation and related documentation. The archived prompt names no
reviewer for the generation.

**November 17, Copilot / VS Code. Recorded request:**

> Update the local demo section in the repo README to use the repository's real startup flow and keep the instructions consistent with the web page and API behavior already in the code.

**Outcome:** Siyuan Chen authored the README correction in `1af57a8`. It
documents the Flask startup commands and the actual behavior of the earlier
Walking Skeleton. The commit establishes authorship. The archived prompt
provides no named reviewer.

## 3. Stakeholder needs and requirements

**Surviving evidence:** The team used `SN.2` for feasible trips and `SN.3` for
trusted place information. The [specification](SPEC.md) expresses these goals
through trip constraints, publication status and source links. The Innoslate
requirement [1.4.1.1.3](https://cloud.innoslate.com/cornell/p/718/database/entity/264671)
and [TC-W03](https://cloud.innoslate.com/cornell/p/718/database/entity/264981)
preserve the eligibility trace. The associated prompt and individual review
are absent from the retained record.

## 4. Top-level functions

**Surviving evidence:** The team assigned candidate preparation to `F.1`
and itinerary construction to `F.2`. The active architecture preserves that
boundary so candidate eligibility can be checked before the route is built.
The November 4 walkthrough below discusses the existing boundary. The
original Chapter 4 drafting prompt and individual review were not retained.

## 5. Function requirements

**Surviving evidence:** The derived behavior is visible in the
[requirements](SPEC.md) and the [risk checks](../tests/risk/planner-risk.test.ts).
The implementation screens publication and source evidence, checks hard trip
constraints and refuses an output with unsupported place IDs. The surviving
requirements and tests do not establish which changes originated in a prompt.
The associated original prompt and individual review were not retained.

## 6. Use-case traces

**Surviving evidence:** The [UC.1 Action Diagram](https://cloud.innoslate.com/cornell/p/718/diagrams/action/176796)
provides the native activity sequence. The plan route implements the signed-in
planning path and returns planning feedback when necessary. The surviving
sequence and route establish the model-to-code trace. The original prompt and
individual review were not retained.

## 7. First-level function architecture

**Surviving evidence:** The model carries input and output roles into candidate
preparation, itinerary construction and validation. Eligible candidates pass to
the constructor, while insufficient information takes the planning-feedback
path. The implementation trace is in
[Milestone 1 Traceability](MILESTONE_1_TRACEABILITY.md). The original drafting
prompt and individual review were not retained.

## 8. First-level physical architecture

**Surviving evidence:** The final architecture maps planner functions to
`C.2.1` through `C.2.5` and shows dependencies on the catalog, account service,
language model and maps. The [architecture evidence](../deliverables/final/Wayly_Final_Poster_Innoslate_Guide_QA_EN.docx)
identifies the corresponding code modules. The original drafting prompt and
individual review were not retained.

## 9. Second-level architecture and design

**November 4, ChatGPT. Recorded follow-up request:**

> Give me those two sections together.

**Context and result:** The requester supplied the existing descriptions for
figures 3201 and 3204 and asked for a combined walkthrough. The response
explained that request validation, preference interpretation and eligible-place
selection belong inside `F.1`. `F.2` then builds the itinerary. The budget
example used the whole party's cost as an illustration of that boundary. The
walkthrough used existing design choices and did not create a new requirement.
The archive shows the requester supplied the source explanations. It does not
name a reviewer who accepted the generated walkthrough.

## 10. Executable modeling and simulation

**Surviving evidence:** The implementation retains an instrumented plan route
and scripts for the local index reference path. Those artifacts identify what
was executed and measured. The original simulation prompt and individual review
were not retained. The local measurements should be read within their recorded
environment and workload.

## 11. System analysis

**November 19, Codex. Recorded decision-preparation request:**

> Present the five criteria and proposed weights, including the recommendation to keep JSON. I will decide.

**Human review and disposition:** Yuzheng Liu confirmed the five criteria and
their weights and selected Alternative A in `D.L11.1`. The alternatives compared
bundled JSON, database-backed storage and a database with a release snapshot
for the same catalog workload. The group retained bundled JSON for the current
catalog on the strength of the local comparison. The decision records the
conditions for re-evaluation if future requirements change.

**Assumption disposition:** The evidence was limited to a local prototype.
The decision did not establish hosted Supabase performance or production
hosting cost. The rejected database alternatives were architecture choices in
the trade, and are reported separately from rejected AI generations. The resulting
release gate, rollback checks and provenance fields are recorded in
[ADR-001](ADR-001-bundled-json-catalog.md) and [Lab 11 verification](LAB11_VERIFICATION.md).

## 12. Risk assessment

**November 19, Codex. Recorded rating requests:**

> Suggest likelihood and consequence ratings with brief reasons for me to confirm.

> Suggest ratings for cost, schedule and technical impact, with brief reasons for me to confirm.

**Human review and disposition:** Yuzheng Liu confirmed the five modeled
risk ratings, their owners and the choice of P1 as the first risk to mitigate.
P1 and P2 have the same recorded rating. P1 was prioritized because an invalid
itinerary can appear successful to the traveler. The team supplied the remaining
three owners and ratings on November 21. The surviving record does not identify
the individual reviewer for each of those three additions.

**Assumption disposition:** Likelihood and impact values were retained as
engineering judgments for the period through the final demonstration. The team
used the highest of the three impact ratings as the overall impact. The P1
guardrail was checked against schema-valid responses containing unsupported
place IDs. See the [risk register](risks.md) and [Lab 12 verification](LAB12_VERIFICATION.md).

## Additional archived implementation prompt

**November 17, Cursor. Recorded request:**

> Make the smallest edits so the Milestone 1 script points at the NYC requirements, the backend README matches the walking-skeleton call order, and unused earlier planner files do not look like a second planner.

**Outcome:** The milestone trace cited the NYC specification, the backend notes
put the LLM stub before map validation, and older planner references were
removed. This maintained the existing requirement and behavior. The archived
prompt names no individual reviewer.

## Coverage and measured counts

- **Seven requests preserved:** three from the archived English log, one from
  the architecture walkthrough, one from the catalog trade and two from the
  risk-rating exchange. The older log also includes eight short work summaries
  and a preview-integration summary.
- **Documented promotions to requirements: 0.** None of the seven entries
  records an AI-generated assumption becoming a formal requirement. The
  storage choice was recorded as an architecture decision and the risk ratings
  were recorded in the risk register.
- **Documented rejected generations: 0.** The recovered entries establish no
  decision to reject a complete generation. The catalog trade and risk scores
  show human selection and approval for specific outputs. The preserved counts
  apply to the seven entries. They cannot establish semester-wide totals.
- **Where the records cluster:** September 20 and November 17 for the Walking
  Skeleton and documentation, November 4 for the walkthrough, and November 19
  for the catalog decision and risk review. Chapters 1, 3–8 and 10 retain
  implementation evidence but lack the corresponding original prompts and
  individual review records.

**Source trail:** Earlier course checkout, `docs/prompt-log.md` at commit
`9ba311158ebb4edad1e6678bd23f4bf10417601f`, Git blob
`1c9aa280389c2e64ca28f4b2875b9d08ed30e243`. The November 4 Wayly walkthrough
and November 19 Lab 11/12 working records supply the additional requests.
The dated outcomes are corroborated by the implementation records linked above
and the [AI-assisted work record](AI_PROVENANCE.md).
