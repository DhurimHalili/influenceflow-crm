import { NoTemplateCard } from "./NoTemplate";
import { ArrowRight, Briefcase, Building2, Globe2, Pencil, CheckCircle2, Clock3, Hourglass, Layers, MailPlus, PlaneTakeoff, Reply, Send, ShieldCheck, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAutopilot } from "../contexts/AutopilotContext";
import { useData } from "../contexts/DataContext";
import { useChase } from "../hooks/useChase";
import { brandLanes, type Lane } from "../lib/followupEngine";
import { brandRulesOf } from "../lib/prefs";
import { daysAgoLabel } from "../lib/utils";
import type { Brand, BrandContact, EmailEvent, Followup } from "../types";
import { Avatar, Button } from "./ui";
import { useToast } from "../contexts/ToastContext";
import { readAutopilot, readTemplates, ROUNDS, DEFAULT_BRAND_HOURS, type BrandHoursPref } from "../lib/autopilot";
import { planTimes } from "../lib/smartTime";
import { placeOf } from "../lib/zones";
import { dateFmt } from "../lib/days";
import type { PlanAnswer, QueueItem } from "../contexts/AutopilotContext";
import { WriteEmail } from "./WriteEmail";

// Autopilot → Brands: every brand person who needs you today, one line each, in the order that matters —
// replies owed, follow-ups due, new threads. Brand emails are written by you (they're B2B threads with
// several people; a template would read wrong), but each line opens the right Gmail reply in that person's
// thread from the mailbox that holds it — and every brand email counts toward that mailbox's daily limit,
// so Autopilot's influencer follow-ups make room for it by themselves.

type Row = { brand: Brand; lane: Lane };

const groupOf = (l: Lane): "reply" | "due" | "thread" | "wait" | "" => {
  const s = l.state;
  if (s.kind === "reply-needed") return "reply";
  if (s.kind === "due") return s.next === "new-thread" ? "thread" : "due";
  if (s.kind === "reach-back") return "thread";
  if (s.kind === "waiting") return "wait";
  return "";
};

const GROUPS: { key: "reply" | "due" | "thread"; title: string; sub: string; icon: typeof Reply }[] = [
  { key: "reply", title: "Reply owed", sub: "They answered — your turn first", icon: Reply },
  { key: "due", title: "Follow up today", sub: "No answer yet in their thread", icon: Send },
  { key: "thread", title: "Start a new thread", sub: "Follow-ups done, or a no long ago", icon: MailPlus },
];

function what(l: Lane): string {
  const s = l.state;
  if (s.kind === "reply-needed") return `Answered ${daysAgoLabel(s.since).toLowerCase()}`;
  if (s.kind === "due") return s.next === "new-thread" ? `${s.round - 1} follow-ups, no answer` : `Follow-up ${s.sent ?? s.round}${s.overdueDays > 0 ? ` · ${s.overdueDays}d late` : ""}`;
  if (s.kind === "reach-back") return "Said no a while ago";
  return "";
}

const REASON: Record<string, string> = { replied: "Someone at the brand answered", you_followed_up: "You wrote them yourself", scheduled_in_gmail: "You scheduled one in Gmail", brands_off: "Brand sending was switched off", status: "Brand no longer Contacted / No reply", gone: "Their address or thread changed", mailbox_full: "Mailbox reached its limit", day_over: "The day ended first", their_night: "Too late in their day", their_off_hours: "Outside their working hours", by_you: "Cancelled by you", no_answer: "Words didn't fit your last email" };

