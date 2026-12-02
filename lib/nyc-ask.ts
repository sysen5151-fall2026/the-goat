import { z } from "zod";
import { groupSpendForPlace } from "@/lib/nyc-budget";
import { isPublishedPlaceAvailableForRequest } from "@/lib/nyc-candidate-filtering";
import { distanceKm } from "@/lib/nyc-geo";
import { parseHashtags, tagFor, TAG_LABELS } from "@/lib/nyc-hashtags";
import { placeById, publishedPlaces } from "@/lib/nyc-places";
import { suggestReplacements } from "@/lib/nyc-replacements";
import { DISTANCE_WEIGHT } from "@/lib/nyc-route-quality";
import { PLACE_CATEGORIES, type Itinerary, type NycPlace, type PlaceCategory, type PlaceSetting, type PlanRequest, type WeatherSummary } from "@/lib/nyc-types";
import { isForecastable, placeSetting, weatherLabel } from "@/lib/nyc-weather";

/**
 * Ask Wayly: a chat turn about the current route. Same split as the planner —
 * code builds the allowed options (stops, catalog replacements), the model may
 * only pick among them, and code validates the result. Every action is shown to
 * the user as a proposal and runs through /api/plan only when they tap Apply.
 * Without a model (no key / daily cap / failure) the rule parser answers.
 */
export const ASK_PROMPT_VERSION = "nyc-ask-v2" as const;
/** Most proposals one reply may carry (e.g. 3 swap options, or one indoor swap per outdoor stop + "re-plan for indoors"). */
export const MAX_ASK_ACTIONS = 6;

/**
 * `setting` is sent by the client only so live listings (not in the catalog) can be labelled; catalog stops use the record.
 * time / durationMinutes (optional) let replacement options skip places closed at that stop's slot.
 */
export type AskStop = { id: string; placeId: string; name: string; setting?: PlaceSetting; time?: string; durationMinutes?: number };
export type AskAction =
  | { type: "none" }
  | { type: "replan"; intentText: string }
  | { type: "replace"; targetStopId: string; placeId: string; placeName: string }
  | { type: "shorten" }
  | { type: "budget"; totalBudgetUsd: number }
  /** Re-plan the same request with weatherPreference "prefer_indoor". */
  | { type: "indoor" };
/** `action` = the first proposal (kept for older clients); `actions` = every proposal, in display order. */
export type AskResult = { reply: string; action: AskAction; actions?: AskAction[]; source: "model" | "rules" };

export const askHistorySchema = z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(600) })).max(8);
export const askStopsSchema = z.array(z.object({ id: z.string().min(1).max(80), placeId: z.string().min(1).max(80), name: z.string().min(1).max(120), setting: z.enum(["indoor", "outdoor", "mixed"]).optional(), time: z.string().regex(/^\d{2}:\d{2}$/).optional(), durationMinutes: z.number().int().min(1).max(720).optional() })).max(10);

/** Weather / indoor wording in a message. */
const WEATHER_WORDS = /\b(rain|rains|raining|rainy|wet|drizzle|storm|storms|stormy|thunder|snow|snowing|snowy|weather|forecast|umbrella|indoor|indoors|inside|cold|freezing|chilly|windy)\b/;
/** Wording that asks for indoor stops regardless of the forecast. */
const WANTS_INDOOR = /\b(indoor|indoors|inside|cold|freezing|chilly|keep (?:me|us) dry|rain[- ]?proof|in case (?:of|it) rains?|if it rains)\b/;

export function isWeatherQuestion(message: string) {
  return WEATHER_WORDS.test(message.toLowerCase());
}

export function stopSetting(stop: AskStop): PlaceSetting {
  const place = placeById[stop.placeId];
  return place ? placeSetting(place) : stop.setting ?? "mixed";
}

const ORDINALS: Record<string, number> = { first: 0, "1st": 0, second: 1, "2nd": 1, third: 2, "3rd": 2, fourth: 3, "4th": 3, fifth: 4, "5th": 4 };

