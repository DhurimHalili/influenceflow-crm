import { BadgeCheck, Check, ChevronDown, CircleMinus, Hand, Hourglass, Loader2, Lock, LockOpen, Pin, Sparkles, Wand2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { keysCall } from "../lib/apiKeys";
import type { Lane } from "../lib/followupEngine";
import { ROLE_HINT, ROLE_LABEL, ROLES, type Arranged, type Phase, type Role, type StoredPlan } from "../lib/reachPlan";
import { dateLabel, daysAgoLabel } from "../lib/utils";
import type { Brand, BrandContact } from "../types";

// The brand's email order on its profile (owner, Dec 2 2026 — lib/reachPlan.ts): who holds the creator budget
// (email first), who's Plan B (only when they go quiet) and who to leave out. The ladder at the top says the next
// move in one line; every card can be moved (drag, or the arrows) and re-roled by hand — "Rank again" (or a new
// people search) lets the CRM decide again, with the AI reading every title together.

// Plain, friendly marks: a check for "the right person to write", an hourglass for "waits its turn", a minus for "not this one".
export const ROLE_ICON: Record<Role, typeof BadgeCheck> = { lead: BadgeCheck, backup: Hourglass, skip: CircleMinus };

/** Where this person stands with you, for the plan: not written yet, in follow-ups, gone quiet, said no, answered. */
export function phaseOf(l: Lane): Phase {
  const c = l.contact;
  const said = [...l.events].reverse().find((e) => e.direction === "in" && !e.bounced_at && e.reply_kind !== "auto" && e.reply_kind !== "reaction");
  if (c?.pipeline_status === "denied" || said?.intent === "no_person" || said?.intent === "no_brand") return "no";
  const s = l.state;
  if (l.replies > 0 || s.kind === "reply-needed" || (s.kind === "idle" && s.reason === "covered")) return "answered";
  if (!l.events.some((e) => e.direction === "out") && !l.followups.length) return l.email || c?.linkedin_url ? "unsent" : "noemail";
  if (s.kind === "idle" && s.reason === "away") return "away";
  if (s.kind === "waiting" || s.kind === "due") return "sequence";
  return "quiet";
}
export const PHASE_WORD: Record<Phase, string> = { unsent: "Not written yet", noemail: "No email yet", sequence: "In follow-ups", away: "Away", quiet: "Went quiet", no: "Said no", answered: "Answered" };
/** The next follow-up's date, for "Wait — Mary is still in follow-ups (next Dec 7)". */
export const nextOf = (l: Lane) => (l.state.kind === "waiting" || l.state.kind === "due" ? dateLabel(l.state.due) : l.state.kind === "idle" && l.state.reason === "away" && l.state.until ? dateLabel(l.state.until) : undefined);

const first = (s: string) => String(s || "").trim().split(/\s+/)[0] || s;

/** The plan to store for one person (validated again by setPlans → readPlan). */
export const storedOf = (a: Arranged, c: BrandContact, over: Partial<StoredPlan> = {}): StoredPlan => ({
  role: a.role, by: a.by === "you" ? "you" : "auto", why: a.by === "rules" ? a.rule.why : a.why === "Set by you" ? "" : a.why, team: a.team, order: a.order >= 1000 ? null : a.order, at: a.by === "rules" ? "" : c.plan?.at || "", title: c.title, ai: a.ai, locked: !!c.plan?.locked, ...over,
});

type RankAnswer = { ok: boolean; plans: { id: string; role: Role; why: string; team: string; order: number; ai: boolean }[]; ai: boolean; at: string };
/**
 * "Rank again" (and every new search): the server reads everyone at the brand (rules + AI) and the app stores it —
 * for everyone whose "Update on new searches" is on (yours included). People you switched it off for are never
 * touched; the AI is told where they sit so it plans around them. Nobody is ever removed.
 */
export function useRank(brand: Brand, contacts: BrandContact[]) {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const rank = useCallback(async (why: "button" | "search") => {
    if (busy) return;
    setBusy(true);
    const pinned = live.current.contacts.filter((c) => c.brand_id === brand.id && c.plan?.locked);
    const r = await keysCall<RankAnswer>({ action: "people_plan", id: brand.id, fixed: pinned.slice(0, 60).map((c) => ({ id: c.id, role: c.plan!.role })) });
    setBusy(false);
    if (!r.data?.ok) { if (why === "button") toast(r.error || "Couldn't rank them this time — your order is unchanged. Try again in a minute.", "error"); return; }
    const now = live.current.contacts.filter((c) => c.brand_id === brand.id);
    const before = now.map((c) => ({ id: c.id, plan: c.plan ?? null }));
    const mine = now.filter((c) => c.plan?.by === "you" && !c.plan.locked).length;
    const kept = now.filter((c) => c.plan?.locked).length;
    const plans = r.data.plans.filter((p) => now.some((c) => c.id === p.id && !c.plan?.locked)).map((p) => {
      const c = now.find((x) => x.id === p.id)!;
      return { id: p.id, plan: { role: p.role, by: "auto" as const, why: p.why, team: p.team, order: p.order, at: r.data!.at, title: c.title, ai: p.ai, locked: false } };
    });
    if (!plans.length) return;
    const count = (role: Role) => plans.filter((p) => p.plan.role === role).length;
    live.current.setPlans(brand.id, plans, `Ranked who to email at ${brand.name}: ${count("lead")} budget owner${count("lead") === 1 ? "" : "s"}, ${count("backup")} plan B, ${count("skip")} left out`);
    toast(`${why === "search" ? "New search · " : ""}${count("lead")} budget owner${count("lead") === 1 ? "" : "s"} · ${count("backup")} plan B · ${count("skip")} left out${r.data.ai ? " — the AI read every title" : " — by the rules (no AI answered)"}${mine ? ` · ${mine} you'd moved updated` : ""}${kept ? ` · ${kept} pinned by you kept as is` : ""}`, "success", { label: "Undo", run: () => live.current.setPlans(brand.id, before) });
  }, [brand.id, brand.name, busy, toast]);
  // A new people search (or paste) re-ranks the whole brand (owner: "when searched again it arranges automatically").
  const ranked = useRef(rank);
  ranked.current = rank;
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<{ brandId: string }>).detail?.brandId === brand.id && contacts.length) void ranked.current("search"); };
    window.addEventListener("if:people-searched", on);
    return () => window.removeEventListener("if:people-searched", on);
  }, [brand.id, contacts.length]);
  return { rank, busy };
}