/** Autopilot for brands: off until you switch it on; your brand templates; one person at a brand at a time. */
function BrandAutopilot({ zone }: { zone: string }) {
  const data = useData();
  const auto = useAutopilot();
  const { toast } = useToast();
  const prefs = data.profile.preferences;
  const ap = readAutopilot(prefs?.autopilot);
  const book = readTemplates((prefs as unknown as Record<string, unknown> | undefined)?.brand_followup_templates);
  const templates = ROUNDS.reduce((n, r) => n + book[r].length, 0);
  const pool = auto.brandPool;
  const [count, setCount] = useState(0);
  const [plan, setPlan] = useState<PlanAnswer | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"" | "plan" | "start">("");
  const n = Math.min(count || pool.ready.length, pool.ready.length);
  const hm = (ms: number) => dateFmt({ hour: "numeric", minute: "2-digit", timeZone: zone }).format(ms);
  const setOn = (on: boolean) => { data.updateProfile({ preferences: { ...prefs, autopilot: { ...ap, brands: on } } }); toast(on ? "Autopilot may send brand follow-ups now — only when you start them" : "Brand follow-ups off — anything waiting for a brand won't be sent", "success"); if (!on) void auto.cancel({ brands: true }).then(() => undefined); };
  const people = useMemo(() => new Map(data.contacts.map((c) => [c.id, `${c.first_name} ${c.last_name}`.trim()])), [data.contacts]);
  const brandName = useMemo(() => new Map(data.brands.map((b) => [b.id, b])), [data.brands]);
  const who = (i: QueueItem) => { const b = i.brand_id ? brandName.get(i.brand_id) : undefined; const lane = i.lane_key || ""; const p = lane.startsWith("p:") ? people.get(lane.slice(2)) : lane === "general" ? b?.contact_email_label || "General email" : i.to_email; return `${p || i.to_email} · ${b?.name || "Brand"}`; };
  const rows = auto.today.filter((i) => i.brand_id).sort((a, b) => a.send_at.localeCompare(b.send_at));
  const waiting = rows.filter((i) => i.status === "pending" || i.status === "sending");
  const done = rows.filter((i) => i.status !== "pending" && i.status !== "sending");
  const makePlan = async () => {
    setBusy("plan");
    const r = await auto.plan(n, [], null, "brand");
    setBusy("");
    if (!r.ok) { toast(r.message, "error"); return; }
    setOff(new Set()); setPlan(r.data);
  };
  const start = async () => {
    if (!plan) return;
    const keep = plan.rows.filter((r) => !off.has(r.creatorId));
    if (!keep.length) return;
    setBusy("start");
    const r = await auto.start(keep, "brand");
    setBusy("");
    if (!r.ok) { toast(r.message, "error"); return; }
    setPlan(null);
    toast(`${r.data.queued} brand follow-up${r.data.queued === 1 ? "" : "s"} on autopilot${r.data.rejected.length ? ` · ${r.data.rejected.length} changed meanwhile and stayed out` : ""}`, "success", { label: "Undo", run: () => void auto.cancel({ batch: r.data.batch }).then((x) => toast(x.ok ? "Undone — nothing will be sent" : x.message, x.ok ? "success" : "error")) });
  };
  // "No template" gets its own card (who, which follow-up, write it or follow up yourself) once brand templates exist.
  const held = pool.held.filter((h) => h.why !== "no-template" || !templates).reduce((m, h) => m.set(h.why, (m.get(h.why) || 0) + 1), new Map<string, number>());
  const HELD: Record<string, string> = { "no-template": "no brand template for that follow-up", unsaved: "not saved as a person", "new-thread": "need a new thread", mailbox: "mailbox can't send", "no-thread": "no email thread", "other-channel": "on another channel", bounced: "email bounced", paused: "a no-follow-up day", "past-4": "past the 4th follow-up", "no-answer": "no template answers their last question" };

  return <section className={`bd-auto${ap.brands ? " on" : ""}`} aria-label="Autopilot for brands">
    <header>
      <span className="bd-ico" aria-hidden="true"><PlaneTakeoff size={20} /></span>
      <div><h2>Autopilot for brands</h2><p>Sends a person's 1st–4th follow-up as a reply in their own thread — only while nobody at that brand has answered, from the mailbox that holds the thread, with your brand templates.</p></div>
      <label className="switch-row bd-switch"><input type="checkbox" checked={ap.brands} onChange={(e) => setOn(e.target.checked)} /><span className="switch" aria-hidden="true" /><span>{ap.brands ? "On" : "Off"}</span></label>
    </header>
    {!ap.brands ? <p className="bd-off">Off — nothing is ever sent to a brand by itself. Turn it on, then you pick how many to send and see who, which words and when before anything is queued.</p> : <>
      {!templates && <p className="bd-warn"><Layers size={14} aria-hidden="true" /> No brand templates yet — brands never get your influencer words. <Link to="/app/settings#follow-templates-brands">Write brand templates <ArrowRight size={13} /></Link></p>}
      {templates > 0 && <NoTemplateCard held={pool.held} kind="brand" />}
      <WorkHours zone={zone} value={ap.brand_hours} onSave={(h) => { data.updateProfile({ preferences: { ...prefs, autopilot: { ...ap, brand_hours: h } } }); toast(`Brand follow-ups now go ${h.from}–${h.to} their time${h.workdays ? ", Monday to Friday" : ", any day"}`, "success"); }} />
      <div className="bd-auto-row">
        <div className="bd-auto-num"><b>{pool.ready.length}</b><span>ready to send</span></div>
        <div className="bd-auto-why">{pool.byHand.length > 0 && <span>{pool.byHand.length} answered — yours to write</span>}{[...held.entries()].map(([k, v]) => <span key={k}>{v} {HELD[k] || k}</span>)}{templates > 0 && <Link to="/app/settings#follow-templates-brands"><Layers size={12} aria-hidden="true" /> {templates} brand template{templates === 1 ? "" : "s"}</Link>}</div>
        {pool.ready.length > 0 && <div className="bd-auto-go">
          <div className="ap-count"><button type="button" onClick={() => setCount(Math.max(1, n - 1))} disabled={n <= 1} aria-label="One fewer">−</button><input type="number" min={1} max={pool.ready.length} value={n || ""} onChange={(e) => setCount(Math.max(1, Math.min(pool.ready.length, Math.round(Number(e.target.value) || 1))))} aria-label="How many brand follow-ups" /><button type="button" onClick={() => setCount(Math.min(pool.ready.length, n + 1))} disabled={n >= pool.ready.length} aria-label="One more">+</button></div>
          <Button onClick={() => void makePlan()} loading={busy === "plan"} disabled={!n}>Plan {n} <ArrowRight size={14} /></Button>
        </div>}
      </div>
      {plan && <div className="bd-plan">
        <header><b>{plan.rows.length - off.size} brand follow-up{plan.rows.length - off.size === 1 ? "" : "s"}</b><small><Clock3 size={12} aria-hidden="true" /> Not started — nothing is queued until you press Start</small><button type="button" className="ap-x" onClick={() => setPlan(null)} aria-label="Close the plan"><X size={16} /></button></header>
        <ol>{plan.rows.map((r) => <li key={r.creatorId} className={off.has(r.creatorId) ? "off" : ""}>
          <time>{hm(r.at)}</time>
          <span className="bd-plan-who"><strong>{r.name}</strong><small>{r.templateName} · {r.round === 1 ? "1st" : r.round === 2 ? "2nd" : r.round === 3 ? "3rd" : "4th"} follow-up · {r.mailbox.split("@")[0]} · {r.theirClock} {r.zone ? placeOf(r.zone) : "your time"}</small><em>{r.text.split("\n").filter(Boolean).slice(0, 2).join(" ")}</em></span>
          <button type="button" className="bpl-btn ghost" onClick={() => setOff((d) => { const x = new Set(d); if (x.has(r.creatorId)) x.delete(r.creatorId); else x.add(r.creatorId); return x; })}>{off.has(r.creatorId) ? "Add back" : "Leave out"}</button>
        </li>)}</ol>
        {plan.asleep.length > 0 && <p className="bd-warn"><Briefcase size={14} aria-hidden="true" /> {plan.asleep.length} can't go today — outside their working hours. They're offered again when their day starts.</p>}
        {(plan.blocked || []).length > 0 && <p className="bd-warn">{plan.blocked!.length} can't go: no brand template answers the question in your last email to them.</p>}
        <footer><span>Cancelled by itself the moment anyone at the brand answers.</span><Button onClick={() => void start()} loading={busy === "start"} disabled={plan.rows.length - off.size <= 0}><PlaneTakeoff size={15} /> Start · {plan.rows.length - off.size}</Button></footer>
      </div>}
    </>}
    {rows.length > 0 && <div className="bd-queue">
      <h3>Today · brands</h3>
      <ol>{[...waiting, ...done].map((i) => <li key={i.id} className={`s-${i.status}`}>
        <time>{hm(new Date(i.send_at).getTime())}</time>
        <span><strong>{who(i)}</strong><small>{i.status === "pending" ? `${i.template_name} · waiting` : i.status === "sending" ? "Sending now" : i.status === "sent" ? "Sent" : REASON[i.reason] || "Didn't go"}</small></span>
        {i.status === "pending" && <button type="button" className="bpl-btn ghost" onClick={() => void auto.cancel({ id: i.id }).then((r) => toast(r.ok ? "Cancelled — it won't be sent" : r.message, r.ok ? "success" : "error"))} aria-label={`Cancel the follow-up to ${who(i)}`}><X size={13} /> Cancel</button>}
      </li>)}</ol>
    </div>}
  </section>;
}

/** "Not today": who can't get their follow-up before your day ends, because their working day is over (or hasn't started). */
function WorkHours({ zone, value, onSave }: { zone: string; value: BrandHoursPref; onSave: (h: BrandHoursPref) => void }) {
  const auto = useAutopilot();
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(value);
  const fit = useMemo(() => planTimes(auto.brandPool.ready.map((r) => ({ id: r.id, mailbox: r.mailbox, zones: r.zones, firstAt: r.firstAt, lastAt: r.lastAt, weight: r.overdueDays, ...(r.hours ? { hours: r.hours } : {}) })), { now: Date.now(), userZone: zone, seed: 7 }), [auto.brandPool.ready, zone]);
  const byId = useMemo(() => new Map(auto.brandPool.ready.map((r) => [r.id, r])), [auto.brandPool.ready]);
  const closed = fit.unplaced.filter((u) => u.why === "closed");
  const noCountry = auto.brandPool.ready.filter((r) => !r.country).length;
  const when = (ms: number | null, z: string) => ms ? dateFmt({ weekday: "short", hour: "numeric", minute: "2-digit", timeZone: z || zone }).format(ms) : "";
  const ok = draft.to > draft.from && Number(draft.to.slice(0, 2)) * 60 + Number(draft.to.slice(3)) - (Number(draft.from.slice(0, 2)) * 60 + Number(draft.from.slice(3))) >= 60;
  return <div className="bd-hours">
    <div className="bd-hours-head">
      <span className="bd-hours-ico" aria-hidden="true"><Briefcase size={16} /></span>
      <div><b>Only in their working hours</b><small>{value.from}–{value.to} in each person's own country{value.workdays ? ", Monday to Friday" : ", any day"} — never their evening, even if you emailed them at night. People at one brand in different countries each get their own time.</small></div>
      {!edit && <button type="button" className="bpl-btn ghost" onClick={() => { setDraft(value); setEdit(true); }}><Pencil size={13} /> Change</button>}
    </div>
    {edit && <form className="bd-hours-form" onSubmit={(e) => { e.preventDefault(); if (ok) { onSave(draft); setEdit(false); } }}>
      <label>From <input type="time" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value || DEFAULT_BRAND_HOURS.from })} /></label>
      <label>To <input type="time" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value || DEFAULT_BRAND_HOURS.to })} /></label>
      <label className="switch-row"><input type="checkbox" checked={draft.workdays} onChange={(e) => setDraft({ ...draft, workdays: e.target.checked })} /><span className="switch" aria-hidden="true" /><span>Monday to Friday only</span></label>
      <span className="bd-hours-btns"><Button size="sm" type="submit" disabled={!ok}>Save hours</Button><Button size="sm" variant="ghost" type="button" onClick={() => setEdit(false)}>Cancel</Button>{(draft.from !== DEFAULT_BRAND_HOURS.from || draft.to !== DEFAULT_BRAND_HOURS.to || !draft.workdays) && <button type="button" className="text-link" onClick={() => setDraft(DEFAULT_BRAND_HOURS)}>Back to 08:00–17:00</button>}</span>
      {!ok && <small className="bd-hours-err">Leave at least one hour between From and To.</small>}
    </form>}
    {closed.length > 0 && <div className="bd-closed" role="status">
      <b>{closed.length} can't be sent today — their working day is over or hasn't started</b>
      <ul>{closed.slice(0, 8).map((u) => { const r = byId.get(u.id); return <li key={u.id}><span>{r?.name || u.id}</span><small><Globe2 size={11} aria-hidden="true" /> {u.zone ? `${placeOf(u.zone)} · now ${u.theirClock}` : `your time · now ${u.theirClock}`}{u.opensAt ? ` · next ${when(u.opensAt, u.zone)}` : ""}</small></li>; })}</ul>
      {closed.length > 8 && <small>+{closed.length - 8} more</small>}
    </div>}
    {noCountry > 0 && <p className="bd-hours-note"><Globe2 size={12} aria-hidden="true" /> {noCountry} {noCountry === 1 ? "person has" : "people have"} no country saved — they go by your own working day until you add one on the brand's People.</p>}
  </div>;
}

