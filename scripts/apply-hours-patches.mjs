// Merge verified opening-hours / setting patches into data/nyc-poi-v1.json.
//
//   node scripts/apply-hours-patches.mjs [--dry-run] [--strict] [--catalog=path] [patch.json ...]
//
// Patch files are JSON arrays of
//   { id, openingHours?, hoursSourceUrl?, hoursReviewedOn?, closedWeekdays?, setting?, notes? }
// With no file arguments, every part*.json in $HOURS_PATCH_DIR (default /home/claude/hours) is read.
// Entries are validated strictly (scripts/nyc-hours-schema.mjs); only validated fields are merged:
// - "setting" is merged on its own;
// - the hours group (openingHours, hoursSourceUrl, hoursReviewedOn, closedWeekdays) is merged all-or-nothing,
//   and openingHours needs a source URL and a reviewed-on date (from the patch or already on the record).
// closedWeekdays stays consistent with openingHours: a [] day is added, a day the new hours list as open is removed.
// Existing keys keep their position; new keys go after closedWeekdays (or at the end of the record).
// The catalog is written back as JSON.stringify(…, null, 2) + "\n" (its original format). Re-running is idempotent.
// Never edits names, prices or the catalog reviewedOn. `notes` is reported, never written.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  closedWeekdaysProblems,
  HOURS_FIELDS,
  httpsUrlProblem,
  isoDateProblem,
  normalizeOpeningHours,
  openingHoursProblems,
  recordHoursProblems,
  settingProblem,
  sortWeekdays,
  WEEKDAYS,
} from "./nyc-hours-schema.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const strict = args.includes("--strict");
const catalogPath = path.resolve(args.find((arg) => arg.startsWith("--catalog="))?.slice(10) ?? path.join(root, "data/nyc-poi-v1.json"));
let patchFiles = args.filter((arg) => !arg.startsWith("--"));
if (!patchFiles.length) {
  const dir = process.env.HOURS_PATCH_DIR ?? "/home/claude/hours";
  patchFiles = existsSync(dir) ? readdirSync(dir).filter((name) => /^part.*\.json$/.test(name)).sort().map((name) => path.join(dir, name)) : [];
  if (!patchFiles.length) console.log(`No part*.json patch files in ${dir}.`);
}

const original = readFileSync(catalogPath, "utf8");
const catalog = JSON.parse(original);
if (JSON.stringify(catalog, null, 2) + "\n" !== original) console.warn("Warning: the catalog is not in JSON.stringify(…, null, 2) format; it will be rewritten in that format.");
const indexById = new Map(catalog.map((record, index) => [record.id, index]));

const ALLOWED_KEYS = new Set(["id", "notes", "setting", ...HOURS_FIELDS]);
/** Order of the optional keys; new keys are inserted after the closest earlier one present (closedWeekdays first). */
const OPTIONAL_ORDER = ["closedWeekdays", "openingHours", "hoursSourceUrl", "hoursReviewedOn", "setting"];

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Copy of `record` with `fields` set: existing keys stay in place, new keys follow the optional-key order. */
function withFields(record, fields) {
  const keys = Object.keys(record);
  for (const key of OPTIONAL_ORDER) {
    if (!(key in fields) || keys.includes(key)) continue;
    const earlier = OPTIONAL_ORDER.slice(0, OPTIONAL_ORDER.indexOf(key)).filter((other) => keys.includes(other));
    const anchor = earlier.length ? Math.max(...earlier.map((other) => keys.indexOf(other))) : -1;
    if (anchor >= 0) keys.splice(anchor + 1, 0, key);
    else keys.push(key);
  }
  return Object.fromEntries(keys.map((key) => [key, key in fields ? fields[key] : record[key]]));
}

const report = { files: [], applied: 0, rejectedEntries: 0, rejectedFields: 0, unchanged: 0, changedIds: new Set(), notes: [] };
const seenIds = new Map();