/** Tell the brand's People section that a search / paste just finished (it re-ranks). */
export const announceSearch = (brandId: string) => window.dispatchEvent(new CustomEvent("if:people-searched", { detail: { brandId } }));

/**
 * The role chip on a card: tap to set Budget owner / Plan B / Leave out, switch "Update on new searches" (off = pinned:
 * nothing but you ever moves them), or let the CRM decide again.
 */
export function RoleChip({ a, name, onSet, onPin }: { a: Arranged; name: string; onSet: (role: Role | null) => void; onPin: (locked: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const Icon = ROLE_ICON[a.role];
  return <div className="rp-chip-wrap" ref={ref}>
    <button type="button" className={`rp-chip role-${a.role}`} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label={`${name}: ${ROLE_LABEL[a.role]}${a.locked ? ", pinned by you" : a.by === "you" ? ", set by you" : ""}. Change`}>
      <Icon size={12} aria-hidden="true" />{ROLE_LABEL[a.role]}{a.locked ? <Pin size={10} className="rp-chip-by" aria-hidden="true" /> : a.by === "you" && <Hand size={10} className="rp-chip-by" aria-hidden="true" />}<ChevronDown size={11} aria-hidden="true" />
    </button>
    {open && <div className="bpl-menu rp-menu" role="menu">
      {ROLES.map((r) => { const I = ROLE_ICON[r]; return <button key={r} type="button" role="menuitemradio" aria-checked={a.role === r} className={`rp-opt role-${r}`} onClick={() => { setOpen(false); if (r !== a.role || a.by !== "you") onSet(r); }}>
        <I size={14} aria-hidden="true" /><span><b>{ROLE_LABEL[r]}</b><small>{ROLE_HINT[r]}</small></span>{a.role === r && <Check size={14} aria-hidden="true" />}
      </button>; })}
      <label className="rp-pin switch-row"><input type="checkbox" role="switch" checked={!a.locked} onChange={(e) => onPin(!e.target.checked)} /><span className="switch" aria-hidden="true" /><span><b>Update on new searches</b><small>{a.locked ? "Off — stays exactly where you put them" : "On — a new search can move them (never removes them)"}</small></span></label>
      {(a.by === "you" || a.locked) && <button type="button" role="menuitem" className="rp-opt reset" onClick={() => { setOpen(false); onSet(null); }}><Wand2 size={14} aria-hidden="true" /><span><b>Let the CRM decide</b><small>It says: {ROLE_LABEL[a.rule.role]} — {a.rule.why}</small></span></button>}
    </div>}
  </div>;
}

export type Step = { id: string; name: string; role: Role; phase: Phase; next?: string; ready?: boolean };
/**
 * The ladder over the cards: the budget owners in order (with how each stands), then Plan B (locked until they go
 * quiet), the next move in one sentence, and "Rank again" with when / how the order was set.
 */
export function PlanBar({ brand, steps, skipped, move, meta, busy, onRank, onJump }: {
  brand: Brand; steps: Step[]; skipped: number; move: { text: string; tone: "go" | "wait" | "done" | "none" }; meta: { ai: boolean; at: string; mine: number; pinned: number }; busy: boolean; onRank: () => void; onJump: (id: string) => void;
}) {
  const leads = steps.filter((s) => s.role === "lead");
  const backs = steps.filter((s) => s.role === "backup");
  return <div className="rp-bar">
    <div className="rp-bar-head">
      <div className="rp-bar-title">
        <span className="rp-bar-kicker">Email order</span>
        <strong>{leads.length ? `${leads.length} budget owner${leads.length === 1 ? "" : "s"}` : "No budget owner yet"}{backs.length ? ` · ${backs.length} plan B` : ""}{skipped ? ` · ${skipped} left out` : ""}</strong>
      </div>
      <button type="button" className="bpl-btn rp-rank" onClick={onRank} disabled={busy} aria-describedby={`rp-meta-${brand.id}`}>
        {busy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}{busy ? "Ranking…" : meta.at ? "Rank again" : "Rank with AI"}
      </button>
    </div>
    <ol className="rp-ladder" aria-label={`Who to email at ${brand.name}, in order`}>
      {leads.map((s, i) => <li key={s.id} className={`rp-step lead ph-${s.phase}`}>
        <button type="button" onClick={() => onJump(s.id)}><b className="rp-num">{i + 1}</b><span><strong>{first(s.name)}</strong><small>{PHASE_WORD[s.phase]}{s.next && (s.phase === "sequence" || s.phase === "away") ? ` · ${s.phase === "away" ? "back" : "next"} ${s.next}` : ""}</small></span></button>
      </li>)}
      {backs.length > 0 && <li className="rp-then" aria-hidden="true">then</li>}
      {backs.map((s) => <li key={s.id} className={`rp-step backup ph-${s.phase}${s.ready ? " ready" : ""}`}>
        <button type="button" onClick={() => onJump(s.id)} aria-label={`${s.name}, plan B, ${s.ready ? "ready" : "waiting"} · ${PHASE_WORD[s.phase]}`}>
          <b className="rp-num">{s.ready ? <LockOpen size={12} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}</b><span><strong>{first(s.name)}</strong><small>{s.phase === "unsent" ? (s.ready ? "Ready" : "Waits") : PHASE_WORD[s.phase]}</small></span>
        </button>
      </li>)}
      {!steps.length && <li className="rp-empty">Add the people you know at {brand.name} — the CRM puts the budget owners first.</li>}
    </ol>
    <p className={`rp-move tone-${move.tone}`}><i aria-hidden="true" />{move.text}</p>
    <small className="rp-meta" id={`rp-meta-${brand.id}`}>{[meta.at ? `Ranked ${daysAgoLabel(meta.at).toLowerCase()} by ${meta.ai ? "the AI and the rules" : "the rules"}` : "Placed by the rules from each title", meta.mine ? `${meta.mine} placed by you` : "", meta.pinned ? `${meta.pinned} pinned (new searches leave ${meta.pinned === 1 ? "them" : "those"})` : "", meta.at || meta.mine || meta.pinned ? "a new people search ranks the rest again" : "Rank with AI to read them all together"].filter(Boolean).join(" · ")}</small>
  </div>;
}

/** One role's block of cards (drop zone for drag-and-drop). */
export function Tier({ role, count, note, children, onDropEnd, collapsible, open, onToggle }: { role: Role; count: number; note?: string; children: React.ReactNode; onDropEnd: () => void; collapsible?: boolean; open?: boolean; onToggle?: () => void }) {
  const Icon = ROLE_ICON[role];
  const head = <><span className={`rp-tier-ico role-${role}`} aria-hidden="true"><Icon size={15} /></span><span className="rp-tier-txt"><b>{role === "lead" ? "Email first" : role === "backup" ? "Plan B" : "Leave out"} <em>{count}</em></b><small>{note || ROLE_HINT[role]}</small></span></>;
  return <section className={`rp-tier tier-${role}${collapsible && !open ? " closed" : ""}`} aria-label={ROLE_LABEL[role]} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onDropEnd(); }}>
    {collapsible ? <button type="button" className="rp-tier-head" onClick={onToggle} aria-expanded={!!open}>{head}<ChevronDown size={15} className={`rp-tier-caret${open ? " flip" : ""}`} aria-hidden="true" /></button> : <div className="rp-tier-head">{head}</div>}
    {(!collapsible || open) && (count ? <div className="bpp-grid">{children}</div> : <p className="rp-tier-empty">Nobody here — drag a card in, or use its role chip.</p>)}
  </section>;
}

