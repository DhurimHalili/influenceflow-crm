import { ArrowLeft, ArrowRight, Check, MailWarning, TrendingUp, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type SVGProps } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { useChase } from "../hooks/useChase";
import { benchAge, benchPatch, hitCriteria, isBenched, keepPatch, movedOnBench, readBench, rebaseline, unbenchPatch, type BenchHow } from "../lib/bench";
import { short, verdictOf, LEVEL_LABEL, type CriteriaLevel } from "../lib/criteria";
import { freeStage, stageBusy, STAGE_FREE, takeStage } from "../lib/popupStage";
import { shared } from "../lib/shared";
import { compact, dateLabel } from "../lib/utils";
import { STATUS_LABELS, type Creator, type EntityStatus, type YouTubeCriteria } from "../types";
import type { Chase } from "../lib/followupEngine";
import { useCriteria } from "./Marks";
import { useWrongEmails } from "./Bounces";
import { Avatar, Button, Modal, StatusBadge } from "./ui";

// The Bench — influencers under your criteria who may come back (lib/bench.ts has the rules).
// Everything you see of it lives here: the glyph, the one-tap button, the "Hit your criteria" card,
// the small mark beside each stage count, the Bench-mode bar, the profile strip, the popups for
// status moves and bounces while benched, and the "everyone below criteria" bulk move.

