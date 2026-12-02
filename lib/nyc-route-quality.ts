import { distanceKm, resolvePlanDurationHours } from "@/lib/nyc-geo";
import { fitVisit, MAX_FIRST_STOP_DELAY_MINUTES, MAX_OPENING_WAIT_MINUTES, type HoursStatus } from "@/lib/nyc-opening-hours";
import { resolveTimeWindowPolicy } from "@/lib/nyc-time-window";
import type { NycPlace, PlaceCategory, PlanRequest, TransportSegment } from "@/lib/nyc-types";

/**
 * Route-shape rules adapted from the team's nyc-data branch planner
 * (multi-start ordering, lunch alignment, visit trimming, food caps, whole-route
 * scoring). They work *inside* the ≤8 candidate shortlist: the shortlist and
 * the model/AI boundary are unchanged; this only decides how a controlled route
 * is chosen and ordered, and how any route is scheduled.
 */
export const ROUTE_QUALITY_VERSION = "route-quality-v1";

const LUNCH_MINUTES = 12 * 60 + 30;
const LUNCH_OFFSET_KM_PER_HOUR = 1.5;
const MIN_VISIT_SHARE = 0.6;
const MIN_VISIT_MINUTES = 30;
const SAME_VENUE_KM = 0.08;
const FOOD_ONLY_VENUE_LIMIT = 4;
const HOURS_PER_FOOD_VENUE = 5;
const COVERAGE_BONUS = 1.2;
const UTILIZATION_BONUS = 3;
const TRAVEL_HOUR_PENALTY = 2.5;
const STOP_SHORTFALL_PENALTY = 0.8;
const LUNCH_PENALTY_PER_HOUR = 1.5;
const DEFAULT_RELEVANCE = 0.8;
const INTENT_TERM_BONUS = 4;
const THEME_BONUS = 2;
const INTENT_CATEGORY_BONUS = 1.6;

/** How strongly each walking pace dislikes distance between stops (per km). */
export const DISTANCE_WEIGHT: Record<PlanRequest["walkingPreference"], number> = { easy: 0.9, balanced: 0.6, active: 0.35 };
/** Longest leg the "smart" transport mode will still recommend walking. */
export const WALK_LIMIT_KM: Record<PlanRequest["walkingPreference"], number> = { easy: 0.8, balanced: 1.5, active: 2.5 };

const FERRY_AREA = /New York Harbor|Staten Island/;
const FOOD_WORDS = /\b(food|eat|eating|lunch|dinner|brunch|pizza|bagels?|deli|pastrami|cheesecake|steak|oysters?|dessert|snack|foodie|hot dogs?)\b/i;

export function isFoodVenue(place: NycPlace) {
  return place.interests[0] === "food";
}

/** Food-only days may hold several eateries; otherwise about one per five hours (min 1). */
export function foodVenueLimit(request: PlanRequest) {
  if (request.interests.length === 1 && request.interests[0] === "food") return FOOD_ONLY_VENUE_LIMIT;
  const asksForFood = FOOD_WORDS.test(request.intentText);
  return request.interests.includes("food") || request.dining === "local" || asksForFood ? Math.max(1, Math.round(resolvePlanDurationHours(request) / HOURS_PER_FOOD_VENUE)) : 1;
}

/** A leg that starts or ends on a harbor island (Liberty / Ellis / Governors / Staten Island) needs a ferry. */
export function needsFerry(from: NycPlace, to: NycPlace) {
  const fromFerry = FERRY_AREA.test(from.neighborhood);
  const toFerry = FERRY_AREA.test(to.neighborhood);
  if (!fromFerry && !toFerry) return false;
  return !(from.neighborhood.includes("Staten Island") && to.neighborhood.includes("Staten Island"));
}

function startMinutes(request: PlanRequest, offsetMinutes = 0) {
  const [hours, minutes] = resolveTimeWindowPolicy(request).startTime.split(":").map(Number);
  return hours * 60 + minutes + offsetMinutes;
}