for (const file of patchFiles) {
  const fileReport = { file, entries: 0, applied: 0, unchanged: 0, rejected: [] };
  report.files.push(fileReport);
  let entries;
  try {
    entries = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    fileReport.error = `unreadable JSON (${error instanceof Error ? error.message : String(error)}) — file skipped (it may still be being written)`;
    continue;
  }
  if (!Array.isArray(entries)) {
    fileReport.error = "top level must be an array — file skipped";
    continue;
  }
  fileReport.entries = entries.length;
  for (const [position, entry] of entries.entries()) {
    const label = entry && typeof entry === "object" && typeof entry.id === "string" ? entry.id : `#${position}`;
    const reject = (reason, whole = true) => {
      fileReport.rejected.push(`${label}: ${reason}`);
      if (whole) report.rejectedEntries += 1;
      else report.rejectedFields += 1;
    };
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) { reject("entry must be an object"); continue; }
    if (typeof entry.id !== "string" || !indexById.has(entry.id)) { reject(`unknown place id ${JSON.stringify(entry.id)}`); continue; }
    if (seenIds.has(entry.id)) report.notes.push(`${entry.id} appears again in ${path.basename(file)} (first in ${seenIds.get(entry.id)}); later valid fields win.`);
    else seenIds.set(entry.id, path.basename(file));
    for (const key of Object.keys(entry)) if (!ALLOWED_KEYS.has(key)) reject(`unexpected key "${key}" ignored${key === "reviewedOn" ? " (use hoursReviewedOn; the catalog reviewedOn is never patched)" : ""}`, false);
    if (typeof entry.notes === "string" && entry.notes.trim()) report.notes.push(`${entry.id}: ${entry.notes.trim()}`);

    const index = indexById.get(entry.id);
    const record = catalog[index];
    const fields = {};

    if ("setting" in entry) {
      const problem = settingProblem(entry.setting);
      if (problem) reject(problem, false);
      else fields.setting = entry.setting;
    }

    const hoursKeys = HOURS_FIELDS.filter((key) => key in entry);
    if (hoursKeys.length) {
      const problems = [];
      if ("openingHours" in entry) problems.push(...openingHoursProblems(entry.openingHours));
      if ("hoursSourceUrl" in entry) { const problem = httpsUrlProblem(entry.hoursSourceUrl, "hoursSourceUrl"); if (problem) problems.push(problem); }
      if ("hoursReviewedOn" in entry) { const problem = isoDateProblem(entry.hoursReviewedOn, "hoursReviewedOn"); if (problem) problems.push(problem); }
      if ("closedWeekdays" in entry) problems.push(...closedWeekdaysProblems(entry.closedWeekdays));
      if (!problems.length) {
        const group = {};
        if ("openingHours" in entry) group.openingHours = normalizeOpeningHours(entry.openingHours);
        if ("hoursSourceUrl" in entry) group.hoursSourceUrl = entry.hoursSourceUrl;
        if ("hoursReviewedOn" in entry) group.hoursReviewedOn = entry.hoursReviewedOn;
        const hours = group.openingHours ?? record.openingHours;
        if ("closedWeekdays" in entry) group.closedWeekdays = sortWeekdays(entry.closedWeekdays);
        else if (group.openingHours) {
          // Derive closing days from the new verified hours.
          const closed = new Set(record.closedWeekdays ?? []);
          for (const day of WEEKDAYS) {
            if (!Array.isArray(hours[day])) continue;
            if (hours[day].length === 0) closed.add(day);
            else closed.delete(day);
          }
          const derived = sortWeekdays([...closed]);
          if (record.closedWeekdays !== undefined || derived.length) group.closedWeekdays = derived;
          if (record.closedWeekdays && !sameJson(sortWeekdays(record.closedWeekdays), derived))
            report.notes.push(`${entry.id}: closedWeekdays ${JSON.stringify(record.closedWeekdays)} → ${JSON.stringify(derived)} to match the verified hours.`);
        }
        problems.push(...recordHoursProblems({ ...record, ...group }));
        if (!problems.length) Object.assign(fields, group);
      }
      if (problems.length) reject(`hours not applied — ${[...new Set(problems)].join("; ")}`, !("setting" in fields));
    }

    if (!Object.keys(fields).length) continue;
    const next = withFields(record, fields);
    if (sameJson(next, record)) {
      fileReport.unchanged += 1;
      report.unchanged += 1;
      continue;
    }
    catalog[index] = next;
    fileReport.applied += 1;
    report.applied += 1;
    report.changedIds.add(entry.id);
  }
}

// Final whole-catalog consistency check before writing.
const finalProblems = catalog.flatMap((record) => recordHoursProblems(record).map((problem) => `${record.id}: ${problem}`));

const output = JSON.stringify(catalog, null, 2) + "\n";
const changed = output !== original;
if (changed && !dryRun && !finalProblems.length) writeFileSync(catalogPath, output);

const published = catalog.filter((record) => record.published);
const withHours = published.filter((record) => record.openingHours);
const fullWeek = withHours.filter((record) => WEEKDAYS.every((day) => Array.isArray(record.openingHours[day])));
console.log("Hours patch report");
for (const file of report.files) {
  console.log(`\n${file.file}`);
  if (file.error) { console.log(`  ERROR: ${file.error}`); continue; }
  console.log(`  entries ${file.entries} · records changed ${file.applied} · already up to date ${file.unchanged} · rejections ${file.rejected.length}`);
  for (const line of file.rejected) console.log(`  REJECTED ${line}`);
}
if (report.notes.length) {
  console.log("\nNotes");
  for (const line of report.notes) console.log(`  ${String(line)}`);
}
console.log("\nCoverage (published records)");
console.log(`  ${published.length} published · openingHours ${withHours.length} (all 7 days ${fullWeek.length}, partial ${withHours.length - fullWeek.length}) · hoursSourceUrl ${published.filter((record) => record.hoursSourceUrl).length} · setting ${published.filter((record) => record.setting).length} · closedWeekdays non-empty ${published.filter((record) => record.closedWeekdays?.length).length}`);
for (const setting of ["indoor", "outdoor", "mixed"]) console.log(`  setting ${setting}: ${published.filter((record) => record.setting === setting).length}`);
console.log(`\nApplied to ${report.changedIds.size} records; ${report.rejectedEntries} entries and ${report.rejectedFields} fields rejected.`);
if (finalProblems.length) {
  console.log("\nCatalog NOT written — consistency problems:");
  for (const line of finalProblems) console.log(`  ${line}`);
  process.exitCode = 1;
} else if (!changed) console.log("Catalog unchanged.");
else console.log(dryRun ? `Dry run — would write ${catalogPath}.` : `Wrote ${catalogPath}.`);
if (strict && (report.rejectedEntries || report.rejectedFields || report.files.some((file) => file.error))) process.exitCode = 1;
