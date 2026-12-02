import { ApiError } from "@/lib/api-error";
import { supabase } from "@/lib/supabase";
import type { Itinerary, PlanMode, PlanRequest } from "@/lib/nyc-types";

/**
 * Server-only account storage for Wayly NYC (nyc_* tables, see
 * supabase/schema.nyc.sql). Every call runs after lib/auth.ts verified the
 * caller, and every query is scoped by user_id here — the secret key bypasses
 * RLS, so this scoping is the authorization boundary.
 */

/** updatedAt equals createdAt until the plan is renamed (or when the updated_at column isn't migrated yet). */
export type SavedItinerary = { id: string; title: string; planMode: PlanMode | null; itinerary: Itinerary; createdAt: string; updatedAt: string };
export type NycPreferences = Pick<PlanRequest, "totalBudgetUsd" | "partySize" | "interests" | "transportPreference" | "walkingPreference" | "dining"> & { updatedAt?: string };
export type NycProfile = { displayName: string | null; avatarEmoji: string | null; email: string | null };

const MAX_SAVED_ITINERARIES = 30;
/** Rename limit for user-typed names; the column itself allows 200 (auto titles can be longer). */
export const PLAN_TITLE_MAX = 80;
const TITLE_COLUMN_MAX = 200;
const COPY_SUFFIX = " (copy)";
const PLAN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function db() {
  if (!supabase) throw new Error("The account service isn't configured.");
  return supabase;
}

type DbError = { code?: string; message?: string } | null;
type ItineraryRow = { id: string; title: string; plan_mode: PlanMode | null; itinerary_json: unknown; created_at: string; updated_at?: string | null };

const BASE_COLUMNS = "id, title, plan_mode, itinerary_json, created_at";
// updated_at arrives with supabase/migrations/2026-11-23-saved-plans-manage.sql.
// Until that runs, queries fall back to the original columns so saving and
// listing keep working.
let hasUpdatedAtColumn: boolean | null = null;

function isMissingUpdatedAt(error: DbError) {
  return Boolean(error && (error.code === "42703" || error.code === "PGRST204") && error.message?.includes("updated_at"));
}

async function withItineraryColumns<T>(run: (columns: string, withUpdatedAt: boolean) => PromiseLike<{ data: T | null; error: DbError }>) {
  if (hasUpdatedAtColumn !== false) {
    const result = await run(`${BASE_COLUMNS}, updated_at`, true);
    if (!isMissingUpdatedAt(result.error)) {
      if (!result.error) hasUpdatedAtColumn = true;
      return result;
    }
    hasUpdatedAtColumn = false;
  }
  return run(BASE_COLUMNS, false);
}

function toSaved(row: ItineraryRow): SavedItinerary {
  return { id: row.id, title: row.title, planMode: row.plan_mode, itinerary: { ...(row.itinerary_json as Itinerary), title: row.title }, createdAt: row.created_at, updatedAt: row.updated_at ?? row.created_at };
}

/** Database details stay in the server log; the caller gets a safe, retryable message. */
function storageError(error: DbError, message = "Saved plans can't be reached right now. Try again.") {
  console.error("[nyc-account] itinerary storage error", error?.code, error?.message);
  return new ApiError(500, "INTERNAL_ERROR", message);
}

function notFound() {
  return new ApiError(404, "NOT_FOUND", "That plan wasn't found, or it isn't yours.");
}

function assertPlanId(id: string) {
  if (!PLAN_ID_PATTERN.test(id)) throw notFound();
}

/** Collapses whitespace and trims; returns null when the result is empty or too long. */
export function normalizePlanTitle(raw: string) {
  const title = raw.replace(/\s+/g, " ").trim();
  return title.length >= 1 && title.length <= PLAN_TITLE_MAX ? title : null;
}

/** "<title> (copy)", shortening the original so the result still fits `max`. */
export function copyTitle(title: string, max = TITLE_COLUMN_MAX) {
  const base = title.trim() || "Saved plan";
  return base.length + COPY_SUFFIX.length <= max ? `${base}${COPY_SUFFIX}` : `${base.slice(0, max - COPY_SUFFIX.length - 1).trimEnd()}…${COPY_SUFFIX}`;
}

