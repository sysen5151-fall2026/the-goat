"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUp, Baby, Check, ChevronDown, ChevronUp, Clock3, CloudRain, Lightbulb, Loader2, RefreshCw, Sparkles, Umbrella, UtensilsCrossed, WalletCards, Wand2, type LucideIcon } from "lucide-react";
import { HashtagInput } from "@/components/hashtag-input";
import { TAG_LABELS, tokenizeHashtags } from "@/lib/nyc-hashtags";
import type { AskAction } from "@/lib/nyc-ask";
import { placeById } from "@/lib/nyc-places";
import { authFetch } from "@/lib/supabase-browser";
import type { Itinerary, NycPlace, PlanRequest } from "@/lib/nyc-types";
import { placeSetting, SETTING_LABEL } from "@/lib/nyc-weather";

/** `action` is the first proposal (older messages only have it); `actions` holds every proposal; `appliedIndex` is the one the user applied. */
export type AskMessage = { id: string; role: "user" | "assistant"; text: string; action?: AskAction; actions?: AskAction[]; applied?: boolean; appliedIndex?: number; source?: "model" | "rules"; error?: boolean };

/* ---------- Suggested questions, by category ---------- */

type SuggestionCategory = { id: string; label: string; icon: LucideIcon; items: string[] };

function suggestionCategories(itinerary: Itinerary | null): SuggestionCategory[] {
  if (!itinerary) return [
    { id: "ideas", label: "Ideas", icon: Lightbulb, items: ["#art and dumplings in Chinatown", "Jazz tonight in the Village", "A #history walk downtown", "Skyline #views at sunset", "#architecture in Midtown", "A slow day by the #waterfront"] },
    { id: "weather", label: "Weather", icon: CloudRain, items: ["What's the weather on my trip?", "Plan an indoor day", "Rainy day #museums", "It's cold — keep me inside"] },
    { id: "food", label: "Food", icon: UtensilsCrossed, items: ["Pizza and bagels #food tour", "#food markets in Brooklyn", "Dumplings and #art downtown", "Cheap eats near the #views"] },
    { id: "family", label: "Family", icon: Baby, items: ["#kids #science day", "#family day with a park", "Rainy day with kids", "Dinosaurs and a #park"] },
  ];
  const count = itinerary.stops.length;
  const second = Math.min(2, count);
  return [
    { id: "stop", label: "Change a stop", icon: RefreshCw, items: [`Swap stop ${second} for #food`, "Swap the last stop for #art", "Swap stop 1 for #views", `Swap stop ${second} for something indoors`, "Replace the first stop with #history", "Swap the last stop for #shows"] },
    { id: "time", label: "Time", icon: Clock3, items: ["Make it shorter", "Finish earlier", "Fewer stops, I'm tired", "Shorten the day"] },
    { id: "budget", label: "Budget", icon: WalletCards, items: ["Make it cheaper", "Keep it under $100", "Lower the budget to $50", "Too expensive — save money"] },
    { id: "weather", label: "Weather", icon: CloudRain, items: ["Will it rain on my trip?", "Swap outdoor stops for indoor ones", "It's cold — keep me inside", "What if it rains?"] },
    { id: "new", label: "New plan", icon: Wand2, items: ["Plan a new day of #views", "#art and dumplings in Chinatown", "Jazz tonight in the Village", "A new #family day"] },
  ];
}

/* ---------- Proposal cards ---------- */

type ProposalView = { icon: LucideIcon; eyebrow: string; title: string; detail: string; ariaLabel?: string };

function spendText(place: NycPlace) {
  if (place.expectedSpendSemantics === "free" || place.planningAllowanceUsd === 0) return "Free";
  if (place.expectedSpendSemantics === "group_fixed") return `~$${place.planningAllowanceUsd} group`;
  return `~$${place.planningAllowanceUsd}/person`;
}

