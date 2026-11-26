"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowLeft, Binoculars, Bookmark, BookmarkCheck, Building2, CalendarDays, Car, ChartPie, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock3, Coffee, Compass, Copy, Drama, ExternalLink, FileText, FlaskConical, Footprints, Hourglass, Info, Landmark, Leaf, Library, Loader2, LogOut, MapPin, MessageCircle, Minus, Navigation, Palette, Pencil, Plus, RefreshCw, Route, Search, Send, Share, ShieldCheck, ShoppingBag, SlidersHorizontal, Smile, Sparkles, Star, Tag, Train, UserRound, Users, Utensils, WalletCards, Waves,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RouteMapClient } from "@/components/route-map-client";
import { PlaceImage, PlaceImageView, usePlaceImage } from "@/components/place-image";
import { NycExplore } from "@/components/nyc-explore";
import { suggestReplacements } from "@/lib/nyc-replacements";
import { appleMapsDirectionsUrl, citymapperDirectionsUrl, googleMapsDirectionsUrl, googleMapsFromCurrentLocationUrl } from "@/lib/map-links";
import { buildItineraryShareText, buildStopShareText, deliverShare, itineraryRouteUrl, type SharePayload } from "@/lib/share-itinerary";
import { publishedPlaces } from "@/lib/nyc-places";
import { authFetch } from "@/lib/supabase-browser";
import { useSession, type SessionState } from "@/lib/use-session";
import { RequireAuth } from "@/components/auth/require-auth";
import { HashtagInput } from "@/components/hashtag-input";
import { AskWaylyScreen, type AskMessage } from "@/components/ask-wayly";
import { SavedPlansSection, useSavedPlanActions, type SavedPlan, type SavedPlanActions } from "@/components/saved-plans";
import type { AskAction } from "@/lib/nyc-ask";
import { placeSetting, weatherChipText } from "@/lib/nyc-weather";
import { effectiveInterests, parseHashtags } from "@/lib/nyc-hashtags";
import { resolveTimeWindowPolicy } from "@/lib/nyc-time-window";
import { formatClock, formatTimeRange, isAgeRestricted, routeTitle, travelSummary, twelveHourText } from "@/lib/nyc-display";
import { nycHolidayFor } from "@/lib/nyc-holidays";
import { intervalsFor } from "@/lib/nyc-opening-hours";
import { OnboardingGate } from "@/components/onboarding-gate";
import type { IntentParse, Itinerary, ItineraryStop, NycPlace, PlaceCategory, PlanMode, PlanRequest, TransportSegment } from "@/lib/nyc-types";

/** Today's date in New York (YYYY-MM-DD), so the planner never defaults to a past day. */
function todayInNewYork() {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}

const initialRequest: PlanRequest = {
  cityCode: "nyc", date: todayInNewYork(), duration: "half_day", durationHours: 6,
  partySize: 2, totalBudgetUsd: 220, interests: ["landmark", "architecture", "museum"],
  intentText: "", transportPreference: "smart", walkingPreference: "balanced",
  dining: "no_preference", accessibility: false,
};

// Default-interest choices on the profile screen (the planner uses #tags in the request box instead).
const shortcuts: Array<{ label: string; category: PlaceCategory; icon: typeof MapPin }> = [
  { label: "Landmarks", category: "landmark", icon: Landmark }, { label: "Museums", category: "museum", icon: Library },
  { label: "Parks", category: "park", icon: Leaf }, { label: "Waterfront", category: "waterfront", icon: Waves },
  { label: "Food", category: "food", icon: Utensils }, { label: "Views", category: "views", icon: Binoculars },
  { label: "Coffee", category: "coffee", icon: Coffee }, { label: "Libraries", category: "library", icon: Library },
  { label: "Shopping", category: "shopping", icon: ShoppingBag },
  { label: "Architecture", category: "architecture", icon: Building2 }, { label: "History", category: "history", icon: Hourglass },
  { label: "Art", category: "art", icon: Palette }, { label: "Science", category: "science", icon: FlaskConical },
  { label: "Shows & music", category: "performance", icon: Drama }, { label: "Family", category: "family", icon: Smile },
];

const categoryLabel: Record<string, string> = { landmark: "Landmark", museum: "Museum", park: "Park", waterfront: "Waterfront", food: "Food", coffee: "Coffee", library: "Library", shopping: "Shopping", views: "Views", architecture: "Architecture", history: "History", art: "Art", science: "Science", performance: "Shows & music", family: "Family" };
const HERO_IMAGE = "/images/nyc-hero.jpg";
const BUDGET_SLIDER_MAX = 1000;
// Donut palette from the Figma budget card.
const chartColors = ["#185e56", "#c66230", "#8fc1a9", "#e2be8c", "#5e7c8a", "#0d2940"];

type Screen = "planner" | "explore" | "favorites" | "loading" | "itinerary" | "adjust" | "changed" | "conflict" | "error" | "profile" | "detail" | "costs" | "ask";
type Tab = "plan" | "itinerary" | "explore" | "ask" | "costs";
type SheetName = "city" | "preferences" | "transport" | "handoff" | "feedback" | "auth" | null;
type PreferenceKey = "transport" | "walking" | "dining" | "accessibility" | "weather";
type AdjustmentAction = "replace" | "shorten" | "budget";
type TransportMode = "walk" | "public_transit" | "taxi";
type AuthReason = "plan" | "save";
type SavedPreferences = Pick<PlanRequest, "totalBudgetUsd" | "partySize" | "interests" | "transportPreference" | "walkingPreference" | "dining">;
/** What a guest was doing when sign-in interrupted them; resumed after they come back signed in. */
type PendingAction = { action: AuthReason; request: PlanRequest; itinerary?: Itinerary | null; mode?: PlanMode | null; intentParse?: IntentParse | null };
const PENDING_KEY = "wayly-nyc-pending";
const LEGACY_PLACE_IDS: Record<string, string> = { "paley-center": "paley-center-for-media", grimaldis: "grimaldis-pizzeria", "plaza-hotel": "the-plaza-hotel" };
function readPending(): PendingAction | null { try { const raw = window.sessionStorage.getItem(PENDING_KEY); window.sessionStorage.removeItem(PENDING_KEY); return raw ? JSON.parse(raw) as PendingAction : null; } catch { return null; } }
function writePending(value: PendingAction) { try { window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(value)); } catch { /* storage unavailable: the user just re-enters inputs */ } }
function readFavorites(key: string): string[] { if (typeof window === "undefined") return []; try { const saved = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown; return Array.isArray(saved) ? [...new Set(saved.filter((id): id is string => typeof id === "string").map((id) => LEGACY_PLACE_IDS[id] ?? id).filter((id) => publishedPlaces.some((place) => place.id === id)))] : []; } catch { return []; } }
function initialOf(session: SessionState) { if (session.status !== "authed") return null; return (session.user.displayName || session.user.email || "?").trim().charAt(0).toUpperCase(); }
type PlanResponse = { itinerary?: Itinerary | null; mode?: PlanMode; insufficiencyReason?: string; warning?: string; intentParse?: IntentParse; error?: { message?: string } };

async function readPlanResponse(response: Response, onProgress: (stage: number) => void): Promise<{ status: number; payload: PlanResponse }> {
  if (!response.headers.get("content-type")?.includes("text/event-stream") || !response.body)
    return { status: response.status, payload: await response.json() as PlanResponse };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    buffer = (buffer + decoder.decode(value, { stream: !done })).replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const event = /^event:\s*(.+)$/m.exec(frame)?.[1];
      const data = /^data:\s*(.+)$/m.exec(frame)?.[1];
      if (event && data) {
        const parsed = JSON.parse(data) as { stage?: number; status?: number; payload?: PlanResponse };
        if (event === "progress" && typeof parsed.stage === "number" && Number.isInteger(parsed.stage) && parsed.stage >= 0 && parsed.stage <= 3) onProgress(parsed.stage);
        if (event === "result" && typeof parsed.status === "number" && parsed.payload) return { status: parsed.status, payload: parsed.payload };
      }
      boundary = buffer.indexOf("\n\n");
    }
    if (done) throw new Error("The planning response ended before a result was ready.");
  }
}

const preferences: Record<PreferenceKey, { title: string; options: Array<{ value: string; label: string; note?: string }> }> = {
  transport: { title: "Getting around", options: [
    { value: "smart", label: "Smart recommendation", note: "Use walking for short links and transit for longer ones." },
    { value: "public_transit", label: "Public transit" }, { value: "taxi", label: "Taxi preferred" }, { value: "walk", label: "Walk preferred" },
  ] },
  walking: { title: "Walking pace", options: [{ value: "easy", label: "Easy" }, { value: "balanced", label: "Balanced" }, { value: "active", label: "Active" }] },
  dining: { title: "Dining preference", options: [{ value: "no_preference", label: "No preference" }, { value: "vegetarian", label: "Vegetarian-friendly" }, { value: "coffee", label: "Coffee stop" }, { value: "local", label: "Local food" }] },
  weather: { title: "Weather", options: [
    { value: "auto", label: "Auto", note: "Use the Open-Meteo forecast: on a wet day, indoor stops rank higher." },
    { value: "prefer_indoor", label: "Prefer indoor", note: "Favour museums, food and shows whatever the forecast." }, { value: "ignore", label: "Ignore weather" },
  ] },
  accessibility: { title: "Accessibility", options: [{ value: "false", label: "No specific accessibility request" }, { value: "true", label: "Prioritize accessibility", note: "Confirm venue accessibility directly before travel." }] },
};

function formatDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", weekday: "short" }).format(parsed);
}
function formatShortDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", weekday: "short" }).format(parsed);
}

function clampNumber(value: string, min: number, max: number, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
}

function addMinutes(time: string, minutes: number) {
  const [hours, mins] = time.split(":").map(Number);
  const total = (hours * 60 + mins + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
function hostname(url: string) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } }
/** Shares plain text (no public link — recipients would have to sign in); falls back to the clipboard. Cancelling the share sheet stays silent. */
async function shareContent(payload: SharePayload, showToast: (value: string) => void, copiedMessage: string) {
  const outcome = await deliverShare(payload);
  if (outcome === "copied") showToast(copiedMessage);
  else if (outcome === "failed") showToast("Sharing is not available in this browser.");
}

function hoursFor(request: PlanRequest) { return request.durationHours ?? (request.duration === "full_day" ? 10 : 6); }
/** Per-mode line for the travel-mode sheet. Only the routed (recommended) mode has a measured time; the others never borrow it. */
const TRANSIT_FARE_USD = 2.9; // same per-person fare the router adds when it switches a leg to transit
function transportEstimate(mode: TransportMode, segment: TransportSegment, partySize?: number) {
  const routed = segment.recommendedMode === mode;
  const time = `Estimated ${segment.estimatedMinutes.min}–${segment.estimatedMinutes.max} min`;
  const people = partySize === 1 ? "1 traveler" : partySize ? `${partySize} travelers` : "your group";
  if (mode === "walk") return routed ? `${time} · $0` : "$0 · usually a longer walk — check in maps";
  if (mode === "public_transit") {
    const fare = routed && segment.estimatedCostUsd && segment.estimatedCostUsd.max > 0
      ? `$${segment.estimatedCostUsd.min.toFixed(2)}–$${segment.estimatedCostUsd.max.toFixed(2)}`
      : partySize ? `~$${(TRANSIT_FARE_USD * partySize).toFixed(2)}` : "Fare varies";
    return `${routed ? `${time} · ` : ""}${fare} for ${people}${routed ? "" : " · time depends on the line"}`;
  }
  return `${routed ? `${time} · ` : ""}Fare varies · confirm in your taxi app`;
}

function transportLabel(mode: TransportMode) { return mode === "walk" ? "Walk" : mode === "public_transit" ? "Public transit" : "Taxi"; }
function TransportIcon({ mode, className }: { mode: TransportMode; className?: string }) { const Icon = mode === "walk" ? Footprints : mode === "public_transit" ? Train : Car; return <Icon className={className} />; }
function preferenceText(request: PlanRequest, key: PreferenceKey) {
  if (key === "transport") return { smart: "Smart recommendation", public_transit: "Public transit", taxi: "Taxi preferred", walk: "Walk preferred" }[request.transportPreference];
  if (key === "walking") return { easy: "Easy", balanced: "Balanced", active: "Active" }[request.walkingPreference];
  if (key === "dining") return { no_preference: "No preference", vegetarian: "Vegetarian-friendly", coffee: "Coffee stop", local: "Local food" }[request.dining];
  if (key === "weather") return { auto: "Auto", prefer_indoor: "Prefer indoor", ignore: "Ignore" }[request.weatherPreference ?? "auto"];
  return request.accessibility ? "Prioritized" : "Not selected";
}

/* ---------- Shared app chrome (Figma components: Status bar / Tab bar / buttons) ---------- */

function AppHeader({ onProfile, onBack, title }: { onProfile?: () => void; onBack?: () => void; title?: string }) {
  return <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between bg-soft/90 px-4 pb-2 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur">
    {onBack ? <button type="button" onClick={onBack} aria-label="Go back" className="grid size-[42px] place-items-center rounded-full bg-white text-ink shadow-float"><ChevronLeft className="size-5" /></button> : <span className="text-[19px] font-extrabold tracking-[0.04em] text-ink">WAYLY</span>}
    {title ? <p className="text-sm font-bold text-ink">{title}</p> : null}
    {onProfile ? <button type="button" onClick={onProfile} aria-label="Open profile" className="grid size-[42px] place-items-center rounded-full bg-sel text-pine"><UserRound className="size-[18px]" /></button> : <span className="size-[42px]" />}
  </header>;
}

function FloatingButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-label={label} onClick={onClick} className="grid size-[42px] place-items-center rounded-full bg-white/95 text-ink shadow-float backdrop-blur">{children}</button>;
}

const tabs: Array<{ key: Tab; label: string; icon: typeof MapPin }> = [
  // Planning is the core action, so it takes the raised centre slot.
  { key: "explore", label: "Explore", icon: Search },
  { key: "itinerary", label: "Itinerary", icon: CalendarDays },
  { key: "plan", label: "Plan", icon: Sparkles },
  { key: "ask", label: "Ask Wayly", icon: MessageCircle },
  { key: "costs", label: "Costs", icon: ChartPie },
];

function BottomNav({ active, onNavigate }: { active: Tab | null; onNavigate: (tab: Tab) => void }) {
  return <nav aria-label="Primary navigation" className="fixed bottom-0 left-1/2 z-30 w-full max-w-[390px] -translate-x-1/2 border-t border-line bg-white/95 pb-[max(10px,env(safe-area-inset-bottom))] pt-2 backdrop-blur">
    <div className="mx-auto grid max-w-[390px] grid-cols-5 px-1">
      {tabs.map(({ key, label, icon: Icon }) => { const on = key === active; const featured = key === "plan"; return <button key={key} type="button" onClick={() => onNavigate(key)} aria-current={on ? "page" : undefined} className={`flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] ${on ? "font-bold text-pine" : "font-medium text-muted-ink"}`}>
        <span className={featured ? "-mt-5 grid size-11 place-items-center rounded-full bg-pine text-white shadow-cta" : `rounded-full px-2.5 py-[3px] ${on ? "bg-sel" : ""}`}><Icon className="size-[21px]" strokeWidth={2} /></span>{label}
      </button>; })}
    </div>
  </nav>;
}

function SectionCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-white ${className}`}>{children}</div>;
}

// Signed-in users only: guests (and anyone opening a shared link) go to /login first.
export default function Home() {
  return <OnboardingGate><RequireAuth><WaylyApp /></RequireAuth></OnboardingGate>;
}

function WaylyApp() {
  const [screen, setScreen] = useState<Screen>("planner");
  const [request, setRequest] = useState<PlanRequest>(initialRequest);
  const [itinerary, setItinerary] = useState<Itinerary | null>(null);
  const [previousItinerary, setPreviousItinerary] = useState<Itinerary | null>(null);
  const [mode, setMode] = useState<PlanMode | null>(null);
  const [intentParse, setIntentParse] = useState<IntentParse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [planningStage, setPlanningStage] = useState(0);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [preferenceKey, setPreferenceKey] = useState<PreferenceKey>("transport");
  const [detailIndex, setDetailIndex] = useState(0);
  const [detailReturn, setDetailReturn] = useState<Screen>("itinerary");
  const [selectedSegment, setSelectedSegment] = useState<TransportSegment | null>(null);
  const [selectedTransport, setSelectedTransport] = useState<Record<string, TransportMode>>({});
  const [handoffProvider, setHandoffProvider] = useState<string | null>(null);
  const [adjustmentAction, setAdjustmentAction] = useState<AdjustmentAction>("replace");
  const [targetStopId, setTargetStopId] = useState<string | null>(null);
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [adjustmentBudget, setAdjustmentBudget] = useState(initialRequest.totalBudgetUsd);
  const [toast, setToast] = useState<string | null>(null);
  const [feedbackDraft, setFeedbackDraft] = useState({ satisfaction: 0, trust: 0, issueType: "", note: "" });
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [authReason, setAuthReason] = useState<AuthReason>("save");
  const [savedPlans, setSavedPlans] = useState<SavedPlan[] | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [savedItineraryId, setSavedItineraryId] = useState<string | null>(null);
  const [legacySavedPlan, setLegacySavedPlan] = useState(false);
  const [favoriteCache, setFavoriteCache] = useState<Record<string, string[]>>({});
  const [explorePlaceId, setExplorePlaceId] = useState<string | null>(null);
  const [avatarEmoji, setAvatarEmoji] = useState<string | null>(null);
  const [planNudge, setPlanNudge] = useState<Tab | null>(null);
  const [askMessages, setAskMessages] = useState<AskMessage[]>([]);
  const { session, refresh: refreshSession, signOut } = useSession();
  const favoriteStorageKey = session.status === "authed" ? `wayly-nyc-favorites:${session.user.email ?? "unknown"}` : null;
  const favoriteIds = favoriteStorageKey ? favoriteCache[favoriteStorageKey] ?? readFavorites(favoriteStorageKey) : [];
  const avatar = avatarEmoji ?? initialOf(session);
  const resumedRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  const plannedPlaces = useMemo(() => itinerary?.stops.map((stop) => stop.place) ?? [], [itinerary]);
  const activeRequest = itinerary?.requestSnapshot ?? request;

  useEffect(() => { window.scrollTo({ top: 0 }); }, [screen]);

  const showToast = (value: string) => { setToast(value); window.setTimeout(() => setToast((current) => current === value ? null : current), 3200); };
  const setDurationHours = (durationHours: number) => setRequest((current) => ({ ...current, durationHours, duration: durationHours > 7 ? "full_day" : "half_day" }));
  const askToSignIn = (reason: AuthReason, pending: PendingAction) => { writePending(pending); setAuthReason(reason); setSheet("auth"); };
  const generate = async (nextRequest = request, successScreen: "itinerary" | "changed" = "itinerary") => {
    // Planning can spend a paid AI call, so it needs an account whenever accounts are configured (the server enforces this too).
    if (session.status === "guest") { askToSignIn("plan", { action: "plan", request: nextRequest }); return false; }
    controllerRef.current?.abort(); const controller = new AbortController(); controllerRef.current = controller; setMessage(null); setPlanningStage(0); setScreen("loading");
    try {
      const response = await authFetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(nextRequest), signal: controller.signal });
      const { status, payload } = await readPlanResponse(response, (stage) => { if (!controller.signal.aborted) setPlanningStage((current) => Math.max(current, stage)); });
      if (controller.signal.aborted) return false;
      if (status === 401) { setScreen("planner"); askToSignIn("plan", { action: "plan", request: nextRequest }); return false; }
      if (status < 200 || status >= 300) throw new Error(payload.error?.message ?? "The planning service is temporarily unavailable.");
      if (payload.itinerary && payload.mode && payload.mode !== "insufficient_information") { setPlanningStage(3); await new Promise((resolve) => window.setTimeout(resolve, 200)); if (controller.signal.aborted) return false; setItinerary(payload.itinerary); setRequest(payload.itinerary.requestSnapshot ?? { ...nextRequest, adjustment: undefined }); setSavedItineraryId(null); setLegacySavedPlan(false); setSelectedTransport({}); setMode(payload.mode); setIntentParse(payload.intentParse ?? null); setScreen(successScreen); if (payload.warning) showToast(payload.warning); return true; }
      setMode("insufficient_information"); setMessage(payload.insufficiencyReason ?? "A reliable itinerary is not available for these constraints."); setScreen("conflict");
    } catch (error) { if (!controller.signal.aborted) { setMessage(error instanceof Error ? error.message : "The network is temporarily unavailable."); setScreen("error"); } }
    finally { if (controllerRef.current === controller) controllerRef.current = null; }
    return false;
  };
  const savePlan = async (target = itinerary, targetMode = mode) => {
    if (!target) return;
    if (session.status === "disabled") { setAuthReason("save"); setSheet("auth"); return; }
    if (session.status !== "authed") { askToSignIn("save", { action: "save", request, itinerary: target, mode: targetMode, intentParse }); return; }
    if (savedItineraryId === target.id) { showToast("This plan is already in your profile."); return; }
    setSavingPlan(true);
    try {
      const response = await authFetch("/api/itineraries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itinerary: target, planMode: targetMode === "insufficient_information" ? null : targetMode }) });
      const payload = await response.json() as { itinerary?: SavedPlan; error?: { message?: string } };
      if (!response.ok || !payload.itinerary) throw new Error(payload.error?.message ?? "This plan couldn't be saved.");
      const saved = payload.itinerary;
      setSavedItineraryId(saved.itinerary.id); setItinerary((current) => current?.id === target.id ? saved.itinerary : current); setSavedPlans((current) => current ? [saved, ...current] : current);
      showToast("Saved to your profile.");
    } catch (error) { showToast(error instanceof Error ? error.message : "This plan couldn't be saved."); } finally { setSavingPlan(false); }
  };
  const loadSavedPlans = useCallback(async () => {
    try { const response = await authFetch("/api/itineraries"); const payload = await response.json() as { itineraries?: SavedPlan[] }; setSavedPlans(response.ok ? payload.itineraries ?? [] : []); } catch { setSavedPlans([]); }
  }, []);
  const planActions = useSavedPlanActions({ savedPlans, setSavedPlans, savedItineraryId, setSavedItineraryId, showToast, onItineraryRenamed: (itineraryId, title) => setItinerary((current) => current?.id === itineraryId ? { ...current, title } : current) });
  const openSavedPlan = (plan: SavedPlan) => { if (plan.itinerary.requestSnapshot) setRequest(plan.itinerary.requestSnapshot); setLegacySavedPlan(!plan.itinerary.requestSnapshot); setSelectedTransport({}); setItinerary(plan.itinerary); setSavedItineraryId(plan.itinerary.id); setMode(plan.planMode); setIntentParse(null); setPreviousItinerary(null); setScreen("itinerary"); };
  const saveDefaults = async (body: SavedPreferences) => {
    const response = await authFetch("/api/preferences", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (response?.ok) { setRequest((current) => ({ ...current, ...body })); showToast("Default trip settings saved."); return true; }
    showToast("Defaults couldn't be saved. Try again."); return false;
  };
  const saveProfile = async (displayName: string, avatarEmoji: string | null) => {
    const response = await authFetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName, avatarEmoji }) }).catch(() => null);
    if (response?.ok) { setAvatarEmoji(avatarEmoji); await refreshSession(); showToast("Profile updated."); return true; }
    showToast("Profile couldn't be updated. Try again."); return false;
  };
  const handleSignOut = async () => { await signOut(); setSavedPlans(null); setSavedItineraryId(null); setLegacySavedPlan(false); setAvatarEmoji(null); setPlanNudge(null); setScreen("planner"); showToast("Signed out."); };

  // After sign-in: resume what the guest was doing, otherwise prefill saved default trip settings.
  const onSignedIn = useEffectEvent(() => {
    void authFetch("/api/profile").then((response) => response.ok ? response.json() as Promise<{ profile?: { avatarEmoji?: string | null } }> : null).then((payload) => setAvatarEmoji(payload?.profile?.avatarEmoji ?? null)).catch(() => undefined);
    const pending = readPending();
    if (pending?.action === "plan") { setRequest(pending.request); void generate(pending.request); return; }
    if (pending?.action === "save" && pending.itinerary) {
      setRequest(pending.request); setItinerary(pending.itinerary); setLegacySavedPlan(!pending.itinerary.requestSnapshot); setSelectedTransport({}); setMode(pending.mode ?? null); setIntentParse(pending.intentParse ?? null); setScreen("itinerary");
      void savePlan(pending.itinerary, pending.mode ?? null);
      return;
    }
    void authFetch("/api/preferences").then((response) => response.ok ? response.json() as Promise<{ preferences?: SavedPreferences | null }> : null).then((payload) => {
      const saved = payload?.preferences; if (!saved) return;
      setRequest((current) => ({ ...current, totalBudgetUsd: saved.totalBudgetUsd, partySize: saved.partySize, interests: saved.interests.length ? saved.interests : current.interests, transportPreference: saved.transportPreference, walkingPreference: saved.walkingPreference, dining: saved.dining }));
    }).catch(() => undefined);
  });
  useEffect(() => {
    if (session.status === "guest") resumedRef.current = false;
    if (session.status !== "authed" || resumedRef.current) return;
    resumedRef.current = true;
    onSignedIn();
  }, [session.status]);
  const openProfile = () => { setPlanNudge(null); setScreen("profile"); };
  const toggleFavorite = (id: string) => {
    if (!favoriteStorageKey) return;
    const next = favoriteIds.includes(id) ? favoriteIds.filter((item) => item !== id) : [...favoriteIds, id];
    setFavoriteCache((current) => ({ ...current, [favoriteStorageKey]: next }));
    try { window.localStorage.setItem(favoriteStorageKey, JSON.stringify(next)); } catch { showToast("Favorites couldn't be saved on this device."); }
  };
  const planAroundPlace = (place: NycPlace) => {
    const category: PlaceCategory = place.interests[0] ?? "landmark";
    setRequest((current) => ({ ...current, adjustment: undefined, interests: current.interests.includes(category) ? current.interests : [...current.interests, category], intentText: current.intentText.toLowerCase().includes(place.name.toLowerCase()) ? current.intentText : `I'd like to visit ${place.name}. ${current.intentText}`.trim().slice(0, 300) }));
    setScreen("planner");
    showToast(`${place.name} added to your trip request. Review it before planning.`);
  };

  const openAdjustment = (action: AdjustmentAction = "replace", targetStopId?: string) => { if (legacySavedPlan) { showToast("This older plan has no saved trip date. Confirm your trip details and create a new plan before editing."); setScreen("planner"); return; } if (itinerary) { setAdjustmentAction(action); setTargetStopId(targetStopId ?? itinerary.stops[0]?.id ?? null); setCandidateId(null); setAdjustmentBudget(activeRequest.totalBudgetUsd); setScreen("adjust"); } };
  const runAdjustment = (kind: AdjustmentAction, options: { targetStopId?: string | null; candidateId?: string | null; budget?: number } = {}) => {
    if (!itinerary || legacySavedPlan) return Promise.resolve(false);
    const durationHours = kind === "shorten" ? Math.max(1, hoursFor(activeRequest) - 2) : activeRequest.durationHours;
    const next: PlanRequest = { ...activeRequest, durationHours, duration: (durationHours ?? hoursFor(activeRequest)) > 7 ? "full_day" : "half_day", totalBudgetUsd: kind === "budget" && options.budget !== undefined ? options.budget : activeRequest.totalBudgetUsd, adjustment: { action: kind, itineraryId: itinerary.id, previousPlaceIds: itinerary.stops.map((stop) => stop.placeId), ...(kind === "replace" && options.targetStopId ? { targetStopId: options.targetStopId } : {}), ...(kind === "replace" && options.candidateId ? { addPlaceIds: [options.candidateId] } : {}) } };
    setPreviousItinerary(itinerary); setRequest(next); return generate(next, "changed");
  };
  const applyAdjustment = () => runAdjustment(adjustmentAction, { targetStopId, candidateId, budget: adjustmentBudget });
  const applyAskAction = (action: AskAction): Promise<boolean> => {
    if (legacySavedPlan) { showToast("This older plan has no saved trip date. Create a new plan before changing it."); return Promise.resolve(false); }
    if (action.type === "replan") { const next: PlanRequest = { ...activeRequest, intentText: action.intentText, adjustment: undefined }; setPreviousItinerary(null); setRequest(next); return generate(next); }
    if (action.type === "indoor") { const next: PlanRequest = { ...activeRequest, weatherPreference: "prefer_indoor", adjustment: undefined }; setPreviousItinerary(null); setRequest(next); return generate(next); }
    if (action.type === "replace") return runAdjustment("replace", { targetStopId: action.targetStopId, candidateId: action.placeId });
    if (action.type === "shorten") return runAdjustment("shorten");
    if (action.type === "budget") return runAdjustment("budget", { budget: action.totalBudgetUsd });
    return Promise.resolve(false);
  };
  const submitFeedback = async () => {
    if (!itinerary || !feedbackDraft.satisfaction || !feedbackDraft.trust) { showToast("Complete both ratings before submitting."); return; }
    setFeedbackSubmitting(true);
    try {
      const response = await authFetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itineraryId: itinerary.id, rating: feedbackDraft.satisfaction >= 4 ? "helpful" : "not_helpful", satisfactionScore: feedbackDraft.satisfaction, trustScore: feedbackDraft.trust, issueType: feedbackDraft.issueType || undefined, note: feedbackDraft.note || undefined, itineraryVersion: itinerary.version, dataVersionId: itinerary.dataVersionId }) });
      if (!response.ok) throw new Error(); setSheet(null); setFeedbackDraft({ satisfaction: 0, trust: 0, issueType: "", note: "" }); showToast("Thanks — your feedback was saved for this preview.");
    } catch { showToast("Feedback was not saved. Please try again later."); } finally { setFeedbackSubmitting(false); }
  };
  const copyHandoff = async () => {
    if (!selectedSegment || !itinerary) return;
    const fromStop = itinerary.stops.find((stop) => stop.id === selectedSegment.fromStopId); const toStop = itinerary.stops.find((stop) => stop.id === selectedSegment.toStopId);
    const describe = (stop: ItineraryStop | undefined, fallback: string) => stop ? `${stop.name}${stop.place ? ` (${stop.place.latitude},${stop.place.longitude})` : ""}` : fallback;
    const text = `${describe(fromStop, "Start")} to ${describe(toStop, "Destination")} (${transportLabel(selectedTransport[selectedSegment.toStopId] ?? selectedSegment.recommendedMode)})`;
    try { await navigator.clipboard.writeText(text); showToast("Route endpoints copied."); } catch { showToast(text); }
  };
  const navigate = (tab: Tab) => {
    if (tab === "plan") { setPlanNudge(null); setScreen("planner"); return; }
    if (tab === "explore") { setPlanNudge(null); setExplorePlaceId(null); setScreen("explore"); return; }
    if (tab === "ask") { setPlanNudge(null); if (legacySavedPlan) showToast("This older plan has no saved trip date. Create a new plan before asking to change it."); setScreen("ask"); return; }
    if (!itinerary) { setPlanNudge(tab); return; }
    setPlanNudge(null);
    setScreen(tab === "itinerary" ? "itinerary" : "costs");
  };
  const openDetail = (index: number, from: Screen) => { setDetailIndex(index); setDetailReturn(from); setScreen("detail"); };
  const openTransport = (segment: TransportSegment) => { setSelectedSegment(segment); setSheet("transport"); };
  const activeTab: Tab | null = screen === "planner" ? "plan" : screen === "explore" || screen === "favorites" ? "explore" : screen === "itinerary" || screen === "changed" ? "itinerary" : screen === "costs" ? "costs" : screen === "ask" ? "ask" : null;
  const showNav = ["planner", "explore", "favorites", "itinerary", "changed", "costs", "ask", "profile"].includes(screen) && !(explorePlaceId && (screen === "explore" || screen === "favorites"));

  return <main className="min-h-dvh bg-[#ece6d9] text-ink"><div className="relative mx-auto min-h-dvh max-w-[390px] overflow-x-clip bg-soft shadow-[0_0_40px_rgba(13,41,64,0.08)]">
    {screen === "planner" && <PlannerScreen request={request} setRequest={setRequest} setDurationHours={setDurationHours} openCity={() => setSheet("city")} openPreference={(key) => { setPreferenceKey(key); setSheet("preferences"); }} onGenerate={() => { const next = { ...request, startTime: undefined }; setRequest(next); void generate(next); }} onExplore={() => { setExplorePlaceId(null); setScreen("explore"); }} onExplorePlace={(id) => { setExplorePlaceId(id); setScreen("explore"); }} onProfile={openProfile} avatar={avatar} />}
    {(screen === "explore" || screen === "favorites") && <NycExplore key={screen} favoriteIds={favoriteIds} favoritesOnly={screen === "favorites"} selectedPlaceId={explorePlaceId} avatar={avatar} onSelectPlace={setExplorePlaceId} onToggleFavorite={toggleFavorite} onOpenFavorites={() => { setExplorePlaceId(null); setScreen("favorites"); }} onShowAll={() => { setExplorePlaceId(null); setScreen("explore"); }} onProfile={openProfile} onPlanAround={planAroundPlace} />}
    {screen === "loading" && <LoadingScreen request={request} stage={planningStage} onCancel={() => { controllerRef.current?.abort(); setScreen("planner"); showToast("Planning cancelled. Your inputs were kept."); }} />}
    {(screen === "itinerary" || screen === "changed") && itinerary && <ItineraryScreen itinerary={itinerary} previousItinerary={screen === "changed" ? previousItinerary : null} plannedPlaces={plannedPlaces} mode={mode} intentParse={intentParse} request={activeRequest} legacySavedPlan={legacySavedPlan} selectedTransport={selectedTransport} onBack={() => setScreen("planner")} onOpenDetail={(index) => openDetail(index, screen)} onOpenTransport={openTransport} onAdjust={openAdjustment} onPreferIndoor={() => void applyAskAction({ type: "indoor" })} onSave={() => void savePlan()} saved={savedItineraryId === itinerary.id} saving={savingPlan} onFeedback={() => setSheet("feedback")} onClearChange={() => { setPreviousItinerary(null); setScreen("itinerary"); }} showToast={showToast} />}
    {screen === "detail" && itinerary && itinerary.stops[detailIndex] && <StopDetailScreen itinerary={itinerary} index={detailIndex} date={legacySavedPlan ? null : activeRequest.date} selectedTransport={selectedTransport} onBack={() => setScreen(detailReturn)} onSave={() => void savePlan()} onSwap={legacySavedPlan ? undefined : (stopId) => openAdjustment("replace", stopId)} onOpenTransport={openTransport} showToast={showToast} />}
    {screen === "costs" && <BudgetSourcesScreen itinerary={itinerary} request={activeRequest} legacySavedPlan={legacySavedPlan} focus="budget" avatar={avatar} onProfile={openProfile} onPlan={() => setScreen("planner")} onOpenDetail={(index) => openDetail(index, screen)} />}
    {screen === "ask" && <AskWaylyScreen itinerary={legacySavedPlan ? null : itinerary} request={activeRequest} messages={askMessages} setMessages={setAskMessages} onApply={applyAskAction} onPlan={() => setScreen("planner")} />}
    {screen === "adjust" && itinerary && <AdjustmentScreen itinerary={itinerary} request={activeRequest} action={adjustmentAction} targetStopId={targetStopId} candidateId={candidateId} budget={adjustmentBudget} onBack={() => setScreen("itinerary")} onAction={setAdjustmentAction} onTarget={(value) => { setTargetStopId(value); setCandidateId(null); }} onCandidate={setCandidateId} onBudget={setAdjustmentBudget} onSubmit={applyAdjustment} />}
    {screen === "conflict" && <ConstraintScreen message={message ?? "These constraints cannot produce a reliable route."} request={request} onEdit={() => setScreen("planner")} onIncreaseBudget={() => { setRequest((current) => ({ ...current, totalBudgetUsd: Math.min(10_000, current.totalBudgetUsd + 25) })); setScreen("planner"); }} onAddHour={() => { setDurationHours(Math.min(24, hoursFor(request) + 1)); setScreen("planner"); }} />}
    {screen === "error" && <ErrorScreen message={message ?? "The service is temporarily unavailable."} onRetry={() => void generate()} onEdit={() => setScreen("planner")} />}
    {screen === "profile" && <ProfileScreen session={session} avatar={avatar} request={request} savedPlans={savedPlans} favoriteCount={favoriteIds.length} onOpenFavorites={() => { setExplorePlaceId(null); setScreen("favorites"); }} onLoadPlans={loadSavedPlans} onBack={() => setScreen("planner")} onOpenPlan={openSavedPlan} planActions={planActions} onSaveDefaults={saveDefaults} onSaveProfile={saveProfile} onSignOut={() => void handleSignOut()} />}
    {showNav && <BottomNav active={activeTab} onNavigate={navigate} />}
    {planNudge && <aside key={planNudge} aria-live="polite" className="wayly-nudge fixed bottom-[86px] left-1/2 z-40 w-[calc(100%-32px)] max-w-[358px] rounded-[22px] border border-line bg-white p-4 shadow-sheet"><div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-sel text-pine"><Sparkles className="size-5" /></span><div className="flex-1"><strong className="block text-sm font-extrabold">Start with a plan ✨</strong><p className="mt-1 text-xs leading-5 text-muted-ink">Create a plan first, then your {planNudge === "itinerary" ? "itinerary" : "costs and sources"} will appear here.</p></div><button type="button" onClick={() => setPlanNudge(null)} aria-label="Dismiss prompt" className="text-lg leading-5 text-muted-ink">×</button></div><button type="button" onClick={() => { setPlanNudge(null); setScreen("planner"); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="mt-3 h-10 w-full rounded-xl bg-pine text-sm font-bold text-white">Create a plan</button></aside>}
  </div>
  <OverlaySheets sheet={sheet} setSheet={setSheet} request={request} setRequest={setRequest} preferenceKey={preferenceKey} selectedSegment={selectedSegment} itinerary={itinerary} legacySavedPlan={legacySavedPlan} selectedTransport={selectedTransport} setSelectedTransport={setSelectedTransport} handoffProvider={handoffProvider} setHandoffProvider={setHandoffProvider} feedbackDraft={feedbackDraft} setFeedbackDraft={setFeedbackDraft} feedbackSubmitting={feedbackSubmitting} submitFeedback={submitFeedback} copyHandoff={copyHandoff} authReason={authReason} authDisabled={session.status === "disabled"} />
  {toast && <output aria-live="polite" className="fixed inset-x-5 bottom-28 z-[60] mx-auto max-w-[350px] rounded-2xl bg-ink px-4 py-3 text-center text-sm text-white shadow-xl">{toast}</output>}
  </main>;
}