export function BrandDesk() {
  const data = useData();
  const chase = useChase();
  const auto = useAutopilot();
  const prefs = data.profile.preferences;
  const rules = useMemo(() => brandRulesOf(prefs), [prefs]);
  const rows = useMemo(() => {
    const live = data.brands.filter((b) => !b.archived_at);
    const ids = new Set(live.map((b) => b.id));
    const ev = new Map<string, EmailEvent[]>(), fu = new Map<string, Followup[]>(), people = new Map<string, BrandContact[]>();
    for (const e of data.emailEvents || []) if (e.entity_type === "brand" && ids.has(e.entity_id)) { const l = ev.get(e.entity_id); if (l) l.push(e); else ev.set(e.entity_id, [e]); }
    for (const f of data.followups) if (f.brand_id && ids.has(f.brand_id)) { const l = fu.get(f.brand_id); if (l) l.push(f); else fu.set(f.brand_id, [f]); }
    for (const c of data.contacts) if (ids.has(c.brand_id)) { const l = people.get(c.brand_id); if (l) l.push(c); else people.set(c.brand_id, [c]); }
    const out: Row[] = [];
    for (const b of live) {
      if (!ev.has(b.id) && !fu.has(b.id)) continue;
      for (const lane of brandLanes(b, people.get(b.id) || [], ev.get(b.id) || [], fu.get(b.id) || [], rules)) out.push({ brand: b, lane });
    }
    return out;
  }, [data.brands, data.emailEvents, data.followups, data.contacts, rules]);
  const by = (k: string) => rows.filter((r) => groupOf(r.lane) === k);
  const waiting = by("wait").length;
  const covered = rows.filter((r) => r.lane.state.kind === "idle" && (r.lane.state as { reason?: string }).reason === "covered").length;
  const paused = chase.today.followupsPaused;
  const total = by("reply").length + by("due").length + by("thread").length;

  return <div className="bd">
    <BrandAutopilot zone={auto.zone} />
    <div className="bd-head">
      <span className="bd-ico" aria-hidden="true"><Building2 size={20} /></span>
      <div>
        <h2>Brand follow-ups</h2>
        <p>Each person at a brand has their own clock. Once anyone there answers, nobody else there is chased. One tap opens your reply in their Gmail thread — from the mailbox that holds it.</p>
      </div>
      <div className="bd-tiles" aria-label="Brands today">
        <span className="tone-reply"><b>{by("reply").length}</b>replies owed</span>
        <span className="tone-due"><b>{by("due").length}</b>follow-ups due</span>
        <span className="tone-thread"><b>{by("thread").length}</b>new threads</span>
        <span><b>{waiting}</b>waiting</span>
        <span className="tone-ok" title="Someone else at the same brand answered"><b>{covered}</b>covered</span>
      </div>
    </div>
    {auto.boxes.length > 0 && <p className="bd-limits"><ShieldCheck size={14} aria-hidden="true" /> Brand emails count toward each mailbox's daily limit: {auto.boxes.map((b) => `${b.mailbox.split("@")[0]} ${b.used}/${b.limit}`).join(" · ")}. Go over and Autopilot takes back its own waiting follow-ups first.</p>}
    {paused && <p className="bd-limits"><Hourglass size={14} aria-hidden="true" /> A no-follow-up day in your weekend settings — brand follow-ups below can wait for {chase.today.resume}.</p>}
    {!total ? <div className="bd-empty"><CheckCircle2 size={20} aria-hidden="true" /><p><b>Nothing owed to a brand right now</b>{waiting ? `${waiting} conversation${waiting === 1 ? " is" : "s are"} waiting on them — they come back here on their day.` : "Email a brand's people from their profile and every reply and follow-up shows up here."}</p><Link className="btn btn-secondary btn-sm" to="/app/brands">Brands <ArrowRight size={13} /></Link></div>
      : GROUPS.map((g) => { const list = by(g.key).sort((a, b) => ((b.lane.state as { overdueDays?: number }).overdueDays || 0) - ((a.lane.state as { overdueDays?: number }).overdueDays || 0)); if (!list.length) return null; const Icon = g.icon; return <section key={g.key} className={`bd-group g-${g.key}`}>
        <h3><Icon size={14} aria-hidden="true" /> {g.title} · {list.length}<small>{g.sub}</small></h3>
        <ol>{list.map(({ brand, lane }) => <li key={`${brand.id}:${lane.key}`}>
          <Link to={`/app/brands/${brand.id}#people`} className="bd-who"><Avatar name={brand.name} path={brand.avatar_path} size="sm" /><span><strong>{brand.name}</strong><small>{lane.label}{lane.title ? ` · ${lane.title}` : ""}</small></span></Link>
          <span className="bd-what">{what(lane)}</span>
          <span className="bd-act">{lane.email ? <WriteEmail to={lane.email} recordId={brand.id} lane={{ events: lane.events, state: { ...lane.state, who: undefined } }} compact /> : <Link className="btn btn-secondary btn-sm" to={`/app/brands/${brand.id}#people`}>Open</Link>}</span>
        </li>)}</ol>
      </section>; })}
  </div>;
}
