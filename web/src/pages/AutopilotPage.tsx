import { AnswerGuard } from "../components/AnswerGuard";
import { NoTemplateCard } from "../components/NoTemplate";
import { TrimList, useMailboxTrims } from "../components/LimitGuard";
import { AlertTriangle, ArrowRight, BedDouble, Building2, Check, ChevronDown, Clock3, Layers, Loader2, Mail, Moon, PenLine, PlaneTakeoff, RefreshCcw, RotateCcw, Send, ShieldCheck, Sparkles, Square, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCoach } from "../components/Coach";
import { Avatar, Button, Modal, PageHeader } from "../components/ui";
import { useAutopilot, useAutopilotPrefs, type PlanAnswer, type PlanRow, type QueueItem } from "../contexts/AutopilotContext";
import { useData } from "../contexts/DataContext";
import { useGmail } from "../contexts/GmailContext";
import { useToast } from "../contexts/ToastContext";
import { templateCount, readTemplates, ROUNDS, type HoldWhy } from "../lib/autopilot";
import { ordinal } from "../lib/followupEngine";
import { timeIn, dayEndIn, dayStartIn, placeOf } from "../lib/zones";
import { useOutreach } from "../hooks/useOutreach";
import { useSessionState } from "../hooks/useSessionState";
import { useChase } from "../hooks/useChase";
import { useAutopilotWaiting } from "../components/AutopilotTag";
import { minutesOf } from "../lib/autopilot";
import { dateFmt } from "../lib/days";
import { FillAsk } from "../components/FillAsk";
import { BrandDesk } from "../components/BrandDesk";

// Autopilot: follow-ups the CRM sends for you — only to influencers who never
// answered, with your own templates, at their daytime, never past your
// midnight. One screen: today's number and what's ready, "send N for me" with
// a plan you see before anything is queued, today's queue, and the night fill.

// Clock times in YOUR time zone (Settings), like "today" and "left today" — never the browser's: a laptop whose
// Windows time zone was wrong showed 3:12 PM for a send due in 9 minutes. Set by the page on every render.
let shownZone: string | undefined;
const hm = (ms: number) => dateFmt({ hour: "numeric", minute: "2-digit", ...(shownZone ? { timeZone: shownZone } : {}) }).format(ms);
const left = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`; };
const inWords = (ms: number) => { const m = Math.round(ms / 60_000); return m <= 0 ? "now" : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} h ${m % 60} min`; };
const ORIGIN: Record<QueueItem["origin"], string> = { batch: "You started it", fill: "Night fill", manual: "From their profile" };
const REASON: Record<string, string> = {
  no_answer: "Its words didn't answer your last email's question — not sent",
  replied: "They replied — cancelled", you_followed_up: "You followed up yourself", scheduled_in_gmail: "You scheduled one in Gmail", goal_met: "Goal already met",
  day_over: "The day ended first", mailbox_full: "Mailbox reached its daily limit — taken back", their_night: "Too late in their day", status: "No longer Contacted / No reply", bench: "Moved to the Bench", gone: "Conversation gone from Gmail", fill_off: "Night fill switched off",
  by_you: "Cancelled by you", mailbox: "Mailbox can't send — reconnect it", mailbox_limit: "Mailbox hit its daily limit", no_recipient: "Couldn't tell who to send to", interrupted: "Interrupted — not sent", gmail_busy: "Gmail was busy", access: "Account not approved",
};
const HELD: Record<HoldWhy, { title: string; fix?: { to: string; label: string } }> = {
  "no-template": { title: "No template for that follow-up yet", fix: { to: "/app/settings#follow-templates", label: "Write one" } },
  "no-answer": { title: "No template answers their last question", fix: { to: "/app/settings#follow-templates", label: "Add the answer" } },
  mailbox: { title: "Their mailbox isn't connected or can't send", fix: { to: "/app/settings#gmail", label: "Reconnect" } },
  "new-thread": { title: "4 follow-ups done — a new thread is next", fix: { to: "/app/influencers?follow=thread", label: "See them" } },
  "past-4": { title: "Past the 4th follow-up" },
  "other-channel": { title: "On another channel, or email reminders off" },
  "no-thread": { title: "No email thread to reply in" },
  paused: { title: "A no-follow-up day (Settings → Weekends)", fix: { to: "/app/settings#weekend", label: "Weekends" } },
  bounced: { title: "Their email bounced — fix the address first" },
  unsaved: { title: "Someone at the brand you haven't saved as a person yet", fix: { to: "/app/brands", label: "Save them" } },
};

function Ring({ value, goal }: { value: number; goal: number }) {
  const size = 92, r = 40, c = 2 * Math.PI * r, p = Math.min(1, goal ? value / goal : 0);
  return <svg className="ap-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true"><circle cx={46} cy={46} r={r} className="track" /><circle cx={46} cy={46} r={r} className={`fill${p >= 1 ? " done" : ""}`} strokeDasharray={c} strokeDashoffset={c * (1 - p)} /></svg>;
}