export function clockLabel(totalMinutes: number) {
  const minutes = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function averageMinutes(segment: TransportSegment) {
  return Math.round((segment.estimatedMinutes.min + segment.estimatedMinutes.max) / 2);
}

export function routeKm(route: NycPlace[]) {
  return route.slice(1).reduce((total, place, index) => total + distanceKm(route[index], place), 0);
}

/** Keep unspecified stops close together; a long leg may bridge two user-chosen areas. */
export function routeProximityIssue(route: NycPlace[], request: PlanRequest, namedIds: ReadonlySet<string>) {
  const limitKm = resolvePlanDurationHours(request) <= 6 ? 2.5 : 5;
  const anchors = route.filter((place) => namedIds.has(place.id));
  const nearestAnchor = (place: NycPlace) => anchors.reduce<{ place: NycPlace; km: number } | null>((nearest, anchor) => {
    const km = distanceKm(anchor, place);
    return !nearest || km < nearest.km ? { place: anchor, km } : nearest;
  }, null);
  const clusters = route.map((place) => {
    if (namedIds.has(place.id)) return place.id;
    const nearest = nearestAnchor(place);
    return nearest && nearest.km <= limitKm ? nearest.place.id : null;
  });
  if (anchors.length >= 2) {
    for (let index = 0; index < route.length; index += 1) {
      if (clusters[index]) continue;
      const nearest = nearestAnchor(route[index]);
      if (nearest) return { from: nearest.place, to: route[index], km: nearest.km, limitKm };
    }
  }
  for (let index = 1; index < route.length; index += 1) {
    const from = route[index - 1];
    const to = route[index];
    const km = distanceKm(from, to);
    if (km > limitKm && !(clusters[index - 1] && clusters[index] && clusters[index - 1] !== clusters[index]))
      return { from, to, km, limitKm };
  }
  return null;
}

/** Hours between the first food stop's arrival and 12:30, using a rough 20-minute leg. */
function lunchOffsetHours(route: NycPlace[], request: PlanRequest) {
  let clock = startMinutes(request);
  for (const place of route) {
    if (isFoodVenue(place)) return Math.abs(clock - LUNCH_MINUTES) / 60;
    clock += place.suggestedMinutes + 20;
  }
  return 0;
}

/**
 * Order stops by trying a nearest-neighbour walk from every start (and its
 * reverse), keeping the shortest — with a food stop pulled toward lunchtime.
 */
export function orderRoute(places: NycPlace[], request: PlanRequest) {
  if (places.length < 2) return places;
  let best = places;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const start of places) {
    const ordered = [start];
    const remaining = places.filter((place) => place !== start);
    while (remaining.length) {
      const last = ordered[ordered.length - 1];
      const nearestIndex = remaining.reduce((bestIndex, candidate, index) => (distanceKm(last, candidate) < distanceKm(last, remaining[bestIndex]) ? index : bestIndex), 0);
      ordered.push(remaining.splice(nearestIndex, 1)[0]);
    }
    for (const route of [ordered, [...ordered].reverse()]) {
      const cost = routeKm(route) + LUNCH_OFFSET_KM_PER_HOUR * lunchOffsetHours(route, request);
      if (cost < bestCost) {
        best = route;
        bestCost = cost;
      }
    }
  }
  return best;
}

export type VisitSchedule = {
  times: string[];
  visits: number[];
  travelMinutes: number;
  trimmed: boolean;
  fits: boolean;
  /** Per stop: verified-hours check of its scheduled visit. */
  hoursStatus: HoursStatus[];
  /** Indexes of stops whose visit falls outside verified hours (such a route must not be planned). */
  hoursConflicts: number[];
  /** Minutes spent waiting for places to open (each wait ≤ MAX_OPENING_WAIT_MINUTES). */
  waitMinutes: number;
};