/** Tags a message asks for: #tags first, then plain words that map to a tag ("food", "kids"). */
export function wantedTags(message: string): PlaceCategory[] {
  const tags = parseHashtags(message);
  for (const word of message.toLowerCase().split(/[^a-z]+/)) {
    const tag = word.length >= 3 ? tagFor(word) : null;
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** Which stop the message points at: "stop 2", "the second one", "the last stop", or a stop's name. */
export function targetStop(message: string, stops: AskStop[]): AskStop | null {
  const text = message.toLowerCase();
  const numbered = /\bstop\s*#?\s*(\d)\b/.exec(text) ?? /#(\d)\b/.exec(text);
  if (numbered) return stops[Number(numbered[1]) - 1] ?? null;
  for (const [word, index] of Object.entries(ORDINALS)) if (new RegExp(`\\b${word}\\b`).test(text)) return stops[index] ?? null;
  if (/\blast\b/.test(text)) return stops[stops.length - 1] ?? null;
  const byName = stops.find((stop) => {
    const name = stop.name.toLowerCase();
    const core = name.replace(/^the\s+/, "").split(/[(–,-]/)[0].trim();
    return text.includes(name) || (core.length >= 4 && text.includes(core));
  });
  if (byName) return byName;
  for (const word of new Set(text.split(/[^a-z']+/).filter((item) => item.length >= 4 && !STOP_WORDS.has(item)))) {
    const stem = word.replace(/'s$/, "").slice(0, Math.max(4, word.length - 1)); // "pizza" → "pizz" matches "Pizzeria"
    const matches = stops.filter((stop) => new RegExp(`\\b${stem}`).test(stop.name.toLowerCase()));
    if (matches.length === 1) return matches[0];
  }
  return null;
}

const STOP_WORDS = new Set(["swap", "replace", "change", "skip", "instead", "switch", "want", "really", "don't", "dont", "something", "somewhere", "with", "that", "this", "there", "please", "could", "would", "stop", "place", "get", "more", "less", "make", "into", "from", "about", "like", "have", "want", "it's"]);

function asItinerary(stops: AskStop[]): Itinerary {
  return { stops: stops.map((stop) => ({ ...stop, place: placeById[stop.placeId] })) } as unknown as Itinerary;
}

/**
 * Indoor catalog replacements for one stop (wet day / "keep me inside"): published, available on the
 * trip date, affordable for the party, not already in the route; ranked by interest fit and closeness.
 */
export function indoorOptions(stops: AskStop[], stopId: string, request: PlanRequest, tags: PlaceCategory[] = [], limit = 3, exclude: ReadonlySet<string> = new Set()): NycPlace[] {
  const inRoute = new Set(stops.map((stop) => stop.placeId));
  const target = placeById[stops.find((stop) => stop.id === stopId)?.placeId ?? ""];
  const wanted = tags.length ? tags : request.interests;
  return publishedPlaces
    .filter((place) => !inRoute.has(place.id) && !exclude.has(place.id) && placeSetting(place) === "indoor" && isPublishedPlaceAvailableForRequest(place, request))
    .map((place) => {
      const matches = place.interests.filter((tag) => wanted.includes(tag)).length;
      const km = target ? distanceKm(target, place) : 0;
      return { place, value: 2 * matches + (tags.length && tags.includes(place.interests[0]) ? 1 : 0) - DISTANCE_WEIGHT[request.walkingPreference] * km };
    })
    .sort((a, b) => b.value - a.value || a.place.name.localeCompare(b.place.name))
    .slice(0, limit)
    .map(({ place }) => place);
}

/** Catalog replacements for one stop, preferring the tags asked for. Code-owned candidate set. */
export function replacementOptions(stops: AskStop[], stopId: string, request: PlanRequest, tags: PlaceCategory[], limit = 4): NycPlace[] {
  let pool = suggestReplacements(asItinerary(stops), stopId, { ...request, interests: tags.length ? tags : request.interests }, tags.length ? 40 : 12);
  // Keep the whole day inside the budget: the swap may use what the replaced stop was costing plus what is left over.
  const othersSpend = stops.filter((stop) => stop.id !== stopId).reduce((sum, stop) => {
    const place = placeById[stop.placeId];
    return sum + (place ? groupSpendForPlace(place, request.partySize).groupSpendUsd ?? 0 : 0);
  }, 0);
  const fits = pool.filter((place) => (groupSpendForPlace(place, request.partySize).groupSpendUsd ?? Infinity) <= Math.max(0, request.totalBudgetUsd - othersSpend));
  if (fits.length) pool = fits;
  if (!tags.length) return pool.slice(0, limit);
  // "#food" means a place whose primary type is food (a restaurant, a market) — not a park or
  // plaza that merely has food stalls. Side-tag matches are only used when no primary match fits.
  const primary = pool.filter((place) => tags.includes(place.interests[0]));
  if (primary.length) return primary.slice(0, limit);
  const tagged = pool.filter((place) => place.interests.some((tag) => tags.includes(tag)));
  return (tagged.length ? tagged : pool).slice(0, limit);
}

const label = (tags: PlaceCategory[]) => tags.map((tag) => `#${TAG_LABELS[tag]}`).join(" ");

function forecastSentence(request: PlanRequest, weather: WeatherSummary | null | undefined) {
  if (weather) return `Forecast for ${weather.date}: ${weatherLabel(weather)} (Open-Meteo).`;
  return isForecastable(request.date) ? "I couldn't load the forecast right now." : "The forecast isn't out yet for that date — Open-Meteo covers the next 16 days.";
}

const swapAction = (stop: AskStop, place: NycPlace): AskAction => ({ type: "replace", targetStopId: stop.id, placeId: place.id, placeName: place.name });

/** One indoor swap per outdoor stop (distinct places) plus "re-plan for indoors". */
function weatherProposals(request: PlanRequest, stops: AskStop[], tags: PlaceCategory[]) {
  const outdoor = stops.filter((stop) => stopSetting(stop) === "outdoor");
  const used = new Set<string>();
  const swaps: AskAction[] = [];
  for (const stop of outdoor.slice(0, MAX_ASK_ACTIONS - 1)) {
    const [option] = indoorOptions(stops, stop.id, request, tags, 1, used);
    if (option) { used.add(option.id); swaps.push(swapAction(stop, option)); }
  }
  return { outdoor, swaps };
}

/** Deterministic answer used without a model, and as the model's safety net. `weather` is the trip-day forecast, when available. */
export function rulesAsk(message: string, request: PlanRequest, stops: AskStop[], weather: WeatherSummary | null = null): AskResult {
  const text = message.toLowerCase();
  const hasRoute = stops.length > 0;
  const target = hasRoute ? targetStop(message, stops) : null;
  // Words that point at the stop being replaced ("the park", "the pizza place") are not what the user wants instead.
  const targetName = target?.name.toLowerCase() ?? "";
  const tags = wantedTags(message.replace(/(^|[^#a-z])([a-z']+)/gi, (all, lead: string, word: string) => (target && word.length >= 4 && new RegExp(`\\b${word.toLowerCase().replace(/'s$/, "").slice(0, Math.max(4, word.length - 1))}`).test(targetName) ? lead : all)));
  const wantsSwap = /\b(swap|replace|change|skip|instead|switch|don't want|dont want|not interested|remove)\b/.test(text);
  const result = (reply: string, action: AskAction | AskAction[]): AskResult => {
    const actions = (Array.isArray(action) ? action : [action]).filter((item) => item.type !== "none").slice(0, MAX_ASK_ACTIONS);
    return { reply, action: actions[0] ?? { type: "none" }, ...(actions.length ? { actions } : {}), source: "rules" };
  };
  const weatherAsk = isWeatherQuestion(text);
  const wantsIndoor = WANTS_INDOOR.test(text) || Boolean(weather?.wet) || (!weather && weatherAsk && /\b(rain|rains|raining|rainy|wet|storm|snow)\b/.test(text));
  const weatherReply = (): AskResult => {
    const forecast = forecastSentence(request, weather);
    const { outdoor, swaps } = weatherProposals(request, stops, tags);
    if (!outdoor.length) {
      const mixed = stops.some((stop) => stopSetting(stop) === "mixed");
      return result(`${forecast} None of your stops is mainly outdoors${mixed ? ", though some are partly outside" : ""}.${wantsIndoor && mixed ? " I can re-plan the day to favour indoor stops." : ""}`, wantsIndoor && mixed ? { type: "indoor" } : { type: "none" });
    }
    const names = outdoor.map((stop) => stop.name).join(", ");
    if (!wantsIndoor) return result(`${forecast} ${names} ${outdoor.length > 1 ? "are" : "is"} outdoors, which should be fine — ask me for indoor swaps if that changes.`, { type: "none" });
    return result(`${forecast} ${names} ${outdoor.length > 1 ? "are" : "is"} outdoors. ${swaps.length ? `Here ${swaps.length > 1 ? "are indoor swaps" : "is an indoor swap"}, or re-plan the whole day for indoors.` : "I can re-plan the whole day for indoors."}`, [...swaps, { type: "indoor" }]);
  };

  if (hasRoute) {
    const amount = /\$\s?(\d{1,5})|\b(\d{2,5})\s?(?:dollars|usd|bucks)\b|\bbudget\D{0,12}(\d{2,5})\b|\bunder\s\$?(\d{2,5})\b/.exec(text);
    if (amount || /\b(cheaper|less money|lower (?:the )?budget|too expensive|save money)\b/.test(text)) {
      const value = amount ? Number(amount.slice(1).find(Boolean)) : Math.max(0, Math.round((request.totalBudgetUsd * 0.7) / 10) * 10);
      const totalBudgetUsd = Math.min(10_000, Math.max(0, value));
      return result(`I can re-plan this day for a total budget of $${totalBudgetUsd}, keeping stops that still fit.`, { type: "budget", totalBudgetUsd });
    }
    if (/\b(shorter|shorten|less time|fewer stops|end earlier|finish earlier|leave early|too long|tired)\b/.test(text))
      return result("I can shorten the day by about two hours and drop the stops that no longer fit.", { type: "shorten" });
    if (weatherAsk && !(target && wantsSwap)) return weatherReply();
    if (!target && wantsSwap && !/\b(new|another|different) (route|plan|day)\b/.test(text))
      return result(`Which stop should I change? ${stops.map((stop, index) => `${index + 1}. ${stop.name}`).join(" · ")} — e.g. “swap stop 2 for #food”.`, { type: "none" });
    if (target && wantsSwap) {
      const options = weatherAsk ? indoorOptions(stops, target.id, request, tags, 3) : replacementOptions(stops, target.id, request, tags, 3);
      const kind = weatherAsk ? " indoor" : "";
      if (options.length === 1) return result(`How about ${options[0].name} instead of ${target.name}?${tags.length ? ` It matches ${label(tags)}.` : ""}`, swapAction(target, options[0]));
      if (options.length) return result(`Here are ${options.length}${kind} options instead of ${target.name}${tags.length ? ` that match ${label(tags)}` : ""} — pick one.`, options.map((option) => swapAction(target, option)));
      return result(`I couldn't find a published${kind} place that fits the budget to replace ${target.name}. Try a different stop or raise the budget.`, { type: "none" });
    }
  }
  if (!hasRoute && weatherAsk) {
    const forecast = forecastSentence(request, weather);
    const intentText = message.trim().slice(0, 300);
    if (tags.length) return result(`${forecast} I can plan a route from that (${label(tags)}), or an indoor-first day.`, [{ type: "replan", intentText }, { type: "indoor" }]);
    return result(`${forecast}${wantsIndoor ? " I can plan an indoor-first day for you." : " Tell me what you'd like to see and I'll plan around it."}`, wantsIndoor ? { type: "indoor" } : { type: "none" });
  }
  if (tags.length || /\b(plan|go|visit|see|want|take me|looking for|day|trip|eat|tonight|today|tomorrow)\b/.test(text)) {
    const intentText = message.trim().slice(0, 300);
    return result(hasRoute ? `I can build a new route from that${tags.length ? ` (${label(tags)})` : ""}. Your current route will be replaced.` : `I can plan a route from that${tags.length ? ` (${label(tags)})` : ""}.`, { type: "replan", intentText });
  }
  if (hasRoute && weather?.wet && stops.some((stop) => stopSetting(stop) === "outdoor")) return weatherReply();
  return result(hasRoute
    ? "I can swap a stop, shorten the day, change the budget, or plan a new route. Try “swap stop 2 for #food” or “make it cheaper”."
    : "Tell me what you'd like to do today — for example “art and dumplings in the Lower East Side” — and I'll plan it.", { type: "none" });
}

const modelActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("replan"), intentText: z.string().min(1).max(300) }),
  z.object({ type: z.literal("replace"), targetStopId: z.string(), placeId: z.string() }),
  z.object({ type: z.literal("shorten") }),
  z.object({ type: z.literal("budget"), totalBudgetUsd: z.number().int().min(0).max(10_000) }),
  z.object({ type: z.literal("indoor") }),
]);
const modelOutputSchema = z.object({
  reply: z.string().min(1).max(500),
  action: modelActionSchema.optional(),
  actions: z.array(modelActionSchema).max(MAX_ASK_ACTIONS).optional(),
}).refine((value) => value.action || value.actions, "action or actions is required");

/**
 * Code-owned options per stop for the model: the usual tagged replacements, plus indoor
 * replacements for outdoor stops when the message is about weather or the day is wet.
 */
export function askOptions(message: string, stops: AskStop[], request: PlanRequest, weather: WeatherSummary | null = null): Record<string, NycPlace[]> {
  const tags = wantedTags(message);
  const weatherMode = isWeatherQuestion(message) || Boolean(weather?.wet);
  return Object.fromEntries(stops.map((stop) => {
    const base = replacementOptions(stops, stop.id, request, tags);
    const indoor = weatherMode && stopSetting(stop) === "outdoor" ? indoorOptions(stops, stop.id, request, tags, 3) : [];
    return [stop.id, [...indoor, ...base].filter((place, index, list) => list.findIndex((other) => other.id === place.id) === index).slice(0, 6)];
  }));
}

export function buildAskPrompt(request: PlanRequest, stops: AskStop[], options: Record<string, NycPlace[]>, weather: WeatherSummary | null = null) {
  const route = stops.length
    ? stops.map((stop, index) => { const place = placeById[stop.placeId]; return `${index + 1}. id=${stop.id} "${stop.name}" setting=${stopSetting(stop)}${place ? ` tags=${place.interests.join(",")} spend≈$${place.planningAllowanceUsd}/person` : " (live listing)"}`; }).join("\n")
    : "(no route yet)";
  const replacements = Object.entries(options).map(([stopId, places]) => `for ${stopId}: ${places.map((place) => `${place.id} "${place.name}" [${place.interests.join(",")}] ${placeSetting(place)}`).join("; ") || "none"}`).join("\n");
  return `You are Wayly, a concise NYC day-trip assistant inside an app. Reply in the user's language, at most 2 short sentences.
Return ONLY a JSON object: {"reply": string, "actions": [...]} with 0–${MAX_ASK_ACTIONS} proposals, each one of:
{"type":"replan","intentText":string ≤300, may use #tags} | {"type":"replace","targetStopId":<a stop id below>,"placeId":<an id from that stop's replacement list>} | {"type":"shorten"} | {"type":"budget","totalBudgetUsd":integer} | {"type":"indoor"} (re-plan the same trip favouring indoor stops).
Give several proposals only when the user should choose: e.g. up to 3 replacement options for one stop, or one indoor swap per outdoor stop plus {"type":"indoor"} on a wet day. Otherwise give one, or [] when no change is needed.
Rules: never invent places, opening hours, prices, tickets or availability — say they should check the stop's source link. Use only ids listed below. Prefer the smallest change. Tags: ${PLACE_CATEGORIES.map((tag) => `#${TAG_LABELS[tag]}`).join(" ")}.
Trip: ${request.date}, ${request.durationHours ?? (request.duration === "full_day" ? 10 : 6)} hours, ${request.partySize} people, total budget $${request.totalBudgetUsd}.
Weather: ${weather ? `${weatherLabel(weather)} (Open-Meteo forecast${weather.wet ? "; wet day — prefer indoor swaps for outdoor stops" : ""})` : "no forecast available — don't guess the weather"}.
Current route:
${route}
Replacement options (code-checked: affordable, not already in the route):
${replacements || "(none)"}`;
}

/** Validates a model answer against the code-owned options. Every proposal must pass; returns null if anything is off. */
export function validateModelAnswer(raw: string, stops: AskStop[], options: Record<string, NycPlace[]>): AskResult | null {
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return null; }
  const parsed = modelOutputSchema.safeParse(json);
  if (!parsed.success) return null;
  const { reply } = parsed.data;
  if (/\b(open (?:until|till|from)|opens at|closes at|tickets? (?:are|cost)|costs? \$|is free today|sold out)\b/i.test(reply)) return null;
  const proposed = (parsed.data.actions ?? (parsed.data.action ? [parsed.data.action] : [])).filter((action) => action.type !== "none");
  const actions: AskAction[] = [];
  for (const action of proposed) {
    let checked: AskAction;
    if (action.type === "replace") {
      const option = options[action.targetStopId]?.find((place) => place.id === action.placeId);
      if (!option || !stops.some((stop) => stop.id === action.targetStopId)) return null;
      checked = { type: "replace", targetStopId: action.targetStopId, placeId: option.id, placeName: option.name };
    } else {
      if ((action.type === "shorten" || action.type === "budget") && !stops.length) return null;
      checked = action;
    }
    const key = JSON.stringify(checked);
    if (!actions.some((existing) => JSON.stringify(existing) === key)) actions.push(checked);
  }
  return { reply, action: actions[0] ?? { type: "none" }, ...(actions.length ? { actions } : {}), source: "model" };
}
