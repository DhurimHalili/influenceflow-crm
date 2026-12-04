import { BadgeCheck, Check, ChevronDown, CircleHelp, Hand, Hourglass, Lock, LockOpen, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Lane } from "../lib/followupEngine";
import { ROLE_HINT, ROLE_LABEL, type Arranged, type Phase, type Role, type StoredPlan } from "../lib/reachPlan";
import { dateLabel } from "../lib/utils";
import type { Brand, BrandContact } from "../types";

// The brand's email order on its profile (lib/reachPlan.ts): Top — the people who hold the creator budget (emailed
// first); Backup — written only when the Top people go quiet; Undecided — the rare person the AI couldn't place, until
// you pick. The ladder says the next move in one line; every card can be moved (drag, or the arrows) and re-roled.

// Plain marks: a check for "the right person to write", an hourglass for "waits its turn", a question for "your call".
export const ROLE_ICON: Record<Role, typeof BadgeCheck> = { lead: BadgeCheck, backup: Hourglass, skip: CircleHelp };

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
  role: a.role, by: a.by === "you" ? "you" : "auto", why: a.by === "rules" ? a.rule.why : a.why === "Set by you" ? "" : a.why, team: a.team, order: a.order >= 1000 ? null : a.order, at: a.by === "rules" ? "" : c.plan?.at || "", title: c.title, ai: a.ai, locked: !!c.plan?.locked, ...(c.plan?.got ? { got: c.plan.got } : {}), ...over,
});