function proposalView(action: AskAction, itinerary: Itinerary | null, request: PlanRequest): ProposalView {
  if (action.type === "replace") {
    const index = itinerary?.stops.findIndex((stop) => stop.id === action.targetStopId) ?? -1;
    const place = placeById[action.placeId];
    // Setting + spend first (always fits), tags after; the card shows up to two lines.
    const detail = place ? [SETTING_LABEL[placeSetting(place)], spendText(place), place.interests.slice(0, 2).map((tag) => `#${TAG_LABELS[tag]}`).join(" ")].join(" · ") : "Catalog place";
    const replaced = index >= 0 ? itinerary?.stops[index]?.name : null;
    return { icon: RefreshCw, eyebrow: index >= 0 ? `Swap stop ${index + 1}` : "Swap a stop", title: action.placeName, detail, ariaLabel: `swap ${replaced ?? "a stop"} for ${action.placeName}` };
  }
  if (action.type === "shorten") return { icon: Clock3, eyebrow: "Time", title: "Shorten the day by ~2 hours", detail: "Drops stops that no longer fit" };
  if (action.type === "budget") return { icon: WalletCards, eyebrow: "Budget", title: `Re-plan at $${action.totalBudgetUsd} total`, detail: `Now $${request.totalBudgetUsd} · keeps stops that fit` };
  if (action.type === "replan") return { icon: Wand2, eyebrow: "New plan", title: `“${action.intentText}”`, detail: itinerary ? "Replaces the current route" : "Builds a new route" };
  if (action.type === "indoor") return { icon: Umbrella, eyebrow: "Weather", title: itinerary ? "Re-plan for indoors" : "Plan an indoor day", detail: "Same trip · indoor stops ranked first" };
  return { icon: Sparkles, eyebrow: "", title: "", detail: "" };
}

const CARD = "flex flex-col rounded-2xl border p-3 text-left transition-colors";

