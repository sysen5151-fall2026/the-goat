// Shared validators for the optional hours / setting fields of data/nyc-poi-v1.json
// (types: lib/nyc-types.ts — OpeningHours, PlaceSetting, WeekdayCode).
// Used by scripts/apply-hours-patches.mjs and scripts/verify-nyc-catalog.mjs.

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const SETTINGS = ["indoor", "outdoor", "mixed"];
export const HOURS_FIELDS = ["openingHours", "hoursSourceUrl", "hoursReviewedOn", "closedWeekdays"];

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export function clockMinutes(value) {
  if (value === "24:00") return 1440;
  return CLOCK.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : Number.NaN;
}

/** Returns a list of problems (empty = valid). */
export function openingHoursProblems(hours) {
  if (!hours || typeof hours !== "object" || Array.isArray(hours)) return ["openingHours must be an object keyed by weekday code"];
  const problems = [];
  for (const [day, intervals] of Object.entries(hours)) {
    if (!WEEKDAYS.includes(day)) {
      problems.push(`openingHours has unknown weekday "${day}"`);
      continue;
    }
    if (!Array.isArray(intervals)) {
      problems.push(`openingHours.${day} must be an array ([] = closed)`);
      continue;
    }
    const ranges = [];
    for (const [index, interval] of intervals.entries()) {
      const where = `openingHours.${day}[${index}]`;
      if (!interval || typeof interval !== "object" || Array.isArray(interval)) {
        problems.push(`${where} must be {open, close}`);
        continue;
      }
      const extra = Object.keys(interval).filter((key) => key !== "open" && key !== "close");
      if (extra.length) problems.push(`${where} has unexpected keys: ${extra.join(", ")}`);
      if (typeof interval.open !== "string" || !CLOCK.test(interval.open)) problems.push(`${where}.open must be HH:MM (00:00–23:59), got ${JSON.stringify(interval.open)}`);
      if (typeof interval.close !== "string" || !(CLOCK.test(interval.close) || interval.close === "24:00")) problems.push(`${where}.close must be HH:MM or 24:00, got ${JSON.stringify(interval.close)}`);
      const open = clockMinutes(String(interval.open));
      const close = clockMinutes(String(interval.close));
      if (Number.isFinite(open) && Number.isFinite(close)) {
        if (open >= close) problems.push(`${where} must open before it closes (${interval.open}–${interval.close}); split overnight spans at midnight`);
        else ranges.push([open, close]);
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    for (let index = 1; index < ranges.length; index += 1)
      if (ranges[index][0] < ranges[index - 1][1]) problems.push(`openingHours.${day} has overlapping intervals`);
  }
  return problems;
}

export function httpsUrlProblem(value, field) {
  if (typeof value !== "string") return `${field} must be a string URL`;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".") ? null : `${field} must be an https URL, got ${value}`;
  } catch {
    return `${field} is not a valid URL: ${value}`;
  }
}

export function isoDateProblem(value, field, today = new Date().toISOString().slice(0, 10)) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${field} must be YYYY-MM-DD, got ${JSON.stringify(value)}`;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return `${field} is not a real date: ${value}`;
  // One day of slack for researchers in other time zones.
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  if (value > tomorrow) return `${field} is in the future: ${value}`;
  return null;
}

export function closedWeekdaysProblems(value) {
  if (!Array.isArray(value)) return ["closedWeekdays must be an array of weekday codes"];
  const problems = value.filter((day) => !WEEKDAYS.includes(day)).map((day) => `closedWeekdays has unknown weekday ${JSON.stringify(day)}`);
  if (new Set(value).size !== value.length) problems.push("closedWeekdays has duplicates");
  return problems;
}

export function settingProblem(value) {
  return SETTINGS.includes(value) ? null : `setting must be one of ${SETTINGS.join(" / ")}, got ${JSON.stringify(value)}`;
}

/** Canonical form: weekday keys in week order, intervals sorted by opening time. */
export function normalizeOpeningHours(hours) {
  const result = {};
  for (const day of WEEKDAYS) {
    if (!Array.isArray(hours[day])) continue;
    result[day] = [...hours[day]].map(({ open, close }) => ({ open, close })).sort((a, b) => clockMinutes(a.open) - clockMinutes(b.open));
  }
  return result;
}

export function sortWeekdays(days) {
  return WEEKDAYS.filter((day) => days.includes(day));
}

/**
 * Full check of a catalog record's optional hours / setting fields, including
 * cross-field consistency. Returns a list of problems.
 */
export function recordHoursProblems(record) {
  const problems = [];
  if (record.closedWeekdays !== undefined) problems.push(...closedWeekdaysProblems(record.closedWeekdays));
  if (record.setting !== undefined) {
    const problem = settingProblem(record.setting);
    if (problem) problems.push(problem);
  }
  if (record.hoursSourceUrl !== undefined) {
    const problem = httpsUrlProblem(record.hoursSourceUrl, "hoursSourceUrl");
    if (problem) problems.push(problem);
  }
  if (record.hoursReviewedOn !== undefined) {
    const problem = isoDateProblem(record.hoursReviewedOn, "hoursReviewedOn");
    if (problem) problems.push(problem);
  }
  if (record.openingHours !== undefined) {
    problems.push(...openingHoursProblems(record.openingHours));
    if (record.hoursSourceUrl === undefined) problems.push("openingHours needs hoursSourceUrl");
    if (record.hoursReviewedOn === undefined) problems.push("openingHours needs hoursReviewedOn");
    if (record.openingHours && typeof record.openingHours === "object" && Array.isArray(record.closedWeekdays)) {
      for (const [day, intervals] of Object.entries(record.openingHours)) {
        if (!Array.isArray(intervals)) continue;
        if (intervals.length === 0 && !record.closedWeekdays.includes(day)) problems.push(`openingHours.${day} is closed but closedWeekdays lacks "${day}"`);
        if (intervals.length > 0 && record.closedWeekdays.includes(day)) problems.push(`closedWeekdays has "${day}" but openingHours lists open intervals that day`);
      }
    } else if (record.openingHours && typeof record.openingHours === "object" && Object.values(record.openingHours).some((intervals) => Array.isArray(intervals) && intervals.length === 0)) {
      problems.push("openingHours has a closed day but the record has no closedWeekdays");
    }
  }
  return problems;
}