async function assertBelowLimit(userId: string) {
  const { count, error } = await db().from("nyc_itineraries").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error) throw storageError(error);
  if ((count ?? 0) >= MAX_SAVED_ITINERARIES) throw new ApiError(409, "LIMIT_REACHED", `You can keep up to ${MAX_SAVED_ITINERARIES} saved plans. Delete an older one first.`);
}

/** Owner-scoped single-row read; the user_id filter is the authorization check. */
async function findOwnedItinerary(userId: string, id: string) {
  assertPlanId(id);
  const { data, error } = await db().from("nyc_itineraries").select("id, title, plan_mode, itinerary_json").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw storageError(error);
  if (!data) throw notFound();
  return data as Pick<ItineraryRow, "id" | "title" | "plan_mode" | "itinerary_json">;
}

export async function listItineraries(userId: string): Promise<SavedItinerary[]> {
  const { data, error } = await withItineraryColumns<ItineraryRow[]>((columns, withUpdatedAt) =>
    db().from("nyc_itineraries").select(columns).eq("user_id", userId).order(withUpdatedAt ? "updated_at" : "created_at", { ascending: false }).order("created_at", { ascending: false }).limit(MAX_SAVED_ITINERARIES).overrideTypes<ItineraryRow[], { merge: false }>());
  if (error) throw storageError(error, "Saved plans can't be loaded right now.");
  return (data ?? []).map(toSaved);
}

export async function saveItinerary(userId: string, itinerary: Itinerary, planMode: PlanMode | null): Promise<SavedItinerary> {
  await assertBelowLimit(userId);
  const title = `${itinerary.title} · ${itinerary.stops.map((stop) => stop.name).slice(0, 2).join(", ")}${itinerary.stops.length > 2 ? "…" : ""}`.slice(0, TITLE_COLUMN_MAX);
  const { data, error } = await withItineraryColumns<ItineraryRow>((columns) =>
    db().from("nyc_itineraries").insert({ user_id: userId, title, plan_mode: planMode, itinerary_json: { ...itinerary, title } }).select(columns).single().overrideTypes<ItineraryRow, { merge: false }>());
  if (error || !data) throw storageError(error, "This plan couldn't be saved.");
  return toSaved(data);
}

/** Renames the row and the itinerary JSON's own title together so they never drift apart. */
export async function renameItinerary(userId: string, id: string, rawTitle: string): Promise<SavedItinerary> {
  const title = normalizePlanTitle(rawTitle);
  if (!title) throw new ApiError(400, "INVALID_REQUEST", `Plan names need 1–${PLAN_TITLE_MAX} characters.`);
  const current = await findOwnedItinerary(userId, id);
  const itineraryJson = { ...(current.itinerary_json as Itinerary), title };
  const { data, error } = await withItineraryColumns<ItineraryRow>((columns, withUpdatedAt) =>
    db().from("nyc_itineraries").update({ title, itinerary_json: itineraryJson, ...(withUpdatedAt ? { updated_at: new Date().toISOString() } : {}) }).eq("id", id).eq("user_id", userId).select(columns).maybeSingle().overrideTypes<ItineraryRow, { merge: false }>());
  if (error) throw storageError(error, "This plan couldn't be renamed.");
  if (!data) throw notFound();
  return toSaved(data);
}

/** Copies one of the user's own plans into a new row (new row id and new itinerary id). */
export async function duplicateItinerary(userId: string, id: string): Promise<SavedItinerary> {
  const source = await findOwnedItinerary(userId, id);
  await assertBelowLimit(userId);
  const sourceItinerary = source.itinerary_json as Itinerary;
  const title = copyTitle(source.title);
  const itineraryJson: Itinerary = { ...sourceItinerary, id: `nyc_${crypto.randomUUID()}`, title };
  const { data, error } = await withItineraryColumns<ItineraryRow>((columns) =>
    db().from("nyc_itineraries").insert({ user_id: userId, title, plan_mode: source.plan_mode, itinerary_json: itineraryJson }).select(columns).single().overrideTypes<ItineraryRow, { merge: false }>());
  if (error || !data) throw storageError(error, "This plan couldn't be duplicated.");
  return toSaved(data);
}