/** The role chip on a card: tap to make them Top or Backup, or let the CRM place them from their title again. */
export function RoleChip({ a, name, onSet }: { a: Arranged; name: string; onSet: (role: Role | null) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const Icon = ROLE_ICON[a.role];
  const picks: Role[] = ["lead", "backup"];
  return <div className="rp-chip-wrap" ref={ref}>
    <button type="button" className={`rp-chip role-${a.role}`} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label={`${name}: ${ROLE_LABEL[a.role]}${a.by === "you" ? ", set by you" : ""}. Change`}>
      <Icon size={12} aria-hidden="true" />{ROLE_LABEL[a.role]}{a.by === "you" && <Hand size={10} className="rp-chip-by" aria-hidden="true" />}<ChevronDown size={11} aria-hidden="true" />
    </button>
    {open && <div className="bpl-menu rp-menu" role="menu">
      {picks.map((r) => { const I = ROLE_ICON[r]; return <button key={r} type="button" role="menuitemradio" aria-checked={a.role === r} className={`rp-opt role-${r}`} onClick={() => { setOpen(false); if (r !== a.role || a.by !== "you") onSet(r); }}>
        <I size={14} aria-hidden="true" /><span><b>{ROLE_LABEL[r]}</b><small>{ROLE_HINT[r]}</small></span>{a.role === r && <Check size={14} aria-hidden="true" />}
      </button>; })}
      {a.by === "you" && <button type="button" role="menuitem" className="rp-opt reset" onClick={() => { setOpen(false); onSet(null); }}><Wand2 size={14} aria-hidden="true" /><span>{a.got ? <><b>Back to the AI's place</b><small>The AI prompt put them in {ROLE_LABEL[a.got.role]}</small></> : <><b>Let the CRM decide</b><small>From their title: {ROLE_LABEL[a.rule.role]}</small></>}</span></button>}
    </div>}
  </div>;
}

export type Step = { id: string; name: string; role: Role; phase: Phase; next?: string; ready?: boolean };
/** The ladder over the cards: the Top people in order (with how each stands), then Backup (locked until they go quiet), and the next move in one sentence. */
export function PlanBar({ brand, steps, undecided, move, onJump }: { brand: Brand; steps: Step[]; undecided: number; move: { text: string; tone: "go" | "wait" | "done" | "none" }; onJump: (id: string) => void }) {
  const leads = steps.filter((s) => s.role === "lead");
  const backs = steps.filter((s) => s.role === "backup");
  return <div className="rp-bar">
    <div className="rp-bar-head">
      <div className="rp-bar-title">
        <span className="rp-bar-kicker">Email order</span>
        <strong>{leads.length ? `${leads.length} top` : "No top person yet"}{backs.length ? ` · ${backs.length} backup` : ""}{undecided ? ` · ${undecided} undecided` : ""}</strong>
      </div>
    </div>
    <ol className="rp-ladder" aria-label={`Who to email at ${brand.name}, in order`}>
      {leads.map((s, i) => <li key={s.id} className={`rp-step lead ph-${s.phase}`}>
        <button type="button" onClick={() => onJump(s.id)}><b className="rp-num">{i + 1}</b><span><strong>{first(s.name)}</strong><small>{PHASE_WORD[s.phase]}{s.next && (s.phase === "sequence" || s.phase === "away") ? ` · ${s.phase === "away" ? "back" : "next"} ${s.next}` : ""}</small></span></button>
      </li>)}
      {backs.length > 0 && <li className="rp-then" aria-hidden="true">then</li>}
      {backs.map((s) => <li key={s.id} className={`rp-step backup ph-${s.phase}${s.ready ? " ready" : ""}`}>
        <button type="button" onClick={() => onJump(s.id)} aria-label={`${s.name}, backup, ${s.ready ? "ready" : "waiting"} · ${PHASE_WORD[s.phase]}`}>
          <b className="rp-num">{s.ready ? <LockOpen size={12} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}</b><span><strong>{first(s.name)}</strong><small>{s.phase === "unsent" ? (s.ready ? "Ready" : "Waits") : PHASE_WORD[s.phase]}</small></span>
        </button>
      </li>)}
      {!steps.length && <li className="rp-empty">Nobody in the order yet — make someone Top.</li>}
    </ol>
    <p className={`rp-move tone-${move.tone}`}><i aria-hidden="true" />{move.text}</p>
  </div>;
}

/** One role's block of cards (drop zone for drag-and-drop). */
export function Tier({ role, count, note, children, onDropEnd, collapsible, open, onToggle }: { role: Role; count: number; note?: string; children: React.ReactNode; onDropEnd: () => void; collapsible?: boolean; open?: boolean; onToggle?: () => void }) {
  const Icon = ROLE_ICON[role];
  const head = <><span className={`rp-tier-ico role-${role}`} aria-hidden="true"><Icon size={15} /></span><span className="rp-tier-txt"><b>{ROLE_LABEL[role]} <em>{count}</em></b><small>{note || ROLE_HINT[role]}</small></span></>;
  return <section className={`rp-tier tier-${role}${collapsible && !open ? " closed" : ""}`} aria-label={ROLE_LABEL[role]} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onDropEnd(); }}>
    {collapsible ? <button type="button" className="rp-tier-head" onClick={onToggle} aria-expanded={!!open}>{head}<ChevronDown size={15} className={`rp-tier-caret${open ? " flip" : ""}`} aria-hidden="true" /></button> : <div className="rp-tier-head">{head}</div>}
    {(!collapsible || open) && (count ? <div className="bpp-grid">{children}</div> : <p className="rp-tier-empty">Nobody here — drag a card in, or use its role chip.</p>)}
  </section>;
}

/** In the Add / Edit person form: Top, Backup, or placed by the CRM from their title. */
export function PlanPick({ role, onRole }: { role: "" | Role; onRole: (r: "" | Role) => void }) {
  const opts: { v: "" | Role; label: string; hint: string; Icon: typeof BadgeCheck }[] = [
    { v: "", label: "From their title", hint: "The CRM places them", Icon: Wand2 },
    { v: "lead", label: ROLE_LABEL.lead, hint: "Email first", Icon: ROLE_ICON.lead },
    { v: "backup", label: ROLE_LABEL.backup, hint: "If the top go quiet", Icon: ROLE_ICON.backup },
  ];
  return <fieldset className="rp-pick">
    <legend>Where they go in the email order</legend>
    <div className="rp-pick-opts" role="radiogroup" aria-label="Where they go in the email order">
      {opts.map((o) => <label key={o.v || "auto"} className={`rp-pick-opt role-${o.v || "auto"}${role === o.v ? " on" : ""}`}>
        <input type="radio" name="rp-pick" checked={role === o.v} onChange={() => onRole(o.v)} />
        <o.Icon size={15} aria-hidden="true" /><span><b>{o.label}</b><small>{o.hint}</small></span>
      </label>)}
    </div>
  </fieldset>;
}
