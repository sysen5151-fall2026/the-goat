"use client";

import { useEffect, useRef, useState, type Dispatch, type SubmitEvent, type SetStateAction } from "react";
import { Bookmark, Copy, Loader2, MoreHorizontal, Pencil, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PlaceImage } from "@/components/place-image";
import { authFetch } from "@/lib/supabase-browser";
import type { Itinerary, PlanMode } from "@/lib/nyc-types";

/** A row from /api/itineraries. updatedAt is missing only on responses from an older server. */
export type SavedPlan = { id: string; title: string; planMode: PlanMode | null; itinerary: Itinerary; createdAt: string; updatedAt?: string };

/** Same rule as the server (lib/nyc-account.ts normalizePlanTitle). */
export const PLAN_TITLE_MAX = 80;
const normalizeTitle = (raw: string) => raw.replace(/\s+/g, " ").trim();
const copyTitle = (title: string) => { const base = title.trim() || "Saved plan"; return base.length + 7 <= 200 ? `${base} (copy)` : `${base.slice(0, 192).trimEnd()}… (copy)`; };
const PENDING_PREFIX = "pending-";
const lastActivity = (plan: SavedPlan) => { const time = Date.parse(plan.updatedAt ?? plan.createdAt); return Number.isNaN(time) ? 0 : time; };

type ApiPayload = { itinerary?: SavedPlan; error?: { message?: string } };
async function readPayload(response: Response | null): Promise<ApiPayload> {
  if (!response) return {};
  try { return await response.json() as ApiPayload; } catch { return {}; }
}
const failureMessage = (payload: ApiPayload, fallback: string) => payload.error?.message ?? fallback;

export type SavedPlanActions = {
  /** Returns true once the new name is accepted locally (the server call may still roll it back). */
  rename: (plan: SavedPlan, title: string) => boolean;
  duplicate: (plan: SavedPlan) => void;
  remove: (plan: SavedPlan) => void;
  isPending: (plan: SavedPlan) => boolean;
};

type ActionDeps = {
  savedPlans: SavedPlan[] | null;
  setSavedPlans: Dispatch<SetStateAction<SavedPlan[] | null>>;
  /** itinerary.id of the plan open on the itinerary screen, if it came from (or was saved to) the profile. */
  savedItineraryId: string | null;
  setSavedItineraryId: Dispatch<SetStateAction<string | null>>;
  /** Keeps the on-screen itinerary title in step when the open plan is renamed (or the rename rolls back). */
  onItineraryRenamed: (itineraryId: string, title: string) => void;
  showToast: (message: string) => void;
};

/**
 * Optimistic rename / duplicate / delete for saved plans. Each change shows
 * immediately and is rolled back with a toast if the server refuses it.
 */