/** In the Add / Edit person form: where they go in the email order, and whether new searches may move them. */
export function PlanPick({ role, auto, onRole, onAuto }: { role: "" | Role; auto: boolean; onRole: (r: "" | Role) => void; onAuto: (on: boolean) => void }) {
  const opts: { v: "" | Role; label: string; hint: string; Icon: typeof BadgeCheck }[] = [
    { v: "", label: "Let the CRM decide", hint: "Placed from their title", Icon: Wand2 },
    ...ROLES.map((r) => ({ v: r, label: ROLE_LABEL[r], hint: r === "lead" ? "Email first" : r === "backup" ? "If the first ones go quiet" : "Don't email", Icon: ROLE_ICON[r] })),
  ];
  return <fieldset className="rp-pick">
    <legend>Where they go in the email order</legend>
    <div className="rp-pick-opts" role="radiogroup" aria-label="Where they go in the email order">
      {opts.map((o) => <label key={o.v || "auto"} className={`rp-pick-opt role-${o.v || "auto"}${role === o.v ? " on" : ""}`}>
        <input type="radio" name="rp-pick" checked={role === o.v} onChange={() => onRole(o.v)} />
        <o.Icon size={15} aria-hidden="true" /><span><b>{o.label}</b><small>{o.hint}</small></span>
      </label>)}
    </div>
    <label className="switch-row rp-pick-auto"><input type="checkbox" role="switch" checked={auto} onChange={(e) => onAuto(e.target.checked)} /><span className="switch" aria-hidden="true" />
      <span><b>Update on new searches</b><small>{auto ? "On — every new search re-checks where they belong. They're never removed." : "Off — they stay exactly where you put them, whatever a search finds."}</small></span></label>
  </fieldset>;
}