function minimumVisit(minutes: number) {
  return Math.min(minutes, Math.max(MIN_VISIT_MINUTES, Math.round(minutes * MIN_VISIT_SHARE)));
}

/** Visit lengths for a time budget: ideal when they fit, otherwise shortened proportionally (never below the minimum). */
function allocateVisits(ideal: number[], budgetMinutes: number) {
  const idealTotal = ideal.reduce((total, minutes) => total + minutes, 0);
  if (idealTotal <= budgetMinutes) return { visits: ideal, trimmed: false, fits: true };
  const minimum = ideal.map(minimumVisit);
  const minimumTotal = minimum.reduce((total, minutes) => total + minutes, 0);
  if (minimumTotal > budgetMinutes) return { visits: minimum, trimmed: true, fits: false };
  const share = idealTotal === minimumTotal ? 0 : (budgetMinutes - minimumTotal) / (idealTotal - minimumTotal);
  return { visits: ideal.map((minutes, index) => Math.max(minimum[index], Math.floor((minimum[index] + (minutes - minimum[index]) * share) / 5) * 5)), trimmed: true, fits: true };
}

/**
 * Sequential schedule: each stop starts when the previous visit plus the leg
 * ends. If the suggested visits don't fit the available hours, every visit is
 * shortened proportionally (never below 60% or 30 min); `fits` is false when
 * even the shortened day overruns. Verified opening hours are respected: a stop
 * may wait up to 30 minutes for opening time (the first stop: the day may start
 * up to 60 minutes later), or be shortened to end at closing
 * time; a visit that still falls outside verified hours is listed in
 * `hoursConflicts`. Stops without verified hours are scheduled as "unknown".
 */
export function planVisitSchedule(request: PlanRequest, route: NycPlace[], segments: TransportSegment[], offsetMinutes = 0): VisitSchedule {
  const available = resolvePlanDurationHours(request) * 60;
  const legs = segments.map(averageMinutes);
  const travelMinutes = legs.reduce((total, minutes) => total + minutes, 0);
  const ideal = route.map((place) => place.suggestedMinutes);
  const dayStart = startMinutes(request, offsetMinutes);
  let waitBudget = 0;
  let result: VisitSchedule | null = null;
  // Waiting for an opening eats into visit time: re-allocate once or twice with the waits reserved.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const allocation = allocateVisits(ideal, available - travelMinutes - waitBudget);
    const visits = [...allocation.visits];
    const hoursStatus: HoursStatus[] = [];
    const hoursConflicts: number[] = [];
    let trimmed = allocation.trimmed;
    let waitMinutes = 0;
    let clock = dayStart;
    const times = route.map((place, index) => {
      const fit = fitVisit(place, request.date, clock, visits[index], { minMinutes: minimumVisit(place.suggestedMinutes), maxWaitMinutes: index === 0 ? MAX_FIRST_STOP_DELAY_MINUTES : MAX_OPENING_WAIT_MINUTES });
      hoursStatus.push(fit.status);
      if (fit.status === "outside") hoursConflicts.push(index);
      if (fit.shortened) trimmed = true;
      visits[index] = fit.minutes;
      waitMinutes += fit.waitMinutes;
      const label = clockLabel(fit.startMinutes);
      clock = fit.startMinutes + visits[index] + (legs[index] ?? 0);
      return label;
    });
    const used = travelMinutes + waitMinutes + visits.reduce((total, minutes) => total + minutes, 0);
    result = { times, visits, travelMinutes, trimmed, fits: allocation.fits && used <= available, hoursStatus, hoursConflicts, waitMinutes };
    if (result.fits || waitMinutes <= waitBudget) break;
    waitBudget = waitMinutes;
  }
  return result as VisitSchedule;
}

const MAX_HOURS_PERMUTATION_STOPS = 6;

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
}

