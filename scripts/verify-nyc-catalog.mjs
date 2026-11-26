import { readFile } from "node:fs/promises";
import { httpsUrlProblem, isoDateProblem, recordHoursProblems } from "./nyc-hours-schema.mjs";

// Optional --catalog=path to check another copy (e.g. a patched fixture).
const catalogArg = process.argv.slice(2).find((arg) => arg.startsWith("--catalog="));
const file = catalogArg ? new URL(catalogArg.slice(10), `file://${process.cwd()}/`) : new URL("../data/nyc-poi-v1.json", import.meta.url);
const places = JSON.parse(await readFile(file, "utf8"));

if (!Array.isArray(places) || places.length === 0) {
  throw new Error("The NYC catalog must contain at least one place.");
}

const ids = new Set();
for (const place of places) {
  if (ids.has(place.id)) throw new Error(`Duplicate place id: ${place.id}`);
  ids.add(place.id);
  for (const key of ["name", "sourceName", "sourceUrl"]) {
    if (typeof place[key] !== "string" || !place[key]) throw new Error(`${place.id} is missing ${key}.`);
  }
  const sourceProblem = httpsUrlProblem(place.sourceUrl, "sourceUrl");
  if (sourceProblem) throw new Error(`${place.id}: ${sourceProblem}`);
  const reviewProblem = isoDateProblem(place.reviewedOn, "reviewedOn");
  if (reviewProblem) throw new Error(`${place.id}: ${reviewProblem}`);
  if (!Number.isFinite(place.latitude) || !Number.isFinite(place.longitude) || place.latitude < 40.45 || place.latitude > 40.93 || place.longitude < -74.3 || place.longitude > -73.68) {
    throw new Error(`${place.id} needs coordinates inside New York City.`);
  }
  // Direct photos need attribution; records without one use the local category illustration.
  if (place.imageUrl && !place.imageCreditUrl) throw new Error(`${place.id} has imageUrl without imageCreditUrl.`);
  if (!Number.isFinite(place.planningAllowanceUsd) || place.planningAllowanceUsd < 0) {
    throw new Error(`${place.id} has an invalid USD planning allowance.`);
  }
  if (typeof place.published !== "boolean") throw new Error(`${place.id} needs a published flag.`);
  // Optional verified hours / setting fields (formats and cross-field consistency).
  const hoursProblems = recordHoursProblems(place);
  if (hoursProblems.length) throw new Error(`${place.id} has invalid hours/setting fields: ${hoursProblems.join("; ")}`);
}

const publishedPlaces = places.filter((place) => place.published);
if (!publishedPlaces.length) throw new Error("The NYC catalog needs at least one published place.");
const withHours = publishedPlaces.filter((place) => place.openingHours).length;
const withSetting = publishedPlaces.filter((place) => place.setting).length;
console.log(`Verified ${places.length} NYC catalog records with source and display fields (${publishedPlaces.length} published, ${withHours} published with verified opening hours, ${withSetting} published with a setting).`);