function ProposalCard({ view, state, onApply, compact }: { view: ProposalView; state: "open" | "applied" | "closed" | "pending"; onApply: () => void; compact?: boolean }) {
  const Icon = view.icon;
  const applied = state === "applied";
  const button = <button type="button" disabled={state !== "open"} onClick={onApply} aria-label={`${applied ? "Applied" : state === "pending" ? "Applying" : "Apply"}: ${view.ariaLabel ?? view.title}`}
    className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full px-3 text-[12px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${applied ? "bg-pine/85 text-white" : state === "closed" ? "bg-line text-muted-ink" : "bg-pine text-white active:bg-pine-dark"} ${compact ? "" : "mt-auto w-full"}`}>
    {applied ? <><Check className="size-3.5" aria-hidden />Applied</> : state === "pending" ? <><Loader2 className="size-3.5 animate-spin" aria-hidden />Applying…</> : "Apply"}
  </button>;
  const tone = applied ? "border-pine bg-sel" : state === "closed" ? "border-line bg-white opacity-60" : "border-pine/20 bg-white shadow-card";
  if (compact) return <div className={`${CARD} ${tone} flex-row items-center gap-3`}>
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sel text-pine"><Icon className="size-4" aria-hidden /></span>
    <div className="min-w-0 flex-1">
      <p className="truncate text-[10.5px] font-bold uppercase tracking-[0.06em] text-muted-ink">{view.eyebrow}</p>
      <p className="truncate text-[13px] font-bold leading-[18px] text-ink">{view.title}</p>
      <p className="truncate text-[11px] leading-4 text-muted-ink">{view.detail}</p>
    </div>
    {button}
  </div>;
  return <div className={`${CARD} ${tone} h-[172px] snap-start`}>
    <div className="flex min-w-0 items-center gap-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sel text-pine"><Icon className="size-3.5" aria-hidden /></span>
      <span className="truncate text-[10.5px] font-bold uppercase tracking-[0.06em] text-muted-ink">{view.eyebrow}</span>
    </div>
    <p className="mt-2 line-clamp-2 text-[13px] font-bold leading-[17px] text-ink">{view.title}</p>
    <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-muted-ink">{view.detail}</p>
    {button}
  </div>;
}

/**
 * Proposal layout: 1 → one full-width row card; 2 → two equal columns;
 * 3–4 → one swipeable row; 5+ → two swipeable rows. Cards in a group share one
 * size; applying one marks it Applied and closes its siblings.
 */
function ProposalGroup({ actions, appliedIndex, pendingIndex, itinerary, request, onApply }: { actions: AskAction[]; appliedIndex?: number; pendingIndex?: number; itinerary: Itinerary | null; request: PlanRequest; onApply: (index: number) => void }) {
  const views = actions.map((action) => proposalView(action, itinerary, request));
  const state = (index: number) => (appliedIndex !== undefined ? appliedIndex === index ? "applied" : "closed" : pendingIndex !== undefined ? pendingIndex === index ? "pending" : "closed" : "open") as "open" | "applied" | "closed" | "pending";
  const label = `${actions.length} proposal${actions.length > 1 ? "s" : ""} — nothing changes until you tap Apply`;
  const legend = <legend className="sr-only">{label}</legend>;
  if (actions.length === 1) return <fieldset className="mt-2 min-w-0">{legend}<ProposalCard view={views[0]} state={state(0)} onApply={() => onApply(0)} compact /></fieldset>;
  if (actions.length === 2) return <fieldset className="mt-2 min-w-0">{legend}<div className="grid grid-cols-2 gap-2">{views.map((view, index) => <ProposalCard key={index} view={view} state={state(index)} onApply={() => onApply(index)} />)}</div></fieldset>;
  const rows = actions.length > 4 ? "grid-rows-2" : "grid-rows-1";
  return <fieldset className="mt-2 min-w-0">
    {legend}
    <div className={`-mx-5 grid ${rows} snap-x snap-mandatory auto-cols-[44%] grid-flow-col gap-2 overflow-x-auto scroll-px-5 px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
      {views.map((view, index) => <ProposalCard key={index} view={view} state={state(index)} onApply={() => onApply(index)} />)}
    </div>
    <p className="mt-1 text-[11px] font-semibold text-muted-ink" aria-hidden>{actions.length} options · swipe for more →</p>
  </fieldset>;
}

/* ---------- Suggestions panel (category tabs + 2-row swipeable grid) ---------- */

function SuggestionsPanel({ categories, onPick, disabled }: { categories: SuggestionCategory[]; onPick: (text: string) => void; disabled: boolean }) {
  const [selected, setSelected] = useState(categories[0]?.id);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const baseId = useId();
  const activeIndex = Math.max(0, categories.findIndex((category) => category.id === selected));
  const active = categories[activeIndex];
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (activeIndex + delta + categories.length) % categories.length;
    setSelected(categories[next].id);
    tabRefs.current[next]?.focus();
    tabRefs.current[next]?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  };
  if (!active) return null;
  return <div className="min-w-0 max-w-full">
    <div role="tablist" aria-label="Suggestion categories" className="flex w-full min-w-0 gap-1.5 overflow-x-auto overscroll-x-contain px-1 py-1 scroll-px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {categories.map((category, index) => {
        const isActive = index === activeIndex;
        const Icon = category.icon;
        return <button key={category.id} ref={(node) => { tabRefs.current[index] = node; }} type="button" role="tab" id={`${baseId}-tab-${category.id}`} aria-selected={isActive} aria-controls={`${baseId}-panel`} tabIndex={isActive ? 0 : -1} onKeyDown={onTabKey} onClick={(event) => { setSelected(category.id); event.currentTarget.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); }}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pine ${isActive ? "border-pine bg-pine text-white" : "border-line bg-soft text-ink"}`}>
          <Icon className="size-3.5" aria-hidden />{category.label}
        </button>;
      })}
    </div>
    <div id={`${baseId}-panel`} role="tabpanel" aria-labelledby={`${baseId}-tab-${active.id}`}
      className="mt-2.5 grid w-full min-w-0 snap-x snap-mandatory auto-cols-[46%] grid-flow-col grid-rows-2 gap-2 overflow-x-auto overscroll-x-contain px-1 py-1 scroll-px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {active.items.map((text) => {
        const Icon = active.icon;
        return <button key={text} type="button" disabled={disabled} onClick={() => onPick(text)} aria-label={`Ask: ${text}`}
          className="flex h-[60px] snap-start items-start gap-2 rounded-2xl border border-line bg-soft p-2.5 text-left text-[12px] font-semibold leading-4 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pine active:bg-sel disabled:opacity-50">
          <Icon className="mt-0.5 size-3.5 shrink-0 text-pine" aria-hidden />
          <span className="line-clamp-2 min-w-0"><Highlighted text={text} /></span>
        </button>;
      })}
    </div>
  </div>;
}

function Highlighted({ text }: { text: string }) {
  return <>{tokenizeHashtags(text).map((token, index) => token.hashtag && token.tag ? <span key={index} className="font-semibold text-[#1d64d8]">{token.text}</span> : <span key={index}>{token.text}</span>)}</>;
}

/**
 * Ask Wayly tab. Every suggestion that changes the route is a proposal card;
 * nothing changes until the user taps Apply (the change then runs through the
 * normal planner, so all budget/source/route checks still apply).
 */
export function AskWaylyScreen({ itinerary, request, messages, setMessages, onApply, onPlan }: {
  itinerary: Itinerary | null; request: PlanRequest; messages: AskMessage[];
  setMessages: (update: (current: AskMessage[]) => AskMessage[]) => void; onApply: (action: AskAction) => Promise<boolean>; onPlan: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingApply, setPendingApply] = useState<{ messageId: string; index: number } | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [barHeight, setBarHeight] = useState(96);
  const endRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const suggestionsId = useId();
  const categories = suggestionCategories(itinerary);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [messages.length, sending, barHeight]);
  // The input bar is fixed and grows when suggestions open; keep the last message above it.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setBarHeight(bar.offsetHeight));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const send = async (text = draft) => {
    const message = text.trim();
    if (!message || sending) return;
    const history = messages.filter((item) => !item.error).slice(-8).map((item) => ({ role: item.role, text: item.text }));
    setMessages((current) => [...current, { id: crypto.randomUUID(), role: "user", text: message }]);
    setDraft(""); setSending(true); setShowSuggestions(false);
    try {
      const { adjustment: _ignored, ...plan } = request;
      const stops = itinerary?.stops.map((stop) => ({ id: stop.id, placeId: stop.placeId, name: stop.name, setting: placeSetting(stop.place), time: stop.time, durationMinutes: stop.durationMinutes })) ?? [];
      const response = await authFetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, history, request: plan, stops }) });
      const payload = await response.json() as { reply?: string; action?: AskAction; actions?: AskAction[]; source?: "model" | "rules"; error?: { message?: string } };
      if (!response.ok || !payload.reply) throw new Error(payload.error?.message ?? "Wayly couldn't answer right now.");
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: payload.reply!, action: payload.action, actions: payload.actions, source: payload.source }]);
    } catch (error) {
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: error instanceof Error ? error.message : "Wayly couldn't answer right now.", error: true }]);
    } finally { setSending(false); }
  };

  const proposalsOf = (item: AskMessage) => (item.actions?.length ? item.actions : item.action ? [item.action] : []).filter((action) => action.type !== "none");
  const apply = async (item: AskMessage, index: number) => {
    const action = proposalsOf(item)[index];
    if (!action || item.appliedIndex !== undefined || item.applied || pendingApply) return;
    setPendingApply({ messageId: item.id, index }); setApplyError(null);
    try {
      if (await onApply(action)) setMessages((current) => current.map((entry) => entry.id === item.id ? { ...entry, applied: true, appliedIndex: index } : entry));
      else setApplyError("That change wasn't applied. Review the trip details and try again.");
    } catch { setApplyError("That change wasn't applied. Please try again."); }
    finally { setPendingApply(null); }
  };

  return <div className="flex min-h-dvh flex-col pb-[68px]">
    {messages.length === 0
      ? <header className="px-5 pt-[max(18px,env(safe-area-inset-top))]">
          <p className="text-[13px] font-semibold text-muted-ink">{itinerary ? `About your route · ${itinerary.stops.length} stops` : "No route yet"}</p>
          <h1 className="flex items-center gap-2 text-[30px] font-extrabold tracking-[-0.02em] text-ink"><Sparkles className="size-6 text-pine" aria-hidden />Ask Wayly</h1>
          <p className="mt-1 text-xs leading-5 text-muted-ink">Swap a stop, shorten the day, change the budget, check the weather or plan something new. Changes only happen when you tap Apply.</p>
        </header>
      : <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-soft/95 px-5 pb-2.5 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur">
          <Sparkles className="size-[18px] shrink-0 text-pine" aria-hidden />
          <h1 className="shrink-0 text-[17px] font-extrabold tracking-[-0.01em] text-ink">Ask Wayly</h1>
          <span className="truncate text-xs font-semibold text-muted-ink">· {itinerary ? `${itinerary.stops.length} stops` : "No route yet"} · changes apply only when you tap Apply</span>
        </header>}

    <section className="flex-1 space-y-3 px-5 pt-4" aria-live="polite">
      {messages.length === 0 && <div className="rounded-3xl bg-white p-4 shadow-card">
        <p className="mb-2.5 text-sm font-bold text-ink">Try asking</p>
        <SuggestionsPanel categories={categories} onPick={(text) => void send(text)} disabled={sending} />
        {!itinerary && <button type="button" onClick={onPlan} className="mt-3 text-xs font-bold text-pine">Or use the planner →</button>}
      </div>}
      {messages.map((item) => {
        if (item.role === "user") return <div key={item.id} className="ml-10 rounded-[20px] rounded-br-md bg-pine px-3.5 py-2.5 text-[13px] leading-5 text-white">{item.text}</div>;
        const proposals = proposalsOf(item);
        const appliedIndex = item.appliedIndex ?? (item.applied ? 0 : undefined);
        return <div key={item.id}>
          <div className={`mr-6 rounded-[20px] rounded-bl-md px-3.5 py-2.5 text-[13px] leading-5 shadow-card ${item.error ? "bg-rust/10 text-rust" : "bg-white text-ink"}`}><Highlighted text={item.text} /></div>
          {proposals.length > 0 && <ProposalGroup actions={proposals} appliedIndex={appliedIndex} pendingIndex={pendingApply?.messageId === item.id ? pendingApply.index : undefined} itinerary={itinerary} request={request} onApply={(index) => void apply(item, index)} />}
        </div>;
      })}
      {applyError && <p role="alert" className="rounded-2xl bg-rust/10 px-3.5 py-2.5 text-xs text-rust">{applyError}</p>}
      {sending && <div className="mr-6 inline-flex items-center gap-2 rounded-[20px] bg-white px-3.5 py-2.5 text-[13px] text-muted-ink shadow-card"><Loader2 className="size-4 animate-spin" aria-hidden />Thinking…</div>}
      <div ref={endRef} style={{ height: barHeight + 16 }} aria-hidden />
    </section>

    <div ref={barRef} className="fixed bottom-[68px] left-1/2 z-20 w-full max-w-[390px] -translate-x-1/2 border-t border-line bg-soft/95 px-4 pb-2.5 pt-2 backdrop-blur">
      {messages.length > 0 && <>
        <button type="button" onClick={() => setShowSuggestions((open) => !open)} aria-expanded={showSuggestions} aria-controls={suggestionsId}
          className="mb-2 inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] font-bold text-pine focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pine">
          <Lightbulb className="size-3.5" aria-hidden />Suggestions{showSuggestions ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronUp className="size-3.5" aria-hidden />}
        </button>
        {showSuggestions && <div id={suggestionsId} className="mb-2 rounded-3xl bg-white p-3 shadow-card"><SuggestionsPanel categories={categories} onPick={(text) => void send(text)} disabled={sending} /></div>}
      </>}
      <div className={`flex items-end gap-2 rounded-[22px] border border-line bg-white ${messages.length === 0 ? "px-3.5 pb-2 pt-0.5" : "py-1 pl-3.5 pr-1.5"}`}>
        <div className="min-w-0 flex-1"><HashtagInput value={draft} onChange={setDraft} maxLength={300} ariaLabel="Message Wayly" placeholder={itinerary ? "e.g. swap stop 2 for #food" : "See MoMA and Central Park"} onEnter={() => void send()} compact showHint={messages.length === 0} /></div>
        <button type="button" onClick={() => void send()} disabled={!draft.trim() || sending} aria-label="Send" className={`${messages.length === 0 ? "mb-7" : "mb-0.5"} grid size-9 shrink-0 place-items-center rounded-full bg-pine text-white disabled:bg-line`}><ArrowUp className="size-[18px]" aria-hidden /></button>
      </div>
    </div>
  </div>;
}
