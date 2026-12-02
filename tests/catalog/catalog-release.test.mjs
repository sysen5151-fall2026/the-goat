import assert from "node:assert/strict";
import { readFile, mkdtemp, mkdir, writeFile, copyFile, rm, realpath } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { catalogDigest, verifyCatalogFiles, verifyCatalogRelease } from "../../scripts/verify-nyc-catalog.mjs";

const records = JSON.parse(await readFile(new URL("../../data/nyc-poi-v1.json", import.meta.url), "utf8"));
const release = JSON.parse(await readFile(new URL("../../data/nyc-catalog-release.json", import.meta.url), "utf8"));
const fixtureRelease = (items) => ({ ...release, recordCount: items.length, publishedCount: items.filter((item) => item.published).length, sha256: catalogDigest(items) });

test("the JSON store has 1010 pinned records, 1000 published", async () => {
  assert.equal(records.length, 1010);
  assert.equal(records.filter((record) => record.published).length, 1000);
  assert.deepEqual(await verifyCatalogFiles(), {
    releaseId: release.releaseId, recordCount: 1010, publishedCount: 1000, sha256: release.sha256,
  });
});

test("formatting and CRLF changes do not change the content fingerprint", () => {
  assert.equal(catalogDigest(JSON.parse(JSON.stringify(records, null, 2).replaceAll("\n", "\r\n"))), release.sha256);
});

test("a valid but unreviewed content edit cannot reuse the approved fingerprint", () => {
  const changed = structuredClone(records);
  changed[0].planningAllowanceUsd += 1;
  assert.throws(() => verifyCatalogRelease(changed, release), /differs from its pinned release/);
});

test("record-count mismatch is rejected", () => {
  assert.throws(() => verifyCatalogRelease(records, { ...release, recordCount: 1 }), /record count/);
});

test("published-count mismatch is rejected", () => {
  assert.throws(() => verifyCatalogRelease(records, { ...release, publishedCount: 1 }), /published count/);
});

/** @type {[string, Record<string, unknown>, RegExp][]} */
const invalidCases = [
  ["missing publication flag", { published: undefined }, /needs a published flag/],
  ["live record in the curated bundle", { dataOrigin: "realtime_geoapify" }, /live listing/],
  ["missing source", { sourceUrl: "" }, /missing sourceUrl/],
  ["non-HTTP source", { sourceUrl: "javascript:alert(1)" }, /invalid sourceUrl/],
  ["missing review date", { reviewedOn: "" }, /missing reviewedOn/],
  ["invalid calendar date", { reviewedOn: "2026-02-30" }, /invalid reviewedOn/],
  ["negative allowance", { planningAllowanceUsd: -1 }, /invalid USD/],
  ["invalid coordinates", { latitude: 100 }, /invalid coordinates/],
];
for (const [name, change, reason] of invalidCases) {
  test(`rejects ${name} even if someone recalculates the fingerprint`, () => {
    const changed = [{ ...records[0], ...change }];
    assert.throws(() => verifyCatalogRelease(changed, fixtureRelease(changed)), reason);
  });
}

test("duplicate IDs cannot silently overwrite a lookup record", () => {
  const changed = [records[0], records[0]];
  assert.throws(() => verifyCatalogRelease(changed, fixtureRelease(changed)), /Duplicate place id/);
});

test("restoring the previous catalog and release together restores a valid snapshot", () => {
  const changed = structuredClone(records);
  changed[0].planningAllowanceUsd += 1;
  const changedRelease = { ...fixtureRelease(changed), releaseId: "nyc-poi-v1-test-next" };
  assert.equal(verifyCatalogRelease(changed, changedRelease).releaseId, changedRelease.releaseId);
  assert.throws(() => verifyCatalogRelease(records, changedRelease), /differs/);
  assert.equal(verifyCatalogRelease(records, release).sha256, release.sha256);
});

test("the real CLI exits nonzero for a bad release and leaves the files unchanged", async () => {
  const tempRoot = await realpath(tmpdir());
  const dir = await mkdtemp(join(tempRoot, "wayly-catalog-test-"));
  try {
    await mkdir(join(dir, "scripts"));
    await mkdir(join(dir, "data"));
    await copyFile(new URL("../../scripts/verify-nyc-catalog.mjs", import.meta.url), join(dir, "scripts/verify-nyc-catalog.mjs"));
    await copyFile(new URL("../../scripts/nyc-hours-schema.mjs", import.meta.url), join(dir, "scripts/nyc-hours-schema.mjs"));
    const content = JSON.stringify(records);
    const invalid = JSON.stringify({ ...release, sha256: "0".repeat(64) });
    await writeFile(join(dir, "data/nyc-poi-v1.json"), content);
    await writeFile(join(dir, "data/nyc-catalog-release.json"), invalid);
    const run = spawnSync(process.execPath, [join(dir, "scripts/verify-nyc-catalog.mjs")], { encoding: "utf8" });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /Catalog release rejected/);
    assert.equal(await readFile(join(dir, "data/nyc-poi-v1.json"), "utf8"), content);
    assert.equal(await readFile(join(dir, "data/nyc-catalog-release.json"), "utf8"), invalid);
  } finally {
    assert.equal(dirname(await realpath(dir)), tempRoot, "Only remove this test's temporary child directory");
    await rm(dir, { recursive: true, force: true });
  }
});
