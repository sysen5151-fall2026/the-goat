import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { catalogDigest, verifyCatalogRelease } from "./verify-nyc-catalog.mjs";

const requiredEvidenceFields = ["sourceName", "sourceUrl", "reviewedOn"];

export function prepareCatalogUpdate(catalog, release, proposal) {
  verifyCatalogRelease(catalog, release);
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal)) throw new Error("A catalog change proposal is required.");
  if (proposal.expectedReleaseId !== release.releaseId) throw new Error("Stale catalog release: review the current approved version first.");
  if (proposal.nextReleaseId === release.releaseId) throw new Error("A new release ID is required for a changed catalog.");
  const index = catalog.findIndex((place) => place.id === proposal.placeId);
  if (index < 0) throw new Error(`Catalog place not found: ${proposal.placeId}`);
  const changes = proposal.changes;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new Error("A record change is required.");
  for (const field of requiredEvidenceFields) {
    if (!Object.hasOwn(changes, field)) throw new Error(`The proposal must repeat ${field} for source review.`);
  }
  for (const field of Object.keys(changes)) {
    if (field === "id" || field === "dataOrigin" || !Object.hasOwn(catalog[index], field))
      throw new Error(`The proposal cannot change unsupported field ${field}.`);
  }
  const updated = { ...catalog[index], ...changes };
  const nextCatalog = catalog.map((place, position) => position === index ? updated : place);
  if (catalogDigest(nextCatalog) === release.sha256) throw new Error("The proposal makes no catalog change.");
  const nextRelease = {
    ...release,
    releaseId: proposal.nextReleaseId,
    recordCount: nextCatalog.length,
    publishedCount: nextCatalog.filter((place) => place.published).length,
    sha256: catalogDigest(nextCatalog),
  };
  verifyCatalogRelease(nextCatalog, nextRelease);
  return { catalog: nextCatalog, release: nextRelease, record: updated };
}

async function checkSource({ placeId, sourceUrl }) {
  const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(6000) });
  await response.body?.cancel();
  return { placeId, sourceUrl, ok: response.ok, status: response.status, resolvedUrl: response.url, checkedAt: new Date().toISOString() };
}

export async function stageCatalogUpdate({
  catalog, release, proposal, outputDir,
  sourceLookup = checkSource,
  writeCandidate = (path, contents) => writeFile(path, contents, { flag: "wx" }),
}) {
  const next = prepareCatalogUpdate(catalog, release, proposal);
  let sourceCheck;
  try {
    sourceCheck = await sourceLookup({ placeId: next.record.id, sourceUrl: next.record.sourceUrl });
  } catch (error) {
    throw new Error(`Source lookup failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!sourceCheck?.ok || sourceCheck.status < 200 || sourceCheck.status >= 300 ||
      sourceCheck.placeId !== next.record.id || sourceCheck.sourceUrl !== next.record.sourceUrl)
    throw new Error("Source lookup failed or did not match the intended catalog place.");
  await mkdir(outputDir);
  try {
    await writeCandidate(join(outputDir, "nyc-poi-v1.json"), `${JSON.stringify(next.catalog, null, 2)}\n`);
    await writeCandidate(join(outputDir, "nyc-catalog-release.json"), `${JSON.stringify(next.release, null, 2)}\n`);
    await writeCandidate(join(outputDir, "source-check.json"), `${JSON.stringify(sourceCheck, null, 2)}\n`);
    const storedCatalog = JSON.parse(await readFile(join(outputDir, "nyc-poi-v1.json"), "utf8"));
    const storedRelease = JSON.parse(await readFile(join(outputDir, "nyc-catalog-release.json"), "utf8"));
    verifyCatalogRelease(storedCatalog, storedRelease);
    return { placeId: next.record.id, previousReleaseId: release.releaseId, nextReleaseId: next.release.releaseId, sha256: next.release.sha256, outputDir };
  } catch (error) {
    await rm(outputDir, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [proposalPath, outputDir] = process.argv.slice(2);
    if (!proposalPath || !outputDir) throw new Error("Usage: node scripts/prepare-nyc-catalog-update.mjs proposal.json NEW_OUTPUT_DIRECTORY");
    const [catalog, release, proposal] = await Promise.all([
      readFile(new URL("../data/nyc-poi-v1.json", import.meta.url), "utf8").then(JSON.parse),
      readFile(new URL("../data/nyc-catalog-release.json", import.meta.url), "utf8").then(JSON.parse),
      readFile(proposalPath, "utf8").then(JSON.parse),
    ]);
    const result = await stageCatalogUpdate({ catalog, release, proposal, outputDir });
    console.log(JSON.stringify({ ...result, state: "staged_for_review_not_published" }));
  } catch (error) {
    console.error(`Catalog update rejected: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
