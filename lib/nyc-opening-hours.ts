import type { NycPlace, OpeningInterval, WeekdayCode } from "@/lib/nyc-types";

/**
 * Verified opening hours (pure, client-safe). A plan date is a New York
 * calendar date ("YYYY-MM-DD"); clock minutes count from that date's midnight
 * and may run past 1440 for stops after midnight (the next day's hours apply).
 *
 * Status semantics:
 * - within_hours: verified hours are known and the visit fits an open interval
 * - outside: verified hours are known and the visit does not fit (never planned)
 * - unknown: no verified hours for that day (allowed, but labeled)
 */
export const OPENING_HOURS_POLICY_VERSION = "opening-hours-v1";
/** Longest wait for a place to open that a schedule may include. */
export const MAX_OPENING_WAIT_MINUTES = 30;
/** The first stop may start up to this much later than the day's start time so the day begins at its opening (still within the available hours). */
export const MAX_FIRST_STOP_DELAY_MINUTES = 60;

export type HoursStatus = "within_hours" | "outside" | "unknown";

const WEEKDAYS: WeekdayCode[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY_NAMES: Record<WeekdayCode, string> = { mon: "Mondays", tue: "Tuesdays", wed: "Wednesdays", thu: "Thursdays", fri: "Fridays", sat: "Saturdays", sun: "Sundays" };
const DAY = 1440;

type HoursPlace = Pick<NycPlace, "openingHours" | "closedWeekdays" | "hoursReviewedOn">;

/** Weekday of a plan date ("YYYY-MM-DD" is already a New York calendar date) or of an instant, in New York. */
export function weekdayOf(date: string | Date): WeekdayCode | null {
  if (date instanceof Date) {
    if (Number.isNaN(date.getTime())) return null;
    const short = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(date).toLowerCase().slice(0, 3);
    return (WEEKDAYS as string[]).includes(short) ? (short as WeekdayCode) : null;
  }
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(parsed.getTime()) ? null : WEEKDAYS[parsed.getUTCDay()];
}

function nextDate(date: string) {
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return date;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1));
  return parsed.toISOString().slice(0, 10);
}

/** "HH:MM" → minutes after midnight ("24:00" → 1440); NaN when malformed. */
export function clockToMinutes(value: string) {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) return Number.NaN;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes <= DAY && Number(match[2]) < 60 ? minutes : Number.NaN;
}

/**
 * Verified intervals for the plan date: null = unknown, [] = closed all day.
 * A verified fixed closing day (closedWeekdays) counts as closed even without weekly hours.
 */
export function intervalsFor(place: HoursPlace, date: string): OpeningInterval[] | null {
  const weekday = weekdayOf(date);
  if (!weekday) return null;
  if (place.closedWeekdays?.includes(weekday)) return [];
  const day = place.openingHours?.[weekday];
  if (!Array.isArray(day)) return null;
  return [...day].sort((a, b) => clockToMinutes(a.open) - clockToMinutes(b.open));
}

