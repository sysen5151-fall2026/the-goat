import type { Itinerary, NycPlace, PlaceCategory, PlaceSetting, PlanRequest, WeatherSummary } from "@/lib/nyc-types";

/**
 * Weather for planning (Open-Meteo daily forecast, no key). The forecast is a
 * soft ranking signal only: it never removes a place, and any failure (no
 * network, timeout, odd JSON, date out of range) returns null so planning
 * carries on exactly as before. Client-safe: the pure helpers are also used
 * by the UI (indoor/outdoor labels).
 */

export const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const NYC = { latitude: 40.7128, longitude: -74.006 };
const FORECAST_DAYS = 16;
const TIMEOUT_MS = 2500;
const CACHE_MS = 30 * 60 * 1000;
const FAILURE_CACHE_MS = 2 * 60 * 1000;
const WET_PROBABILITY = 50;

/* ---------- Pure helpers (unit-tested) ---------- */

/** WMO weather interpretation code → coarse condition. */
export function conditionForWmoCode(code: number | null | undefined): WeatherSummary["condition"] {
  if (code === null || code === undefined || !Number.isFinite(code)) return "unknown";
  if (code === 0 || code === 1) return "clear";
  if (code === 2 || code === 3 || code === 45 || code === 48) return "cloudy";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95 && code <= 99) return "storm";
  return "unknown";
}

const CONDITION_TEXT: Record<WeatherSummary["condition"], string> = {
  clear: "Mostly clear", cloudy: "Cloudy", rain: "Rain likely", snow: "Snow likely", storm: "Thunderstorms possible", unknown: "Forecast mixed",
};

/** Short label for chips and prompts, e.g. "Rain likely · 8–12°C · 80% chance". */
export function weatherLabel(weather: WeatherSummary, includeChance = true) {
  const condition = weather.condition === "cloudy" && weather.wet ? "Showers possible" : CONDITION_TEXT[weather.condition];
  const temps = weather.temperatureMinC !== null && weather.temperatureMaxC !== null ? `${Math.round(weather.temperatureMinC)}–${Math.round(weather.temperatureMaxC)}°C` : null;
  const chance = includeChance && weather.precipitationProbabilityMax !== null ? `${weather.precipitationProbabilityMax}% chance of precipitation` : null;
  return [condition, temps, chance].filter(Boolean).join(" · ");
}

/** Itinerary chip text, e.g. "🌧 Rain likely · 8–12°C · Open-Meteo forecast". */
export function weatherChipText(weather: WeatherSummary) {
  return `${weatherEmoji(weather)} ${weatherLabel(weather, false)} · Open-Meteo forecast`;
}

export function weatherEmoji(weather: WeatherSummary) {
  return { clear: "☀️", cloudy: "☁️", rain: "🌧", snow: "🌨", storm: "⛈", unknown: "🌤" }[weather.wet && weather.condition === "cloudy" ? "rain" : weather.condition];
}

type OpenMeteoDaily = {
  daily?: {
    time?: unknown[];
    weather_code?: unknown[];
    precipitation_probability_max?: unknown[];
    temperature_2m_max?: unknown[];
    temperature_2m_min?: unknown[];
  };
};

const numberOrNull = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Open-Meteo daily JSON → WeatherSummary for `date`, or null when that day isn't in the payload. */
export function summarizeOpenMeteoDaily(payload: unknown, date: string, fetchedAt = new Date().toISOString()): WeatherSummary | null {
  const daily = (payload as OpenMeteoDaily | null)?.daily;
  if (!daily || !Array.isArray(daily.time)) return null;
  const index = daily.time.indexOf(date);
  if (index < 0) return null;
  const code = numberOrNull(daily.weather_code?.[index]);
  const probability = numberOrNull(daily.precipitation_probability_max?.[index]);
  const condition = conditionForWmoCode(code);
  const wet = condition === "rain" || condition === "snow" || condition === "storm" || (probability !== null && probability >= WET_PROBABILITY);
  const summary: WeatherSummary = {
    source: "open-meteo",
    date,
    fetchedAt,
    condition,
    precipitationProbabilityMax: probability === null ? null : Math.round(probability),
    temperatureMaxC: numberOrNull(daily.temperature_2m_max?.[index]),
    temperatureMinC: numberOrNull(daily.temperature_2m_min?.[index]),
    wet,
    note: "",
  };
  summary.note = `${weatherLabel(summary)}. Open-Meteo forecast — a planning estimate; check again before you go.`;
  return summary;
}

/** Today's date in New York as YYYY-MM-DD. */
export function nycToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Days from today (NYC) to `date`; null for malformed dates. */
export function daysAhead(date: string, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const target = Date.parse(`${date}T00:00:00Z`);
  const today = Date.parse(`${nycToday(now)}T00:00:00Z`);
  if (Number.isNaN(target) || Number.isNaN(today)) return null;
  return Math.round((target - today) / 86_400_000);
}

export function isForecastable(date: string, now = new Date()) {
  const days = daysAhead(date, now);
  return days !== null && days >= 0 && days < FORECAST_DAYS;
}

export function forecastUrl(date: string) {
  const params = new URLSearchParams({
    latitude: String(NYC.latitude),
    longitude: String(NYC.longitude),
    daily: "weather_code,precipitation_probability_max,temperature_2m_max,temperature_2m_min",
    timezone: "America/New_York",
    start_date: date,
    end_date: date,
  });
  return `${OPEN_METEO_URL}?${params.toString()}`;
}

