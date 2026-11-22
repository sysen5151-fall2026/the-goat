import assert from "node:assert/strict";
import { readFile, mkdtemp, mkdir, writeFile, copyFile, rm, realpath } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { catalogDigest, verifyCatalogFiles, verifyCatalogRelease } from "../../scripts/verify-nyc-catalog.mjs";

const records = JSON.parse(await readFile(new URL("../../data/nyc-poi-v1.json", import.meta.url), "utf8"));
const release = JSON.parse(await readFile(new URL("../../data/nyc-catalog-release.json", import.meta.url), "utf8"));
const fixtureRelease = (items) => ({ ...release, recordCount: items.length, sha256: catalogDigest(items) });

test("the selected JSON store has 340 reviewed records bound to the release", async () => {
  assert.equal(records.length, 340);
  assert.deepEqual(await verifyCatalogFiles(), {
    releaseId: release.releaseId, recordCount: 340, sha256: release.sha256,
  });
});

test("formatting and CRLF changes do not change the content fingerprint", () => {
  assert.equal(catalogDigest(JSON.parse(JSON.stringify(records, null, 2).replaceAll("\n", "\r\n"))), release.sha256);
});

test("a valid but unreviewed content edit cannot reuse the approved fingerprint", () => {
  const changed = structuredClone(records);
  changed[0].planningAllowanceUsd += 1;
  assert.throws(() => verifyCatalogRelease(changed, release), /differs from its reviewed release/);
});

test("record-count mismatch is rejected", () => {
  assert.throws(() => verifyCatalogRelease(records, { ...release, recordCount: 1 }), /record count/);
});

/** @type {[string, Record<string, unknown>, RegExp][]} */
const invalidCases = [
  ["unpublished record", { published: false }, /must be published/],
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