/* ---------- 01 — Plan (Figma: 01 — Plan) ---------- */

function PlanTile({ icon: Icon, label, children, onClick }: { icon: typeof MapPin; label: string; children: ReactNode; onClick?: () => void }) {
  const body = <><span className="grid size-[34px] shrink-0 place-items-center rounded-[11px] bg-sel text-pine"><Icon className="size-[17px]" /></span><span className="min-w-0 flex-1"><span className="block text-[11px] font-medium text-muted-ink">{label}</span><span className="mt-0.5 flex items-center text-[15px] font-bold text-ink">{children}</span></span></>;
  return onClick
    ? <button type="button" onClick={onClick} className="flex min-h-[64px] items-center gap-2.5 rounded-2xl border border-line bg-white px-3 py-3 text-left">{body}<ChevronDown className="size-4 shrink-0 text-muted-ink" /></button>
    : <label className="flex min-h-[64px] items-center gap-2.5 rounded-2xl border border-line bg-white px-3 py-3">{body}</label>;
}

function AvatarBubble({ avatar, onClick, className }: { avatar: string | null; onClick: () => void; className: string }) {
  return <button type="button" onClick={onClick} aria-label="Open profile" className={`grid place-items-center rounded-full ${avatar ? "bg-pine text-[15px] font-extrabold text-white" : "bg-white/90 text-pine"} ${className}`}>{avatar ?? <UserRound className="size-[18px]" />}</button>;
}

function PlannerScreen({ request, setRequest, setDurationHours, openCity, openPreference, onGenerate, onExplore, onExplorePlace, onProfile, avatar }: { request: PlanRequest; setRequest: Dispatch<SetStateAction<PlanRequest>>; setDurationHours: (value: number) => void; openCity: () => void; openPreference: (key: PreferenceKey) => void; onGenerate: () => void; onExplore: () => void; onExplorePlace: (id: string) => void; onProfile: () => void; avatar: string | null }) {
  const fill = `${Math.min(100, (request.totalBudgetUsd / BUDGET_SLIDER_MAX) * 100)}%`;
  return <div className="pb-28">
    {/* Hero — city photo comes from city config; swap per city */}
    <div className="relative h-[340px] overflow-hidden">
      <img src={HERO_IMAGE} alt="Brooklyn Bridge and Lower Manhattan at sunset" className="absolute inset-0 size-full object-cover" />
      <div className="absolute inset-x-0 top-0 h-[170px] bg-gradient-to-b from-ink/60 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-[220px] bg-gradient-to-t from-ink/80 to-transparent" />
      <header className="absolute inset-x-0 top-0 flex items-center justify-between px-5 pt-[max(16px,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <span className="text-[19px] font-extrabold tracking-[0.04em] text-white">WAYLY</span>
          <button type="button" onClick={openCity} className="inline-flex items-center gap-1.5 rounded-full border border-white/40 bg-white/20 px-2.5 py-1.5 text-[13px] font-bold text-white backdrop-blur"><MapPin className="size-3.5" />New York<ChevronDown className="size-3.5" /></button>
        </div>
        <AvatarBubble avatar={avatar} onClick={onProfile} className="size-[38px]" />
      </header>
      <div className="absolute inset-x-5 bottom-14">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/35 bg-white/20 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur"><Sparkles className="size-3" />Source-linked NYC plans</span>
        <h1 className="mt-2 text-[34px] font-extrabold leading-[38px] tracking-[-0.02em] text-white">Plan a clear<br />NYC day</h1>
      </div>
    </div>

    {/* Planner sheet */}
    <section className="relative -mt-10 space-y-3 rounded-t-[28px] bg-soft px-5 pb-6 pt-[22px] shadow-sheet">
      <div className="grid grid-cols-2 gap-2.5">
        <PlanTile icon={CalendarDays} label="Date"><input aria-label="Travel date" type="date" value={request.date} onChange={(event) => setRequest((current) => ({ ...current, date: event.target.value }))} className="w-full min-w-0 bg-transparent text-[14px] font-bold outline-none" /></PlanTile>
        <PlanTile icon={Clock3} label="Available"><input aria-label="Available hours" type="number" min="1" max="24" value={hoursFor(request)} onChange={(event) => setDurationHours(clampNumber(event.target.value, 1, 24, 6))} className="w-6 bg-transparent outline-none" /><span className="ml-0.5">hours</span></PlanTile>
        <div className="flex min-h-[64px] items-center gap-2.5 rounded-2xl border border-line bg-white px-3 py-3">
          <span className="grid size-[34px] shrink-0 place-items-center rounded-[11px] bg-sel text-pine"><Users className="size-[17px]" /></span>
          <span className="min-w-0 flex-1"><span className="block text-[11px] font-medium text-muted-ink">Travelers</span>
            <span className="mt-0.5 flex items-center gap-2"><button type="button" aria-label="Remove traveler" onClick={() => setRequest((current) => ({ ...current, partySize: Math.max(1, current.partySize - 1) }))} className="grid size-6 place-items-center rounded-full border border-line text-muted-ink"><Minus className="size-3" /></button><strong className="text-[15px] font-bold">{request.partySize}</strong><button type="button" aria-label="Add traveler" onClick={() => setRequest((current) => ({ ...current, partySize: Math.min(8, current.partySize + 1) }))} className="grid size-6 place-items-center rounded-full border border-line text-muted-ink"><Plus className="size-3" /></button></span>
          </span>
        </div>
        <PlanTile icon={Footprints} label="Pace" onClick={() => openPreference("walking")}>{preferenceText(request, "walking")}</PlanTile>
      </div>
      {(() => { const holiday = nycHolidayFor(request.date); return holiday && <p role="note" className={`mt-2 flex items-start gap-1.5 rounded-xl px-3 py-2 text-[11px] leading-4 ${holiday.severity === "closures" ? "bg-rust/10 text-rust" : "bg-[#fffaf0] text-[#8a5a16]"}`}><CalendarDays className="mt-px size-3.5 shrink-0" /><span><strong>{holiday.name}.</strong> {holiday.severity === "closures" ? "Many places close or keep holiday hours — Wayly's hours are regular weekly hours." : "Some places keep holiday hours."}</span></p>; })()}

      <SectionCard className="space-y-3 p-3.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[13px] font-semibold text-ink"><WalletCards className="size-[17px] text-pine" />Total budget</span>
          <span className="flex items-baseline gap-1 text-pine"><span className="text-[15px] font-extrabold">$</span><input aria-label="Total budget in US dollars" type="number" min="0" max="10000" value={request.totalBudgetUsd} onChange={(event) => setRequest((current) => ({ ...current, totalBudgetUsd: clampNumber(event.target.value, 0, 10_000, current.totalBudgetUsd) }))} className="w-14 bg-transparent text-[15px] font-extrabold outline-none" /><span className="text-xs font-medium text-muted-ink">total</span></span>
        </div>
        <input aria-label="Total budget slider" type="range" min="0" max={BUDGET_SLIDER_MAX} step="10" value={Math.min(request.totalBudgetUsd, BUDGET_SLIDER_MAX)} onChange={(event) => setRequest((current) => ({ ...current, totalBudgetUsd: Number(event.target.value) }))} className="wayly-range w-full" style={{ ["--fill" as string]: fill }} />
        <div className="flex justify-between text-[11px] font-medium text-muted-ink"><span>$0</span><span>$250</span><span>$500</span><span>$750</span><span>$1,000+</span></div>
      </SectionCard>

      <SectionCard className="p-3.5">
        <label className="flex items-center gap-1.5 text-[13px] font-bold text-ink" htmlFor="trip-intent"><Sparkles className="size-4 text-pine" />Anything specific?</label>
        <HashtagInput id="trip-intent" value={request.intentText} onChange={(intentText) => setRequest((current) => ({ ...current, intentText }))} maxLength={300} placeholder="See MoMA and Central Park" />
        <p className="text-right text-[10px] text-muted-ink">{request.intentText.length} / 300</p>
      </SectionCard>

      <SectionCard className="overflow-hidden">{(["transport", "dining", "weather", "accessibility"] as const).map((key) => <button key={key} type="button" onClick={() => openPreference(key)} className="flex min-h-[52px] w-full items-center justify-between border-b border-line px-3.5 text-left last:border-0"><span className="text-[13px] font-semibold text-ink">{preferences[key].title}</span><span className="flex items-center gap-1 text-xs font-medium text-muted-ink">{preferenceText(request, key)}<ChevronRight className="size-4" /></span></button>)}</SectionCard>

      <Button size="lg" onClick={onGenerate} className="h-14 w-full rounded-[18px] bg-pine text-base font-bold shadow-cta hover:bg-pine-dark"><Sparkles className="size-[18px]" />Create my plan</Button>
      <p className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted-ink"><ShieldCheck className="size-3.5 text-pine" />Catalog places are source-linked; live listings are labeled if used</p>

      <div className="pt-5"><div className="mb-3 flex items-end justify-between"><div><p className="text-[11px] font-bold uppercase tracking-[0.1em] text-rust">Looking for ideas?</p><h2 className="mt-0.5 text-[19px] font-extrabold text-ink">Explore NYC places</h2></div><button type="button" onClick={onExplore} className="flex items-center gap-1 text-xs font-bold text-pine">View all<ChevronRight className="size-4" /></button></div><div className="flex gap-3 overflow-x-auto pb-2">{publishedPlaces.slice(0, 4).map((place) => <button key={place.id} type="button" onClick={() => onExplorePlace(place.id)} className="w-[156px] shrink-0 overflow-hidden rounded-[20px] border border-line bg-white text-left shadow-card"><PlaceImage place={place} width={320} className="relative h-[112px] w-full" /><span className="block px-3 py-2.5"><strong className="line-clamp-2 min-h-10 text-[13px] font-bold leading-5 text-ink">{place.name}</strong><span className="mt-1 flex items-center gap-1 truncate text-[11px] text-muted-ink"><MapPin className="size-3 shrink-0" />{place.neighborhood}</span></span></button>)}</div></div>
    </section>
  </div>;
}

