# Lab 11 JSON catalog implementation verification

Checked November 21, 2026, on Windows with Node 24.19.0.
Product repository: `13haodeH/wayly-nyc-mvp1`, main baseline `1ba3cbe`.
The tested change also carries the existing Lab 12 guard increment from course
repository PR #3 (`a641765c4104`), which was absent from product main.

## Before and after

Before: the product imported JSON, verification was optional, and API version
metadata identified only the broad `nyc-poi-v1` label.

After: standard startup/build first reject invalid records or a mismatched release
fingerprint. Successful planning responses identify the exact bundled release.
The planner still reads the same 340-record JSON catalog; accounts stay separate.
This is the post-decision implementation increment for D.L11.1, not a claim that
the original JSON reader was first created after the trade study.

## Reproduce and results

Use the existing lockfile with `npm ci --legacy-peer-deps`. No application secrets
are required for these checks. The CI flag is needed for the existing peer layout.

| Check | Actual result |
| --- | --- |
| `npm run test:catalog` | 15 passed, 0 failed |
| `npm run test:risk` | 25 passed, 0 failed; includes response release-ID/hash assertions |
| `npm run verify:catalog` | 340 records; release `nyc-poi-v1-2026-11-21` |
| `npx tsc --noEmit` | Passed |
| `npx oxlint scripts/verify-nyc-catalog.mjs tests/catalog/catalog-release.test.mjs lib/nyc-places.ts app/api/plan/route.ts tests/risk/planner-risk.test.ts` | Passed |
| `npm run build` | Gate passed, then all five application build stages completed |
| Build with deliberately wrong release hash | Exit 1 in prebuild, before compilation; original metadata restored and verified |
| `git diff --check` | Passed |

The install used `--ignore-scripts` initially; `npm run build` subsequently ran
the project's checked-in prebuild worker-copy and catalog-gate scripts.
No dependencies were added for the JSON gate. Vitest and its lock entries are
the existing Lab 12 test tooling carried into the product repository.

## What the tests exercise

Catalog tests reject content changes with stale release metadata, count mismatch,
unpublished/live records in the curated bundle, missing/non-HTTP sources,
missing/invalid review dates, negative allowances, bad coordinates and duplicate
IDs. They check formatting stability, matching-pair restore, and nonzero CLI exit
without rewriting either file. The actual `npm run build` rejection was also
checked with a temporarily invalid fingerprint and then restored.

The risk suite runs the actual model executor, candidate checks, planner and API
handler with adversarial SDK responses. Its valid-control and six failure cases
now also assert the release metadata in the returned JSON. Network is forbidden;
auth, quota persistence, live retrieval, route enrichment and framework response
adaptation are isolated. It does not measure provider or browser performance.

Release fingerprint (SHA-256 of `JSON.stringify(parsedCatalog)`):

```text
0701bf1e5acf4d55c46d174fa747135cdf18ce5d6c9b3181f9ec91434aa5b0c4
```

## Evidence boundary

This verifies executable release checks, local product integration and failure
containment. It does not establish live place facts, a cloud deployment, deployed
rollback or new benchmark timings. The November 19 storage trade measurements
remain unchanged. A GitHub merge record is separate from these local results.
The existing broad repository lint issues noted in LAB12_VERIFICATION.md are
outside this increment; the changed-code lint listed above passed.
