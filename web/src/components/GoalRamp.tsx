import { ArrowRight, Check, ChevronDown, Link2, Mail, TrendingUp, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useGmail } from "../contexts/GmailContext";
import { useToast } from "../contexts/ToastContext";
import { useToday } from "../hooks/useChase";
import { useMailboxOrder } from "../hooks/useOutreach";
import { readGuard } from "../lib/mailboxGuard";
import { addDays, advanceRamp, FULL_DAYS, fullAt, mailboxLimits, RAMP_MAX, RAMP_STEP, rampDay, rampPlan, rampStarts, readChecked, readPins, readRamp, shiftStart, shouldAsk, stampNew, type RampChecked, type RampPlan } from "../lib/goalRamp";
import { dateFmt } from "../lib/days";
import { dayKeyIn, validZone } from "../lib/zones";
import { freeStage, stageBusy, STAGE_FREE, takeStage } from "../lib/popupStage";
import { hasSupabase } from "../lib/supabase";

// The weekly goal ramp (owner's rule, lib/goalRamp): 10 a day per mailbox in its first week, +10 a step, up to 50 —
// a step only after a week with 4 full days at its number. A popup asks on the first open of a week when your daily
// goal isn't this week's number: "Change it to 40" sets it at once; "Keep 20 this week" stays quiet until next
// Monday (or until a new mailbox changes the number). Each mailbox's limit follows the goal unless you set it.