/* ---------- 02 — Itinerary (Figma: 02 — Itinerary) ---------- */

function ItineraryScreen({ itinerary, previousItinerary, plannedPlaces, mode, intentParse, request, legacySavedPlan, selectedTransport, onBack, onOpenDetail, onOpenTransport, onAdjust, onPreferIndoor, onSave, saved, saving, onFeedback, onClearChange, showToast }: { itinerary: Itinerary; previousItinerary: Itinerary | null; plannedPlaces: NycPlace[]; mode: PlanMode | null; intentParse: IntentParse | null; request: PlanRequest; legacySavedPlan: boolean; selectedTransport: Record<string, TransportMode>; onBack: () => void; onOpenDetail: (index: number) => void; onOpenTransport: (segment: TransportSegment) => void; onAdjust: (action?: AdjustmentAction, targetStopId?: string) => void; onPreferIndoor: () => void; onSave: () => void; saved: boolean; saving: boolean; onFeedback: () => void; onClearChange: () => void; showToast: (value: string) => void }) {
  const [showWeatherDetails, setShowWeatherDetails] = useState(false);
  const previousIds = new Set(previousItinerary?.stops.map((stop) => stop.placeId) ?? []);
  const unknownHoursIndex = itinerary.stops.findIndex((stop) => stop.hoursStatus === "unknown");
  const unknownHoursCount = itinerary.stops.filter((stop) => stop.hoursStatus === "unknown").length;
  const unavailableIndex = itinerary.stops.findIndex((stop) => stop.dataOrigin === "curated" && !publishedPlaces.some((place) => place.id === stop.placeId));
  const unavailableCount = itinerary.stops.filter((stop) => stop.dataOrigin === "curated" && !publishedPlaces.some((place) => place.id === stop.placeId)).length;
  const outdoorIndex = itinerary.stops.findIndex((stop) => placeSetting(stop.place) === "outdoor");
  const outdoorCount = itinerary.weather?.wet ? itinerary.stops.filter((stop) => placeSetting(stop.place) === "outdoor").length : 0;
  const openingDelayWarning = itinerary.warnings.find((warning) => warning.startsWith("The day starts at ") && warning.endsWith(" opens."));
  const holiday = legacySavedPlan ? null : nycHolidayFor(request.date);
  const noticeCount = Number(Boolean(holiday)) + Number(legacySavedPlan) + Number(unavailableCount > 0) + Number(Boolean(openingDelayWarning)) + Number(unknownHoursCount > 0) + Number(outdoorCount > 0) + Number(!legacySavedPlan && !itinerary.weather && request.weatherPreference !== "ignore");
  return <div className="pb-28">
    {/* Live map (Leaflet) sits behind the sheet */}
    <div className="sticky top-0 isolate z-0 h-[320px]">
      <RouteMapClient places={plannedPlaces} route={itinerary.routeGeometry?.coordinates} className="wayly-map-sheet size-full bg-sage" topInset={100} bottomInset={100} />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 pt-[max(14px,env(safe-area-inset-top))]">
        <span className="pointer-events-auto"><FloatingButton label="Back to planner" onClick={onBack}><ChevronLeft className="size-5" /></FloatingButton></span>
        <span className="pointer-events-auto flex gap-2.5"><FloatingButton label={saved ? "Plan saved" : saving ? "Saving plan" : "Save plan"} onClick={onSave}>{saving ? <Loader2 className="size-[18px] animate-spin" /> : saved ? <BookmarkCheck className="size-[18px] text-pine" /> : <Bookmark className="size-[18px]" />}</FloatingButton><FloatingButton label="Share itinerary" onClick={() => legacySavedPlan ? showToast("This older plan has no saved travel date. Create a new plan before sharing the full itinerary.") : unavailableCount > 0 ? showToast("This route includes a stop no longer recommended. Replace it before sharing.") : void shareContent(buildItineraryShareText(itinerary, { date: request.date, partySize: request.partySize }), showToast, "Itinerary copied")}><Share className="size-[18px]" /></FloatingButton></span>
      </div>
      {noticeCount > 0 && <button type="button" onClick={() => document.getElementById("trip-notices")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="absolute bottom-12 left-4 z-10 rounded-[14px] bg-[#fffaf0] px-3 py-2 text-xs font-bold text-[#8a5a16] shadow-float"><AlertTriangle className="mr-1 inline size-3.5" />{noticeCount} {noticeCount === 1 ? "thing" : "things"} to check</button>}
      <span className="absolute bottom-12 right-4 z-10 inline-flex max-w-[62%] items-center gap-2 rounded-[14px] bg-white px-3 py-2 text-xs font-semibold text-ink shadow-float"><Route className="size-4 shrink-0 text-pine" /><span className="truncate">{travelSummary(itinerary)}</span></span>
    </div>

    <section className="relative z-10 -mt-8 rounded-t-[28px] bg-soft px-5 pb-6 pt-2.5 shadow-sheet">
      <div className="mx-auto h-[5px] w-10 rounded-full bg-line" />
      {previousItinerary && <div className="mt-4 rounded-2xl border border-pine/25 bg-sel p-3.5"><p className="flex items-center gap-1.5 text-sm font-bold text-pine"><Check className="size-4" />Your itinerary was updated</p><p className="mt-1 text-xs leading-5 text-[#4a6b63]">Highlighted stops changed; unaffected stops are kept when possible.</p><button type="button" onClick={onClearChange} className="mt-2 text-xs font-bold text-pine">Dismiss</button></div>}
      <div className="mt-4 flex items-start justify-between gap-3">
        <div><p className="text-[11px] font-bold tracking-[0.08em] text-rust">{legacySavedPlan ? "SAVED ROUTE · DATE NOT RECORDED" : `YOUR ROUTE · ${formatShortDate(request.date).toUpperCase()}`}</p><h1 className="mt-0.5 text-[22px] font-extrabold leading-7 tracking-[-0.02em] text-ink">{routeTitle(itinerary)}</h1><p className="mt-1 text-[13px] font-semibold text-muted-ink">{itinerary.stops.length} {itinerary.stops.length === 1 ? "stop" : "stops"} · {legacySavedPlan ? "time not recorded" : `${hoursFor(request)} hours`} · {legacySavedPlan ? `~$${itinerary.estimatedTotalSpendUsd.max} est.` : `$${itinerary.estimatedTotalSpendUsd.max} of $${request.totalBudgetUsd}`}</p></div>
        <button type="button" onClick={() => onAdjust("replace")} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-pine px-3.5 text-[13px] font-bold text-white shadow-cta"><SlidersHorizontal className="size-4" />Adjust route</button>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {mode === "ai_structured" && <span className="inline-flex items-center gap-1 rounded-full bg-pine px-2.5 py-1 text-[11px] font-bold text-white"><Sparkles className="size-3" />AI-picked route</span>}
        {itinerary.stops.some((stop) => stop.dataOrigin === "realtime_geoapify") && <span className="inline-flex items-center gap-1 rounded-full bg-rust/10 px-2.5 py-1 text-[11px] font-bold text-rust"><Info className="size-3" />Includes live listings</span>}
        {itinerary.weather && <button type="button" onClick={() => setShowWeatherDetails((shown) => !shown)} aria-expanded={showWeatherDetails} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${itinerary.weather.wet ? "bg-[#e6eef8] text-[#1d4f8f]" : "bg-sage text-muted-ink"}`}>{weatherChipText(itinerary.weather)}<ChevronDown className="size-3" /></button>}
      </div>
      {showWeatherDetails && itinerary.weather && <div className="mt-2 rounded-2xl border border-line bg-white p-3 text-xs leading-5 text-muted-ink"><p>{itinerary.weather.note}</p><p className="mt-1">Checked {new Date(itinerary.weather.fetchedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. {request.weatherPreference === "ignore" ? "Weather did not change this route." : "Weather may change before your trip."}</p>{!legacySavedPlan && request.weatherPreference !== "prefer_indoor" && <button type="button" onClick={onPreferIndoor} className="mt-2 font-bold text-pine">Re-plan with indoor stops →</button>}</div>}
      <div id="trip-notices" className="scroll-mt-20">
      {holiday && <div className={`mt-3 rounded-2xl border p-3 text-xs leading-5 ${holiday.severity === "closures" ? "border-rust/30 bg-rust/10 text-rust" : "border-[#f2deb7] bg-[#fffaf0] text-[#8a5a16]"}`}><p className="font-bold"><CalendarDays className="mr-1 inline size-3.5" />{holiday.name} · {formatShortDate(request.date)}</p><p className="mt-0.5">{holiday.note}</p></div>}
      {legacySavedPlan && <div className="mt-3 rounded-2xl border border-[#f2deb7] bg-[#fffaf0] p-3 text-xs leading-5 text-[#8a5a16]">This older saved plan does not include its travel date, party size or budget. You can view its stops and cost estimates, but confirm trip details and create a new plan before sharing or adjusting it.</div>}
      {unavailableCount > 0 && <button type="button" onClick={() => onOpenDetail(unavailableIndex)} className="mt-3 block w-full rounded-2xl border border-rust/30 bg-rust/10 p-3 text-left text-xs font-semibold leading-5 text-rust">{unavailableCount} {unavailableCount === 1 ? "stop is" : "stops are"} no longer recommended in the current catalog. Check its source and replace it before travel →</button>}
      {!legacySavedPlan && (openingDelayWarning || unknownHoursCount > 0 || outdoorCount > 0 || (!itinerary.weather && request.weatherPreference !== "ignore")) && <div className="mt-3 space-y-2 rounded-2xl border border-[#f2deb7] bg-[#fffaf0] p-3 text-xs leading-5 text-[#8a5a16]">
        {openingDelayWarning && <button type="button" onClick={() => onOpenDetail(0)} className="block w-full text-left font-semibold">{openingDelayWarning} View first stop →</button>}
        {unknownHoursCount > 0 && <button type="button" onClick={() => onOpenDetail(unknownHoursIndex)} className="block w-full text-left font-semibold">{unknownHoursCount} {unknownHoursCount === 1 ? "stop has" : "stops have"} unverified hours · check before travel →</button>}
        {outdoorCount > 0 && <div className="flex items-center justify-between gap-2"><button type="button" onClick={() => onOpenDetail(outdoorIndex)} className="text-left font-semibold">Wet forecast · {outdoorCount} outdoor {outdoorCount === 1 ? "stop" : "stops"} →</button><button type="button" onClick={onPreferIndoor} className="shrink-0 font-bold text-pine">Plan indoors</button></div>}
        {!itinerary.weather && request.weatherPreference !== "ignore" && <p>Weather forecast was not used for this route. {request.weatherPreference === "prefer_indoor" ? "Your indoor preference still applied." : "Check again closer to your trip."}</p>}
      </div>}
      </div>
      {intentParse && intentParse.detectedSignals.length > 0 && <p className="mt-2 text-xs leading-5 text-muted-ink">{intentParse.note}</p>}

      <div className="mt-3.5">{itinerary.stops.map((stop, index) => { const place = stop.place; const changed = Boolean(previousItinerary && !previousIds.has(stop.placeId)); const segment = itinerary.transportSegments[index]; return <div key={stop.id}>
        <StopRow stop={stop} place={place} index={index} highlighted={index === 0 || changed} changed={changed} onClick={() => onOpenDetail(index)} />
        {stop.hoursStatus === "unknown" && <div className="flex items-center justify-end gap-3 px-2 pb-1 pt-1 text-[11px]"><span className="mr-auto font-semibold text-[#8a5a16]">Hours need a check</span><a href={stop.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-bold text-pine">View source</a>{!legacySavedPlan && <button type="button" onClick={() => onAdjust("replace", stop.id)} className="font-bold text-pine">Swap stop</button>}</div>}
        {segment && <LegConnector segment={segment} selectedMode={selectedTransport[segment.toStopId] ?? segment.recommendedMode} onOpen={() => onOpenTransport(segment)} />}
      </div>; })}</div>
      <WholeRouteLink itinerary={itinerary} />

      <div className="mt-4 rounded-2xl bg-sel p-3.5"><p className="flex items-center gap-1.5 text-xs font-bold text-pine"><ShieldCheck className="size-4" />Evidence and planning boundary</p><p className="mt-1.5 text-[11px] leading-5 text-[#4a6b63]">{itinerary.warnings.join(" ")}</p><p className="mt-1.5 text-[10px] text-muted-ink">{mode === "ai_structured" ? "AI-picked from a code-checked shortlist" : "Rule-based route"} · {itinerary.version}</p></div>
      <div className="mt-4 grid grid-cols-2 gap-2"><Button variant="outline" onClick={onSave} disabled={saving} className={`h-11 rounded-2xl border-line ${saved ? "bg-sel text-pine" : "bg-white text-pine"}`}>{saving ? <Loader2 className="animate-spin" /> : saved ? <Check /> : <Bookmark />}{saved ? "Saved" : "Save plan"}</Button><Button variant="outline" onClick={onFeedback} className="h-11 rounded-2xl border-line bg-white text-ink"><Star />Rate itinerary</Button></div>
    </section>
  </div>;
}

function StopRow({ stop, place, index, highlighted, changed, onClick }: { stop: ItineraryStop; place: NycPlace; index: number; highlighted: boolean; changed: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`flex w-full items-center gap-3 rounded-[20px] border p-2.5 pr-3.5 text-left shadow-card ${highlighted ? "border-pine/35 bg-sel" : "border-line bg-white"}`}>
    <span className="relative size-[72px] shrink-0 overflow-hidden rounded-[14px] bg-sage">
      <PlaceImage place={place} width={240} className="absolute inset-0" />
      <span className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-rust text-xs font-bold text-white ring-2 ring-white">{index + 1}</span>
    </span>
    <span className="min-w-0 flex-1">
      <strong className="block truncate text-[15px] font-bold text-ink">{place.name}</strong>
      <span className="mt-1 flex items-center gap-1 truncate text-xs font-medium text-muted-ink"><MapPin className="size-3.5 shrink-0" />{place.neighborhood}</span>
      <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs"><span className="flex items-center gap-1 font-semibold text-pine"><Clock3 className="size-3.5" />{formatTimeRange(stop.time, stop.durationMinutes)}</span><span className="font-medium text-muted-ink">{stop.expectedSpendUsd ? `${stop.spendEstimated ? "~" : ""}$${stop.expectedSpendUsd}` : "Free"}</span>{stop.dataOrigin === "realtime_geoapify" && <span className="rounded-full bg-rust/10 px-2 py-0.5 text-[10px] font-bold text-rust">Live listing</span>}{changed && <span className="rounded-full bg-rust/10 px-2 py-0.5 text-[10px] font-bold text-rust">Updated</span>}{stop.hoursStatus === "unknown" && <span className="rounded-full bg-[#fff4df] px-2 py-0.5 text-[10px] font-bold text-[#8a5a16]">Hours not verified</span>}{isAgeRestricted(place) && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-[10px] font-bold text-ink">21+</span>}</span>
    </span>
    <ChevronRight className="size-[18px] shrink-0 text-muted-ink" />
  </button>;
}

/** Whole day as one Google Maps route; Google caps waypoints at 9, so very long days drop the extra middle stops. */
function WholeRouteLink({ itinerary, className = "mt-3" }: { itinerary: Itinerary; className?: string }) {
  if (itinerary.stops.some((stop) => stop.dataOrigin === "curated" && !publishedPlaces.some((place) => place.id === stop.placeId))) return <p className={`${className} rounded-2xl border border-rust/25 bg-rust/10 p-3 text-xs leading-5 text-rust`}>Whole-route map link unavailable: this saved route includes a stop no longer recommended. Check or replace it before traveling.</p>;
  const href = itineraryRouteUrl(itinerary);
  if (!href) return null;
  const dropped = Math.max(0, itinerary.stops.length - 11); // origin + 9 waypoints + destination
  return <a href={href} target="_blank" rel="noopener noreferrer" className={`${className} flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-line bg-white px-3 text-[13px] font-bold text-pine`}><Route className="size-4" />Open whole route in Google Maps{dropped > 0 ? ` (${dropped} stops omitted)` : ""}<ExternalLink className="size-3.5" /></a>;
}

function LegConnector({ segment, selectedMode, onOpen }: { segment: TransportSegment; selectedMode: TransportMode; onOpen: () => void }) {
  return <div className="flex items-center gap-2.5 py-1.5 pl-[46px] pr-1">
    <span className="h-7 border-l-2 border-dashed border-line" />
    <span className="flex flex-1 items-center gap-1.5 text-xs font-medium text-muted-ink"><TransportIcon mode={selectedMode} className="size-3.5 text-pine" />{transportLabel(selectedMode)} · {segment.estimatedMinutes.min}–{segment.estimatedMinutes.max} min</span>
    <button type="button" onClick={onOpen} className="min-h-8 rounded-lg px-2 text-xs font-bold text-pine hover:bg-sel">Options</button>
  </div>;
}

/* ---------- 03 — Stop detail (Figma: 03 — Stop detail) ---------- */

function StopDetailScreen({ itinerary, index, date, selectedTransport, onBack, onSave, onSwap, onOpenTransport, showToast }: { itinerary: Itinerary; index: number; date: string | null; selectedTransport: Record<string, TransportMode>; onBack: () => void; onSave: () => void; onSwap?: (stopId: string) => void; onOpenTransport: (segment: TransportSegment) => void; showToast: (value: string) => void }) {
  const stop = itinerary.stops[index]; const place = stop.place;
  const unavailable = stop.dataOrigin === "curated" && !publishedPlaces.some((item) => item.id === stop.placeId);
  const heroImage = usePlaceImage(place, 1000);
  if (!place) return null;
  const nextLeg = itinerary.transportSegments[index];
  const arrivingLeg = itinerary.transportSegments[index - 1];
  const category = categoryLabel[place.interests[0]] ?? place.interests[0];
  const holiday = date ? nycHolidayFor(date) : null;
  const dayHours = date ? intervalsFor(place, date) : null;
  const lastClose = dayHours?.length ? dayHours[dayHours.length - 1].close : null;
  const hoursFact = holiday?.severity === "closures" ? { value: "Holiday", label: "Check hours" } : dayHours === null ? { value: "Check", label: "Hours unverified" } : !lastClose ? { value: "Closed", label: "That day" } : { value: formatClock(lastClose === "24:00" ? "00:00" : lastClose).replace(":00 ", " "), label: "Closes" };
  const rows: Array<{ icon: typeof MapPin; title: string; body: string; href?: string }> = [
    { icon: stop.reasonSource === "ai" ? Sparkles : FileText, title: stop.reasonSource === "ai" ? "Why it's on your route · AI" : "Why it's on your route", body: stop.reason },
    ...(stop.hoursNote ? [{ icon: Clock3, title: holiday ? `Opening hours · ${holiday.name}` : stop.hoursStatus === "within_hours" ? "Opening hours · verified" : "Opening hours", body: `${twelveHourText(stop.hoursNote)}${holiday ? " — regular hours; holiday hours may differ, check the source." : ""}`, href: stop.hoursStatus === "within_hours" ? place.hoursSourceUrl : undefined }] : []),
    { icon: Info, title: "Access note", body: place.accessNote },
    { icon: Tag, title: "Budget note", body: place.priceNote },
    { icon: ExternalLink, title: `Source · ${place.sourceName}`, body: `${hostname(place.sourceUrl)} · ${place.dataOrigin === "realtime_geoapify" ? "retrieved" : "reviewed"} ${place.reviewedOn}`, href: place.sourceUrl },
  ];
  return <div className="pb-32">
    <div className="relative h-[330px] overflow-hidden bg-sage">
      <PlaceImageView state={heroImage} category={place.interests[0]} alt={`${place.name} preview`} className="absolute inset-0" />
      <div className="absolute inset-x-0 top-0 h-[150px] bg-gradient-to-b from-ink/55 to-transparent" />
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[max(14px,env(safe-area-inset-top))]">
        <FloatingButton label="Back" onClick={onBack}><ChevronLeft className="size-5" /></FloatingButton>
        <div className="flex gap-2.5"><FloatingButton label="Save" onClick={onSave}><Bookmark className="size-[18px]" /></FloatingButton><FloatingButton label="Share" onClick={() => unavailable ? showToast("This stop is no longer recommended. Check its current status before sharing.") : void shareContent(buildStopShareText(stop, { endTime: addMinutes(stop.time, stop.durationMinutes) }), showToast, "Stop copied")}><Share className="size-[18px]" /></FloatingButton></div>
      </div>
      {heroImage.image && <a href={heroImage.image.creditUrl} target="_blank" rel="noreferrer" className="absolute bottom-11 right-4 rounded-full bg-ink/55 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">Image credit</a>}
    </div>
    <section className="relative -mt-7 space-y-3.5 rounded-t-[28px] bg-soft px-5 pt-[22px] shadow-sheet">
      <p className="flex items-center gap-2 text-[11px] font-bold tracking-[0.08em] text-rust"><span className="grid size-6 place-items-center rounded-full bg-rust text-xs tracking-normal text-white">{index + 1}</span>STOP {index + 1} OF {itinerary.stops.length} · {category.toUpperCase()}</p>
      <h1 className="text-[26px] font-extrabold leading-[31px] tracking-[-0.02em] text-ink">{place.name}</h1>
      <div className="flex flex-wrap gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-2.5 py-2 text-xs font-semibold text-ink"><MapPin className="size-3.5 text-pine" />{place.neighborhood}</span>
        <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-2.5 py-2 text-xs font-semibold text-ink"><Clock3 className="size-3.5 text-pine" />{formatTimeRange(stop.time, stop.durationMinutes)}</span>
        {isAgeRestricted(place) && <span className="inline-flex items-center gap-1.5 rounded-xl border border-ink/15 bg-ink/5 px-2.5 py-2 text-xs font-bold text-ink">21+ · bring ID</span>}
      </div>
      <div className="grid grid-cols-4 gap-2">
        <Fact icon={Clock3} value={`${stop.durationMinutes}m`} label="Visit" />
        <Fact icon={WalletCards} value={stop.expectedSpendUsd ? `~$${stop.expectedSpendUsd}` : "Free"} label={stop.expectedSpendUsd ? "Est. spend" : "Admission"} />
        <Fact icon={nextLeg ? Footprints : Check} value={nextLeg ? `${nextLeg.estimatedMinutes.min}–${nextLeg.estimatedMinutes.max}m` : "End"} label={nextLeg ? "Next leg" : "Last stop"} />
        <Fact icon={Clock3} value={hoursFact.value} label={hoursFact.label} />
      </div>
      <div className="overflow-hidden rounded-[20px] border border-line bg-white">{rows.map(({ icon: Icon, title, body, href }) => { const inner = <><span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-sage text-pine"><Icon className="size-[17px]" /></span><span className="min-w-0 flex-1"><strong className="block text-sm font-bold text-ink">{title}</strong><span className="mt-0.5 block text-xs leading-[18px] text-muted-ink">{body}</span></span>{href && <ChevronRight className="size-4 shrink-0 text-muted-ink" />}</>; return href ? <a key={title} href={href} target="_blank" rel="noreferrer" className="flex items-center gap-3 border-b border-line px-3.5 py-3 last:border-0">{inner}</a> : <div key={title} className="flex items-center gap-3 border-b border-line px-3.5 py-3 last:border-0">{inner}</div>; })}</div>
      {stop.dataOrigin === "realtime_geoapify" && <div className="rounded-2xl border border-rust/25 bg-rust/5 p-3.5 text-xs leading-5 text-rust"><Info className="mr-1 inline size-3.5" />Live map listing from OpenStreetMap. Wayly hasn&apos;t reviewed it{stop.spendEstimated ? ", and its spend is a category estimate" : ""} — confirm before you go.</div>}
      <div className="rounded-2xl border border-[#f2deb7] bg-[#fffaf0] p-3.5 text-xs leading-5 text-[#8a5a16]"><AlertTriangle className="mr-1 inline size-3.5" />Hours, reservations, tickets, and on-site conditions are not live. Check the source on the day of travel.</div>
    </section>
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-5 pb-[max(18px,env(safe-area-inset-bottom))] pt-3 backdrop-blur"><div className="mx-auto flex max-w-[350px] gap-2.5">
      {arrivingLeg
        ? <button type="button" onClick={() => onOpenTransport(arrivingLeg)} className="flex h-14 flex-1 items-center justify-center gap-1.5 rounded-[18px] bg-pine px-2 text-sm font-bold text-white"><TransportIcon mode={selectedTransport[arrivingLeg.toStopId] ?? arrivingLeg.recommendedMode} className="size-4" />Directions here</button>
        : <a href={googleMapsFromCurrentLocationUrl({ latitude: place.latitude, longitude: place.longitude })} target="_blank" rel="noopener noreferrer" className="flex h-14 flex-1 items-center justify-center gap-1.5 rounded-[18px] bg-pine px-2 text-sm font-bold text-white"><Navigation className="size-4" />Navigate here</a>}
      {onSwap ? <Button size="lg" variant="outline" onClick={() => onSwap(stop.id)} className="h-14 flex-1 rounded-[18px] border-line bg-white text-sm font-bold text-pine"><RefreshCw className="size-4" />Swap this stop</Button>
        : <Button size="lg" variant="outline" onClick={onBack} className="h-14 flex-1 rounded-[18px] border-line bg-white text-sm font-bold text-pine"><ArrowLeft className="size-4" />Back to itinerary</Button>}
    </div></div>
  </div>;
}

function Fact({ icon: Icon, value, label }: { icon: typeof MapPin; value: string; label: string }) {
  return <span className="flex flex-col items-center gap-1 rounded-2xl bg-sel px-1 py-2.5 text-center"><Icon className="size-[18px] text-pine" /><strong className="text-sm font-extrabold text-ink">{value}</strong><small className="text-[10px] font-medium text-muted-ink">{label}</small></span>;
}

/* ---------- 04 — Budget & sources (Figma: 04 — Budget & sources) ---------- */

function BudgetSourcesScreen({ itinerary, request, legacySavedPlan, focus, avatar, onProfile, onPlan, onOpenDetail }: { itinerary: Itinerary | null; request: PlanRequest; legacySavedPlan: boolean; focus: "budget" | "sources"; avatar: string | null; onProfile: () => void; onPlan: () => void; onOpenDetail: (index: number) => void }) {
  const sourcesRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focus === "sources") sourcesRef.current?.scrollIntoView({ block: "start" }); }, [focus]);
  const header = <div className="flex items-end justify-between px-5 pt-[max(18px,env(safe-area-inset-top))]"><div><p className="text-[13px] font-semibold text-muted-ink">{legacySavedPlan ? "Saved route" : `${formatShortDate(request.date)} · ${request.partySize} ${request.partySize === 1 ? "adult" : "adults"}`}</p><h1 className="text-[30px] font-extrabold tracking-[-0.02em] text-ink">Costs & sources</h1></div><AvatarBubble avatar={avatar} onClick={onProfile} className={`mb-1 size-[38px] ${avatar ? "" : "!bg-sel"}`} /></div>;
  if (!itinerary) return <div className="pb-28">{header}<div className="mx-5 mt-6 rounded-3xl bg-white p-6 text-center shadow-card"><div className="mx-auto grid size-14 place-items-center rounded-2xl bg-sel text-pine"><ChartPie className="size-7" /></div><p className="mt-4 text-base font-bold text-ink">No plan yet</p><p className="mt-1 text-sm leading-6 text-muted-ink">Create a plan to see its budget breakdown and every linked source.</p><Button onClick={onPlan} className="mt-4 h-11 rounded-2xl bg-pine px-5 hover:bg-pine-dark"><Sparkles />Create my plan</Button></div></div>;

  const transportCost = itinerary.transportSegments.reduce((total, segment) => total + (segment.estimatedCostUsd ? (segment.estimatedCostUsd.min + segment.estimatedCostUsd.max) / 2 : 0), 0);
  const slices = [
    ...itinerary.stops.map((stop, index) => ({ label: `${index + 1}. ${stop.name.replace(/\s*\([^)]*\)\s*$/, "")}`, value: stop.expectedSpendUsd, estimated: stop.spendEstimated, color: chartColors[index % chartColors.length] })),
    { label: itinerary.transportSegments.length && itinerary.transportSegments.every((segment) => segment.recommendedMode === "walk") ? "Walking" : "Transit & taxis", value: Math.round(transportCost), estimated: true, color: chartColors[5], zeroLabel: "$0" },
  ];
  const total = itinerary.estimatedTotalSpendUsd.max;
  const remaining = legacySavedPlan ? null : request.totalBudgetUsd - total;
  const chartTotal = slices.reduce((sum, slice) => sum + slice.value, 0);
  const radius = 52; const circumference = 2 * Math.PI * radius; let offset = 0;

  const budgetCard = <div className="rounded-3xl bg-white p-[18px] shadow-card">
    <div className="flex items-center gap-5">
      <div className="relative size-32 shrink-0">
        <svg viewBox="0 0 128 128" className="size-32 -rotate-90" aria-hidden="true">
          <circle cx="64" cy="64" r={radius} fill="none" stroke="#edf3ed" strokeWidth="18" />
          {chartTotal > 0 && slices.filter((slice) => slice.value > 0).map((slice) => { const length = (slice.value / chartTotal) * circumference; const gap = 2; const dash = Math.max(0, length - gap); const element = <circle key={slice.label} cx="64" cy="64" r={radius} fill="none" stroke={slice.color} strokeWidth="18" strokeDasharray={`${dash} ${circumference - dash}`} strokeDashoffset={-offset} />; offset += length; return element; })}
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center"><strong className="text-[22px] font-extrabold leading-none text-ink">${total}</strong><small className="mt-1 text-[11px] font-medium text-muted-ink">{legacySavedPlan ? "estimated total" : `of $${request.totalBudgetUsd}`}</small></div>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">{slices.map((slice) => <li key={slice.label} className="flex items-center gap-2 text-[13px]"><span className="size-2.5 shrink-0 rounded-full" style={{ background: slice.color }} /><span className="line-clamp-2 min-w-0 flex-1 font-medium leading-4 text-ink" title={slice.label}>{slice.label}</span><span className="font-bold text-ink">{slice.value ? `${slice.estimated ? "~" : ""}$${slice.value}` : ("zeroLabel" in slice && slice.zeroLabel) || "Free"}</span></li>)}</ul>
    </div>
    {remaining !== null && <><div className="mt-4 h-2 overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full ${remaining >= 0 ? "bg-pine" : "bg-rust"}`} style={{ width: `${Math.min(100, request.totalBudgetUsd ? (total / request.totalBudgetUsd) * 100 : 100)}%` }} /></div>
    <p className={`mt-2 flex items-center gap-1.5 text-[13px] font-semibold ${remaining >= 0 ? "text-pine" : "text-rust"}`}>{remaining >= 0 ? <CircleCheck className="size-4" /> : <CircleAlert className="size-4" />}{remaining >= 0 ? `$${remaining} left — you're under budget` : `$${-remaining} over the trip budget`}</p></>}
    <p className="mt-1 text-[11px] text-muted-ink">Estimate range ${itinerary.estimatedTotalSpendUsd.min}–${itinerary.estimatedTotalSpendUsd.max}; planning allowances, not live prices.</p>
  </div>;

  const sourcesList = <div ref={sourcesRef} className="scroll-mt-4">
    <div className="flex items-center justify-between pb-2.5 pt-1"><h2 className="text-[19px] font-extrabold tracking-[-0.01em] text-ink">Sources</h2><span className="text-[13px] font-semibold text-muted-ink">{itinerary.stops.length} linked</span></div>
    <div className="overflow-hidden rounded-[20px] bg-white shadow-card">{itinerary.stops.map((stop, index) => { const place = stop.place; return <div key={stop.id} className="flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-0">
      <button type="button" onClick={() => onOpenDetail(index)} aria-label={`Open ${stop.name}`} className="relative size-[52px] shrink-0 overflow-hidden rounded-xl bg-sage"><PlaceImage place={place} width={160} className="absolute inset-0" /></button>
      <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-bold text-ink">{stop.sourceName}</strong><span className="mt-0.5 block truncate text-xs font-medium text-muted-ink">{hostname(stop.sourceUrl)} · Stop {index + 1}{stop.dataOrigin === "realtime_geoapify" ? " · live listing" : ""}</span></span>
      <a href={stop.sourceUrl} target="_blank" rel="noreferrer" aria-label={`Open source for ${stop.name}`} className="grid size-9 place-items-center rounded-full text-pine hover:bg-sel"><ExternalLink className="size-[17px]" /></a>
    </div>; })}</div>
  </div>;

  return <div className="space-y-3 pb-28">
    {header}
    <div className="space-y-3 px-5">
      {focus === "sources" ? <>{sourcesList}{budgetCard}</> : <>{budgetCard}{sourcesList}</>}
      <div className="flex gap-2.5 rounded-2xl bg-sel px-3.5 py-3 text-xs font-medium leading-[17px] text-pine"><Info className="mt-px size-4 shrink-0" />Wayly links published sources. Hours and prices can change — check before you go.</div>
    </div>
  </div>;
}

