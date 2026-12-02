import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { httpsUrlProblem, isoDateProblem, recordHoursProblems } from "./nyc-hours-schema.mjs";

/** Hash parsed JSON so formatting and line endings do not change a release. */
export function catalogDigest(places) {
  return createHash("sha256").update(JSON.stringify(places)).digest("hex");
}

export function verifyCatalogRelease(places, release) {
  if (!Array.isArray(places) || places.length === 0) throw new Error("The NYC catalog must contain at least one place.");
  const ids = new Set();
  for (const place of places) {
    if (!place || typeof place !== "object" || typeof place.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(place.id))
      throw new Error("Each catalog record needs a nonempty canonical place id.");
    if (ids.has(place.id)) throw new Error(`Duplicate place id: ${place.id}`);
    ids.add(place.id);
    for (const key of ["name", "sourceName", "sourceUrl", "reviewedOn"])
      if (typeof place[key] !== "string" || !place[key].trim()) throw new Error(`${place.id} is missing ${key}.`);
    if (httpsUrlProblem(place.sourceUrl, "sourceUrl")) throw new Error(`${place.id} has an invalid sourceUrl.`);
    if (isoDateProblem(place.reviewedOn, "reviewedOn")) throw new Error(`${place.id} has an invalid reviewedOn date.`);
    // Places without a photo or Wikipedia title use a local category illustration.
    if (place.imageUrl && httpsUrlProblem(place.imageCreditUrl, "imageCreditUrl"))
      throw new Error(`${place.id} has imageUrl without valid imageCreditUrl.`);
    if (!Number.isFinite(place.planningAllowanceUsd) || place.planningAllowanceUsd < 0)
      throw new Error(`${place.id} has an invalid USD planning allowance.`);
    if (!Number.isFinite(place.latitude) || !Number.isFinite(place.longitude) ||
        place.latitude < 40.45 || place.latitude > 40.93 || place.longitude < -74.3 || place.longitude > -73.68)
      throw new Error(`${place.id} has invalid coordinates outside New York City.`);
    if (!Number.isFinite(place.suggestedMinutes) || place.suggestedMinutes <= 0 ||
        !Array.isArray(place.interests) || place.interests.length === 0)
      throw new Error(`${place.id} needs a positive visit duration and interest tags.`);
    if (typeof place.published !== "boolean") throw new Error(`${place.id} needs a published flag.`);
    if (place.dataOrigin !== undefined && place.dataOrigin !== "curated")
      throw new Error(`${place.id} is a live listing, not a catalog record.`);
    const hoursProblems = recordHoursProblems(place);
    if (hoursProblems.length) throw new Error(`${place.id} has invalid hours/setting fields: ${hoursProblems.join("; ")}`);
  }
  const publishedCount = places.filter((place) => place.published).length;
  if (!publishedCount) throw new Error("The NYC catalog needs at least one published place.");
  if (!release || release.schemaVersion !== 1 || release.dataVersionId !== "nyc-poi-v1" ||
      typeof release.releaseId !== "string" || !/^nyc-poi-v1-[a-z0-9-]+$/.test(release.releaseId))
    throw new Error("Invalid catalog release metadata.");
  if (release.recordCount !== places.length) throw new Error("Catalog release record count does not match.");
  if (release.publishedCount !== publishedCount) throw new Error("Catalog release published count does not match.");
  const digest = catalogDigest(places);
  if (release.sha256 !== digest)
    throw new Error(`Catalog content differs from its pinned release. Actual SHA-256: ${digest}. Review the change before updating release metadata.`);
  return { releaseId: release.releaseId, recordCount: places.length, publishedCount, sha256: digest };
}

export async function verifyCatalogFiles(
  catalogFile = new URL("../data/nyc-poi-v1.json", import.meta.url),
  releaseFile = new URL("../data/nyc-catalog-release.json", import.meta.url),
) {
  const [catalogText, releaseText] = await Promise.all([readFile(catalogFile, "utf8"), readFile(releaseFile, "utf8")]);
  return verifyCatalogRelease(JSON.parse(catalogText), JSON.parse(releaseText));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const catalogArg = process.argv.slice(2).find((arg) => arg.startsWith("--catalog="));
    const catalogFile = catalogArg ? new URL(catalogArg.slice(10), `file://${process.cwd()}/`) : undefined;
    const release = await verifyCatalogFiles(catalogFile);
    console.log(`Verified ${release.recordCount} NYC catalog records (${release.publishedCount} published); release ${release.releaseId}; SHA-256 ${release.sha256}.`);
  } catch (error) {
    console.error(`Catalog release rejected: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
