import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { prepareCatalogUpdate, stageCatalogUpdate } from "../../scripts/prepare-nyc-catalog-update.mjs";
import { verifyCatalogRelease } from "../../scripts/verify-nyc-catalog.mjs";

const catalog = JSON.parse(await readFile(new URL("../../data/nyc-poi-v1.json", import.meta.url), "utf8"));
const release = JSON.parse(await readFile(new URL("../../data/nyc-catalog-release.json", import.meta.url), "utf8"));
const place = catalog[0];
const proposal = {
  placeId: place.id,
  expectedReleaseId: release.releaseId,
  nextReleaseId: "nyc-poi-v1-maintenance-test",
  changes: {
    planningAllowanceUsd: place.planningAllowanceUsd + 1,
    sourceName: place.sourceName,
    sourceUrl: place.sourceUrl,
    reviewedOn: place.reviewedOn,
  },
};
const sourceLookup = async ({ placeId, sourceUrl }) => ({ placeId, sourceUrl, ok: true, status: 200 });

test("a source-backed proposal stages a new verified bundle without changing the approved bundle", async () => {
  const baseline = JSON.stringify(catalog);
  const candidate = prepareCatalogUpdate(catalog, release, proposal);
  assert.equal(candidate.catalog[0].planningAllowanceUsd, place.planningAllowanceUsd + 1);
  assert.equal(candidate.release.releaseId, proposal.nextReleaseId);
  assert.equal(verifyCatalogRelease(candidate.catalog, candidate.release).sha256, candidate.release.sha256);
  assert.equal(JSON.stringify(catalog), baseline);
  assert.equal(verifyCatalogRelease(catalog, release).sha256, release.sha256);

  const root = await mkdtemp(join(tmpdir(), "wayly-maintenance-test-"));
  try {
    const out = join(root, "candidate");
    const result = await stageCatalogUpdate({ catalog, release, proposal, outputDir: out, sourceLookup });
    assert.equal(result.placeId, place.id);
    assert.equal(result.previousReleaseId, release.releaseId);
    assert.equal(result.nextReleaseId, proposal.nextReleaseId);
    const stagedCatalog = JSON.parse(await readFile(join(out, "nyc-poi-v1.json"), "utf8"));
    const stagedRelease = JSON.parse(await readFile(join(out, "nyc-catalog-release.json"), "utf8"));
    const sourceCheck = JSON.parse(await readFile(join(out, "source-check.json"), "utf8"));
    assert.equal(verifyCatalogRelease(stagedCatalog, stagedRelease).sha256, stagedRelease.sha256);
    assert.equal(sourceCheck.placeId, place.id);
    assert.equal(sourceCheck.sourceUrl, place.sourceUrl);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("invalid, stale, missing-record, or undocumented changes cannot be staged", () => {
  assert.throws(() => prepareCatalogUpdate(catalog, release, { ...proposal, expectedReleaseId: "old-release" }), /stale/i);
  assert.throws(() => prepareCatalogUpdate(catalog, release, { ...proposal, placeId: "not-in-catalog" }), /not found/i);
  assert.throws(() => prepareCatalogUpdate(catalog, release, { ...proposal, changes: { planningAllowanceUsd: -1, sourceName: place.sourceName, sourceUrl: place.sourceUrl, reviewedOn: place.reviewedOn } }), /allowance/i);
  assert.throws(() => prepareCatalogUpdate(catalog, release, { ...proposal, changes: { planningAllowanceUsd: 1 } }), /sourceName|sourceUrl|reviewedOn/);
  assert.throws(() => prepareCatalogUpdate(catalog, release, { ...proposal, changes: { ...proposal.changes, id: "replacement" } }), /cannot change|unsupported/i);
  assert.throws(() => prepareCatalogUpdate(catalog, release, { ...proposal, nextReleaseId: release.releaseId }), /new release/i);
  assert.throws(() => prepareCatalogUpdate(catalog, release, { ...proposal, nextReleaseId: "bad release id" }), /Invalid catalog release metadata/);
});

test("unavailable or mismatched source evidence leaves the approved bundle untouched", async () => {
  const root = await mkdtemp(join(tmpdir(), "wayly-maintenance-test-"));
  try {
    await assert.rejects(stageCatalogUpdate({ catalog, release, proposal, outputDir: join(root, "unavailable"), sourceLookup: async () => ({ placeId: place.id, sourceUrl: place.sourceUrl, ok: false, status: 503 }) }), /source lookup/i);
    await assert.rejects(stageCatalogUpdate({ catalog, release, proposal, outputDir: join(root, "wrong-place"), sourceLookup: async () => ({ placeId: "other-place", sourceUrl: place.sourceUrl, ok: true, status: 200 }) }), /source lookup/i);
    assert.equal(verifyCatalogRelease(catalog, release).sha256, release.sha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("storage failure removes the incomplete candidate and preserves the approved bundle", async () => {
  const root = await mkdtemp(join(tmpdir(), "wayly-maintenance-test-"));
  try {
    let calls = 0;
    const out = join(root, "failed-write");
    await assert.rejects(stageCatalogUpdate({
      catalog, release, proposal, outputDir: out, sourceLookup,
      writeCandidate: async (path, contents) => {
        calls += 1;
        if (calls === 2) throw new Error("injected storage failure");
        const { writeFile } = await import("node:fs/promises");
        await writeFile(path, contents, { flag: "wx" });
      },
    }), /injected storage failure/);
    await assert.rejects(readFile(join(out, "nyc-poi-v1.json")), /ENOENT/);
    assert.equal(verifyCatalogRelease(catalog, release).sha256, release.sha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