/** Each mailbox's day: used / limit, the room left, and (when you choose per mailbox) how many go from it. */
function BoxLimits({ boxes, perBox, max, onChange }: { boxes: { mailbox: string; limit: number; used: number; room: number; ready: number }[]; perBox: Record<string, number> | null; max: (m: string) => number; onChange: (m: string, n: number) => void }) {
  return <ul className="ap-boxes" aria-label="Each mailbox today">{boxes.map((b) => {
    const pct = Math.min(100, b.limit ? (b.used / b.limit) * 100 : 100);
    const n = perBox?.[b.mailbox] ?? 0;
    const top = max(b.mailbox);
    return <li key={b.mailbox} className={b.room ? "" : "is-full"}>
      <span className="ap-box-name" title={b.mailbox}>{b.mailbox.split("@")[0]}</span>
      <span className="ap-box-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
      <span className="ap-box-num">{b.used}/{b.limit}</span>
      {perBox ? <span className="ap-box-step">
        <button type="button" onClick={() => onChange(b.mailbox, Math.max(0, n - 1))} disabled={n <= 0} aria-label={`One fewer from ${b.mailbox}`}>−</button>
        <b aria-live="polite">{n}</b>
        <button type="button" onClick={() => onChange(b.mailbox, Math.min(top, n + 1))} disabled={n >= top} aria-label={`One more from ${b.mailbox}`}>+</button>
      </span> : <small>{b.room ? `${b.room} left · ${b.ready} ready` : `at its limit${b.ready ? ` · ${b.ready} wait` : ""}`}</small>}
    </li>;
  })}</ul>;
}