const LOADING_STEPS = [
  { label: "Reading your request", detail: "Places, areas and #tags you wrote" },
  { label: "Checking date, budget and hours", detail: "Finding places that fit your trip" },
  { label: "Building a checked route", detail: "Estimating travel time and stop order" },
] as const;

function LoadingScreen({ request, stage, onCancel }: { request: PlanRequest; stage: number; onCancel: () => void }) {
  const tags = parseHashtags(request.intentText); // only tags the user typed, not saved defaults
  const [animated, setAnimated] = useState({ stage: 0, value: 8 });
  useEffect(() => {
    if (stage >= LOADING_STEPS.length) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) { const timer = window.setTimeout(() => setAnimated({ stage, value: 45 }), 0); return () => window.clearTimeout(timer); }
    const started = performance.now();
    const timer = window.setInterval(() => setAnimated({ stage, value: Math.min(92, 8 + 84 * (1 - Math.exp(-(performance.now() - started) / 4000))) }), 150);
    return () => window.clearInterval(timer);
  }, [stage]);
  return <div className="flex min-h-dvh flex-col bg-[#fcfaf5]"><AppHeader onBack={onCancel} title="Planning" />
    <div className="flex flex-1 flex-col px-6 pb-8 pt-4">
      <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-sel text-pine"><Compass className="size-8 animate-[spin_6s_linear_infinite]" /></div>
      <h1 className="mt-5 text-center text-xl font-extrabold text-ink">Building your NYC day</h1>
      <output className="mt-2 block text-center text-xs leading-5 text-muted-ink">Checking places, timing and costs. Your result will say how the route was made.</output>
      <ol className="mt-6 space-y-2.5">
        {LOADING_STEPS.map((step, index) => {
          const progress = stage > index ? 100 : stage === index ? animated.stage === stage ? animated.value : 8 : 0;
          return <li key={step.label} className="rounded-2xl border border-line bg-white px-4 py-3">
            <div className="flex items-center gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-sel"><span className="size-2 rounded-full bg-pine" /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-ink">{step.label}</span><span className="block text-[11px] text-muted-ink">{index === 0 && tags.length ? tags.map((tag) => `#${categoryLabel[tag]?.toLowerCase() ?? tag}`).join("  ") : step.detail}</span></span></div>
            <progress aria-label={step.label} aria-valuetext={stage > index ? "Complete" : stage === index ? "In progress" : "Waiting"} value={progress} max={100} className="sr-only" />
            <div aria-hidden="true" className="mt-3 h-1.5 overflow-hidden rounded-full bg-sel"><div className="h-full rounded-full bg-pine transition-[width] duration-150 ease-linear motion-reduce:transition-none" style={{ width: `${progress}%` }} /></div>
          </li>;
        })}
      </ol>
      <div className="mt-6 rounded-2xl bg-white p-4 text-xs text-muted-ink shadow-card"><p className="font-semibold text-ink">This trip</p><p className="mt-1.5">{formatDate(request.date)} · around {formatClock(resolveTimeWindowPolicy(request).startTime)} · {hoursFor(request)} hours · {request.partySize} {request.partySize === 1 ? "traveler" : "travelers"} · ${request.totalBudgetUsd} total budget</p>{request.intentText.trim() && <p className="mt-1.5 line-clamp-2 text-ink">“{request.intentText.trim()}”</p>}</div>
    </div>
    <div className="px-5 pb-[max(24px,env(safe-area-inset-bottom))]"><button type="button" onClick={onCancel} className="min-h-11 w-full text-sm text-muted-ink underline-offset-4 hover:underline">Cancel and keep inputs</button></div>
  </div>;
}