const ID = "goal-ramp";
const zoneOf = (tz: string | undefined) => { if (validZone(tz)) return tz!; try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

/** This week's ramp for your connected mailboxes. Mounted once with `stamp` to write down new mailboxes' first week. */
export function useGoalRamp(stamp = false) {
  const data = useData();
  const gmail = useGmail();
  const day = useToday();
  const prefs = data.profile.preferences;
  const zone = zoneOf(prefs.timezone);
  const today = useMemo(() => dayKeyIn(zone, Date.now()), [zone, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const boxes = useMemo(() => gmail.mailboxes.map((m) => m.email.toLowerCase()), [gmail.mailboxes]);
  // Until this week is counted, last week's levels stand (the server reads the same day: `rampDay`).
  const checkedNow = useMemo(() => readChecked(prefs.ramp_checked), [prefs.ramp_checked]);
  const plan = useMemo(() => rampPlan(rampStarts(readRamp(prefs.mailbox_ramp), checkedNow), boxes, rampDay(today, checkedNow)), [prefs.mailbox_ramp, checkedNow, boxes, today]);
  const ready = hasSupabase && data.cloudLive && data.ready && !data.demoSeeded && gmail.loaded;
  // Emails each mailbox sent each day, on your clock (each email once; a bounce doesn't count).
  const sentByDay = useMemo(() => {
    const out = new Map<string, number>();
    const seen = new Set<string>();
    for (const e of data.emailEvents || []) {
      if (e.direction !== "out" || !e.mailbox || e.bounced_at || (e.gmail_id && seen.has(e.gmail_id))) continue;
      if (e.gmail_id) seen.add(e.gmail_id);
      const k = `${e.mailbox.toLowerCase()}|${dayKeyIn(zone, new Date(e.at).getTime())}`;
      out.set(k, (out.get(k) || 0) + 1);
    }
    return out;
  }, [data.emailEvents, zone]);
  const sent = useCallback((m: string, d: string) => sentByDay.get(`${m}|${d}`) || 0, [sentByDay]);

  useEffect(() => {
    if (!stamp || !ready || !boxes.length) return;
    // The day the CRM first recorded mail from each mailbox (not the emails' own dates: a new mailbox's old history doesn't count).
    const firstSeen: Record<string, string> = {};
    for (const e of data.emailEvents || []) {
      const m = (e.mailbox || "").toLowerCase();
      if (!m || !e.created_at) continue;
      const d = dayKeyIn(zone, new Date(e.created_at).getTime());
      if (!firstSeen[m] || d < firstSeen[m]) firstSeen[m] = d;
    }
    const next = stampNew(prefs.mailbox_ramp, boxes, today, firstSeen);
    if (next) { data.updateProfile({ preferences: { ...prefs, mailbox_ramp: next } }); return; }
    // Every mailbox has its first week: count last week's full days — a step only for the ones that earned it.
    // Only `ramp_checked` is written (the count and where it leaves each mailbox, in one key): a copy that missed it
    // counts again from the same inputs and gets the same answer, never a second step back.
    const counted = advanceRamp(readRamp(prefs.mailbox_ramp), boxes, today, readChecked(prefs.ramp_checked) ?? null, sent);
    if (counted) data.updateProfile({ preferences: { ...prefs, ramp_checked: counted } });
  }, [stamp, ready, boxes, today, prefs.mailbox_ramp, prefs.ramp_checked]); // eslint-disable-line react-hooks/exhaustive-deps

  const goal = prefs.daily_email_goal || 50;
  const pins = useMemo(() => readPins(prefs.mailbox_pins), [prefs.mailbox_pins]);
  const limits = useMemo(() => mailboxLimits(plan, goal, pins), [plan, goal, pins]);
  // Full days so far this week at each mailbox's ramp number (Monday → today).
  const fullSoFar = useMemo(() => {
    const out = new Map<string, number>();
    for (const b of plan.boxes) {
      let n = 0;
      for (let d = plan.week; d <= today; d = addDays(d, 1)) if (sent(b.mailbox, d) >= fullAt(b.perDay)) n++;
      out.set(b.mailbox, n);
    }
    return out;
  }, [plan, today, sent]);
  /** A number you set on one mailbox: it stops following the goal. null = follow the goal again. */
  const pin = (mailbox: string, n: number | null) => {
    const next = { ...pins };
    if (n === null) delete next[mailbox]; else next[mailbox] = Math.max(0, Math.min(RAMP_MAX, Math.round(n)));
    data.updateProfile({ preferences: { ...prefs, mailbox_pins: next } });
  };
  const setGoal = (n: number) => data.updateProfile({ preferences: { ...prefs, daily_email_goal: n } });
  const keep = () => data.updateProfile({ preferences: { ...prefs, goal_skip: { week: plan.week, total: plan.total } } });
  const shift = (mailbox: string, weeks: number) => {
    const box = plan.boxes.find((b) => b.mailbox === mailbox);
    if (!box) return;
    const start = shiftStart(box.start, weeks, today);
    // Where the ramp stands lives in ramp_checked once it was counted; before that, in the stamped first week.
    data.updateProfile({ preferences: checkedNow
      ? { ...prefs, ramp_checked: { ...checkedNow, starts: { ...(checkedNow.starts || {}), [mailbox]: start } } }
      : { ...prefs, mailbox_ramp: { ...(prefs.mailbox_ramp || {}), [mailbox]: start } } });
  };
  const checked: RampChecked | null = checkedNow ?? null;
  return { plan, goal, ready, today, setGoal, keep, shift, pin, limits, fullSoFar, checked, ask: ready && shouldAsk({ goal, plan, skip: prefs.goal_skip, checked }) };
}

let shownThisLoad = false;

export function GoalRampLayer() {
  const ramp = useGoalRamp(true);
  const { toast } = useToast();
  const { pathname } = useLocation();
  const [open, setOpen] = useState<null | { from: number; plan: RampPlan; checked: RampChecked | null }>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => { const again = () => setTurn((t) => t + 1); window.addEventListener(STAGE_FREE, again); return () => window.removeEventListener(STAGE_FREE, again); }, []);
  useEffect(() => {
    if (!ramp.ask || open || shownThisLoad || !pathname.startsWith("/app") || pathname.startsWith("/app/settings")) return;
    const t = window.setTimeout(() => {
      if (shownThisLoad || stageBusy(ID) || !takeStage(ID)) return;
      shownThisLoad = true;
      setOpen({ from: ramp.goal, plan: ramp.plan, checked: ramp.checked });
    }, 600);
    return () => window.clearTimeout(t);
  }, [ramp.ask, ramp.goal, ramp.plan, ramp.checked, open, pathname, turn]);

  const close = useCallback(() => { setOpen(null); freeStage(ID); }, []);
  if (!open) return null;
  const { plan, from, checked } = open;
  return <GoalRampPopup plan={plan} from={from} checked={checked} onClose={close}
    onChange={() => { ramp.setGoal(plan.total); close(); toast(`Daily goal is now ${plan.total} — ${plan.boxes.length} mailbox${plan.boxes.length === 1 ? "" : "es"} this week`, "success", { label: "Undo", run: () => ramp.setGoal(from) }); }}
    onKeep={() => { ramp.keep(); close(); toast(`Okay — your goal stays ${from} this week. We'll ask again next Monday.`, "info"); }} />;
}

function Stairs({ week, color, delay = 0 }: { week: number; color: string; delay?: number }) {
  const steps = RAMP_MAX / RAMP_STEP;
  return <span className="gr-stairs" aria-hidden="true" style={{ "--mbx-c": color } as CSSProperties}>
    {Array.from({ length: steps }, (_, i) => {
      const n = i + 1;
      const state = n < week ? "past" : n === week || (week > steps && n === steps) ? "now" : n === week + 1 ? "next" : "later";
      return <i key={n} className={state} style={{ height: `${28 + n * 14}%`, "--i": i, "--delay": `${delay}ms` } as CSSProperties} />;
    })}
  </span>;
}

function useCount(from: number, to: number, ms = 900) {
  const [v, setV] = useState(from);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setV(to); return; }
    let raf = 0; const t0 = performance.now() + 450;
    const tick = (t: number) => { const p = Math.max(0, Math.min(1, (t - t0) / ms)); setV(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to, ms]);
  return v;
}

/** How last week went for one mailbox — why it moved up or stayed. */
function lastWeekLine(b: RampPlan["boxes"][number], checked: RampChecked | null): string {
  const r = checked?.last[b.mailbox];
  if (b.full && (!r || r.held)) return "Full speed";
  if (!r) return b.week === 1 ? "First week" : `Week ${b.week}`;
  if (r.held) return `Up from ${r.level} · ${r.days} full days`;
  return `Stays at ${r.level} · ${r.days} of ${FULL_DAYS} full days`;
}

function GoalRampPopup({ plan, from, checked, onClose, onChange, onKeep }: { plan: RampPlan; from: number; checked: RampChecked | null; onClose: () => void; onChange: () => void; onKeep: () => void }) {
  const order = useMailboxOrder();
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const shown = useCount(from, plan.total);
  const up = plan.total > from;
  const weekOf = dateFmt({ day: "numeric", month: "short" }).format(new Date(`${plan.week}T12:00:00`));
  useEffect(() => {
    primary.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab" || !card.current) return;
      const f = Array.from(card.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const n = plan.boxes.length;
  return <div className="gr-scrim">
    <div ref={card} className="gr" role="alertdialog" aria-modal="true" aria-labelledby="gr-title" aria-describedby="gr-lead">
      <div className="gr-head">
        <span className="gr-eyebrow"><TrendingUp size={14} aria-hidden="true" /> New week · {weekOf}</span>
        <button type="button" className="gr-x" onClick={onClose} aria-label="Close — ask me next time I open the CRM"><X size={17} /></button>
        <div className="gr-hero" aria-live="polite">
          <span className={`gr-old${from === plan.total ? " same" : ""}`}>{from}</span>
          <ArrowRight className="gr-arrow" size={26} aria-hidden="true" />
          <b className="gr-new">{shown}</b>
          <span className="gr-unit">emails a day</span>
        </div>
      </div>
      <div className="gr-body">
        <h2 id="gr-title">{up ? `This week your target is ${plan.total} a day.` : `This week your mailboxes are set for ${plan.total} a day.`}</h2>
        <p id="gr-lead" className="gr-lead">A mailbox starts at {RAMP_STEP} a day and moves up {RAMP_STEP} after a week with {FULL_DAYS} full days at its number, up to {RAMP_MAX}. A week short of that, it stays — so it warms up for real. You have {n} mailbox{n === 1 ? "" : "es"}: this week's target is <b>{plan.total}</b>{up ? "" : ` — your goal is ${from}`}.</p>
        <ul className="gr-boxes">
          {plan.boxes.map((b, i) => {
            const idx = Math.max(0, order.indexOf(b.mailbox));
            return <li key={b.mailbox} className={`mbx-${idx % 6}`}>
              <span className="gr-mail"><Mail size={14} aria-hidden="true" /><span title={b.mailbox}>{b.mailbox}</span></span>
              <span className="gr-week">{lastWeekLine(b, checked)}</span>
              <Stairs week={b.week} color="var(--mbx)" delay={i * 160} />
              <b className="gr-per">{b.perDay}<small>/day</small></b>
            </li>;
          })}
        </ul>
        <p className="gr-next">{plan.nextTotal > plan.total ? <>Next Monday: <b>{plan.nextTotal} a day</b> — if each mailbox has {FULL_DAYS} full days this week.</> : <>Every mailbox is at full speed — {plan.total} a day from here on.</>}</p>
        <div className="gr-actions">
          <button ref={primary} type="button" className="gr-go" onClick={onChange}><Check size={16} aria-hidden="true" /> Change my goal to {plan.total}</button>
          <button type="button" className="gr-keep" onClick={onKeep}>Keep {from} this week</button>
        </div>
        <p className="gr-foot">Autopilot sends your goal, split over your mailboxes — up to {RAMP_MAX} each. Settings → Daily goal shows each one.</p>
      </div>
    </div>
  </div>;
}

/**
 * Settings → Daily goal: this week's ramp ("Use N"), and each mailbox's number today — it follows your daily goal
 * (split over the mailboxes, weighed by the ramp, up to 50 each) until you set it with − / +; "Follow goal" hands it back. Its ramp week moves under "Adjust".
 */
export function GoalRampSettings() {
  const ramp = useGoalRamp();
  const order = useMailboxOrder();
  const { toast } = useToast();
  const [weeks, setWeeks] = useState(false);
  if (!ramp.ready || !ramp.plan.boxes.length) return null;
  const { plan, goal, limits, fullSoFar } = ramp;
  const sum = limits.reduce((s, l) => s + l.limit, 0);
  const pinned = limits.some((l) => l.pinned);
  const step = (mailbox: string, now: number, d: number) => ramp.pin(mailbox, Math.max(0, Math.min(RAMP_MAX, Math.round((now + d) / 5) * 5)));
  return <div className="gr-set">
    <div className="gr-set-head"><span><b>This week's ramp: {plan.total} a day</b><small>A mailbox moves up {RAMP_STEP} after a week with {FULL_DAYS} full days at its number, up to {RAMP_MAX}.{plan.nextTotal > plan.total ? ` Next step: ${plan.nextTotal} a day.` : ""}</small></span>
      {goal !== plan.total && <button type="button" className="btn btn-sm" onClick={() => { const before = goal; ramp.setGoal(plan.total); toast(`Daily goal is now ${plan.total}`, "success", { label: "Undo", run: () => ramp.setGoal(before) }); }}>Use {plan.total}</button>}
    </div>
    <p className="gr-split">{sum < goal
      ? <>Your mailboxes send <b>{sum} a day</b> at most — {goal - sum} short of your goal of {goal}. {pinned ? "Raise one with +, add a mailbox or" : `${RAMP_MAX} a mailbox is the most — add a mailbox or`} lower the goal.</>
      : <>Your goal of <b>{goal}</b> is split over your mailboxes{pinned ? ", except the ones you set" : ""}, up to {RAMP_MAX} each. Set one yourself with − / +.</>}</p>
    <ul className="gr-set-list">{limits.map((l) => {
      const b = plan.boxes.find((x) => x.mailbox === l.mailbox)!;
      const days = Math.min(FULL_DAYS, fullSoFar.get(l.mailbox) || 0);
      return <li key={l.mailbox} className={`mbx-${Math.max(0, order.indexOf(l.mailbox)) % 6}${l.pinned ? " pinned" : ""}`}>
        <span className="gr-who">
          <span className="gr-mail"><Mail size={14} aria-hidden="true" /><span title={l.mailbox}>{l.mailbox}</span></span>
          <small className="gr-prog">{b.full ? `Ramp ${b.perDay} · full speed` : <>Ramp {b.perDay} · <b className={days >= FULL_DAYS ? "done" : ""}>{days} of {FULL_DAYS}</b> full days this week</>}</small>
        </span>
        <Stairs week={b.week} color="var(--mbx)" />
        <span className="gr-limit">
          <span className="day-stepper" role="group" aria-label={`Emails a day from ${l.mailbox}`}>
            <button type="button" onClick={() => step(l.mailbox, l.limit, -5)} disabled={l.limit <= 0} aria-label="5 fewer a day">−</button>
            <b>{l.limit ? <>{l.limit}<small>/day</small></> : "Off"}</b>
            <button type="button" onClick={() => step(l.mailbox, l.limit, 5)} disabled={l.limit >= RAMP_MAX} aria-label="5 more a day">+</button>
          </span>
          {l.pinned
            ? <button type="button" className="gr-follow on" onClick={() => ramp.pin(l.mailbox, null)} title="You set this number — it doesn't follow your daily goal. Click to let it follow again."><Link2 size={12} aria-hidden="true" />Set by you · follow goal</button>
            : <small className="gr-follow">Follows your goal</small>}
        </span>
        {weeks && <span className="gr-weekrow">
          <span>Ramp week — if it started earlier or later</span>
          <span className="day-stepper" role="group" aria-label={`Ramp week for ${l.mailbox}`}>
            <button type="button" onClick={() => ramp.shift(l.mailbox, -1)} disabled={b.week <= 1} aria-label="One week earlier in the ramp">−</button>
            <b>Week {b.week}</b>
            <button type="button" onClick={() => ramp.shift(l.mailbox, 1)} disabled={b.full} aria-label="One week further in the ramp">+</button>
          </span>
        </span>}
      </li>;
    })}</ul>
    <button type="button" className="gr-adjust" onClick={() => setWeeks((v) => !v)} aria-expanded={weeks}>{weeks ? "Done" : "A mailbox was already warm? Adjust its ramp week"}<ChevronDown size={14} aria-hidden="true" /></button>
    <GuardSwitches />
  </div>;
}

/** Keep every mailbox at its limit — what the CRM may take back when your own sends push one over. */
function GuardSwitches() {
  const data = useData();
  const prefs = data.profile.preferences;
  const g = readGuard(prefs.mailbox_guard);
  const set = (next: Partial<typeof g>) => data.updateProfile({ preferences: { ...prefs, mailbox_guard: { ...g, ...next } } });
  return <div className="gr-guard">
    <label className="switch-row"><input type="checkbox" checked={g.on} onChange={(e) => set({ on: e.target.checked })} /><span className="switch" aria-hidden="true" />
      <span><b>Never past a mailbox's limit</b><small>When your own replies or emails push a mailbox over, the CRM takes back what hasn't gone out yet — Autopilot's follow-ups first. You're shown who, so you can write to them tomorrow or DM them.</small></span></label>
    {g.on && <label className="switch-row gr-guard-sub"><input type="checkbox" checked={g.gmail} onChange={(e) => set({ gmail: e.target.checked })} /><span className="switch" aria-hidden="true" />
      <span><b>Also emails I scheduled in Gmail</b><small>Follow-ups first, then new emails, replies last. They go to Gmail's Trash for 30 days. Needs “Manage drafts and send” on the mailbox.</small></span></label>}
  </div>;
}
