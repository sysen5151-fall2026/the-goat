import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

/** Hash parsed JSON so formatting and Windows line endings do not change a release. */
export function catalogDigest(places) {
  return createHash("sha256").update(JSON.stringify(places)).digest("hex");
}

function isHttpUrl(value) {
  try {
    return typeof value === "string" && ["https:", "http:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function verifyCatalogRelease(places, release) {
  if (!Array.isArray(places) || places.length === 0) {
    throw new Error("The NYC catalog must contain at least one place.");
  }
  const ids = new Set();
  for (const place of places) {
    if (!place || typeof place !== "object" || typeof place.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(place.id)) {
      throw new Error("Each catalog record needs a nonempty canonical place id.");
    }
    if (ids.has(place.id)) throw new Error(`Duplicate place id: ${place.id}`);
    ids.add(place.id);
    for (const key of ["name", "sourceName", "sourceUrl", "reviewedOn"]) {
      if (typeof place[key] !== "string" || !place[key].trim()) throw new Error(`${place.id} is missing ${key}.`);
    }
    if (!isHttpUrl(place.sourceUrl)) throw new Error(`${place.id} has an invalid sourceUrl.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(place.reviewedOn) ||
        !Number.isFinite(Date.parse(place.reviewedOn)) ||
        new Date(place.reviewedOn).toISOString().slice(0, 10) !== place.reviewedOn) {
      throw new Error(`${place.id} has an invalid reviewedOn date.`);
    }
    if (place.imageUrl && !isHttpUrl(place.imageCreditUrl)) throw new Error(`${place.id} has imageUrl without valid imageCreditUrl.`);
    if (!place.imageUrl && !place.wikipediaTitle) throw new Error(`${place.id} needs imageUrl or wikipediaTitle.`);
    if (!Number.isFinite(place.planningAllowanceUsd) || place.planningAllowanceUsd < 0) {
      throw new Error(`${place.id} has an invalid USD planning allowance.`);
    }
    if (!Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90 ||
        !Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180) {
      throw new Error(`${place.id} has invalid coordinates.`);
    }
    if (!Number.isFinite(place.suggestedMinutes) || place.suggestedMinutes <= 0 ||
        !Array.isArray(place.interests) || place.interests.length === 0) {
      throw new Error(`${place.id} needs a positive visit duration and interest tags.`);
    }
    if (place.published !== true) throw new Error(`${place.id} must be published.`);
    if (place.dataOrigin !== undefined && place.dataOrigin !== "curated") {
      throw new Error(`${place.id} is a live listing, not a reviewed catalog record.`);
    }
  }
  if (!release || release.schemaVersion !== 1 || release.dataVersionId !== "nyc-poi-v1" ||
      typeof release.releaseId !== "string" || !/^nyc-poi-v1-[a-z0-9-]+$/.test(release.releaseId)) {
    throw new Error("Invalid catalog release metadata.");
  }
  if (release.recordCount !== places.length) throw new Error("Catalog release record count does not match.");
  const digest = catalogDigest(places);
  if (release.sha256 !== digest) {
    throw new Error(`Catalog content differs from its reviewed release. Actual SHA-256: ${digest}. Review the change before updating release metadata.`);
  }
  return { releaseId: release.releaseId, recordCount: places.length, sha256: digest };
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
    const release = await verifyCatalogFiles();
    console.log(`Verified ${release.recordCount} published NYC catalog records; release ${release.releaseId}; SHA-256 ${release.sha256}.`);
  } catch (error) {
    console.error(`Catalog release rejected: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