export function useSavedPlanActions({ savedPlans, setSavedPlans, savedItineraryId, setSavedItineraryId, onItineraryRenamed, showToast }: ActionDeps): SavedPlanActions {
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const markBusy = (id: string, busy: boolean) => setBusyIds((current) => { const next = new Set(current); if (busy) next.add(id); else next.delete(id); return next; });
  const replacePlan = (id: string, update: (plan: SavedPlan) => SavedPlan | null) => setSavedPlans((current) => current?.flatMap((plan) => { if (plan.id !== id) return [plan]; const next = update(plan); return next ? [next] : []; }) ?? current);

  const rename = (plan: SavedPlan, rawTitle: string) => {
    const title = normalizeTitle(rawTitle);
    if (!title || title.length > PLAN_TITLE_MAX) { showToast(`Plan names need 1–${PLAN_TITLE_MAX} characters.`); return false; }
    if (title === plan.title) return true;
    const optimisticAt = new Date().toISOString();
    replacePlan(plan.id, (current) => ({ ...current, title, itinerary: { ...current.itinerary, title }, updatedAt: optimisticAt }));
    onItineraryRenamed(plan.itinerary.id, title);
    markBusy(plan.id, true);
    void (async () => {
      const response = await authFetch(`/api/itineraries/${encodeURIComponent(plan.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
      const payload = await readPayload(response);
      markBusy(plan.id, false);
      if (response?.ok && payload.itinerary) {
        const saved = payload.itinerary;
        // Only adopt the server row if no newer rename happened meanwhile.
        replacePlan(plan.id, (current) => current.updatedAt === optimisticAt ? saved : current);
        return;
      }
      replacePlan(plan.id, (current) => current.updatedAt === optimisticAt ? plan : current);
      onItineraryRenamed(plan.itinerary.id, plan.itinerary.title);
      showToast(failureMessage(payload, "That plan couldn't be renamed. Try again."));
    })();
    return true;
  };

  const duplicate = (plan: SavedPlan) => {
    const placeholderId = `${PENDING_PREFIX}${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const placeholder: SavedPlan = { ...plan, id: placeholderId, title: copyTitle(plan.title), createdAt: now, updatedAt: now };
    setSavedPlans((current) => current ? [placeholder, ...current] : current);
    void (async () => {
      const response = await authFetch("/api/itineraries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ duplicateOf: plan.id }) }).catch(() => null);
      const payload = await readPayload(response);
      if (response?.ok && payload.itinerary) {
        const saved = payload.itinerary;
        replacePlan(placeholderId, () => saved);
        showToast("Plan duplicated.");
        return;
      }
      replacePlan(placeholderId, () => null);
      showToast(failureMessage(payload, "That plan couldn't be duplicated. Try again."));
    })();
  };

  const remove = (plan: SavedPlan) => {
    const index = savedPlans?.findIndex((item) => item.id === plan.id) ?? -1;
    // The open itinerary stays on screen; it just stops counting as saved —
    // unless another saved row holds the same itinerary.
    const unlinks = savedItineraryId === plan.itinerary.id && !savedPlans?.some((item) => item.id !== plan.id && item.itinerary.id === plan.itinerary.id);
    setSavedPlans((current) => current?.filter((item) => item.id !== plan.id) ?? current);
    if (unlinks) setSavedItineraryId(null);
    void (async () => {
      const response = await authFetch(`/api/itineraries/${encodeURIComponent(plan.id)}`, { method: "DELETE" }).catch(() => null);
      if (response?.ok) { showToast("Plan deleted."); return; }
      if (response?.status === 404) { showToast("That plan was already gone."); return; }
      const payload = await readPayload(response);
      setSavedPlans((current) => {
        if (!current || current.some((item) => item.id === plan.id)) return current;
        const next = [...current];
        next.splice(index < 0 ? 0 : Math.min(index, next.length), 0, plan);
        return next;
      });
      if (unlinks) setSavedItineraryId((current) => current ?? plan.itinerary.id);
      showToast(failureMessage(payload, "That plan couldn't be deleted. Try again."));
    })();
  };

  return { rename, duplicate, remove, isPending: (plan) => plan.id.startsWith(PENDING_PREFIX) || busyIds.has(plan.id) };
}

function formatDay(iso: string) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  const sameYear = parsed.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat("en-US", sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" }).format(parsed);
}

function formatTripDay(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(parsed);
}

/** "saved Nov 3", or "edited Nov 23" once the plan was changed more than a minute after saving. */
function activityLabel(plan: SavedPlan) {
  const created = Date.parse(plan.createdAt);
  const updated = plan.updatedAt ? Date.parse(plan.updatedAt) : Number.NaN;
  return !Number.isNaN(updated) && !Number.isNaN(created) && updated - created > 60_000 ? `edited ${formatDay(plan.updatedAt as string)}` : `saved ${formatDay(plan.createdAt)}`;
}

export function SavedPlansSection({ plans, actions, onOpenPlan }: { plans: SavedPlan[] | null; actions: SavedPlanActions; onOpenPlan: (plan: SavedPlan) => void }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  // The target outlives the open flag so the dialog keeps its text while it animates closed.
  const [deleteTarget, setDeleteTarget] = useState<SavedPlan | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const sorted = plans ? [...plans].sort((a, b) => lastActivity(b) - lastActivity(a)) : null;

  return <div>
    <div className="flex items-center justify-between pb-2"><h2 className="text-[17px] font-extrabold text-ink">Saved plans</h2>{plans && <span className="text-xs font-semibold text-muted-ink">{plans.length}</span>}</div>
    {sorted === null ? <div className="grid h-20 place-items-center text-muted-ink"><Loader2 className="size-5 animate-spin" /></div>
      : sorted.length === 0 ? <div className="rounded-2xl border border-dashed border-line bg-white p-5 text-center"><Bookmark className="mx-auto size-6 text-pine" /><p className="mt-2 text-sm font-bold text-ink">No saved plans yet</p><p className="mt-1 text-xs text-muted-ink">Tap “Save plan” on any itinerary to keep it here.</p></div>
      : <div className="space-y-2">{sorted.map((plan) => <SavedPlanCard key={plan.id} plan={plan} pending={actions.isPending(plan)} editing={editingId === plan.id}
          onOpen={() => onOpenPlan(plan)} onStartRename={() => setEditingId(plan.id)} onCancelRename={() => setEditingId(null)}
          onRename={(title) => { if (actions.rename(plan, title)) setEditingId(null); }} onDuplicate={() => actions.duplicate(plan)} onDelete={() => { setDeleteTarget(plan); setConfirmOpen(true); }} />)}</div>}

    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <AlertDialogContent className="rounded-2xl bg-white p-5">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[17px] font-extrabold text-ink">Delete this plan? This can&apos;t be undone.</AlertDialogTitle>
          <AlertDialogDescription className="text-xs leading-5 text-muted-ink">“{deleteTarget?.title}” will be removed from your saved plans for good.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="-mx-5 -mb-5 rounded-b-2xl border-line bg-soft p-4">
          <AlertDialogCancel className="h-10 rounded-xl border-line bg-white text-ink">Cancel</AlertDialogCancel>
          <Button onClick={() => { if (deleteTarget) actions.remove(deleteTarget); setConfirmOpen(false); }} className="h-10 rounded-xl bg-rust text-white hover:bg-rust/90"><Trash2 />Delete plan</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}

function SavedPlanCard({ plan, pending, editing, onOpen, onStartRename, onCancelRename, onRename, onDuplicate, onDelete }: { plan: SavedPlan; pending: boolean; editing: boolean; onOpen: () => void; onStartRename: () => void; onCancelRename: () => void; onRename: (title: string) => void; onDuplicate: () => void; onDelete: () => void }) {
  const first = plan.itinerary.stops[0]?.place;
  const placeholder = plan.id.startsWith(PENDING_PREFIX);
  const [draft, setDraft] = useState(plan.title.slice(0, PLAN_TITLE_MAX));
  const inputRef = useRef<HTMLInputElement>(null);
  // Set when a menu item hands focus elsewhere (rename input / delete dialog), so the menu doesn't pull it back to its trigger.
  const focusHandedOff = useRef(false);
  const draftTitle = normalizeTitle(draft);
  const draftValid = draftTitle.length >= 1 && draftTitle.length <= PLAN_TITLE_MAX;

  useEffect(() => {
    if (!editing) return;
    const timer = window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0);
    return () => window.clearTimeout(timer);
  }, [editing]);

  const startRename = () => { focusHandedOff.current = true; setDraft(plan.title.slice(0, PLAN_TITLE_MAX)); onStartRename(); };
  const submit = (event: SubmitEvent<HTMLFormElement>) => { event.preventDefault(); if (draftValid) onRename(draftTitle); };

  return <div className={`rounded-[20px] border border-line bg-white p-2.5 shadow-card ${placeholder ? "opacity-60" : ""}`} aria-busy={pending || undefined}>
    <div className="flex items-center gap-3">
      <button type="button" disabled={placeholder} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default">
        {first ? <PlaceImage place={first} width={200} className="relative size-[60px] shrink-0 rounded-[14px]" /> : <span className="size-[60px] shrink-0 rounded-[14px] bg-sage" />}
        <span className="min-w-0 flex-1"><strong className="line-clamp-2 text-sm font-bold leading-5 text-ink">{plan.title}</strong><span className="mt-1 block truncate text-[11px] font-semibold text-pine">{plan.itinerary.requestSnapshot?.date ? `Trip ${formatTripDay(plan.itinerary.requestSnapshot.date)}` : "Trip date not saved"}{plan.itinerary.stops[0] ? ` · ${plan.itinerary.stops.slice(0, 2).map((stop) => stop.name).join(", ")}` : ""}</span><span className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-muted-ink">{plan.planMode === "ai_structured" && <Sparkles className="size-3 text-pine" />}{plan.itinerary.stops.length} {plan.itinerary.stops.length === 1 ? "stop" : "stops"} · {placeholder ? "copying…" : activityLabel(plan)}</span></span>
      </button>
      {pending ? <span className="grid size-9 shrink-0 place-items-center text-muted-ink"><Loader2 className="size-4 animate-spin" /></span>
        : <DropdownMenu onOpenChange={(open) => { if (open) focusHandedOff.current = false; }}>
          <DropdownMenuTrigger aria-label={`Options for ${plan.title}`} className="grid size-9 shrink-0 place-items-center rounded-full text-muted-ink outline-none hover:bg-sel hover:text-pine focus-visible:ring-2 focus-visible:ring-pine/40 data-popup-open:bg-sel data-popup-open:text-pine"><MoreHorizontal className="size-5" /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40 rounded-2xl bg-white p-1.5 shadow-card" finalFocus={() => !focusHandedOff.current}>
            <DropdownMenuItem onClick={startRename} className="h-9 gap-2 rounded-xl px-2.5 text-[13px] font-semibold text-ink"><Pencil className="text-pine" />Rename</DropdownMenuItem>
            <DropdownMenuItem onClick={onDuplicate} className="h-9 gap-2 rounded-xl px-2.5 text-[13px] font-semibold text-ink"><Copy className="text-pine" />Duplicate</DropdownMenuItem>
            <DropdownMenuSeparator className="bg-line" />
            <DropdownMenuItem variant="destructive" onClick={() => { focusHandedOff.current = true; onDelete(); }} className="h-9 gap-2 rounded-xl px-2.5 text-[13px] font-semibold"><Trash2 />Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
    </div>
    {editing && <form onSubmit={submit} className="mt-2.5 border-t border-line pt-2.5">
      <label htmlFor={`rename-${plan.id}`} className="text-[11px] font-bold text-muted-ink">Plan name</label>
      <Input id={`rename-${plan.id}`} ref={inputRef} value={draft} maxLength={PLAN_TITLE_MAX} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onCancelRename(); } }} aria-invalid={!draftValid || undefined} className="mt-1 h-10 rounded-xl border-line bg-soft text-sm text-ink focus-visible:border-pine focus-visible:ring-pine/20" />
      <div className="mt-2 flex items-center gap-2">
        <span className="flex-1 text-[11px] font-medium text-muted-ink">{draftTitle.length}/{PLAN_TITLE_MAX}</span>
        <Button type="button" variant="ghost" onClick={onCancelRename} className="h-9 rounded-xl px-3 text-muted-ink">Cancel</Button>
        <Button type="submit" disabled={!draftValid} className="h-9 rounded-xl bg-pine px-4 text-white hover:bg-pine-dark">Save</Button>
      </div>
    </form>}
  </div>;
}