/** Open ranges in plan-day minutes for the date and the following day (+1440), merged across midnight. Null when the arrival day is unknown. */
function openRanges(place: HoursPlace, date: string, arrivalMinutes: number): Array<[number, number]> | null {
  const today = intervalsFor(place, date);
  const tomorrow = intervalsFor(place, nextDate(date));
  if (arrivalMinutes < DAY ? !today : !tomorrow) return null;
  const ranges: Array<[number, number]> = [
    ...(today ?? []).map((interval): [number, number] => [clockToMinutes(interval.open), clockToMinutes(interval.close)]),
    ...(tomorrow ?? []).map((interval): [number, number] => [DAY + clockToMinutes(interval.open), DAY + clockToMinutes(interval.close)]),
  ].filter(([open, close]) => Number.isFinite(open) && Number.isFinite(close) && open < close);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

/** Verified weekly hours exist, but none are listed for the plan date's weekday (often a closed day the source doesn't name). */
export function hoursListedForOtherDaysOnly(place: HoursPlace, date: string) {
  return Boolean(place.openingHours && Object.keys(place.openingHours).length) && intervalsFor(place, date) === null;
}

export type VisitFit =
  | { status: "within_hours"; startMinutes: number; minutes: number; waitMinutes: number; shortened: boolean }
  | { status: "unknown"; startMinutes: number; minutes: number; waitMinutes: 0; shortened: false }
  | { status: "outside"; startMinutes: number; minutes: number; waitMinutes: 0; shortened: false };

/**
 * Fits a visit that could start at `arrivalMinutes`: waits up to `maxWaitMinutes`
 * for an opening and may shorten the visit (down to `minMinutes`) so it ends by closing time.
 */
export function fitVisit(place: HoursPlace, date: string, arrivalMinutes: number, minutes: number, options: { maxWaitMinutes?: number; minMinutes?: number } = {}): VisitFit {
  const maxWait = options.maxWaitMinutes ?? MAX_OPENING_WAIT_MINUTES;
  const minMinutes = Math.min(minutes, options.minMinutes ?? minutes);
  const ranges = openRanges(place, date, arrivalMinutes);
  if (!ranges) return { status: "unknown", startMinutes: arrivalMinutes, minutes, waitMinutes: 0, shortened: false };
  for (const [open, close] of ranges) {
    const start = Math.max(arrivalMinutes, open);
    if (start - arrivalMinutes > maxWait) continue;
    const length = Math.min(minutes, close - start);
    if (length >= minMinutes && length > 0) return { status: "within_hours", startMinutes: start, minutes: length, waitMinutes: start - arrivalMinutes, shortened: length < minutes };
  }
  return { status: "outside", startMinutes: arrivalMinutes, minutes, waitMinutes: 0, shortened: false };
}

/** Strict check of a scheduled visit (no waiting, no shortening); arrival in plan-day minutes. */
export function isOpenAt(place: HoursPlace, date: string, arrivalMinutes: number, minutes: number): HoursStatus {
  return fitVisit(place, date, arrivalMinutes, minutes, { maxWaitMinutes: 0 }).status;
}

/** Strict check for an "HH:MM" arrival on the plan date. */
export function isOpenFor(place: HoursPlace, date: string, arriveHHMM: string, minutes: number): HoursStatus {
  const arrival = clockToMinutes(arriveHHMM);
  return Number.isFinite(arrival) ? isOpenAt(place, date, arrival, minutes) : "unknown";
}

/** Plan-day minutes for a sequence of "HH:MM" stop times (a time earlier than the previous one is after midnight). */
export function absoluteStopMinutes(times: string[]) {
  let dayOffset = 0;
  let previous = -1;
  return times.map((time) => {
    const minutes = clockToMinutes(time);
    if (minutes + dayOffset < previous) dayOffset += DAY;
    previous = minutes + dayOffset;
    return previous;
  });
}

/**
 * Whether the place has a verified open interval overlapping [windowStart, windowEnd)
 * by at least `minMinutes`: true / false, or null when hours are unknown that day.
 */
export function opensDuringWindow(place: HoursPlace, date: string, windowStart: number, windowEnd: number, minMinutes: number): boolean | null {
  const ranges = openRanges(place, date, windowStart);
  if (!ranges) return null;
  return ranges.some(([open, close]) => Math.min(close, windowEnd) - Math.max(open, windowStart) >= minMinutes);
}

/** "Saturday" for "sat". */
export function weekdayLabel(weekday: WeekdayCode) {
  return WEEKDAY_NAMES[weekday].slice(0, -1);
}

function rangeLabel(intervals: OpeningInterval[]) {
  return intervals.map((interval) => `${interval.open}–${interval.close}`).join(", ");
}

/** Short hours line for a stop (regular weekly hours for the plan date's weekday). */
export function describeHours(place: HoursPlace, date: string): string {
  const weekday = weekdayOf(date);
  const intervals = intervalsFor(place, date);
  const checked = place.hoursReviewedOn ? ` · checked ${place.hoursReviewedOn}` : "";
  if (weekday && intervals === null && hoursListedForOtherDaysOnly(place, date)) return `Hours not verified for ${WEEKDAY_NAMES[weekday]} — the source lists other days only; check before you go`;
  if (!weekday || intervals === null) return "Hours not verified — check the source before you go";
  if (!intervals.length) return `Closed on ${WEEKDAY_NAMES[weekday]}${checked}`;
  return `Open ${rangeLabel(intervals)} on ${WEEKDAY_NAMES[weekday]}${checked}`;
}

/** Compact hours fact for the model's candidate list. */
export function hoursFactForModel(place: HoursPlace, date: string): string {
  const intervals = intervalsFor(place, date);
  if (intervals === null) return hoursListedForOtherDaysOnly(place, date) ? "hours unverified that day (source lists other days only — may be closed)" : "hours unverified";
  return intervals.length ? `verified hours that day ${rangeLabel(intervals)}` : "closed that day";
}
