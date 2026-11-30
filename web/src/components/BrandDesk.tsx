import { ArrowRight, Building2, CheckCircle2, Hourglass, MailPlus, Reply, Send, ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useAutopilot } from "../contexts/AutopilotContext";
import { useData } from "../contexts/DataContext";
import { useChase } from "../hooks/useChase";
import { brandLanes, type Lane } from "../lib/followupEngine";
import { brandRulesOf } from "../lib/prefs";
import { daysAgoLabel } from "../lib/utils";
import type { Brand, BrandContact, EmailEvent, Followup } from "../types";
import { Avatar } from "./ui";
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