const INDOOR_PRIMARY = new Set<PlaceCategory>(["museum", "performance", "food", "science"]);
const OUTDOOR_PRIMARY = new Set<PlaceCategory>(["park", "waterfront", "views"]);

/** Indoor / outdoor / mixed: the record's own `setting` when present, else derived from its primary interest (also for live listings). */
export function placeSetting(place: Pick<NycPlace, "interests"> & { setting?: PlaceSetting }): PlaceSetting {
  if (place.setting === "indoor" || place.setting === "outdoor" || place.setting === "mixed") return place.setting;
  const primary = place.interests[0];
  if (!primary) return "mixed";
  if (INDOOR_PRIMARY.has(primary)) return "indoor";
  if (OUTDOOR_PRIMARY.has(primary)) return "outdoor";
  return "mixed";
}

export const SETTING_LABEL: Record<PlaceSetting, string> = { indoor: "Indoor", outdoor: "Outdoor", mixed: "Indoor & outdoor" };

/** The planner-side request may carry the fetched forecast (set by /api/plan after validation; never sent by the client). */
export type WeatherAwareRequest = PlanRequest & { weather?: WeatherSummary | null };

export const WEATHER_SCORE = {
  auto: { indoor: 20, mixed: 5, outdoor: -20 },
  prefer_indoor: { indoor: 60, mixed: 15, outdoor: -60 },
} as const;

/** Whether the planner should favour indoor stops for this request. */
export function prefersIndoor(request: PlanRequest, weather: WeatherSummary | null | undefined = (request as WeatherAwareRequest).weather) {
  const preference = request.weatherPreference ?? "auto";
  if (preference === "ignore") return false;
  return preference === "prefer_indoor" || Boolean(weather?.wet);
}

/**
 * Scoring hook used by candidate ranking. Auto gives wet weather a modest
 * influence; an explicit indoor preference keeps the stronger influence.
 * Applied only to places that already
 * matched the request, so weather never pulls in unrelated places, and
 * a named place (+200) still wins.
 */
export function weatherScoreAdjustment(place: NycPlace, request: PlanRequest): { delta: number; reason?: string } {
  const weather = (request as WeatherAwareRequest).weather;
  if (!prefersIndoor(request, weather)) return { delta: 0 };
  const setting = placeSetting(place);
  const why = request.weatherPreference === "prefer_indoor" ? "you prefer indoor stops" : "wet forecast";
  const scores = request.weatherPreference === "prefer_indoor" ? WEATHER_SCORE.prefer_indoor : WEATHER_SCORE.auto;
  if (setting === "indoor") return { delta: scores.indoor, reason: `Indoors — ${why}` };
  if (setting === "mixed") return { delta: scores.mixed, reason: `Partly indoors — ${why}` };
  return { delta: scores.outdoor, reason: `Outdoors — ranked lower (${why})` };
}

/** Attaches the forecast to a plan and warns when a wet day still has outdoor stops. */
export function withWeather(itinerary: Itinerary, weather: WeatherSummary | null | undefined, request: PlanRequest): Itinerary {
  if (!weather) return itinerary;
  const outdoor = request.weatherPreference === "ignore" || !weather.wet ? [] : itinerary.stops.filter((stop) => placeSetting(stop.place) === "outdoor");
  const what = weather.condition === "snow" ? "Snow is" : weather.condition === "storm" ? "Storms are" : "Rain is";
  const names = outdoor.map((stop) => stop.name);
  const list = names.length > 2 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names.join(" and ");
  const warning = outdoor.length ? `${what} likely — ${list} ${outdoor.length > 1 ? "are" : "is"} outdoors. Pack a layer or ask Wayly for an indoor swap.` : null;
  return { ...itinerary, weather, warnings: warning ? [warning, ...itinerary.warnings] : itinerary.warnings };
}

/* ---------- Fetch with timeout + in-memory cache ---------- */

type CacheEntry = { at: number; value: WeatherSummary | null };
const cache = new Map<string, CacheEntry>();

export type ForecastDeps = { fetchImpl?: typeof fetch; now?: () => Date; timeoutMs?: number };

/** Daily NYC forecast for `date` (within the next 16 days), or null. Never throws. */
export async function fetchNycForecast(date: string, deps: ForecastDeps = {}): Promise<WeatherSummary | null> {
  try {
    const now = deps.now?.() ?? new Date();
    if (!isForecastable(date, now)) return null;
    const cached = cache.get(date);
    if (cached && now.getTime() - cached.at < (cached.value ? CACHE_MS : FAILURE_CACHE_MS)) return cached.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? TIMEOUT_MS);
    let value: WeatherSummary | null = null;
    try {
      const response = await (deps.fetchImpl ?? fetch)(forecastUrl(date), { signal: controller.signal, headers: { Accept: "application/json" } });
      if (response.ok) value = summarizeOpenMeteoDaily(await response.json(), date, now.toISOString());
    } catch {
      value = null;
    } finally {
      clearTimeout(timer);
    }
    if (cache.size > 64) cache.delete(cache.keys().next().value as string);
    cache.set(date, { at: now.getTime(), value });
    return value;
  } catch {
    return null;
  }
}

/** Test helper. */
export function clearForecastCache() {
  cache.clear();
}