export default function AutopilotPage() {
  const auto = useAutopilot();
  shownZone = auto.zone;
  const data = useData();
  const gmail = useGmail();
  const { toast } = useToast();
  const { stats } = useCoach();
  const prefs = data.profile.preferences;
  const ap = useAutopilotPrefs();
  const templates = readTemplates(prefs?.followup_templates);
  const total = templateCount(templates);
  const [now, setNow] = useState(() => Date.now());
  const { watch } = auto;
  useEffect(() => watch(), [watch]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, []);

  // The same "due today" as the Follow up now chip on Influencers (no new-thread rounds, nothing Autopilot already has).
  const chase = useChase();
  const [side, setSide] = useSessionState<"creators" | "brands">("ap.side", "creators");
  const apWaiting = useAutopilotWaiting();
  const dueNow = chase.due.filter((c) => c.type === "creator" && (c.state as { next?: string }).next !== "new-thread" && !apWaiting.has(c.id)).length;
  const marked = auto.pool.byHand.filter((b) => b.why === "marked");
  // Due, but Autopilot already sent to them today (or it stopped for a reason that still holds): left alone until tomorrow.
  const handled = auto.pool.queued.filter((id) => !apWaiting.has(id)).length;
  // People whose follow-up you cancelled today and haven't planned again: they're back in the list, marked.
  const cancelledByYou = useMemo(() => new Set(auto.today.filter((i) => i.status === "cancelled" && i.reason === "by_you" && !apWaiting.has(i.creator_id)).map((i) => i.creator_id)), [auto.today, apWaiting]);
  const backAgain = auto.pool.ready.filter((r) => cancelledByYou.has(r.id)).length;
  const heldNow = auto.pool.held.filter((h) => h.why !== "new-thread").length;
  // Who can go today without any mailbox passing its daily limit (sent + scheduled + Autopilot count toward it).
  const can = Math.min(auto.fits.placed.length, auto.canWithin);
  const fitToday = auto.fits.placed.length;
  const asleep = auto.fits.unplaced.filter((u) => u.why === "asleep");
  const pendingToday = auto.today.filter((i) => i.status === "pending" || i.status === "sending");
  const goal = stats.goal;
  // stats.sentToday already holds everything for today: sent, waiting in Gmail's Scheduled folder, waiting in Autopilot.
  const gap = Math.max(0, goal - stats.sentToday);
  const log = useOutreach();
  const parts = useMemo(() => {
    const p = { sent: 0, scheduled: 0, autopilot: 0 };
    // The same day as the goal ring (lib/coach): this device's calendar day.
    const today = new Date().toDateString();
    for (const x of log) {
      if (new Date(x.at).toDateString() !== today) continue;
      if (!x.scheduled) p.sent++; else if (x.autopilot) p.autopilot++; else p.scheduled++;
    }
    return p;
  }, [log, auto.todayKey]);
  const [count, setCount] = useState(0);
  const [perBox, setPerBox] = useState<Record<string, number> | null>(null);
  useEffect(() => { setCount((c) => (c ? Math.min(c, can) : Math.min(can, gap || can))); }, [can, gap]);
  const boxMax = (m: string) => { const b = auto.boxes.find((x) => x.mailbox === m); return b ? Math.min(b.room, b.ready) : 0; };
  const pickedTotal = perBox ? Object.values(perBox).reduce((a, b) => a + b, 0) : count;
  const choosePerBox = () => {
    // Start from an even split of the current number, inside each mailbox's room.
    const next: Record<string, number> = {};
    let left = count;
    const open = auto.boxes.filter((b) => boxMax(b.mailbox) > 0);
    for (const b of open) next[b.mailbox] = 0;
    while (left > 0 && open.some((b) => next[b.mailbox] < boxMax(b.mailbox))) for (const b of open) if (left > 0 && next[b.mailbox] < boxMax(b.mailbox)) { next[b.mailbox]++; left--; }
    setPerBox(next);
  };
  // A plan is only a preview until Start — kept for this tab (open a profile, come back, even reload) for the day it
  // was made. Leaving the page used to throw it away, so it looked like it had vanished (nothing was ever queued).
  const [saved, setSaved] = useSessionState<{ day: string; plan: PlanAnswer; dropped: string[] } | null>("autopilot.plan", null);
  const plan = saved && saved.day === auto.todayKey ? saved.plan : null;
  const setPlan = (p: PlanAnswer | null) => setSaved(p ? { day: auto.todayKey, plan: p, dropped: [] } : null);
  const [planning, setPlanning] = useState(false);
  const dropped = useMemo(() => new Set(saved?.dropped || []), [saved?.dropped]);
  const setDropped = (next: Set<string> | ((d: Set<string>) => Set<string>)) => setSaved((cur) => (cur ? { ...cur, dropped: [...(typeof next === "function" ? next(new Set(cur.dropped)) : next)] } : cur));
  const [starting, setStarting] = useState(false);
  const [stopAll, setStopAll] = useState(false);
  const end = dayEndIn(auto.zone, now);
  const byRound = useMemo(() => { const m: Record<number, number> = {}; for (const r of auto.pool.ready) if (auto.fits.placed.some((p) => p.id === r.id)) m[r.round] = (m[r.round] || 0) + 1; return m; }, [auto.pool.ready, auto.fits.placed]);
  const nameOf = (id: string) => data.creators.find((c) => c.id === id)?.name || "Influencer";

  const makePlan = async (n = pickedTotal, exclude: string[] = []) => {
    if (!n || planning) return;
    setPlanning(true);
    const r = await auto.plan(n, exclude, perBox);
    setPlanning(false);
    if (!r.ok) { toast(r.message, "error"); return; }
    if (!r.data.rows.length) { toast("Nobody fits in what's left of today — try earlier tomorrow", "info"); return; }
    setPlan(r.data);
    setDropped(new Set());
    requestAnimationFrame(() => document.getElementById("ap-plan")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const start = async () => {
    if (!plan || starting) return;
    const rows = plan.rows.filter((r) => !dropped.has(r.creatorId));
    if (!rows.length) return;
    setStarting(true);
    const r = await auto.start(rows);
    setStarting(false);
    if (!r.ok) { toast(r.message, "error"); return; }
    setPlan(null);
    const first = rows[0];
    const batch = r.data.batch;
    toast(`${r.data.queued} follow-up${r.data.queued === 1 ? "" : "s"} on autopilot — the first goes at ${hm(first.at)}${r.data.rejected.length ? ` · ${r.data.rejected.length} changed meanwhile and stayed out` : ""}`, "success", { label: "Undo", run: () => void auto.cancel({ batch }).then((x) => toast(x.ok ? "Undone — nothing will be sent" : x.message, x.ok ? "success" : "error")) });
  };

  const header = <PageHeader eyebrow="Follow-ups on autopilot" title="Autopilot" description="The CRM follows up with people who never answered — influencers here, brands on their own tab (switched on by you) — your own words, in their daytime, never past your midnight. The moment someone replies, anything waiting for them is cancelled." actions={<Link className="btn btn-secondary btn-md" to="/app/settings#follow-templates"><Layers size={15} /> Templates · {total}</Link>} />;

  const brandDue = chase.due.filter((c) => c.type === "brand").length + chase.reply.filter((c) => c.type === "brand").length;
  const sideTabs = <div className="ap-side-tabs" role="tablist" aria-label="Who to follow up">
    <button type="button" role="tab" aria-selected={side === "creators"} className={side === "creators" ? "on" : ""} onClick={() => setSide("creators")}><PlaneTakeoff size={14} aria-hidden="true" /> Influencers<b>{dueNow}</b></button>
    <button type="button" role="tab" aria-selected={side === "brands"} className={side === "brands" ? "on" : ""} onClick={() => setSide("brands")}><Building2 size={14} aria-hidden="true" /> Brands<b>{brandDue}</b></button>
  </div>;
  if (side === "brands") return <div className="ap">{header}{sideTabs}<BrandDesk /></div>;
  if (!gmail.connected) return <div className="ap">{header}{sideTabs}<section className="ap-setup"><Mail size={22} /><div><h2>Connect Gmail first</h2><p>Autopilot replies in your real Gmail threads, from the mailbox that wrote to them.</p></div><Link className="btn btn-primary btn-md" to="/app/settings#gmail">Connect Gmail <ArrowRight size={15} /></Link></section></div>;

  // Brand rows live on the Brands tab.
  const queue = auto.today.filter((i) => !i.brand_id).sort((a, b) => a.send_at.localeCompare(b.send_at));
  const upcoming = queue.filter((i) => i.status === "pending" || i.status === "sending");
  const sent = queue.filter((i) => i.status === "sent").reverse();
  const missed = queue.filter((i) => i.status === "cancelled" || i.status === "failed").reverse();
  // "No template" has its own card at the top (who, which follow-up, write it or follow up yourself).
  const heldGroups = new Map<HoldWhy, { id: string; name: string }[]>();
  for (const h of auto.pool.held) if (h.why !== "no-template" || !total) heldGroups.set(h.why, [...(heldGroups.get(h.why) || []), { id: h.id, name: h.name }]);
  const noTemplate = auto.pool.held.filter((h) => h.why === "no-template");
  const noTemplateRounds = [...new Set(noTemplate.map((h) => h.round))].sort();
  const keep = plan ? plan.rows.filter((r) => !dropped.has(r.creatorId)) : [];
  const passed = keep.filter((r) => r.at < now + 15_000).length;
  const many = gmail.mailboxes.length > 1;

  // People no template can answer: from the pool (Gmail's preview) and from the last plan (the full email, wins).
  const unanswered = [
    ...auto.pool.held.filter((h) => h.why === "no-answer").map((h) => ({ id: h.id, name: h.name, round: h.round, asked: h.asked || "", kind: h.kind })),
    ...(plan?.blocked || []).map((b) => ({ id: b.creatorId, name: b.name, round: b.round, asked: b.asked, kind: b.kind })),
  ];


  return <div className="ap">
    {header}
    {sideTabs}
    <AnswerGuard people={unanswered} />
    {total > 0 && <NoTemplateCard held={auto.pool.held} kind="creator" />}
    {!total && <section className="ap-setup">
      <PenLine size={22} />
      <div><h2>Write your follow-ups once</h2><p>Save a few ways to say each follow-up (1st to 4th). Autopilot spreads them evenly and picks the one that fits each email — {auto.pool.ready.length + auto.pool.held.length} follow-up{auto.pool.ready.length + auto.pool.held.length === 1 ? " is" : "s are"} due today.</p></div>
      <Link className="btn btn-primary btn-md" to="/app/settings#follow-templates">Write templates <ArrowRight size={15} /></Link>
    </section>}

    <section className="ap-hero" aria-label="Today">
      <div className="ap-goal">
        <Ring value={stats.sentToday} goal={goal} />
        <div><b>{stats.sentToday}<small>/{goal}</small></b><span>today</span>
          <span className="ap-goal-parts">{parts.sent} sent{parts.scheduled ? ` · ${parts.scheduled} scheduled` : ""}{parts.autopilot ? <> · <i className="ap-part-ap">{parts.autopilot} by Autopilot</i></> : null}</span>
          <em>{gap > 0 ? `${gap} to go` : "Goal reached"} · {left(end - now)} left today</em></div>
      </div>
      <div className="ap-ready">
        <span className="ap-kicker"><PlaneTakeoff size={13} /> Ready to send</span>
        <b>{fitToday}</b>
        <div className="ap-rounds">{ROUNDS.map((r) => byRound[r] ? <span key={r} className={`ap-round r${r}`}>{ordinal(r)} ×{byRound[r]}</span> : null)}</div>
        <p>{dueNow > 0 ? <>Of <b>{dueNow}</b> due today (Follow up now): </> : null}{[`${fitToday} can go`, auto.pool.byHand.length ? `${auto.pool.byHand.length} yours to write` : "", heldNow - noTemplate.length > 0 ? `${heldNow - noTemplate.length} can't go (see why)` : "", noTemplate.length ? `${noTemplate.length} with no template for their round` : "", asleep.length ? `${asleep.length} asleep till after your midnight` : "", handled ? `${handled} already sent today` : ""].filter(Boolean).join(" · ")}.{backAgain ? ` ${backAgain} you cancelled earlier ${backAgain === 1 ? "is" : "are"} back — plan ${backAgain === 1 ? "it" : "them"} again any time.` : ""}{pendingToday.length ? ` ${pendingToday.length} more already waiting in Autopilot.` : ""}</p>
      </div>
      <div className="ap-launch">
        {can > 0 ? <>
          <label className="ap-count-label" htmlFor="ap-count">Send for me</label>
          {!perBox && <div className="ap-count">
            <button type="button" onClick={() => setCount((c) => Math.max(1, c - 1))} aria-label="One fewer" disabled={count <= 1}>−</button>
            <input id="ap-count" type="number" min={1} max={can} value={count || ""} onChange={(e) => setCount(Math.max(1, Math.min(can, Math.round(Number(e.target.value) || 1))))} />
            <button type="button" onClick={() => setCount((c) => Math.min(can, c + 1))} aria-label="One more" disabled={count >= can}>+</button>
            <span>follow-up{count === 1 ? "" : "s"}</span>
          </div>}
          {!perBox && <div className="ap-quick">
            {gap > 0 && gap < can && <button type="button" className={count === gap ? "on" : ""} onClick={() => setCount(gap)}>Close the gap · {gap}</button>}
            <button type="button" className={count === can ? "on" : ""} onClick={() => setCount(can)}>All {can}</button>
          </div>}
          {auto.boxes.length > 0 && <BoxLimits boxes={auto.boxes} perBox={perBox} max={boxMax} onChange={(m, n) => setPerBox((p) => ({ ...(p || {}), [m]: n }))} />}
          {auto.boxes.length > 1 && <button type="button" className="ap-perbox-toggle" onClick={() => (perBox ? setPerBox(null) : choosePerBox())}>{perBox ? "Mix mailboxes for me" : "Choose per mailbox"}</button>}
          <Button onClick={() => void makePlan()} loading={planning} disabled={!pickedTotal}>{planning ? "Planning…" : <>Plan {pickedTotal} <ArrowRight size={15} /></>}</Button>
          {fitToday > can && <p className="ap-limit-note">{fitToday - can} more {fitToday - can === 1 ? "is" : "are"} ready but wait for tomorrow: {auto.boxes.filter((b) => b.ready > b.room).map((b) => `${b.mailbox.split("@")[0]} can send ${b.room} more today`).join(", ")}.</p>}
          <small>{perBox ? "Exactly these numbers, each from its own mailbox." : auto.boxes.length > 1 ? "Mailboxes mixed at random — none goes past its limit." : "You see who, which words and when before anything is queued."}</small>
        </> : <div className="ap-none">
          {fitToday > 0 && auto.canWithin === 0 ? <><Check size={18} /><p><b>Every mailbox is at its limit</b>{auto.boxes.map((b) => `${b.mailbox.split("@")[0]} ${b.used}/${b.limit}`).join(" · ")} today — the rest go tomorrow, so no mailbox sends more than it should.</p></>
            : auto.pool.held.some((h) => h.why === "paused") ? <><Moon size={18} /><p><b>No follow-ups today</b>It's a light day in your weekend settings — they wait for your next working day.</p></>
            : asleep.length ? <><BedDouble size={18} /><p><b>Everyone due is asleep</b>Their 8:00 comes after your midnight — plan them tomorrow.</p></>
            : noTemplate.length && noTemplate.length === auto.pool.held.length && total ? <><PenLine size={18} /><p><b>Nothing can go yet</b>No template for the {noTemplateRounds.map((r) => ordinal(r)).join(" / ")} follow-up — write one, or follow {noTemplate.length === 1 ? "them" : `those ${noTemplate.length}`} up yourself (see above).</p></>
            : auto.pool.held.length ? <><AlertTriangle size={18} /><p><b>Nothing can go yet</b>See why on the right{noTemplate.length && total ? " and above" : ""}.</p></>
            : <><Check size={18} /><p><b>Nothing due right now</b>Follow-ups come back as their days arrive.</p></>}
        </div>}
      </div>
    </section>

    {plan && <section id="ap-plan" className="ap-plan" aria-label="Your plan">
      <header>
        <div>
          <h2>{keep.length} follow-up{keep.length === 1 ? "" : "s"}{keep.length ? ` · ${hm(keep[0].at)} – ${hm(keep[keep.length - 1].at)}` : ""}</h2>
          <p className="ap-plan-unsent"><Clock3 size={13} /> Not started — nothing is queued until you press Start{passed ? ` · ${passed} time${passed === 1 ? " has" : "s have"} passed, tap New times` : ""}</p>
          <p>{plan.ai ? <><Sparkles size={13} /> Words checked by AI against each email</> : <><ShieldCheck size={13} /> Words picked by the rules (no AI answered)</>} · spread evenly, never one text to everyone</p>
        </div>
        <button type="button" className="ap-x" onClick={() => setPlan(null)} aria-label="Close the plan"><X size={17} /></button>
      </header>
      <ol className="ap-timeline">
        {plan.rows.map((r) => <PlanItem key={r.creatorId} r={r} again={cancelledByYou.has(r.creatorId)} off={dropped.has(r.creatorId)} many={many} toggle={() => setDropped((d) => { const n = new Set(d); if (n.has(r.creatorId)) n.delete(r.creatorId); else n.add(r.creatorId); return n; })} />)}
      </ol>
      {plan.asleep.length > 0 && <p className="ap-plan-note"><BedDouble size={14} /> {plan.asleep.length} more can't go today — it's night where they are until after your midnight.</p>}
      <footer>
        <span>Cancelled by itself if anyone replies first. Nothing past {hm(end - 3 * 60_000)}.</span>
        <Button variant="ghost" onClick={() => void makePlan(count, [...dropped])} disabled={planning}><RefreshCcw size={14} /> New times</Button>
        <Button onClick={() => void start()} loading={starting} disabled={!keep.length}><PlaneTakeoff size={15} /> Start · {keep.length}</Button>
      </footer>
    </section>}

    <div className="ap-grid">
      <section className="ap-queue" aria-label="Today's queue">
        <header><h2>Today</h2>{upcoming.length > 0 && <button type="button" className="ap-stop" onClick={() => setStopAll(true)}><Square size={13} /> Stop all · {upcoming.length}</button>}</header>
        {!queue.length && <div className="ap-empty"><Clock3 size={18} /><p>Nothing on autopilot today. Plan some above{ap.fill ? ", or let the night fill top you up" : ""}.</p></div>}
        {upcoming.length > 0 && <ol className="ap-list">{upcoming.map((i) => <QueueLine key={i.id} i={i} name={nameOf(i.creator_id)} now={now} many={many} onCancel={() => void auto.cancel({ id: i.id }).then((r) => toast(r.ok ? "Cancelled — it won't be sent" : r.message, r.ok ? "success" : "error"))} />)}</ol>}
        {sent.length > 0 && <><h3><Check size={14} /> Sent · {sent.length}</h3><ol className="ap-list done">{sent.map((i) => <QueueLine key={i.id} i={i} name={nameOf(i.creator_id)} now={now} many={many} />)}</ol></>}
        <KeptUnderLimit />
        {missed.length > 0 && <details className="ap-missed"><summary><Undo2 size={14} /> Didn't go · {missed.length}<ChevronDown size={14} /></summary><ol className="ap-list off">{missed.map((i) => <QueueLine key={i.id} i={i} name={nameOf(i.creator_id)} now={now} many={many} />)}</ol></details>}
      </section>

      <aside className="ap-side">
        <NightFill />
        {(heldGroups.size > 0 || asleep.length > 0) && <section className="ap-card ap-held">
          <h2>Can't go today</h2>
          {asleep.length > 0 && <details><summary><BedDouble size={14} /><span>Asleep till after your midnight</span><b>{asleep.length}</b></summary><ul>{asleep.slice(0, 30).map((u) => <li key={u.id}><Link to={`/app/influencers/${u.id}`}>{nameOf(u.id)}</Link><small>{u.zone ? `${timeIn(u.zone, now)} in ${placeOf(u.zone)}` : ""}{u.opensAt ? ` · their 8:00 = your ${hm(u.opensAt)}` : ""}</small></li>)}</ul></details>}
          {[...heldGroups.entries()].map(([why, names]) => <details key={why}><summary><AlertTriangle size={14} /><span>{HELD[why].title}</span><b>{names.length}</b></summary><ul>{names.slice(0, 30).map((n) => <li key={n.id}><Link to={`/app/influencers/${n.id}`}>{n.name}</Link></li>)}</ul>{HELD[why].fix && <Link className="ap-fix" to={HELD[why].fix!.to}>{HELD[why].fix!.label} <ArrowRight size={13} /></Link>}</details>)}
        </section>}
        {auto.pool.byHand.length > 0 && <section className="ap-card ap-hand">
          <h2><PenLine size={15} /> Yours to write · {auto.pool.byHand.length}</h2>
          <p>They answered at some point, or the deal moved on — a template would read wrong, so Autopilot never writes to them.</p>
          {marked.length > 0 && <div className="ap-marked"><b>{marked.length} marked Replied with no reply on file</b><span>Probably set by mistake — open them and tap “They never replied” if they never answered.</span><ul>{marked.slice(0, 12).map((m) => <li key={m.id}><Link to={`/app/influencers/${m.id}`}>{m.name}</Link></li>)}</ul></div>}
          <Link className="ap-fix" to="/app/influencers?follow=byhand">Follow up by hand <ArrowRight size={13} /></Link>
        </section>}
        <details className="ap-card ap-how">
          <summary><ShieldCheck size={15} /> How Autopilot stays safe<ChevronDown size={14} /></summary>
          <ul>
            <li><b>Only people who never answered.</b> Any reply — even an emoji, even their manager — and they're yours. Out-of-office doesn't count.</li>
            <li><b>Checked again right before each send.</b> Gmail is read fresh: their reply, a follow-up you sent yourself, or one you scheduled in Gmail cancels it.</li>
            <li><b>Your words, spread evenly.</b> Every template before any repeats; the one that fits each email first (never the same question twice).</li>
            <li><b>Their daytime, your day.</b> 8:00–22:00 where they live, near when you first wrote, odd minutes, spaced apart — and never after your midnight.</li>
          </ul>
        </details>
      </aside>
    </div>

    <Modal open={stopAll} onClose={() => setStopAll(false)} title={`Stop all ${upcoming.length} waiting follow-ups?`} description="Nothing more goes out today. They come back as due follow-ups you can plan again.">
      <div className="modal-actions">
        <Button variant="ghost" onClick={() => setStopAll(false)}>Keep them</Button>
        {ap.fill && <Button variant="secondary" onClick={() => { setStopAll(false); data.updateProfile({ preferences: { ...prefs, autopilot: { ...ap, fill: false } } }); void auto.cancel({ all: true }).then((r) => toast(r.ok ? `Stopped — ${r.data.cancelled} cancelled, night fill off` : r.message, r.ok ? "success" : "error")); }}><Moon size={14} /> Stop + fill off</Button>}
        <Button variant="danger" onClick={() => { setStopAll(false); void auto.cancel({ all: true }).then((r) => toast(r.ok ? `Stopped — ${r.data.cancelled} cancelled${ap.fill ? ". The night fill can still add others — turn it off to stop that too" : ""}` : r.message, r.ok ? "success" : "error")); }}><Square size={14} /> Stop all</Button>
      </div>
    </Modal>
  </div>;
}

function PlanItem({ r, off, toggle, many, again }: { r: PlanRow; off: boolean; toggle: () => void; many: boolean; again: boolean }) {
  const [open, setOpen] = useState(false);
  return <li className={`ap-step${off ? " off" : ""}`}>
    <time dateTime={new Date(r.at).toISOString()}><b>{hm(r.at)}</b>{r.zone ? <small>{timeIn(r.zone, r.at)} {placeOf(r.zone)}</small> : <small>no country</small>}</time>
    <i className="ap-dot" aria-hidden="true" />
    <div className="ap-step-body">
      <div className="ap-step-top">
        <Avatar name={r.name} size="sm" />
        <Link to={`/app/influencers/${r.creatorId}`} className="ap-name">{r.name}</Link>
        <span className={`ap-round r${r.round}`}>{ordinal(r.round)}</span>
        {many && <span className="ap-box">{r.mailbox.split("@")[0]}</span>}
        {again && <span className="ap-again" title="You cancelled this follow-up earlier today — it's back because you're planning again"><RotateCcw size={11} aria-hidden="true" /> Cancelled earlier</span>}
      </div>
      <button type="button" className="ap-words" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span><b>{r.templateName}</b>{r.fit?.why ? <em>{r.fit.why}</em> : null}{r.fit?.echo ? <em className="warn">repeats your last question — no other template left</em> : null}</span>
        <ChevronDown size={14} />
      </button>
      {open && <div className="ap-text">{r.asked && <small>Answers: “{r.asked}”</small>}<p>{r.text}</p></div>}
    </div>
    <button type="button" className="ap-toggle" onClick={toggle} aria-pressed={!off} aria-label={off ? `Put ${r.name} back in` : `Leave ${r.name} out`} title={off ? "Put back" : "Leave out"}>{off ? <Undo2 size={15} /> : <X size={15} />}</button>
  </li>;
}

function QueueLine({ i, name, now, many, onCancel }: { i: QueueItem; name: string; now: number; many: boolean; onCancel?: () => void }) {
  const at = new Date(i.status === "sent" && i.sent_at ? i.sent_at : i.send_at).getTime();
  const zone = i.their_zone.split(",")[0];
  const waiting = i.status === "pending" || i.status === "sending";
  return <li className={`ap-line s-${i.status}`}>
    <time dateTime={new Date(at).toISOString()}><b>{hm(at)}</b><small>{waiting ? (i.status === "sending" ? "sending…" : inWords(at - now)) : zone ? `${timeIn(zone, at)} ${placeOf(zone)}` : ""}</small></time>
    <div>
      <span className="ap-line-top"><Link to={`/app/influencers/${i.creator_id}`}>{name}</Link><span className={`ap-round r${i.round}`}>{ordinal(i.round)}</span>{many && <span className="ap-box">{i.mailbox.split("@")[0]}</span>}</span>
      <small>{i.status === "cancelled" || i.status === "failed" ? REASON[i.reason] || "Didn't go" : `“${i.template_name}” · ${ORIGIN[i.origin]}`}{waiting && zone ? ` · ${timeIn(zone, at)} in ${placeOf(zone)}` : ""}</small>
    </div>
    {i.status === "sending" ? <Loader2 size={15} className="spin" aria-label="Sending" /> : i.status === "sent" ? <Send size={14} className="ap-sent" aria-label="Sent" /> : onCancel && i.status === "pending" ? <button type="button" className="ap-cancel" onClick={onCancel} aria-label={`Cancel the follow-up to ${name}`}><X size={14} /></button> : null}
  </li>;
}

function NightFill() {
  const auto = useAutopilot();
  const data = useData();
  const { toast } = useToast();
  const { stats } = useCoach();
  const prefs = data.profile.preferences;
  const ap = useAutopilotPrefs();
  const set = (patch: Partial<typeof ap>) => data.updateProfile({ preferences: { ...prefs, autopilot: { ...ap, ...patch } } });
  const now = Date.now();
  const startAt = dayStartIn(auto.zone, now) + minutesOf(ap.start) * 60_000;
  const inWindow = now >= startAt;
  const filled = auto.today.filter((i) => i.origin === "fill" && i.status !== "cancelled").length;
  const brandReady = auto.brandPool.ready.length;
  const brandWords = templateCount(readTemplates((prefs as unknown as Record<string, unknown> | undefined)?.brand_followup_templates)) > 0;
  const toggle = (on: boolean) => {
    set({ fill: on });
    if (!on) void auto.cancel({ origin: "fill" });
    toast(on ? `Night fill on — from ${ap.start} it tops up your goal of ${stats.goal}` : "Night fill off — nothing it queued will go", "success");
  };
  return <section className={`ap-card ap-fill${ap.fill ? " on" : ""}`}>
    <label className="ap-fill-head">
      <span className="ap-moon" aria-hidden="true"><Moon size={17} /></span>
      <span><b>Fill my goal at night</b><small>{ap.fill ? (inWindow ? `On · checking every 15 min till midnight${filled ? ` · ${filled} queued` : ""}` : `On · starts at ${ap.start}`) : "Off"}</small></span>
      <input type="checkbox" role="switch" checked={ap.fill} onChange={(e) => toggle(e.target.checked)} aria-label="Fill my goal at night" />
    </label>
    <p>When today's emails are short of your goal ({stats.goal}), the CRM follows up for you from your start time to midnight — only people who never answered, and it stops once the goal is met.</p>
    <p className="ap-fill-order"><Building2 size={13} aria-hidden="true" /><span>{!ap.brands ? "Influencers only. Switch on brand follow-ups on the Brands tab and they go first." : !brandWords ? <>Brand follow-ups go first once you write them. <Link to="/app/settings#follow-templates">Write brand templates</Link></> : `Brand follow-ups go first, inside each person's working hours${brandReady ? ` (${brandReady} ready now)` : ""}. Influencers fill the rest.`}</span></p>
    <div className="ap-fill-row">
      <label><span>Start at</span><input type="time" step={300} value={ap.start} onChange={(e) => /^\d{2}:\d{2}$/.test(e.target.value) && set({ start: e.target.value })} /></label>
      <div className="ap-cap"><span>At most a day</span>
        <span className="day-stepper" role="group" aria-label="Most follow-ups the CRM sends a day">
          <button type="button" onClick={() => set({ cap: Math.max(0, ap.cap - 5) })} aria-label="Lower" disabled={ap.cap === 0}>−</button>
          <b>{ap.cap || "Goal"}</b>
          <button type="button" onClick={() => set({ cap: Math.min(200, (ap.cap || 0) + 5) })} aria-label="Raise">+</button>
        </span>
      </div>
    </div>
    <small className="ap-fill-foot">{ap.cap ? `Leaves room: never more than ${ap.cap} from the CRM in a day — past that it asks first.` : "No ceiling: as many as your goal needs."}</small>
    {auto.day && auto.day.short > 0 && !auto.day.declined && !auto.day.extra_ok && ap.fill && <FillAsk short={auto.day.short} />}
  </section>;
}

/** What the mailbox guard took back today (Autopilot's and Gmail-scheduled), and any mailbox still over. */
function KeptUnderLimit() {
  const trims = useMailboxTrims();
  const auto = useAutopilot();
  if (!trims.length && !auto.boxes.some((b) => b.used > b.limit)) return null;
  return <section className="ap-kept" aria-label="Kept under the limit"><h3><ShieldCheck size={14} /> Kept under the limit · {trims.filter((t) => t.status === "cancelled").length}</h3><TrimList trims={trims} compact /></section>;
}