function AdjustmentScreen({ itinerary, request, action, targetStopId, candidateId, budget, onBack, onAction, onTarget, onCandidate, onBudget, onSubmit }: { itinerary: Itinerary; request: PlanRequest; action: AdjustmentAction; targetStopId: string | null; candidateId: string | null; budget: number; onBack: () => void; onAction: (value: AdjustmentAction) => void; onTarget: (value: string) => void; onCandidate: (value: string) => void; onBudget: (value: number) => void; onSubmit: () => void }) {
  const target = itinerary.stops.find((stop) => stop.id === targetStopId); const candidates = suggestReplacements(itinerary, target?.id ?? null, request);
  return <div className="min-h-dvh bg-soft"><AppHeader onBack={onBack} title="Adjust itinerary" /><section className="px-5 pb-32"><h1 className="text-[22px] font-bold tracking-[-0.4px] text-[#0d2940]">Make this plan fit better</h1><p className="mt-1 text-xs leading-5 text-[#8a9aa3]">Only change what is necessary; Wayly will preserve other stops when possible.</p><div className="mt-5 grid grid-cols-3 rounded-xl bg-[#edf3ed] p-1">{(["replace", "shorten", "budget"] as const).map((item) => <button key={item} type="button" onClick={() => onAction(item)} className={`min-h-9 rounded-lg text-xs font-semibold ${action === item ? "bg-white text-[#185e56] shadow-sm" : "text-[#58707c]"}`}>{item === "replace" ? "Replace" : item === "shorten" ? "Shorten" : "Budget"}</button>)}</div>
    {action === "replace" && <div className="mt-5"><p className="text-xs font-semibold text-[#3e5563]">Which stop should change?</p><select aria-label="Select a stop to replace" value={target?.id} onChange={(event) => onTarget(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-[#dde3dc] bg-white px-3 text-sm outline-none focus:border-[#185e56]">{itinerary.stops.map((stop) => <option key={stop.id} value={stop.id}>{stop.name}</option>)}</select><p className="mt-4 text-xs font-semibold text-[#3e5563]">Published candidates to consider</p><div className="mt-2 space-y-2">{candidates.map((candidate) => <button key={candidate.id} type="button" onClick={() => onCandidate(candidate.id)} className={`flex w-full overflow-hidden rounded-2xl border text-left ${candidateId === candidate.id ? "border-[#185e56] bg-[#e3f0ea]" : "border-[#dde3dc] bg-white"}`}><PlaceImage place={candidate} width={240} className="relative h-[82px] w-24 shrink-0" /><span className="flex min-w-0 flex-1 items-center justify-between gap-2 p-3"><span><strong className="block text-sm text-[#0d2940]">{candidate.name}</strong><small className="mt-1 block text-[11px] leading-4 text-[#58707c]">Published source · planning allowance ${candidate.planningAllowanceUsd * request.partySize}</small></span>{candidateId === candidate.id && <Check className="size-4 shrink-0 text-[#185e56]" />}</span></button>)}</div><p className="mt-2 text-[10px] leading-4 text-[#8a9aa3]">Candidate cards are a preview; the planner validates the new route against the same published catalog.</p></div>}
    {action === "shorten" && <div className="mt-5 rounded-2xl bg-[#f5f0e6] p-4 text-sm text-[#3e5563]"><strong className="block">Shorten the day</strong><p className="mt-2 text-xs leading-5">Wayly will reduce available time by two hours and choose fewer stops if needed.</p></div>}
    {action === "budget" && <div className="mt-5"><p className="text-xs font-semibold text-[#3e5563]">New total budget</p><div className="mt-2 flex h-14 items-center rounded-2xl border border-[#c9d7cc] bg-[#ffffff] px-4"><WalletCards className="mr-2 size-5 text-[#185e56]" /><span className="mr-1 text-sm">$</span><input aria-label="New total budget in US dollars" type="number" min="0" max="10000" value={budget} onChange={(event) => onBudget(clampNumber(event.target.value, 0, 10_000, budget))} className="w-full bg-transparent text-lg font-semibold outline-none" /></div><p className="mt-2 text-xs leading-5 text-[#8a9aa3]">Previous budget ${request.totalBudgetUsd}. Place allowances and static transport estimates will be checked against the trip total.</p></div>}
    <div className="mt-6 rounded-2xl border border-[#dde3dc] p-4"><p className="text-xs font-semibold text-[#3e5563]">Change preview</p><p className="mt-2 text-sm text-[#0d2940]">{action === "replace" ? `Try replacing ${target?.name ?? "the selected stop"}` : action === "shorten" ? "Reduce stops and shorten the overall pace" : `Total budget $${request.totalBudgetUsd} → $${budget}`}</p><p className="mt-1 text-[11px] leading-5 text-[#8a9aa3]">After submission, Wayly shows the resulting route, budget, and transit changes.</p></div>
  </section><div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#edf3ed] bg-white/95 px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-2 backdrop-blur"><div className="mx-auto max-w-[350px]"><Button size="lg" onClick={onSubmit} className="h-12 w-full rounded-2xl bg-[#185e56] hover:bg-[#124a45]"><RefreshCw />Update itinerary</Button></div></div></div>;
}

function ConstraintScreen({ message, request, onEdit, onIncreaseBudget, onAddHour }: { message: string; request: PlanRequest; onEdit: () => void; onIncreaseBudget: () => void; onAddHour: () => void }) {
  const evidenceLimited = /accessib|vegetarian/i.test(message);
  return <div className="flex min-h-dvh flex-col bg-[#fffdf8]"><AppHeader onBack={onEdit} title="Adjust constraints" /><div className="flex flex-1 flex-col justify-center px-6 pb-20"><div className="grid size-14 place-items-center rounded-2xl bg-[#fff0d9] text-[#b45309]"><AlertTriangle className="size-7" /></div><h1 className="mt-5 text-xl font-bold text-[#0d2940]">These constraints conflict</h1><p className="mt-2 text-sm leading-6 text-[#58707c]">{message}</p><div className="mt-6 rounded-2xl bg-white p-4"><p className="text-xs font-semibold text-[#3e5563]">{evidenceLimited ? "Review this requirement" : "Choose one change to try"}</p><p className="mt-2 text-xs leading-5 text-[#58707c]">{evidenceLimited ? "More time or money cannot verify accessibility or dietary needs. Check venues directly, or edit your request if you choose to." : "We will keep your accessibility and dining requests unless you change them yourself."}</p><p className="mt-3 text-[10px] text-[#8a9aa3]">Current: {hoursFor(request)} hours · ${request.totalBudgetUsd} total budget</p></div></div><div className="space-y-2 px-5 pb-[max(24px,env(safe-area-inset-bottom))]">
    {!evidenceLimited && request.totalBudgetUsd <= 9_975 && <Button size="lg" variant="outline" onClick={onIncreaseBudget} className="h-12 w-full rounded-2xl border-line bg-white text-pine">Increase budget to ${request.totalBudgetUsd + 25}</Button>}
    {!evidenceLimited && hoursFor(request) < 24 && <Button size="lg" variant="outline" onClick={onAddHour} className="h-12 w-full rounded-2xl border-line bg-white text-pine">Allow {hoursFor(request) + 1} hours instead</Button>}
    <Button size="lg" onClick={onEdit} className="h-12 w-full rounded-2xl bg-[#185e56] hover:bg-[#124a45]">Review all trip details</Button>
  </div></div>;
}
function ErrorScreen({ message, onRetry, onEdit }: { message: string; onRetry: () => void; onEdit: () => void }) { return <div className="flex min-h-dvh flex-col bg-[#fffdfd]"><AppHeader onBack={onEdit} title="Something went wrong" /><div className="flex flex-1 flex-col justify-center px-6 pb-20"><div className="grid size-14 place-items-center rounded-2xl bg-[#fff0f0] text-[#b42318]"><CircleAlert className="size-7" /></div><h1 className="mt-5 text-xl font-bold text-[#0d2940]">Planning is unavailable</h1><p className="mt-2 text-sm leading-6 text-[#58707c]">{message}</p></div><div className="space-y-2 px-5 pb-[max(24px,env(safe-area-inset-bottom))]"><Button size="lg" onClick={onRetry} className="h-12 w-full rounded-2xl bg-[#185e56] hover:bg-[#124a45]">Try again</Button><Button variant="ghost" onClick={onEdit} className="h-11 w-full rounded-xl text-[#58707c]">Edit inputs</Button></div></div>; }
function ProfileScreen({ session, avatar, request, savedPlans, favoriteCount, onOpenFavorites, onLoadPlans, onBack, onOpenPlan, planActions, onSaveDefaults, onSaveProfile, onSignOut }: { session: SessionState; avatar: string | null; request: PlanRequest; savedPlans: SavedPlan[] | null; favoriteCount: number; onOpenFavorites: () => void; onLoadPlans: () => void; onBack: () => void; onOpenPlan: (plan: SavedPlan) => void; planActions: SavedPlanActions; onSaveDefaults: (value: SavedPreferences) => Promise<boolean>; onSaveProfile: (name: string, emoji: string | null) => Promise<boolean>; onSignOut: () => void }) {
  const [editorOpen, setEditorOpen] = useState(false);
  const authed = session.status === "authed";
  const needPlans = authed && savedPlans === null;
  useEffect(() => { if (needPlans) onLoadPlans(); }, [needPlans, onLoadPlans]);
  if (session.status !== "authed") return <><AppHeader onBack={onBack} title="Profile" /><section className="px-5 pb-32 pt-3">
    <div className="relative overflow-hidden rounded-3xl">
      <img src={HERO_IMAGE} alt="" className="absolute inset-0 size-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink/90 via-ink/60 to-ink/20" />
      <div className="relative p-5 pt-24 text-white">
        <h1 className="text-[22px] font-extrabold leading-7 tracking-[-0.01em]">Keep every NYC day you plan</h1>
        <p className="mt-1.5 text-xs leading-5 text-white/80">Sign in to save routes, remember your budget and interests, and plan with AI.</p>
      </div>
    </div>
    {session.status === "disabled"
      ? <div className="mt-4 flex gap-2 rounded-2xl border border-[#f2deb7] bg-[#fffaf0] p-3.5 text-xs leading-5 text-[#8a5a16]"><CircleAlert className="mt-0.5 size-4 shrink-0" />Accounts aren&apos;t configured for this preview. Add the Supabase URL and publishable key to .env.local to turn them on.</div>
      : session.status === "loading" ? <div className="mt-6 grid place-items-center text-muted-ink"><Loader2 className="size-5 animate-spin" /></div>
      : <div className="mt-4 grid gap-2.5"><Link href="/login?next=%2F" className="flex h-14 items-center justify-center gap-2 rounded-[18px] bg-pine text-base font-bold text-white shadow-cta">Sign in</Link><Link href="/register?next=%2F" className="flex h-12 items-center justify-center rounded-2xl border border-line bg-white text-sm font-bold text-pine">Create an account</Link></div>}
    <ul className="mt-5 space-y-2">{[{ icon: Bookmark, text: "Saved routes, reopen any time" }, { icon: WalletCards, text: "Your default budget and party size" }, { icon: Sparkles, text: "AI-picked routes from the checked shortlist" }].map(({ icon: Icon, text }) => <li key={text} className="flex items-center gap-3 rounded-2xl border border-line bg-white px-3.5 py-3 text-[13px] font-semibold text-ink"><span className="grid size-8 place-items-center rounded-[10px] bg-sel text-pine"><Icon className="size-4" /></span>{text}</li>)}</ul>
  </section></>;

  const { user } = session;
  const display = user.displayName || user.email?.split("@")[0] || "Traveler";
  return <><AppHeader onBack={onBack} title="Profile" /><section className="space-y-4 px-5 pb-32 pt-3">
    <div className="flex items-center gap-3.5 rounded-3xl bg-white p-4 shadow-card">
      <span className="grid size-14 shrink-0 place-items-center rounded-full bg-pine text-xl font-extrabold text-white">{avatar ?? display.charAt(0).toUpperCase()}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[17px] font-extrabold text-ink">{display}</p>
        <p className="mt-0.5 truncate text-xs font-medium text-muted-ink">{user.email}</p>
      </div>
      <button type="button" onClick={() => setEditorOpen(true)} aria-label="Edit profile" className="grid size-9 place-items-center rounded-full bg-sel text-pine"><Pencil className="size-4" /></button>
    </div>

    <button type="button" onClick={onOpenFavorites} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-3.5 text-left shadow-card"><span className="grid size-10 place-items-center rounded-xl bg-sel text-pine"><Bookmark className="size-5" /></span><span className="min-w-0 flex-1"><strong className="block text-sm font-bold text-ink">Favorite places</strong><span className="mt-0.5 block text-xs text-muted-ink">{favoriteCount} saved on this device</span></span><ChevronRight className="size-4 text-muted-ink" /></button>

    <SectionCard className="p-3.5">
      <p className="flex items-center gap-1.5 text-[13px] font-bold text-ink"><WalletCards className="size-4 text-pine" />Default trip settings</p>
      <p className="mt-1.5 text-xs leading-5 text-muted-ink">${request.totalBudgetUsd} total · {request.partySize} {request.partySize === 1 ? "traveler" : "travelers"} · {effectiveInterests(request.intentText, request.interests).map((item) => categoryLabel[item] ?? item).join(", ")} · {preferenceText(request, "walking")} pace</p>
      <Button variant="outline" onClick={() => setEditorOpen(true)} className="mt-2.5 h-10 w-full rounded-xl border-line bg-sel text-pine">Edit profile and defaults</Button>
    </SectionCard>

    <SavedPlansSection plans={savedPlans} actions={planActions} onOpenPlan={onOpenPlan} />

    <Button variant="outline" onClick={onSignOut} className="h-12 w-full rounded-2xl border-line bg-white text-rust"><LogOut />Sign out</Button>
  </section>{editorOpen && <ProfileEditor session={session} avatar={avatar} request={request} onClose={() => setEditorOpen(false)} onSaveDefaults={onSaveDefaults} onSaveProfile={onSaveProfile} />}</>;
}

const avatarChoices = ["🧭", "🗽", "🌆", "🎨", "🌿", "🍽️"] as const;
function ProfileEditor({ session, avatar, request, onClose, onSaveDefaults, onSaveProfile }: { session: Extract<SessionState, { status: "authed" }>; avatar: string | null; request: PlanRequest; onClose: () => void; onSaveDefaults: (value: SavedPreferences) => Promise<boolean>; onSaveProfile: (name: string, emoji: string | null) => Promise<boolean> }) {
  const [name, setName] = useState(session.user.displayName || session.user.email?.split("@")[0] || "");
  const [emoji, setEmoji] = useState<string | null>(avatarChoices.includes(avatar as typeof avatarChoices[number]) ? avatar : null);
  const [draft, setDraft] = useState<SavedPreferences>({ totalBudgetUsd: request.totalBudgetUsd, partySize: request.partySize, interests: request.interests, transportPreference: request.transportPreference, walkingPreference: request.walkingPreference, dining: request.dining });
  const [saving, setSaving] = useState<"profile" | "defaults" | null>(null);
  return <Sheet open onOpenChange={(open) => !open && onClose()}><SheetContent side="bottom" className="mx-auto max-h-[92dvh] max-w-[390px] overflow-y-auto rounded-t-[28px] bg-soft"><SheetHeader className="px-5 pt-6"><SheetTitle>Edit profile</SheetTitle><SheetDescription>Choose how you appear and save your usual trip settings.</SheetDescription></SheetHeader><div className="space-y-5 px-5 pb-8">
    <div className="rounded-2xl border border-line bg-white p-4"><label className="block text-xs font-bold text-ink">Display name<input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-line px-3 text-sm font-medium outline-none focus:border-pine" /></label><p className="mt-3 text-xs font-bold text-ink">Choose an avatar</p><div className="mt-2 flex flex-wrap gap-2">{avatarChoices.map((choice) => <button key={choice} type="button" onClick={() => setEmoji(choice)} aria-label={`Avatar ${choice}`} aria-pressed={emoji === choice} className={`grid size-11 place-items-center rounded-full border text-xl ${emoji === choice ? "border-pine bg-sel" : "border-line bg-white"}`}>{choice}</button>)}<button type="button" onClick={() => setEmoji(null)} aria-label="Use name initial" aria-pressed={emoji === null} className={`grid size-11 place-items-center rounded-full border text-xs font-bold ${emoji === null ? "border-pine bg-sel text-pine" : "border-line text-muted-ink"}`}>A</button></div><p className="mt-3 text-[11px] text-muted-ink">Sign-in email: {session.user.email}</p><Button disabled={saving !== null || !name.trim()} onClick={async () => { setSaving("profile"); try { await onSaveProfile(name.trim(), emoji); } finally { setSaving(null); } }} className="mt-4 h-10 w-full rounded-xl bg-pine text-white">{saving === "profile" ? "Saving…" : "Save profile"}</Button></div>
    <div className="rounded-2xl border border-line bg-white p-4"><h3 className="text-sm font-extrabold text-ink">Default trip settings</h3><div className="mt-4 grid grid-cols-2 gap-3"><label className="text-xs font-bold text-ink">Budget (USD)<input type="number" min={0} max={10000} value={draft.totalBudgetUsd} onChange={(event) => setDraft((current) => ({ ...current, totalBudgetUsd: clampNumber(event.target.value, 0, 10000, current.totalBudgetUsd) }))} className="mt-2 h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-pine" /></label><label className="text-xs font-bold text-ink">Travelers<input type="number" min={1} max={8} value={draft.partySize} onChange={(event) => setDraft((current) => ({ ...current, partySize: clampNumber(event.target.value, 1, 8, current.partySize) }))} className="mt-2 h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-pine" /></label></div><p className="mt-4 text-xs font-bold text-ink">Interests</p><div className="mt-2 flex flex-wrap gap-2">{shortcuts.map(({ category, label }) => { const selected = draft.interests.includes(category); return <button key={category} type="button" aria-pressed={selected} onClick={() => setDraft((current) => ({ ...current, interests: selected ? current.interests.filter((item) => item !== category) : [...current.interests, category] }))} className={`rounded-full border px-3 py-2 text-xs font-semibold ${selected ? "border-pine bg-sel text-pine" : "border-line text-muted-ink"}`}>{label}</button>; })}</div>{([{ key: "transportPreference", label: "Getting around", options: preferences.transport.options }, { key: "walkingPreference", label: "Walking pace", options: preferences.walking.options }, { key: "dining", label: "Dining", options: preferences.dining.options }] as const).map(({ key, label, options }) => <label key={key} className="mt-4 block text-xs font-bold text-ink">{label}<select value={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} className="mt-2 h-11 w-full rounded-xl border border-line bg-white px-3 text-sm font-medium outline-none focus:border-pine">{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>)}<Button disabled={saving !== null || draft.interests.length === 0} onClick={async () => { setSaving("defaults"); try { await onSaveDefaults(draft); } finally { setSaving(null); } }} className="mt-5 h-10 w-full rounded-xl bg-pine text-white">{saving === "defaults" ? "Saving…" : "Save trip defaults"}</Button>{draft.interests.length === 0 && <p className="mt-2 text-xs text-rust">Choose at least one interest.</p>}</div>
  </div></SheetContent></Sheet>;
}
function ScoreGroup({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) { return <div><p className="text-xs font-semibold text-[#3e5563]">{label}</p><div className="mt-2 flex gap-1">{[1, 2, 3, 4, 5].map((score) => <button key={score} type="button" onClick={() => onChange(score)} aria-label={`${label}: ${score} out of 5`} className={`grid size-9 place-items-center rounded-lg ${score <= value ? "text-[#e4a72d]" : "text-[#d9dde3]"}`}><Star className="size-6" fill="currentColor" /></button>)}</div></div>; }

function OverlaySheets({ sheet, setSheet, request, setRequest, preferenceKey, selectedSegment, itinerary, legacySavedPlan, selectedTransport, setSelectedTransport, handoffProvider, setHandoffProvider, feedbackDraft, setFeedbackDraft, feedbackSubmitting, submitFeedback, copyHandoff, authReason, authDisabled }: { sheet: SheetName; setSheet: (value: SheetName) => void; request: PlanRequest; setRequest: Dispatch<SetStateAction<PlanRequest>>; preferenceKey: PreferenceKey; selectedSegment: TransportSegment | null; itinerary: Itinerary | null; legacySavedPlan: boolean; selectedTransport: Record<string, TransportMode>; setSelectedTransport: Dispatch<SetStateAction<Record<string, TransportMode>>>; handoffProvider: string | null; setHandoffProvider: (value: string | null) => void; feedbackDraft: { satisfaction: number; trust: number; issueType: string; note: string }; setFeedbackDraft: Dispatch<SetStateAction<{ satisfaction: number; trust: number; issueType: string; note: string }>>; feedbackSubmitting: boolean; submitFeedback: () => void; copyHandoff: () => Promise<void>; authReason: AuthReason; authDisabled: boolean }) {
  const activeTransport = selectedSegment ? selectedTransport[selectedSegment.toStopId] ?? selectedSegment.recommendedMode : "walk";
  const from = itinerary?.stops.find((stop) => stop.id === selectedSegment?.fromStopId)?.name ?? "Start"; const to = itinerary?.stops.find((stop) => stop.id === selectedSegment?.toStopId)?.name ?? "Destination";
  const fromPlace = itinerary?.stops.find((stop) => stop.id === selectedSegment?.fromStopId)?.place; const toPlace = itinerary?.stops.find((stop) => stop.id === selectedSegment?.toStopId)?.place;
  const fromPoint = fromPlace && Number.isFinite(fromPlace.latitude) && Number.isFinite(fromPlace.longitude) ? { latitude: fromPlace.latitude, longitude: fromPlace.longitude, name: from } : null;
  const toPoint = toPlace && Number.isFinite(toPlace.latitude) && Number.isFinite(toPlace.longitude) ? { latitude: toPlace.latitude, longitude: toPlace.longitude, name: to } : null;
  const modeNote = activeTransport === "walk" ? "walking" : activeTransport === "public_transit" ? "transit" : "driving";
  const handoffLinks = fromPoint && toPoint ? [
    { provider: "Google Maps", href: googleMapsDirectionsUrl(fromPoint, toPoint, activeTransport), note: `Opens ${modeNote} directions` },
    { provider: "Apple Maps", href: appleMapsDirectionsUrl(fromPoint, toPoint, activeTransport), note: `Opens ${modeNote} directions` },
    { provider: "Citymapper", href: citymapperDirectionsUrl(fromPoint, toPoint), note: "Opens directions · Citymapper suggests the mode" },
  ] : [];
  const preference = preferences[preferenceKey]; const currentValue = preferenceKey === "accessibility" ? String(request.accessibility) : preferenceKey === "weather" ? request.weatherPreference ?? "auto" : String(request[preferenceKey === "transport" ? "transportPreference" : preferenceKey === "walking" ? "walkingPreference" : "dining"]);
  return <>
    <Sheet open={sheet === "city"} onOpenChange={(open) => !open && setSheet(null)}><SheetContent side="bottom" className="max-h-[80dvh] rounded-t-[28px] bg-soft"><SheetHeader className="px-5 pt-7"><SheetTitle>Choose city</SheetTitle><SheetDescription>Only New York City has a published catalog in this preview.</SheetDescription></SheetHeader><div className="px-5 pb-5"><button type="button" onClick={() => setSheet(null)} className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-[#185e56] bg-[#e3f0ea] px-4 text-left"><span><strong className="block text-sm text-[#185e56]">New York City</strong><small className="mt-1 block text-[11px] text-[#4a6b63]">Supported · published source catalog</small></span><Check className="size-5 text-[#185e56]" /></button>{["Boston", "Philadelphia", "Chicago"].map((city) => <div key={city} className="mt-2 flex min-h-14 items-center justify-between rounded-2xl bg-[#f5f0e6] px-4 text-sm text-[#8a9aa3]"><span>{city}</span><small>Coming later</small></div>)}</div></SheetContent></Sheet>
    <Sheet open={sheet === "preferences"} onOpenChange={(open) => !open && setSheet(null)}><SheetContent side="bottom" className="rounded-t-[28px] bg-soft"><SheetHeader className="px-5 pt-7"><SheetTitle>{preference.title}</SheetTitle><SheetDescription>Your choice is used as a planning constraint.</SheetDescription></SheetHeader><div className="space-y-2 px-5 pb-5">{preference.options.map((option) => <button key={option.value} type="button" onClick={() => { setRequest((current) => preferenceKey === "accessibility" ? { ...current, accessibility: option.value === "true" } : preferenceKey === "weather" ? { ...current, weatherPreference: option.value as NonNullable<PlanRequest["weatherPreference"]> } : preferenceKey === "transport" ? { ...current, transportPreference: option.value as PlanRequest["transportPreference"] } : preferenceKey === "walking" ? { ...current, walkingPreference: option.value as PlanRequest["walkingPreference"] } : { ...current, dining: option.value as PlanRequest["dining"] }); setSheet(null); }} className={`flex min-h-12 w-full items-center justify-between rounded-xl border px-3.5 text-left ${currentValue === option.value ? "border-[#185e56] bg-[#e3f0ea] text-[#185e56]" : "border-[#dde3dc] text-[#3e5563]"}`}><span><strong className="block text-sm font-medium">{option.label}</strong>{option.note && <small className="mt-1 block max-w-[260px] text-[10px] leading-4 text-[#8a9aa3]">{option.note}</small>}</span>{currentValue === option.value && <Check className="size-4" />}</button>)}</div></SheetContent></Sheet>
    <Sheet open={sheet === "transport"} onOpenChange={(open) => !open && setSheet(null)}><SheetContent side="bottom" className="max-h-[86dvh] rounded-t-[28px] bg-soft"><SheetHeader className="px-5 pt-7"><SheetTitle>Choose a travel mode</SheetTitle><SheetDescription>{from} → {to} · planning estimates only</SheetDescription></SheetHeader>{selectedSegment && <div className="space-y-2 px-5 pb-6">{(["walk", "public_transit", "taxi"] as const).map((item) => { const chosen = activeTransport === item; const amount = transportEstimate(item, selectedSegment, legacySavedPlan ? undefined : itinerary?.requestSnapshot?.partySize ?? request.partySize); return <button key={item} type="button" onClick={() => setSelectedTransport((current) => ({ ...current, [selectedSegment.toStopId]: item }))} className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left ${chosen ? "border-[#185e56] bg-[#e3f0ea]" : "border-[#dde3dc]"}`}><span className="grid size-10 place-items-center rounded-xl bg-white text-[#185e56]"><TransportIcon mode={item} className="size-5" /></span><span className="flex-1"><strong className="block text-sm text-[#0d2940]">{transportLabel(item)}</strong><small className="mt-1 block text-[11px] text-[#58707c]">{amount}</small></span>{chosen && <Check className="size-4 text-[#185e56]" />}</button>; })}<Button size="lg" onClick={() => { setHandoffProvider(null); setSheet("handoff"); }} className="mt-3 h-12 w-full rounded-2xl bg-[#185e56] hover:bg-[#124a45]"><Navigation />Continue in maps</Button><p className="text-center text-[10px] leading-4 text-[#8a9aa3]">A map provider owns live routes, fares, and execution; Wayly does not initiate navigation, rides, or payment.</p></div>}</SheetContent></Sheet>
    <Sheet open={sheet === "handoff"} onOpenChange={(open) => !open && setSheet(null)}><SheetContent side="bottom" className="rounded-t-[28px] bg-soft"><SheetHeader className="px-5 pt-7"><SheetTitle>Continue in maps</SheetTitle><SheetDescription>{from} → {to}</SheetDescription></SheetHeader><div className="px-5 pb-6">{fromPoint && toPoint ? <div className="space-y-2">{handoffLinks.map((link) => <a key={link.provider} href={link.href} target="_blank" rel="noopener noreferrer" onClick={() => setHandoffProvider(link.provider)} className="flex min-h-13 w-full items-center justify-between rounded-2xl border border-[#dde3dc] bg-white px-4 py-2.5 text-left"><span><strong className="block text-sm text-[#0d2940]">{link.provider}</strong><small className="mt-1 block text-[11px] text-[#8a9aa3]">{link.note}</small></span><ExternalLink className="size-4 text-[#8a9aa3]" /></a>)}</div> : <p className="rounded-2xl bg-[#f5f0e6] p-4 text-xs leading-5 text-[#58707c]">This leg is missing map coordinates, so it cannot be opened in a map app. Copy the endpoints and search in your preferred map.</p>}{handoffProvider && <p className="mt-3 rounded-2xl bg-[#edf3ed] px-4 py-3 text-xs leading-5 text-[#4a6b63]">Opened {handoffProvider} in a new tab or app. If nothing opened, allow pop-ups or use the copy option below.</p>}<p className="mt-3 text-[11px] leading-4 text-[#58707c]">The map app owns live routing, times, and fares. Wayly does not start navigation, book rides, or take payment.</p><Button size="lg" variant="outline" onClick={() => void copyHandoff()} className="mt-3 h-11 w-full rounded-2xl border-[#dde3dc] bg-white text-[#185e56]"><Copy />Copy route endpoints</Button>{itinerary && <WholeRouteLink itinerary={itinerary} className="mt-2" />}</div></SheetContent></Sheet>
    <Sheet open={sheet === "feedback"} onOpenChange={(open) => !open && setSheet(null)}><SheetContent side="bottom" className="max-h-[92dvh] rounded-t-[28px] bg-soft"><SheetHeader className="px-5 pt-7"><SheetTitle>Was this itinerary helpful?</SheetTitle><SheetDescription>Feedback is associated with this preview and its data version.</SheetDescription></SheetHeader><div className="space-y-5 px-5 pb-6"><ScoreGroup label="Overall satisfaction" value={feedbackDraft.satisfaction} onChange={(value) => setFeedbackDraft((current) => ({ ...current, satisfaction: value }))} /><ScoreGroup label="How much do you trust this recommendation?" value={feedbackDraft.trust} onChange={(value) => setFeedbackDraft((current) => ({ ...current, trust: value }))} /><div className="border-t border-[#edf3ed] pt-4"><p className="text-xs font-semibold text-[#3e5563]">If something was wrong, what was it?</p><div className="mt-2 flex flex-wrap gap-2">{[{ value: "fit", label: "Not my interests" }, { value: "route", label: "Route does not fit" }, { value: "budget", label: "Budget estimate" }, { value: "walking", label: "Too much walking" }, { value: "data", label: "Place information" }, { value: "other", label: "Other" }].map((item) => <button key={item.value} type="button" onClick={() => setFeedbackDraft((current) => ({ ...current, issueType: current.issueType === item.value ? "" : item.value }))} className={`min-h-8 rounded-full border px-3 text-[11px] ${feedbackDraft.issueType === item.value ? "border-[#185e56] bg-[#e3f0ea] text-[#185e56]" : "border-[#dde3dc] text-[#3e5563]"}`}>{item.label}</button>)}</div></div><label className="block border-t border-[#edf3ed] pt-4"><span className="text-xs font-semibold text-[#3e5563]">Anything else to share?</span><textarea aria-label="Feedback details" value={feedbackDraft.note} maxLength={500} onChange={(event) => setFeedbackDraft((current) => ({ ...current, note: event.target.value }))} placeholder="For example: I would like a shorter walk or more local food options." className="mt-2 h-20 w-full resize-none rounded-xl border border-[#dde3dc] p-3 text-xs leading-5 outline-none placeholder:text-[#a7b3b9] focus:border-[#185e56]" /></label><Button size="lg" disabled={feedbackSubmitting} onClick={submitFeedback} className="h-12 w-full rounded-2xl bg-[#185e56] hover:bg-[#124a45]">{feedbackSubmitting ? <Loader2 className="animate-spin" /> : <Send />}{feedbackSubmitting ? "Submitting…" : "Submit feedback"}</Button><SheetClose render={<button type="button" className="min-h-9 w-full text-xs text-[#8a9aa3]">Skip for now</button>} /></div></SheetContent></Sheet>
    <Sheet open={sheet === "auth"} onOpenChange={(open) => !open && setSheet(null)}><SheetContent side="bottom" className="rounded-t-[28px] bg-soft"><SheetHeader className="px-5 pt-7"><SheetTitle>{authDisabled ? "Accounts are off in this preview" : authReason === "plan" ? "Sign in to create your plan" : "Sign in to save this plan"}</SheetTitle><SheetDescription>{authDisabled ? "Add the Supabase URL and publishable key to .env.local to turn on accounts." : authReason === "plan" ? "Your inputs are kept — we'll build the route right after you sign in." : "We'll keep this route and save it to your profile right after you sign in."}</SheetDescription></SheetHeader><div className="px-5 pb-6">{authDisabled
      ? <SheetClose render={<button type="button" aria-label="Close" className="h-12 w-full rounded-2xl bg-pine text-sm font-bold text-white" />}>Got it</SheetClose>
      : <div className="grid gap-2.5"><div className="flex items-center gap-3 rounded-2xl bg-sel p-3.5"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-pine">{authReason === "plan" ? <Sparkles className="size-5" /> : <Bookmark className="size-5" />}</span><p className="text-xs leading-5 text-[#4a6b63]">{authReason === "plan" ? "Plans use an AI pick from a code-checked shortlist, so each one is tied to an account." : "Saved plans live in your profile and work on any device you sign in on."}</p></div><Link href="/login?next=%2F" className="flex h-14 items-center justify-center rounded-[18px] bg-pine text-base font-bold text-white shadow-cta">Sign in</Link><Link href="/register?next=%2F" className="flex h-12 items-center justify-center rounded-2xl border border-line bg-white text-sm font-bold text-pine">Create an account</Link><SheetClose render={<button type="button" aria-label="Not now" className="min-h-10 w-full text-sm text-muted-ink" />}>Not now</SheetClose></div>}</div></SheetContent></Sheet>
  </>;
}
