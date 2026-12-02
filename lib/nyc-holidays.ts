/**
 * Days when many NYC museums, shops and restaurants close or keep holiday hours.
 * The catalog only stores regular weekly hours, so on these dates the planner's
 * "open" checks can be wrong; the UI shows a warning instead of pretending to know.
 * Pure date math, New York calendar dates ("YYYY-MM-DD").
 */

export type NycHoliday = { name: string; severity: "closures" | "reduced"; note: string };

function parse(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay(); // 0 = Sunday
  return { year, month, day, weekday };
}

/** nth (1-based) given weekday of a month; n = -1 means the last one. */
function nthWeekday(year: number, month: number, weekday: number, n: number) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1, 12)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  }
  const lastDate = new Date(Date.UTC(year, month, 0, 12));
  const last = lastDate.getUTCDay();
  return lastDate.getUTCDate() - ((last - weekday + 7) % 7);
}

const CLOSURES_NOTE = "Many museums, attractions and restaurants close or keep holiday hours. Wayly only knows regular weekly hours — check each stop's source before you go.";
const REDUCED_NOTE = "Some places close early or keep holiday hours. Wayly only knows regular weekly hours — check each stop's source before you go.";

export function nycHolidayFor(date: string): NycHoliday | null {
  const parts = parse(date);
  if (!parts) return null;
  const { year, month, day } = parts;
  const closures = (name: string): NycHoliday => ({ name, severity: "closures", note: CLOSURES_NOTE });
  const reduced = (name: string): NycHoliday => ({ name, severity: "reduced", note: REDUCED_NOTE });
  if (month === 1 && day === 1) return closures("New Year's Day");
  if (month === 11 && day === nthWeekday(year, 11, 4, 4)) return closures("Thanksgiving Day");
  if (month === 12 && day === 25) return closures("Christmas Day");
  if (month === 12 && day === 24) return reduced("Christmas Eve");
  if (month === 12 && day === 31) return reduced("New Year's Eve");
  if (month === 7 && day === 4) return reduced("Independence Day");
  if (month === 1 && day === nthWeekday(year, 1, 1, 3)) return reduced("Martin Luther King Jr. Day");
  if (month === 2 && day === nthWeekday(year, 2, 1, 3)) return reduced("Presidents' Day");
  if (month === 5 && day === nthWeekday(year, 5, 1, -1)) return reduced("Memorial Day");
  if (month === 9 && day === nthWeekday(year, 9, 1, 1)) return reduced("Labor Day");
  return null;
}