/**
 * Order a set of stops so every visit fits verified opening hours: the usual
 * geographic order first, then (≤ 6 stops) every other order, keeping the
 * shortest feasible one. Null when no order fits the hours, the day and the budget.
 */
export function orderRouteForHours(
  places: NycPlace[],
  request: PlanRequest,
  evaluator: Pick<RouteEvaluator, "segmentsFor" | "withinBudget">,
  offsetMinutes = 0,
): { route: NycPlace[]; schedule: VisitSchedule } | null {
  const accept = (route: NycPlace[]) => {
    if (!evaluator.withinBudget(route)) return null;
    const schedule = planVisitSchedule(request, route, evaluator.segmentsFor(route), offsetMinutes);
    return schedule.fits && !schedule.hoursConflicts.length ? schedule : null;
  };
  const preferred = orderRoute(places, request);
  const preferredSchedule = accept(preferred);
  if (preferredSchedule) return { route: preferred, schedule: preferredSchedule };
  if (places.length > MAX_HOURS_PERMUTATION_STOPS) return null;
  let best: { route: NycPlace[]; schedule: VisitSchedule; cost: number } | null = null;
  for (const route of permutations(places)) {
    const cost = routeKm(route) + LUNCH_OFFSET_KM_PER_HOUR * lunchOffsetHours(route, request);
    if (best && cost >= best.cost) continue;
    const schedule = accept(route);
    if (schedule) best = { route, schedule, cost };
  }
  return best && { route: best.route, schedule: best.schedule };
}

export type RouteEvaluator = {
  /** Transport segments for an ordered route (the shared route-metrics implementation). */
  segmentsFor: (route: NycPlace[]) => TransportSegment[];
  /** Hard budget check for an ordered route. */
  withinBudget: (route: NycPlace[]) => boolean;
  /** Shortlist relevance score per place id (from candidate filtering). */
  scoreById: Map<string, number>;
  /** Request themes each place covers ("term:…", "cat:…", "theme:…"). */
  signalsById?: Map<string, string[]>;
};

/** Whole-route score: relevance × time spent, interest coverage, time use, minus travel, distance, missing stops and a late lunch. */
export function routeQuality(route: NycPlace[], schedule: VisitSchedule, request: PlanRequest, maxStops: number, evaluator: RouteEvaluator) {
  const relevance = route.reduce((total, place, index) => {
    const score = evaluator.scoreById.get(place.id);
    const normalized = score === undefined ? DEFAULT_RELEVANCE : Math.max(0.2, score / 50);
    return total + normalized * Math.sqrt(schedule.visits[index] / 60);
  }, 0);
  const covered = new Set(route.flatMap((place) => place.interests.filter((interest) => request.interests.includes(interest as PlaceCategory))));
  const visitMinutes = schedule.visits.reduce((total, minutes) => total + minutes, 0);
  const utilization = UTILIZATION_BONUS * Math.min(1, visitMinutes / (resolvePlanDurationHours(request) * 60)) - TRAVEL_HOUR_PENALTY * (schedule.travelMinutes / 60);
  // Reward covering more of what the user typed: a named area/word counts most, then a theme, then a category.
  const signals = new Set(route.flatMap((place) => evaluator.signalsById?.get(place.id) ?? []));
  const count = (prefix: string) => [...signals].filter((signal) => signal.startsWith(prefix)).length;
  const coverage = 2 * COVERAGE_BONUS * covered.size + INTENT_TERM_BONUS * Math.min(3, count("term:")) + THEME_BONUS * Math.min(3, count("theme:")) + INTENT_CATEGORY_BONUS * Math.min(2, count("cat:"));
  const shortfall = STOP_SHORTFALL_PENALTY * Math.max(0, maxStops - route.length);
  const lunch = route.some(isFoodVenue) ? LUNCH_PENALTY_PER_HOUR * lunchOffsetHours(route, request) : 0;
  return relevance + coverage + utilization - shortfall - lunch - DISTANCE_WEIGHT[request.walkingPreference] * routeKm(route);
}