/** A park bench: seat, backrest, legs. Same props as a lucide icon so it fits every icon slot. */
export function BenchGlyph({ size = 16, strokeWidth = 2, ...rest }: SVGProps<SVGSVGElement> & { size?: number | string; strokeWidth?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
    <path d="M4.5 6.5h15" />
    <path d="M4.5 10h15" />
    <path d="M7 6.5V13M17 6.5V13" />
    <path d="M3 13.5h18" />
    <path d="M5 13.5V19M19 13.5V19" />
    <path d="M8.5 13.5v3M15.5 13.5v3" />
  </svg>;
}

export type BenchHit = { level: CriteriaLevel; views: number; was?: number };
export type BenchView = {
  /** On the Bench now (archived ones are in the archive, not here). */
  benched: Creator[];
  /** Benched and better than when you benched them: fitting or slightly below now. */
  hits: Map<string, BenchHit>;
  /** Their status moved while they sat on the Bench, and you haven't seen it. */
  moved: Creator[];
  /** Benched ids your pipeline shows anyway: they hit your criteria, or you owe them a reply, or a scheduled email needs cancelling. */
  surfaces: Set<string>;
  /** Per status, everyone of that status on the Bench — shown or not (the small mark beside a stage count, never inside it). */
  hidden: Map<EntityStatus, number>;
  /** In your pipeline and under your view floor: what "Bench everyone below criteria" moves. */
  below: Creator[];
};

const DEAL: EntityStatus[] = ["negotiating", "roster", "signed"];
export const inDeal = (c: Pick<Creator, "pipeline_status">) => DEAL.includes(c.pipeline_status);

const computeBench = shared((creators: Creator[], criteria: YouTubeCriteria, chase: Map<string, Chase>): BenchView => {
  const benched: Creator[] = [];
  const hits = new Map<string, BenchHit>();
  const moved: Creator[] = [];
  const surfaces = new Set<string>();
  const hidden = new Map<EntityStatus, number>();
  const below: Creator[] = [];
  for (const c of creators) {
    if (c.archived_at) continue;
    const level = verdictOf(c, criteria).level;
    if (!isBenched(c)) { if (level === "hard") below.push(c); continue; }
    benched.push(c);
    if (hitCriteria(c, level)) hits.set(c.id, { level, views: c.avg_views || 0, was: readBench(c.bench).views });
    if (movedOnBench(c)) moved.push(c);
    const state = chase.get(c.id)?.state;
    if (hits.has(c.id) || state?.kind === "reply-needed" || !!state?.cancel) surfaces.add(c.id);
    hidden.set(c.pipeline_status, (hidden.get(c.pipeline_status) || 0) + 1);
  }
  return { benched, hits, moved, surfaces, hidden, below };
});

export function useBench() {
  const data = useData();
  const criteria = useCriteria();
  const chase = useChase();
  return computeBench(data.creators, criteria, chase.byId);
}

/** Bench, bring back, keep — each with an Undo that puts back exactly what was there. */
export function useBenchActions() {
  const data = useData();
  const { toast } = useToast();
  const criteria = useCriteria();
  const snap = useCallback((list: Creator[]) => list.map((c) => ({ id: c.id, benched_at: c.benched_at ?? null, bench: c.bench ?? null })), []);
  const restore = useCallback((rows: ReturnType<typeof snap>) => rows.forEach((r) => data.updateCreator(r.id, { benched_at: r.benched_at, bench: r.bench }, { quiet: true })), [data]);
  const pick = useCallback((ids: string[], benched: boolean) => { const set = new Set(ids); return data.creators.filter((c) => set.has(c.id) && !c.archived_at && !!c.benched_at === benched); }, [data.creators]);

  const bench = useCallback((ids: string[], how: BenchHow = "hand") => {
    const list = pick(ids, false);
    if (!list.length) return 0;
    const before = snap(list);
    const now = new Date();
    const one = list.length === 1;
    list.forEach((c) => data.updateCreator(c.id, benchPatch(c, verdictOf(c, criteria).level, how, now), one ? { activity: `${c.name} moved to the Bench` } : { quiet: true }));
    if (!one) data.log(`${list.length} influencers moved to the Bench`);
    toast(one ? `${list[0].name} is on the Bench — off your pipeline, follow-ups and Autopilot` : `${list.length} influencers moved to the Bench`, "success", { label: "Undo", run: () => restore(before) });
    return list.length;
  }, [pick, snap, restore, data, criteria, toast]);

  const back = useCallback((ids: string[]) => {
    const list = pick(ids, true);
    if (!list.length) return 0;
    const before = snap(list);
    const now = new Date();
    const one = list.length === 1;
    list.forEach((c) => data.updateCreator(c.id, unbenchPatch(c, now), one ? { activity: `${c.name} brought back from the Bench to ${STATUS_LABELS[c.pipeline_status]}` } : { quiet: true }));
    if (!one) data.log(`${list.length} influencers brought back from the Bench`);
    toast(one ? `${list[0].name} is back in ${STATUS_LABELS[list[0].pipeline_status]} — follow-ups pick them up again` : `${list.length} influencers back in your pipeline`, "success", { label: "Undo", run: () => restore(before) });
    return list.length;
  }, [pick, snap, restore, data, toast]);

  /** "Keep on the Bench": today's numbers become the baseline, and any status move counts as seen. */
  const keep = useCallback((id: string) => {
    const c = pick([id], true)[0];
    if (!c) return;
    const before = snap([c]);
    data.updateCreator(c.id, keepPatch(c, verdictOf(c, criteria).level), { activity: `${c.name} kept on the Bench` });
    toast(`${c.name} stays on the Bench — you'll hear again only if they climb higher`, "success", { label: "Undo", run: () => restore(before) });
  }, [pick, snap, restore, data, criteria, toast]);

  /** You've seen the status move or the bounce (no toast: the popup was the message). */
  const seen = useCallback((id: string, what: { status?: EntityStatus; bounce?: string }) => {
    const c = pick([id], true)[0];
    if (!c) return;
    const b = readBench(c.bench);
    data.updateCreator(c.id, { bench: { ...b, ...(what.status ? { seen: what.status } : {}), ...(what.bounce ? { bounce: what.bounce } : {}) } }, { quiet: true });
  }, [pick, data]);

  return { bench, back, keep, seen };
}

/** One tap: below your criteria → the Bench (lists, board, cards). */
export function BenchButton({ creator, label = false }: { creator: Creator; label?: boolean }) {
  const { bench } = useBenchActions();
  return <button type="button" className={`bench-btn${label ? " with-label" : ""}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); bench([creator.id]); }} aria-label={`Move ${creator.name} to the Bench`} title="Below your criteria — move to the Bench: off your pipeline, follow-ups and Autopilot until they hit your criteria. Replies still reach you.">
    <BenchGlyph size={14} />{label && <span>Bench</span>}
  </button>;
}

/** "On the Bench · 3 days" — wherever a benched influencer shows. */
export function BenchTag({ creator }: { creator: Creator }) {
  if (!isBenched(creator)) return null;
  const age = benchAge(creator);
  return <span className="bench-tag" title={`On the Bench since ${dateLabel(creator.benched_at || "")} — no follow-ups, new threads or Autopilot. Replies still reach you.`}><BenchGlyph size={11} /> Bench<em> · {age}</em></span>;
}

/** The small mark beside a stage count: how many of that stage sit on the Bench (never inside the count). */
export function BenchMark({ count }: { count: number }) {
  if (!count) return null;
  return <i className="bench-mark" aria-hidden="true" title={`Plus ${count} on the Bench`}><BenchGlyph size={9} strokeWidth={2.6} />{count}</i>;
}

const hitWords = (hit: BenchHit) => (hit.level === "fits" ? "Hit your criteria" : "Hit your view floor");

/** The card that stands out: they climbed back over your bar while benched. Bring back, or keep them there. */
export function BenchHitBar({ creator, hit, wide = false }: { creator: Creator; hit: BenchHit; wide?: boolean }) {
  const { back, keep } = useBenchActions();
  const was = hit.was && hit.was !== hit.views ? ` · was ${compact(hit.was)}` : "";
  const bar = <div className={`bench-hit${wide ? " wide" : ""}`} role="group" aria-label={`${creator.name}: ${hitWords(hit)}`}>
    <span className="bench-hit-ico" aria-hidden="true"><TrendingUp size={15} /></span>
    <span className="bench-hit-text"><b>{hitWords(hit)}</b><span>{compact(hit.views)} avg views{was}{hit.level === "slight" ? " · engagement still a bit low" : ""}</span></span>
    <span className="bench-hit-acts">
      <button type="button" className="bench-hit-go" onClick={(e) => { e.preventDefault(); e.stopPropagation(); back([creator.id]); }} title={`Back to ${STATUS_LABELS[creator.pipeline_status]} — follow-ups pick them up again`}><Check size={14} /> Bring back</button>
      <button type="button" className="bench-hit-keep" onClick={(e) => { e.preventDefault(); e.stopPropagation(); keep(creator.id); }}>Keep benched</button>
    </span>
  </div>;
  // A table cell can't be a size container, so the wide bar brings its own.
  return wide ? <div className="bench-hit-cq">{bar}</div> : bar;
}

/** Bench mode: the bar that says where you are, so a glance after lunch explains the short list.
 *  It also holds the two bulk moves, so they're one tap away on a phone too (Quick actions is desktop only). */
export function BenchModeBar({ total, onLeave }: { total: number; onLeave: () => void }) {
  const view = useBench();
  const all = view.benched.length, below = view.below.length;
  const title = total ? `The Bench · ${total} resting off your pipeline` : all ? `The Bench · ${all} hidden by your filters` : "The Bench is empty";
  const text = total || all ? "No follow-ups, new threads or Autopilot here. Their replies still reach you, and anyone who hits your criteria comes back to your pipeline to ask."
    : below ? `${below} in your pipeline ${below === 1 ? "is" : "are"} under your criteria. Bench them one at a time from their row, or all at once.`
    : "Nobody in your pipeline is under your criteria right now.";
  return <div className="bench-bar" role="status">
    <span className="bench-bar-ico" aria-hidden="true"><BenchGlyph size={20} /></span>
    <span className="bench-bar-text"><b>{title}</b><span>{text}</span></span>
    <span className="bench-bar-acts">
      {below > 0 && <button type="button" className="bench-bar-link" onClick={() => openBenchBulk("bench")}>Bench {below} below criteria</button>}
      {all > 0 && <button type="button" className="bench-bar-link" onClick={() => openBenchBulk("back")}>Bring {all === 1 ? "them" : `all ${all}`} back</button>}
      <Button variant="secondary" size="sm" onClick={onLeave}><ArrowLeft size={14} /> Back to pipeline</Button>
    </span>
  </div>;
}

/** Top of a benched influencer's profile: since when, why, and the way back. */
export function BenchProfileStrip({ creator }: { creator: Creator }) {
  const view = useBench();
  const { back } = useBenchActions();
  if (!isBenched(creator)) return null;
  const hit = view.hits.get(creator.id);
  if (hit) return <div className="bench-profile hit"><BenchHitBar creator={creator} hit={hit} wide /></div>;
  const b = readBench(creator.bench);
  const why = b.level && b.level !== "none" ? `${LEVEL_LABEL[b.level].toLowerCase()}${b.views ? ` at ${compact(b.views)} avg views` : ""}` : b.how === "restored" ? "restored from the archive" : "";
  return <div className="bench-profile" role="status">
    <span className="bench-bar-ico" aria-hidden="true"><BenchGlyph size={18} /></span>
    <span className="bench-bar-text"><b>On the Bench since {dateLabel(creator.benched_at || "")}{why ? ` · ${why}` : ""}</b><span>Still {STATUS_LABELS[creator.pipeline_status]}. No follow-ups or Autopilot; their emails still sync and count. They come back to ask when they hit your criteria.</span></span>
    <Button variant="secondary" size="sm" onClick={() => back([creator.id])}><ArrowRight size={14} /> Bring back</Button>
  </div>;
}

// ——— The global layer: popups for big changes while benched, the baseline that follows them down, the bulk move. ———

export const BENCH_BULK = "if:bench-bulk";
export type BenchBulkMode = "bench" | "back";
export const openBenchBulk = (mode: BenchBulkMode) => window.dispatchEvent(new CustomEvent(BENCH_BULK, { detail: mode }));

type Ask = { key: string; kind: "move"; creator: Creator; from: EntityStatus; to: EntityStatus } | { key: string; kind: "bounce"; creator: Creator; at: string; address: string };
const ID = "bench-ask";

export function BenchLayer() {
  const data = useData();
  const criteria = useCriteria();
  const view = useBench();
  const wrong = useWrongEmails();
  const actions = useBenchActions();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState<Ask[] | null>(null);
  const [turn, setTurn] = useState(0);
  const [bulk, setBulk] = useState<BenchBulkMode | null>(null);
  // "Later" lasts for this visit; the dashboard keeps listing it until you choose.
  const later = useRef(new Set<string>());

  // They got further from your criteria since the baseline: the baseline follows, so a climb back counts again.
  useEffect(() => {
    if (!data.ready) return;
    for (const c of view.benched) {
      const next = rebaseline(c, verdictOf(c, criteria).level);
      if (next) data.updateCreator(c.id, { bench: { ...readBench(c.bench), level: next, views: Math.round(c.avg_views || 0) } }, { quiet: true });
    }
  }, [data.ready, view.benched, criteria]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const on = (e: Event) => { const mode = (e as CustomEvent).detail; if (mode === "bench" || mode === "back") setBulk(mode); }; window.addEventListener(BENCH_BULK, on); return () => window.removeEventListener(BENCH_BULK, on); }, []);
  useEffect(() => { const again = () => setTurn((t) => t + 1); window.addEventListener(STAGE_FREE, again); return () => window.removeEventListener(STAGE_FREE, again); }, []);

  const asks = useMemo(() => {
    const out: Ask[] = [];
    for (const c of view.moved) { const m = movedOnBench(c); if (m) out.push({ key: `m|${c.id}|${m.to}`, kind: "move", creator: c, ...m }); }
    for (const c of view.benched) {
      const w = wrong.get(c.id);
      if (!w || readBench(c.bench).bounce === w.at || new Date(w.at).getTime() < new Date(c.benched_at || 0).getTime()) continue;
      out.push({ key: `b|${c.id}|${w.at}`, kind: "bounce", creator: c, at: w.at, address: w.address });
    }
    return out;
  }, [view.moved, view.benched, wrong]);

  useEffect(() => {
    if (!data.ready || open || bulk || !pathname.startsWith("/app")) return;
    // Not on that influencer's own profile: the strip there says it already.
    const fresh = asks.filter((a) => !later.current.has(a.key) && !pathname.endsWith(`/influencers/${a.creator.id}`));
    if (!fresh.length) return;
    const t = window.setTimeout(() => { if (!stageBusy(ID) && takeStage(ID)) setOpen(fresh); }, 1100);
    return () => window.clearTimeout(t);
  }, [asks, data.ready, open, bulk, pathname, turn]);

  const close = useCallback(() => { setOpen(null); freeStage(ID); }, []);
  const step = useCallback((rest: Ask[]) => { if (rest.length) setOpen(rest); else close(); }, [close]);

  return <>
    {open?.length ? <BenchPopup ask={open[0]} more={open.length - 1}
      onLater={() => { open.forEach((a) => later.current.add(a.key)); close(); }}
      onKeep={() => { const a = open[0]; actions.seen(a.creator.id, a.kind === "move" ? { status: a.to } : { bounce: a.at }); step(open.slice(1)); }}
      onBack={() => { const a = open[0]; actions.back([a.creator.id]); step(open.slice(1)); }}
      onOpen={() => { const a = open[0]; if (a.kind === "bounce") actions.seen(a.creator.id, { bounce: a.at }); open.slice(1).forEach((x) => later.current.add(x.key)); close(); navigate(`/app/influencers/${a.creator.id}`); }} /> : null}
    {bulk && <BenchBulk key={bulk} mode={bulk} onClose={() => setBulk(null)} />}
  </>;
}

const moveWords = (c: Creator, from: EntityStatus, to: EntityStatus) => {
  const by = c.status_source === "gmail" ? "Gmail read their email and moved them" : "Their status moved";
  const was = `from ${STATUS_LABELS[from]} to ${STATUS_LABELS[to]} while they sat on the Bench`;
  if (to === "roster" || to === "signed") return { title: `${c.name} said yes — they're on your ${STATUS_LABELS[to]}`, lead: `${by} ${was}. Bring them back to work the deal, or keep them benched: they stay on your ${STATUS_LABELS[to]} either way.` };
  if (to === "denied") return { title: `${c.name} said no`, lead: `${by} ${was}. Keep them benched, or bring them back to try again later.` };
  if (to === "negotiating") return { title: `${c.name} is talking terms`, lead: `${by} ${was}. A deal is moving: you may want them back in your pipeline.` };
  return { title: `${c.name} moved to ${STATUS_LABELS[to]}`, lead: `${by} ${was}.` };
};

function BenchPopup({ ask, more, onLater, onKeep, onBack, onOpen }: { ask: Ask; more: number; onLater: () => void; onKeep: () => void; onBack: () => void; onOpen: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const c = ask.creator;
  useEffect(() => {
    primary.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onLater(); return; }
      if (e.key !== "Tab" || !card.current) return;
      const f = Array.from(card.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onLater, ask.key]);
  const words = ask.kind === "move" ? moveWords(c, ask.from, ask.to) : { title: `Your email to ${c.name} bounced`, lead: `${ask.address} doesn't work, so they never got it — it doesn't count as sent. They're on the Bench, so nothing else will tell you.` };
  return <div className="bp-scrim bench-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onLater(); }}>
    <div ref={card} key={ask.key} className="bp bench-pop" role="alertdialog" aria-modal="true" aria-labelledby="bench-pop-title" aria-describedby="bench-pop-lead">
      <div className="bench-pop-stage" aria-hidden="true">
        <span className="bench-pop-seat"><BenchGlyph size={30} strokeWidth={1.6} /></span>
        {ask.kind === "move"
          ? <span className="bench-pop-move"><StatusBadge status={ask.from} /><i><ArrowRight size={16} /></i><StatusBadge status={ask.to} /></span>
          : <span className="bench-pop-move bounce"><MailWarning size={22} /><b>Bounced</b></span>}
        <button type="button" className="bp-x" onClick={onLater} aria-label="Decide later"><X size={17} /></button>
      </div>
      <div className="bp-body">
        <span className="bp-eyebrow bench-eyebrow">{ask.kind === "move" ? "While on the Bench" : "Bench email"}{more ? ` · ${more} more` : ""}</span>
        <h2 id="bench-pop-title">{words.title}</h2>
        <p id="bench-pop-lead" className="bp-lead">{words.lead}</p>
        <div className="bp-actions">
          {ask.kind === "move"
            ? <><button ref={primary} type="button" className="bp-go bench-go" onClick={onBack}><Check size={16} /> Bring back</button><button type="button" className="bp-later" onClick={onKeep}>Keep on the Bench</button></>
            : <><button ref={primary} type="button" className="bp-go bench-go" onClick={onOpen}>Fix the address</button><button type="button" className="bp-later" onClick={onKeep}>Got it</button></>}
          <span className="ap-links">{ask.kind === "move" && <button type="button" className="aed-link" onClick={onOpen}>Open profile</button>}<button type="button" className="aed-link" onClick={onLater}>Later</button></span>
        </div>
      </div>
    </div>
  </div>;
}

/** Quick actions → "Bench everyone below criteria" / "Bring everyone back": the list first, then one tap. */
function BenchBulk({ mode, onClose }: { mode: BenchBulkMode; onClose: () => void }) {
  const view = useBench();
  const criteria = useCriteria();
  const actions = useBenchActions();
  // The list is fixed when the dialog opens: a refresh landing meanwhile never changes what you confirm.
  const [list] = useState(() => [...(mode === "bench" ? view.below : view.benched)].sort((a, b) => Number(inDeal(b)) - Number(inDeal(a)) || (b.avg_views || 0) - (a.avg_views || 0)));
  // In a deal (Negotiating, Roster, Signed) starts unticked: a whole-list move never empties your Roster by accident.
  const [picked, setPicked] = useState(() => new Set(list.filter((c) => mode === "back" || !inDeal(c)).map((c) => c.id)));
  const toggle = (id: string) => setPicked((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const all = picked.size === list.length;
  const deals = list.filter(inDeal).length;
  const go = () => { const ids = list.filter((c) => picked.has(c.id)).map((c) => c.id); if (mode === "bench") actions.bench(ids, "bulk"); else actions.back(ids); onClose(); };
  const title = mode === "bench" ? "Bench everyone below criteria" : "Bring everyone back from the Bench";
  const description = !list.length
    ? mode === "bench" ? "No one in your pipeline is under your view floor right now." : "The Bench is empty."
    : mode === "bench" ? `${list.length} in your pipeline ${list.length === 1 ? "is" : "are"} under your ${short(criteria.min_views)} view floor. They keep their status and history; follow-ups and Autopilot leave them alone until they hit your criteria.` : `${list.length} on the Bench. They go back to the status they have now, and follow-ups pick them up again.`;
  return <Modal open onClose={onClose} title={title} description={description}>
    {list.length > 0 && <div className="bench-bulk">
      <div className="bench-bulk-head"><button type="button" className="aed-link" onClick={() => setPicked(all ? new Set() : new Set(list.map((c) => c.id)))}>{all ? "Untick all" : "Tick all"}</button><span>{picked.size} of {list.length} ticked</span></div>
      {mode === "bench" && deals > 0 && <p className="bench-bulk-note">{deals} {deals === 1 ? "is" : "are"} in a deal — left unticked so your Roster and negotiations stay in view. Tick them if you mean it.</p>}
      <ul className="bench-bulk-list">{list.map((c) => <li key={c.id}><label className={picked.has(c.id) ? "on" : ""}>
        <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
        <Avatar name={c.name} path={c.avatar_path} size="sm" />
        <span className="bench-bulk-name"><strong>{c.name}</strong><small>{compact(c.avg_views || 0)} avg views{mode === "back" && view.hits.has(c.id) ? " · hit your criteria" : ""}</small></span>
        <StatusBadge status={c.pipeline_status} />
      </label></li>)}</ul>
    </div>}
    <div className="modal-actions"><Button variant="ghost" onClick={onClose}>{list.length ? "Cancel" : "Close"}</Button>{list.length > 0 && <Button onClick={go} disabled={!picked.size}>{mode === "bench" ? <><BenchGlyph size={15} /> Move {picked.size} to the Bench</> : <><ArrowRight size={15} /> Bring back {picked.size}</>}</Button>}</div>
  </Modal>;
}