/** Permanent delete, scoped to the owner. */
export async function deleteItinerary(userId: string, id: string) {
  assertPlanId(id);
  const { error, count } = await db().from("nyc_itineraries").delete({ count: "exact" }).eq("id", id).eq("user_id", userId);
  if (error) throw storageError(error, "This plan couldn't be deleted.");
  if (!count) throw notFound();
}

export async function getPreferences(userId: string): Promise<NycPreferences | null> {
  const { data, error } = await db().from("nyc_user_preferences").select("total_budget_usd, party_size, interests, transport_preference, walking_preference, dining, updated_at").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { totalBudgetUsd: data.total_budget_usd, partySize: data.party_size, interests: data.interests, transportPreference: data.transport_preference, walkingPreference: data.walking_preference, dining: data.dining, updatedAt: data.updated_at };
}

export async function savePreferences(userId: string, preferences: NycPreferences) {
  const { error } = await db().from("nyc_user_preferences").upsert({
    user_id: userId,
    total_budget_usd: preferences.totalBudgetUsd,
    party_size: preferences.partySize,
    interests: preferences.interests,
    transport_preference: preferences.transportPreference,
    walking_preference: preferences.walkingPreference,
    dining: preferences.dining,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw error;
}

export async function getProfile(userId: string, email: string | null): Promise<NycProfile> {
  const { data, error } = await db().from("profiles").select("display_name, avatar_emoji").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return { displayName: data?.display_name ?? null, avatarEmoji: data?.avatar_emoji ?? null, email };
}

export async function saveProfile(userId: string, displayName: string, avatarEmoji: string | null) {
  const { error } = await db().from("profiles").update({ display_name: displayName, avatar_emoji: avatarEmoji, updated_at: new Date().toISOString() }).eq("user_id", userId);
  if (error) throw error;
}

export type FeedbackInput = { itineraryId: string; rating: "helpful" | "not_helpful"; satisfactionScore?: number; trustScore?: number; issueType?: string; note?: string; itineraryVersion?: string; dataVersionId?: string };

const memoryFeedback: Array<FeedbackInput & { createdAt: string }> = [];

/** Persists to nyc_feedback when Supabase is configured; otherwise keeps a labelled in-memory copy. */
export async function saveFeedback(userId: string | null, input: FeedbackInput) {
  if (!supabase) {
    memoryFeedback.unshift({ ...input, createdAt: new Date().toISOString() });
    return { persisted: false, storage: "memory" as const };
  }
  const { error } = await supabase.from("nyc_feedback").insert({
    user_id: userId,
    itinerary_id: input.itineraryId,
    rating: input.rating,
    satisfaction_score: input.satisfactionScore ?? null,
    trust_score: input.trustScore ?? null,
    issue_type: input.issueType ?? null,
    note: input.note ?? null,
    itinerary_version: input.itineraryVersion ?? null,
    data_version_id: input.dataVersionId ?? null,
  });
  if (error) throw error;
  return { persisted: true, storage: "supabase" as const };
}

export async function listFeedback() {
  if (!supabase) return memoryFeedback.slice(0, 20);
  const { data, error } = await supabase.from("nyc_feedback").select("itinerary_id, rating, satisfaction_score, trust_score, issue_type, note, itinerary_version, data_version_id, created_at").order("created_at", { ascending: false }).limit(20);
  if (error) throw error;
  return (data ?? []).map((row) => ({ itineraryId: row.itinerary_id, rating: row.rating, satisfactionScore: row.satisfaction_score ?? undefined, trustScore: row.trust_score ?? undefined, issueType: row.issue_type ?? undefined, note: row.note ?? undefined, itineraryVersion: row.itinerary_version ?? undefined, dataVersionId: row.data_version_id ?? undefined, createdAt: row.created_at }));
}