function subsets<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  const visit = (start: number, current: T[]) => {
    if (current.length === size) {
      result.push(current);
      return;
    }
    for (let index = start; index <= items.length - (size - current.length); index += 1) visit(index + 1, [...current, items[index]]);
  };
  visit(0, []);
  return result;
}

/**
 * Exhaustive search over the ≤8 shortlist (≤ a few hundred subsets): every
 * route of an allowed size that keeps all named places, respects the food cap,
 * avoids two stops at the same venue, fits the budget and (with trimming) the
 * hours, keeps every visit inside verified opening hours, is ordered and
 * scored; the best one wins.
 */
export function chooseBestRoute(
  candidates: NycPlace[],
  request: PlanRequest,
  policy: { minStops: number; maxStops: number },
  requiredIds: Set<string>,
  evaluator: RouteEvaluator,
): { route: NycPlace[]; schedule: VisitSchedule; quality: number } | null {
  const required = candidates.filter((place) => requiredIds.has(place.id));
  const optional = candidates.filter((place) => !requiredIds.has(place.id));
  const foodLimit = foodVenueLimit(request);
  let best: { route: NycPlace[]; schedule: VisitSchedule; quality: number } | null = null;
  let bestWithMeal: { route: NycPlace[]; schedule: VisitSchedule; quality: number } | null = null;
  let bestWithLeisurelyMeal: { route: NycPlace[]; schedule: VisitSchedule; quality: number } | null = null;
  for (let size = Math.max(policy.minStops, required.length); size <= policy.maxStops; size += 1) {
    const fillCount = size - required.length;
    if (fillCount < 0 || fillCount > optional.length) continue;
    for (const fill of subsets(optional, fillCount)) {
      const places = [...required, ...fill];
      if (places.filter(isFoodVenue).length > Math.max(foodLimit, required.filter(isFoodVenue).length)) continue;
      if (places.some((place, index) => places.slice(index + 1).some((other) => distanceKm(place, other) < SAME_VENUE_KM))) continue;
      let route = orderRoute(places, request);
      if (routeProximityIssue(route, request, requiredIds)) continue;
      if (!evaluator.withinBudget(route)) continue;
      let schedule = planVisitSchedule(request, route, evaluator.segmentsFor(route));
      if (!schedule.fits && !schedule.waitMinutes) continue;
      // Verified hours: try another order of the same stops; otherwise this subset is skipped (another subset swaps the stop out).
      if (!schedule.fits || schedule.hoursConflicts.length) {
        const reordered = orderRouteForHours(places, request, evaluator);
        if (!reordered) continue;
        route = reordered.route;
        schedule = reordered.schedule;
        if (routeProximityIssue(route, request, requiredIds)) continue;
      }
      const quality = routeQuality(route, schedule, request, policy.maxStops, evaluator);
      if (!best || quality > best.quality) best = { route, schedule, quality };
      if (route.some(isFoodVenue) && (!bestWithMeal || quality > bestWithMeal.quality)) bestWithMeal = { route, schedule, quality };
      if (route.some((place, index) => isFoodVenue(place) && schedule.visits[index] >= 45) && (!bestWithLeisurelyMeal || quality > bestWithLeisurelyMeal.quality)) bestWithLeisurelyMeal = { route, schedule, quality };
    }
  }
  // An explicit lunch/dinner request needs a real food stop when a feasible
  // combination exists; secondary food tags on landmarks do not fulfill it.
  const mealRequested = /\b(lunch|brunch|dinner|breakfast)\b/i.test(request.intentText);
  const leisurely = mealRequested && /\b(relaxed|leisurely|slow)\b/i.test(request.intentText);
  return leisurely && bestWithLeisurelyMeal ? bestWithLeisurelyMeal : mealRequested && bestWithMeal ? bestWithMeal : best;
}
