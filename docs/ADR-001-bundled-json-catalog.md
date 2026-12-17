# ADR-001: retain a verified bundled JSON catalog

Decision: retain Alternative A for the reviewed NYC place catalog.
Analysis: November 19, 2026. Implementation follow-up: November 21, 2026.
Model: project 718, D.L11.1; selected asset C.2.5-ALT-A under C.2.5.

## Open decision and scope

The team considered replacing the existing JSON catalog with PostgreSQL (B), or
PostgreSQL plus a released JSON snapshot (C). Retaining JSON was the outcome of
that migration decision. This record does not claim that JSON first appeared
after the study. Accounts and saved itineraries remain separate Supabase uses.
Up to three per-request Geoapify listings remain outside the reviewed catalog.

## Criteria and result

The supplied November 19 local prototype measured the same 340 records and 39
queries, with 150 warmups and five rounds of 500 queries per option, concurrency
one. It measures catalog operations, not hosted service or full-trip latency.

| Criterion / Innoslate measure | A | B | C | Swing weight |
| --- | ---: | ---: | ---: | ---: |
| Query p95, ms / CH.L11.1 | 0.6583 | 5.2149 | 0.7257 | 75 |
| Update median, ms / CH.L11.2 | 2.8951 | 0.5631 | 7.8124 | 75 |
| Storage, bytes / CH.L11.3 | 271411 | 425984 | 697395 | 51 |
| Loaded-catalog reads during DB stop, % / CH.L11.4 | 100 | 0 | 100 | 100 |
| Rollback median, ms / CH.L11.5 | 3.0559 | 0.3439 | 1.5633 | 75 |

Weights sum to 376. Minimize all measures except outage-read success. Apply
linear values from the observed worst (0) to best (1); success value is x/100.
Weighted values: A 0.736366, B 0.485357, C 0.572256. A wins under these weights.
If rollback weight rises from 19.9468% to 36.0091%, redistributing all other
weights proportionally, A/B tie; B leads above that point. This is not a claim
that JSON is always superior. The raw benchmark and calculation workbook are
part of the course evidence, and are not rerun by the release tests below.

## Implemented consequence

The earlier product imported JSON and offered an optional verification command.
This increment makes the selected bundled-release policy executable:

- `npm run dev` and `npm run build` now run the catalog release gate first.
  A failure stops startup/build; the verifier does not alter data to make it pass.
- `data/nyc-catalog-release.json` identifies the selected snapshot with a release
  ID, record count and SHA-256 of `JSON.stringify(parsedCatalog)`. Formatting or
  CRLF changes do not count as data changes. Object/array ordering is significant.
- The gate verifies publication, source/review fields, IDs, coordinates and basic
  planning fields, then checks the fingerprint. A changed record cannot reuse the
  previous release metadata. Live listings cannot be mixed into the curated file.
- The existing JSON reader remains the product path. `/api/plan` returns
  `versions.catalogReleaseId` and `versions.catalogSha256` for normal, fallback
  and insufficient-information planning results. These identify the reviewed
  bundle; they do not certify current opening hours or tickets.

The catalog's 340 records and the benchmark scores are unchanged. No catalog
database, paid service, credentials or new package dependencies are introduced.
This is a build/startup gate, not a security signature or per-request rehash.
Directly bypassing npm lifecycle commands is unsupported. During development,
restart the dev server after a catalog edit so the gate runs again.

## Release and restore procedure

Prepare one reviewed-record change in a proposal JSON file with `placeId`,
`expectedReleaseId`, a new `nextReleaseId`, and `changes`. The changes must
repeat `sourceName`, `sourceUrl`, and `reviewedOn` so the source is explicit.
Run `node scripts/prepare-nyc-catalog-update.mjs PROPOSAL.json NEW_OUTPUT_DIR`.
The command checks the current release, the source URL response, the proposed
record and the complete new bundle, then reads the staged files back. It does
not alter the approved catalog or publish anything. A successful HTTP response
does not prove the page's facts; the reviewer must inspect the page and the
proposed planning facts for the named place.

After source review, copy the staged catalog and release metadata into `data/`
in the same pull request. Run catalog and risk tests, type checking and the
application build. Merge the reviewed change before releasing the application
bundle; confirm the deployed release ID/hash and an in-progress itinerary's
original version. Invalid proposals, unavailable sources and failed staging
writes leave the approved catalog untouched.

For restore, restore the previous catalog AND release metadata from the same
approved commit, rerun the gate/tests, and build/redeploy that revision. A file
write or Git merge is not itself a deployed release. Local tests demonstrate
pair consistency; deployed rollback remains an acceptance check.

## Losing alternatives and revisit conditions

B needs schema/import validation, a server query adapter, access controls and
database recovery. C adds snapshot export, version binding and synchronization.
The one-month pilot uses 150 route generations, free platform allowances and a
team token-cost estimate of $0.15-$0.31, within a $5 planning cash cap. Unpaid
labor is not monetized; no actual bill is claimed. Cash does not rank A/B/C.

Reopen this decision when catalog size, edit concurrency, freshness needs,
recovery priority or hosting limits change. The released bundle still needs
source review and the separate itinerary guardrails first merged in
[course repository PR #3](https://github.com/sysen5151-fall2026/the-goat/pull/3)
and carried into this product change.

## Verification and merge evidence

See [LAB11_VERIFICATION.md](LAB11_VERIFICATION.md) for commands, actual results
and evidence boundaries. The pull request and its final merge commit establish
integration; local test success alone does not establish a merge.
