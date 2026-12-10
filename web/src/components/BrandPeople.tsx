import { AlertTriangle, ArrowDown, ArrowRight, BellRing, ArrowDownLeft, ArrowUp, ArrowUpRight, ChevronDown, Clock3, Copy, Globe2, GripVertical, Hand, Inbox, Layers, Linkedin, Loader2, MailSearch, MapPin, MessageCircleX, MessageSquarePlus, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { useChase } from "../hooks/useChase";
import { copyText } from "../lib/clipboard";
import { actOf, brandLanes, flagFor, leadLane, owedLanes, type Lane, type OwedAct } from "../lib/followupEngine";
import { linkedinFor } from "../lib/aiPeople";
import { arrange, nextMove, overlap, planB, reorder, ROLE_LABEL, ROLES, type Arranged, type Phase, type Role } from "../lib/reachPlan";
import { useEmailFinder } from "../hooks/useEmailFinder";
import { useOwnAddresses } from "../hooks/useOwnAddresses";
import { useCompanies } from "./CompanyLens";
import { scopeOf } from "../lib/titleParts";
import { nextOf, phaseOf, PlanBar, RoleChip, storedOf, Tier, type Step } from "./ReachPlan";
import { useSessionState } from "../hooks/useSessionState";
import { findCountry } from "../lib/countries";
import { brandRulesOf } from "../lib/prefs";
import { brandHoursOf, readAutopilot } from "../lib/autopilot";
import { personZones, zoneName } from "../lib/placeZone";
import { countryOfPlace } from "../lib/placeCountry";
import { timeIn } from "../lib/zones";
import { awakeAt, hhmm, type Hours } from "../lib/smartTime";
import { useMinute } from "../hooks/useMinute";
import { dateLabel, daysAgoLabel, glueDates } from "../lib/utils";
import { BRAND_LABELS, BRAND_STATUSES, type Brand, type BrandContact, type EmailEvent, type EntityStatus } from "../types";
import { FollowFlag } from "./Conversation";
import { AiFoundTag } from "./AiFoundTag";
import { Avatar, Button, Modal, StatusBadge } from "./ui";
import { WriteEmail } from "./WriteEmail";

/** An address as a name breaks after the "@" on a narrow card, never inside the domain. */
const wrapAddress = (label: string) => { const at = label.indexOf("@"); return at > 0 ? <>{label.slice(0, at)}<wbr />{label.slice(at)}</> : label; };

// Who you're talking to at a brand. An agency writes to several people at one company
// (the partnerships lead, the influencer manager, a shared partnerships@ inbox — every one of them a person):
// each is a lane with their own emails, follow-up clock and threads (lib/followupEngine `brandLanes`).
// Once anyone there answers, the others are "covered" — never chased on top of a live
// conversation. The card says what to do with each person; the email button writes,
// replies in their thread, or starts a new one; touches on LinkedIn / calls are logged
// to that person.

const CHANNELS: { key: string; label: string; kind: "followup" | "reply" }[] = [
  { key: "email", label: "Email I sent by hand", kind: "followup" },
  { key: "linkedin", label: "LinkedIn message", kind: "followup" },
  { key: "call", label: "Call", kind: "followup" },
  { key: "other", label: "Other touch", kind: "followup" },
  { key: "reply", label: "They replied (not by email)", kind: "reply" },
];

/** What the card says about this person right now, in one line. */
/** The card's id on the page (a saved person by id; an inbox or unsaved address by its lane). */
const cardId = (l: Lane) => `bp-${l.contact ? l.contact.id : l.key.replace(/[^\w-]/g, "-")}`;

/** Everyone at the brand who needs you today, by name (owner, Dec 3 2026: "it said Emma; Magdalena was due too and I
 *  thought that was her"). Each has their own thread — writing to one doesn't cover the other. Tap = their card. */
function OwedStrip({ owed, brand, later, onGo }: { owed: Lane[]; brand: Brand; later: string; onGo: (l: Lane) => void }) {
  const acts = [...new Set(owed.map((l) => actOf(l.state)!))];
  const n = owed.length;
  // "today", or the day parked follow-ups come back (a no-follow-up weekend day).
  const day = later ? `on ${later}` : "today";
  const name = owed[0].label;
  const ONE: Record<OwedAct, string> = { followup: `Follow up with ${name} ${day}`, reply: `${name} is waiting for your reply`, thread: `Start a new thread with ${name}`, again: `Write ${name} a fresh email`, cancel: `Cancel the scheduled email to ${name}` };
  const title = n === 1 ? ONE[acts[0]] : acts.length === 1 && acts[0] === "followup" ? `Follow up with ${n} people ${day}` : acts.length === 1 && acts[0] === "reply" ? `${n} people are waiting for your reply` : `${n} people at ${brand.name} need you`;
  return <div className={`bpp-owed${acts.includes("reply") || acts.includes("cancel") ? " t-reply" : ""}`} role="status">
    <span className="bpp-owed-ico" aria-hidden="true"><BellRing size={16} /></span>
    <div className="bpp-owed-txt"><strong>{title}</strong><small>{n === 1 ? "Their card is below — tap to go there." : "Each one is their own conversation: writing to one doesn't cover the others. Most urgent first."}</small></div>
    <ol className="bpp-owed-list">{owed.map((l) => {
      const line = laneLine(l).text;
      return <li key={l.key}><button type="button" className={`bpp-owed-who a-${actOf(l.state)}`} onClick={() => onGo(l)} aria-label={`${l.label}: ${line}. Go to their card`}>
        {l.kind === "person" ? <Avatar name={l.label} size="sm" /> : <span className="bpp-owed-inbox" aria-hidden="true"><Inbox size={14} /></span>}
        <span className="bpp-owed-name"><b>{wrapAddress(l.label)}</b><small>{line}</small></span>
        <ArrowRight size={14} aria-hidden="true" className="bpp-owed-go" />
      </button></li>;
    })}</ol>
  </div>;
}

function laneLine(l: Lane): { text: string; tone: "reply" | "due" | "wait" | "covered" | "calm" | "new" | "no" } {
  const s = l.state;
  if (!l.events.length && !l.followups.length) return { text: l.email ? "Not contacted yet" : "No email — reach them on LinkedIn", tone: "new" };
  // How their latest answer reads (gmail-sync `readBrandReply`).
  const said = lastAnswer(l);
  if (said?.intent === "no_person" && s.kind !== "reply-needed" && s.kind !== "reach-back") return { text: `Said no for themselves ${daysAgoLabel(said.at).toLowerCase()} — not chased; the brand stays open`, tone: "no" };
  if (said?.intent === "no_brand" && s.kind !== "reply-needed" && s.kind !== "reach-back") return { text: `Said no for the whole brand ${daysAgoLabel(said.at).toLowerCase()}`, tone: "no" };
  switch (s.kind) {
    case "reply-needed":
      if (said?.intent === "redirect") return { text: `Pointed you to ${said.intent_to || "someone else"} ${daysAgoLabel(said.at).toLowerCase()} — thank them, then write there`, tone: "reply" };
      if (said?.intent === "interested") return { text: `Interested — asked for more ${daysAgoLabel(said.at).toLowerCase()}. Your turn`, tone: "reply" };
      if (said?.intent === "no_person") return { text: `Said no for themselves ${daysAgoLabel(said.at).toLowerCase()} — a short thank-you is enough`, tone: "reply" };
      return { text: `${l.via.length && l.events[l.events.length - 1]?.counterpart?.toLowerCase() !== l.email ? "A colleague answered" : "Answered"} ${daysAgoLabel(s.since).toLowerCase()} — your turn`, tone: "reply" };
    case "due": return { text: s.next === "new-thread" ? `No reply after ${s.round - 1} follow-ups — start a new thread` : `Follow-up ${s.sent ?? s.round} due${s.overdueDays > 0 ? ` · ${s.overdueDays}d late` : " today"}`, tone: "due" };
    case "waiting": return { text: s.last.scheduled ? "Your next email is scheduled" : `You wrote ${daysAgoLabel(s.last.at).toLowerCase()} · ${s.next === "new-thread" ? "new thread" : "follow up"} ${dateLabel(s.due)}`, tone: "wait" };
    case "idle":
      if (s.reason === "away") return { text: `Away until ${dateLabel(s.until || "")}${s.by ? ` — write ${s.by} meanwhile` : ""}`, tone: "calm" };
      if (s.reason === "covered") return { text: `Covered — ${s.by} answered ${daysAgoLabel(s.at).toLowerCase()}, no need to chase`, tone: "covered" };
      if (s.reason === "snoozed") return { text: "Reminders paused for this brand", tone: "calm" };
      if (s.reason === "paused") return { text: "Deal won — nobody is chased", tone: "calm" };
      return { text: `Last touch ${daysAgoLabel(l.lastAt).toLowerCase()}`, tone: "calm" };
    case "reach-back": return { text: "Said no a while ago — worth a fresh email", tone: "due" };
    case "managed": return { text: "Declined automatically — try LinkedIn", tone: "calm" };
    case "exhausted": return { text: "Every follow-up sent — no reply", tone: "calm" };
  }
}

/** Their latest real answer in this lane (not an out-of-office or a reaction), or their out-of-office if that's all there is. */
function lastAnswer(l: Lane): EmailEvent | undefined {
  const ins = l.events.filter((e) => e.direction === "in" && !e.bounced_at && e.reply_kind !== "reaction");
  return [...ins].reverse().find((e) => e.reply_kind !== "auto") || [...ins].reverse().find((e) => e.intent === "away");
}

/** The last touches as a row of dots: hollow = you, filled = them. */
function Track({ lane }: { lane: Lane }) {
  const touches = [...lane.events.map((e) => ({ at: e.at, dir: e.direction, kind: e.reply_kind || "", sched: !!e.scheduled, what: e.subject || "(no subject)" })), ...lane.followups.map((f) => ({ at: f.at, dir: f.kind === "reply" ? "in" as const : "out" as const, kind: "", sched: false, what: f.channel ? `Logged · ${f.channel}` : "Logged touch" }))]
    .sort((a, b) => a.at.localeCompare(b.at)).slice(-10);
  if (!touches.length) return null;
  return <span className="bpp-track" aria-label={`${touches.length} recent touches`}>{touches.map((t, i) => <i key={i} className={`${t.dir}${t.sched ? " sched" : ""}${t.kind === "auto" || t.kind === "reaction" ? " quiet" : ""}`} title={`${t.dir === "in" ? "Them" : t.sched ? "Scheduled" : "You"} · ${dateLabel(t.at)} · ${t.what}`} />)}</span>;
}

function LogMenu({ onLog }: { onLog: (channel: string, kind: "followup" | "reply") => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  return <div className="bpl-menu-wrap" ref={ref}>
    <button type="button" className="bpl-btn" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}><MessageSquarePlus size={14} aria-hidden="true" /> Log</button>
    {open && <div className="bpl-menu" role="menu">{CHANNELS.map((c) => <button key={c.key} type="button" role="menuitem" onClick={() => { setOpen(false); onLog(c.key === "reply" ? "" : c.key, c.kind); }}>{c.label}</button>)}</div>}
  </div>;
}

type CardPlan = { a: Arranged; rank: number; gate?: { tone: "go" | "wait" | "hold"; text: string }; first: boolean; last: boolean; onRole: (role: Role | null) => void; onMove: (delta: number) => void; drag: { start: () => void; end: () => void; over: () => void; drop: () => void; dragging: boolean; target: boolean } };

function PersonCard({ brand, lane, lead, known, hours, onEdit, onSave, onRemove, plan }: { brand: Brand; lane: Lane; lead: boolean; known: Set<string>; hours: Hours; onEdit: (c: BrandContact) => void; onSave: (email: string) => void; onRemove: (lane: Lane) => void; plan?: CardPlan }) {
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more) return;
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !moreRef.current?.contains(e.target as Node)) setMore(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [more]);
  const c = lane.contact;
  const line = laneLine(lane);
  const plainState = useMemo(() => ({ ...lane.state, who: undefined }), [lane.state]);
  const history = useMemo(() => [...lane.events].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12), [lane.events]);
  const log = (channel: string, kind: "followup" | "reply") => {
    const id = data.logTouch({ type: "brand", id: brand.id }, { kind, channel, contactId: c?.id });
    toast(kind === "reply" ? `${lane.label}'s reply logged` : `Touch with ${lane.label} logged`, "success", { label: "Undo", run: () => live.current.removeTouch({ type: "brand", id: brand.id }, id) });
  };
  const copy = () => void copyText(lane.email).then((ok) => toast(ok ? `${lane.email} copied` : "Copy failed", ok ? "success" : "error"));
  const emails = useEmailFinder();
  const finding = !!c && emails.busy(c.id);
  const li = c && (c.linkedin_url.trim() || c.title !== "Shared inbox") ? linkedinFor({ first: c.first_name, last: c.last_name, linkedin: c.linkedin_url }, brand.name) : null;
  const name = lane.label;
  // Someone they pointed you to ("contact Riikka", an out-of-office stand-in) who isn't saved at the brand yet.
  const pointed = [...lane.events].reverse().find((e) => e.direction === "in" && e.intent_to && (e.intent === "redirect" || e.intent === "away"));
  const suggest = pointed?.intent_to && !known.has(pointed.intent_to.toLowerCase()) ? pointed.intent_to.toLowerCase() : "";
  const a = plan?.a;
  // What their job covers (Global / a region) — never where they live; that's the place chip.
  const cover = c ? scopeOf(c.scope, c.title) : { kind: "" as const, label: "", full: "" };
  const grip = (e: React.KeyboardEvent) => { if (!plan) return; if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); plan.onMove(e.key === "ArrowUp" ? -1 : 1); } };
  return <article id={cardId(lane)} tabIndex={-1} className={`bpl tone-${line.tone}${lead ? " is-lead" : ""} kind-${lane.kind}${a ? ` role-${a.role}` : ""}${plan?.drag.dragging ? " dragging" : ""}${plan?.drag.target ? " drop-here" : ""}`}
    onDragOver={plan ? (e) => { e.preventDefault(); e.stopPropagation(); plan.drag.over(); } : undefined} onDrop={plan ? (e) => { e.preventDefault(); e.stopPropagation(); plan.drag.drop(); } : undefined}>
    <header className={`bpl-head${plan ? " planned" : ""}`}>
      {lane.kind === "person" ? <span className="bpl-face"><Avatar name={lane.label} size="md" />{plan && a?.role !== "skip" && <b className={`bpl-rank role-${a?.role}`} aria-label={`${ROLE_LABEL[a?.role || "lead"]} number ${plan.rank}`}>{plan.rank}</b>}</span> : <span className={`bpl-inbox${lane.kind === "other" ? " other" : ""}`} aria-hidden="true">{lane.kind === "other" ? <Users size={18} /> : <Inbox size={18} />}</span>}
      <div className="bpl-who">
        <strong title={name}>{wrapAddress(name)}</strong>
        <small title={c?.title || undefined}>{lane.kind === "person" ? c?.title || "No role yet" : lane.kind === "other" ? "Wrote with you · not saved as a person" : "Shared inbox"}</small>
        <span className="bpl-tags">
          {plan && a && a.role !== "skip" && <RoleChip a={a} name={name} onSet={plan.onRole} />}
          {lead && <em className="bpl-tag lead">Next up</em>}
          {/* The AI found them itself (not from your list) — until they answer, one tap opens the page to check. */}
          {c?.plan?.got?.found === "search" && ["new", "contacted"].includes(c.pipeline_status) && <AiFoundTag page={c.plan.got.seen || ""} kind="bpl" />}
          {a?.team && <em className="bpl-tag team" title={`Team: ${a.team}`}><Layers size={10} aria-hidden="true" /> {a.team}</em>}
          {cover.kind && <em className={`bpl-tag scope ${cover.kind}`} title={`Covers: ${cover.full}`}><Globe2 size={10} aria-hidden="true" /> {cover.label}</em>}
          {c && <PlaceTags c={c} hours={hours} onEdit={onEdit} />}
          {c && !["new", "contacted"].includes(c.pipeline_status) && <StatusBadge status={c.pipeline_status} />}
        </span>
      </div>
      <div className="bpl-more" ref={moreRef}>
        {plan && <button type="button" className="mx-icon-btn bpl-grip" draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c?.id || ""); plan.drag.start(); }} onDragEnd={plan.drag.end} onKeyDown={grip} aria-label={`Move ${name} — drag, or use the up and down arrow keys`} title="Drag to reorder · ↑ ↓ keys"><GripVertical size={15} aria-hidden="true" /></button>}
        <button type="button" className="mx-icon-btn" onClick={() => setMore((v) => !v)} aria-haspopup="menu" aria-expanded={more} aria-label={`More for ${lane.label}`}><MoreHorizontal size={15} /></button>
        {more && <div className="bpl-menu right" role="menu">
          {plan && !plan.first && <button type="button" role="menuitem" onClick={() => { setMore(false); plan.onMove(-1); }}><ArrowUp size={13} aria-hidden="true" /> Move up</button>}
          {plan && !plan.last && <button type="button" role="menuitem" onClick={() => { setMore(false); plan.onMove(1); }}><ArrowDown size={13} aria-hidden="true" /> Move down</button>}
          {c && <button type="button" role="menuitem" onClick={() => { setMore(false); onEdit(c); }}><Pencil size={13} aria-hidden="true" /> Edit person</button>}
          {lane.kind === "other" && <button type="button" role="menuitem" onClick={() => { setMore(false); onSave(lane.email); }}><UserPlus size={13} aria-hidden="true" /> Save as a person</button>}
          {c && !c.email.trim() && <button type="button" role="menuitem" disabled={finding} onClick={() => { setMore(false); void emails.find([c.id]); }}><MailSearch size={13} aria-hidden="true" /> Find their email</button>}
          {lane.email && <button type="button" role="menuitem" onClick={() => { setMore(false); copy(); }}><Copy size={13} aria-hidden="true" /> Copy email</button>}
          {c && <label className="bpl-menu-status">Their status<select value={c.pipeline_status} onChange={(e) => { const v = e.target.value as EntityStatus; data.updateContact(c.id, { pipeline_status: v }); setMore(false); toast(`${lane.label}: ${BRAND_LABELS[v]}`); }}>{BRAND_STATUSES.map((s) => <option key={s} value={s}>{BRAND_LABELS[s]}</option>)}</select></label>}
          <button type="button" role="menuitem" className="danger" onClick={() => { setMore(false); onRemove(lane); }}><Trash2 size={13} aria-hidden="true" /> {c ? "Delete person" : "Remove from people"}</button>
        </div>}
      </div>
    </header>
    {a && (a.by === "you" || a.why) && <p className={`bpl-why role-${a.role}`}>{a.by === "you" ? <Hand size={12} aria-hidden="true" /> : a.ai ? <Sparkles size={12} aria-hidden="true" /> : <i aria-hidden="true" />}<span>{a.by === "you" ? "Placed by you" : a.why}</span></p>}
    {a?.role === "skip" && plan && <div className={`bpl-decide between-${a.between}`} role="group" aria-label={`Where does ${name} go?`}>
      <span>{a.between === "top" ? "Top or Backup?" : "Worth an email?"}</span>
      {a.between === "top" && <button type="button" className="bpl-btn pick-top" onClick={() => plan.onRole("lead")}>Top</button>}
      <button type="button" className="bpl-btn pick-backup" onClick={() => plan.onRole("backup")}>Backup</button>
      <button type="button" className="bpl-btn danger" onClick={() => onRemove(lane)}><Trash2 size={13} aria-hidden="true" /> Delete</button>
    </div>}
    {plan?.gate && <p className={`bpl-gate tone-${plan.gate.tone}`}>{glueDates(plan.gate.text)}</p>}
    <div className="bpl-reach">
      {lane.email ? <button type="button" className="bpl-addr" onClick={copy} title="Copy">{lane.email}<Copy size={11} aria-hidden="true" /></button> : finding ? <span className="bpl-addr none finding"><Loader2 size={12} className="spin" aria-hidden="true" /> Finding their email…</span> : <span className="bpl-addr none">No email yet</span>}
      {li && <a className={`bpl-li${li.exact ? "" : " search"}`} href={li.href} target="_blank" rel="noopener noreferrer" aria-label={`${lane.label} on LinkedIn${li.exact ? "" : " (search by name)"}`} title={li.exact ? "Their LinkedIn profile" : "Search LinkedIn by their name"}><Linkedin size={13} aria-hidden="true" /> {li.exact ? "LinkedIn" : "Find on LinkedIn"}</a>}
      {lane.via.length > 0 && <span className="bpl-via" title={lane.via.join(", ")}>+ {lane.via.length === 1 ? lane.via[0] : `${lane.via.length} colleagues`} answered here</span>}
    </div>
    <p className={`bpl-line tone-${line.tone}`}><i aria-hidden="true" />{glueDates(line.text)}</p>
    {suggest && <div className="bpl-suggest"><UserPlus size={14} aria-hidden="true" /><span><b>{pointed?.intent === "away" ? "Their stand-in" : "They pointed you to"}</b><small>{suggest}</small></span><button type="button" className="bpl-btn" onClick={() => onSave(suggest)}>Add as a person</button></div>}
    <div className="bpl-stats">
      <span><b>{lane.sent}</b> sent</span><span><b>{lane.replies}</b> {lane.replies === 1 ? "reply" : "replies"}</span>
      {lane.firstAt && <span title={`First email ${dateLabel(lane.firstAt)}`}>since {dateLabel(lane.firstAt)}</span>}
      <Track lane={lane} />
      <FollowFlag state={plainState} compact />
    </div>
    <footer className="bpl-actions">
      {lane.email ? <WriteEmail to={lane.email} recordId={brand.id} lane={{ events: lane.events, state: plainState }} compact /> : c ? <>
        <button type="button" className="bpl-btn primary" onClick={() => void emails.find([c.id])} disabled={finding}>{finding ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <MailSearch size={14} aria-hidden="true" />} {finding ? "Finding…" : "Find email"}</button>
        <button type="button" className="bpl-btn" onClick={() => onEdit(c)}><Plus size={14} aria-hidden="true" /> Type it</button>
      </> : null}
      {lane.kind === "other" && <>
        <button type="button" className="bpl-btn" onClick={() => onSave(lane.email)}><UserPlus size={14} aria-hidden="true" /> Save as a person</button>
        <button type="button" className="bpl-btn ghost danger" onClick={() => onRemove(lane)}><Trash2 size={13} aria-hidden="true" /> Remove</button>
      </>}
      <LogMenu onLog={log} />
      {(lane.events.length > 0) && <button type="button" className="bpl-btn ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? "Hide" : "Emails"} <ChevronDown size={13} className={open ? "flip" : ""} aria-hidden="true" /></button>}
    </footer>
    {open && <ol className="bpl-history">{history.map((e) => <li key={e.gmail_id} className={e.direction}>
      <span className="bpl-dir" aria-hidden="true">{e.direction === "in" ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}</span>
      <span className="bpl-msg"><b>{e.direction === "in" ? (e.counterpart?.toLowerCase() === lane.email ? "Them" : e.counterpart) : e.scheduled ? "Scheduled" : "You"}</b> · {e.subject || "(no subject)"}{e.snippet && <small>{e.snippet}</small>}</span>
      <time dateTime={e.at}>{dateLabel(e.at)}</time>
    </li>)}</ol>}
  </article>;
}

const names = (list: string[]) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, 2).join(", ")} and ${list.length - 2} more`);

/** "germany" / "Deutschland" → "Germany"; free text stays as typed. */
const placeName = (value: string) => findCountry(value)?.name || value;

/**
 * Where they work and what time it is there (owner, Dec 10 2026: "the city shows in the card… so I send it at a
 * proper time"). The city pins one zone; a many-zone country without one asks for it — Autopilot then has to fit a
 * time that works in every zone of that country.
 */
function PlaceTags({ c, hours, onEdit }: { c: BrandContact; hours: Hours; onEdit: (c: BrandContact) => void }) {
  const now = useMinute();
  const city = (c.city || "").trim();
  const country = (c.country || "").trim() || (city ? countryOfPlace(city) : "");
  if (!country) return <button type="button" className="bpl-tag missing" onClick={() => onEdit(c)} title="Autopilot sends to them only in their working hours — add where they work"><AlertTriangle size={10} aria-hidden="true" /> Country missing</button>;
  const zones = personZones(city, country);
  const name = placeName(country);
  const where = city ? `${city} · ${name}` : name;
  // With a city the country is context: its code badge (as in the form's Based in) keeps the pill short on a phone.
  const code = findCountry(country)?.code || "";
  const zone = zones.length === 1 ? zones[0] : "";
  const open = zone ? awakeAt([zone], now, hours) : false;
  const span = `${hhmm(hours.from)}–${hhmm(hours.to)}${hours.workdays ? " Mon–Fri" : ""}`;
  return <>
    <em className="bpl-tag place" title={`Works in ${where}`}><MapPin size={10} aria-hidden="true" /> {city ? <>{code && <b className="bpl-place-cc" aria-hidden="true">{code}</b>}<span>{city}</span><span className="sr-only">, {name}</span></> : name}</em>
    {zone && <em className={`bpl-tag clock ${open ? "open" : "shut"}`} title={`Their time now (${zoneName(zone)}) — ${open ? "inside" : "outside"} their working hours (${span})`}><Clock3 size={10} aria-hidden="true" /> {timeIn(zone, now)}<span className="sr-only">{open ? " their time, working hours" : " their time, outside working hours"}</span></em>}
    {zones.length > 1 && <button type="button" className="bpl-tag missing soft" onClick={() => onEdit(c)} title={`${name} spans ${zones.length > 2 ? "several" : "more than one"} time zones — add the city they work in so Autopilot emails inside their own hours, not a time that fits every zone`}><MapPin size={10} aria-hidden="true" /> Which city?</button>}
  </>;
}

export function BrandPeople({ brand, contacts, onAdd, onEdit }: { brand: Brand; contacts: BrandContact[]; onAdd: (prefill?: { email?: string }) => void; onEdit: (c: BrandContact) => void }) {
  const data = useData();
  const chase = useChase();
  const prefs = data.profile.preferences;
  const rules = useMemo(() => brandRulesOf(prefs), [prefs]);
  const ap = useMemo(() => readAutopilot(prefs?.autopilot), [prefs]);
  const workHours = useMemo(() => brandHoursOf(ap), [ap]);
  const events = useMemo(() => (data.emailEvents || []).filter((e) => e.entity_id === brand.id), [data.emailEvents, brand.id]);
  const followups = useMemo(() => data.followups.filter((f) => f.brand_id === brand.id), [data.followups, brand.id]);
  // The same lanes the lists use — the minute clock comes from useChase's day.
  const lanes = useMemo(() => brandLanes(brand, contacts, events, followups, rules), [brand, contacts, events, followups, rules]);
  const lead = leadLane(lanes);
  const brandFlag = chase.byId.get(brand.id)?.state;
  const emailed = lanes.filter((l) => l.sent > 0).length;
  const answered = lanes.filter((l) => l.replies > 0).length;
  const people = lanes.filter((l) => l.kind === "person").length;
  // The email order (lib/reachPlan): budget owners → Plan B → left out; shared inboxes and unsaved addresses after.
  const companies = useCompanies(useMemo(() => [brand], [brand]));
  const view = companies.get(brand.id);
  const employees = view?.employees?.v ?? view?.estimate?.v ?? null;
  const live = useMemo(() => contacts.filter((c) => !(c as { archived_at?: string | null }).archived_at), [contacts]);
  const own = useOwnAddresses();
  const arranged = useMemo(() => arrange(live.map((c) => ({ id: c.id, name: `${c.first_name} ${c.last_name}`.trim(), title: c.title, status: c.pipeline_status, plan: c.plan, scope: c.scope, email: c.email })), brand.name, { employees, own, domain: brand.domain }), [live, brand.name, brand.domain, employees, own]);
  const planOf = useMemo(() => new Map(arranged.map((a) => [a.id, a])), [arranged]);
  const laneOf = useMemo(() => new Map(lanes.filter((l) => l.contact).map((l) => [l.contact!.id, l])), [lanes]);
  const phases = useMemo(() => new Map(arranged.map((a) => [a.id, laneOf.get(a.id) ? phaseOf(laneOf.get(a.id)!) : "unsent" as Phase])), [arranged, laneOf]);
  const nameOf = useMemo(() => new Map(lanes.filter((l) => l.contact).map((l) => [l.contact!.id, l.label])), [lanes]);
  // Plan B waits for the budget owners on its team (or the brand's, when its team has none).
  const gateOf = useMemo(() => {
    const out = new Map<string, ReturnType<typeof planB>>();
    for (const a of arranged.filter((x) => x.role === "backup")) {
      const own = arranged.filter((x) => x.role === "lead" && x.team === a.team);
      const leads = (own.length ? own : arranged.filter((x) => x.role === "lead")).map((x) => ({ name: nameOf.get(x.id) || "", phase: phases.get(x.id) || "unsent" as Phase, next: laneOf.get(x.id) ? nextOf(laneOf.get(x.id)!) : undefined }));
      out.set(a.id, planB(leads));
    }
    return out;
  }, [arranged, phases, nameOf, laneOf]);
  const steps: Step[] = arranged.filter((a) => a.role !== "skip").map((a) => ({ id: a.id, name: nameOf.get(a.id) || "", role: a.role, phase: phases.get(a.id) || "unsent", next: laneOf.get(a.id) ? nextOf(laneOf.get(a.id)!) : undefined, ready: gateOf.get(a.id)?.ready }));
  // Someone at the brand answered (a person or the shared inbox): your reply comes before any new email.
  const answer = lanes.find((l) => l.state.kind === "reply-needed");
  const move = answer ? { text: `${answer.label} answered ${daysAgoLabel((answer.state as { since: string }).since).toLowerCase()} — reply there first; no new emails at ${brand.name} meanwhile.`, tone: "go" as const } : nextMove(steps.map((s) => ({ ...s, due: laneOf.get(s.id)?.state.kind === "due" })));
  const twice = overlap(arranged, phases, nameOf);
  const [showSkip, setShowSkip] = useSessionState(`people-skip-open.${brand.id}`, true);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const others = lanes.filter((l) => !l.contact || !planOf.has(l.contact.id));
  /** Put someone at a place in a role (drag, arrows, role chip) — undo-able; a new role by hand is yours until the next search. */
  const place = (id: string, role: Role, index: number) => {
    const me = planOf.get(id), c = live.find((x) => x.id === id);
    if (!me || !c) return;
    const before = live.map((x) => ({ id: x.id, plan: x.plan ?? null }));
    const moves = reorder(arranged, id, role, index);
    const now = new Date().toISOString();
    const plans = moves.map((m) => {
      const a = planOf.get(m.id)!, who = live.find((x) => x.id === m.id)!;
      return { id: m.id, plan: m.moved ? storedOf(a, who, { role, order: m.order, by: "you", why: "", at: now, locked: false, between: undefined }) : storedOf(a, who, { order: m.order }) };
    });
    const label = nameOf.get(id) || c.first_name;
    data.setPlans(brand.id, plans, role !== me.role ? `${label} set as ${ROLE_LABEL[role]} at ${brand.name}` : undefined);
    toast(role !== me.role ? `${label} → ${ROLE_LABEL[role]}` : `${label} moved to #${moves.find((m) => m.moved)!.order + 1}`, "success", { label: "Undo", run: () => data.setPlans(brand.id, before) });
  };
  const setRole = (id: string, role: Role | null) => {
    if (role) { place(id, role, arranged.filter((a) => a.role === role && a.id !== id).length); return; }
    const c = live.find((x) => x.id === id);
    if (!c) return;
    const before = [{ id, plan: c.plan ?? null }];
    // Someone the AI prompt brought in goes back to the AI's place (and stays the AI's, so its next answer still
    // updates them); anyone else is placed by the rules from their title again.
    const got = c.plan?.got;
    data.setPlans(brand.id, [{ id, plan: got ? { role: got.role, by: "auto", why: got.why, team: "", order: got.order, at: c.plan?.at || new Date().toISOString(), title: c.title, ai: true, locked: false, ...(got.between ? { between: got.between } : {}), got } : null }]);
    toast(`${nameOf.get(id) || c.first_name}: ${got ? "back to the AI's place" : "the CRM decides again"}`, "success", { label: "Undo", run: () => data.setPlans(brand.id, before) });
  };
  const nudge = (id: string, delta: number) => {
    const me = planOf.get(id);
    if (!me) return;
    const lane = arranged.filter((a) => a.role === me.role);
    const at = lane.findIndex((a) => a.id === id) + delta;
    if (at < 0 || at >= lane.length) return;
    place(id, me.role, at);
    requestAnimationFrame(() => document.getElementById(`bp-${id}`)?.querySelector<HTMLButtonElement>(".bpl-grip")?.focus());
  };
  const dropOn = (role: Role, targetId?: string) => {
    if (!dragId) return;
    const lane = arranged.filter((a) => a.role === role && a.id !== dragId);
    const at = targetId ? lane.findIndex((a) => a.id === targetId) : lane.length;
    place(dragId, role, at < 0 ? lane.length : at);
    setDragId(null); setOverId(null);
  };
  // Delete a person — or take an address that wrote with you off the list. Their emails stay in the brand's history,
  // and they don't come back as "Not saved" (brand.people_hidden) unless they write again after this.
  const [asked, setAsked] = useState<Lane | null>(null);
  const remove = (l: Lane) => setAsked(l);
  const confirmRemove = () => {
    const l = asked;
    setAsked(null);
    if (!l) return;
    const c = l.contact;
    const was = brand.people_hidden || [];
    const email = (l.email || "").trim().toLowerCase();
    const hide = !!email && (l.events.length > 0 || !c);
    const now = hide ? [...was.filter((h) => h.email !== email), { email, at: new Date().toISOString() }].slice(-200) : was;
    if (c) data.deleteContact(c.id);
    if (hide) data.updateBrand(brand.id, { people_hidden: now }, { quiet: true });
    toast(`${l.label} ${c ? "deleted" : "removed"}`, "success", { label: "Undo", run: () => { if (c) data.restoreContact(c); if (hide) data.updateBrand(brand.id, { people_hidden: was }, { quiet: true }); } });
  };
  const owed = owedLanes(lanes);
  /** To a lane's card: open Leave out if they're folded in there, then scroll, flash and focus it. */
  const goTo = (l: Lane) => {
    const show = () => { const el = document.getElementById(cardId(l)); if (!el) return false; el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }); el.focus({ preventScroll: true }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 900); return true; };
    if (!show()) { setShowSkip(true); requestAnimationFrame(() => requestAnimationFrame(show)); }
  };
  const jump = (id: string) => { const el = document.getElementById(`bp-${id}`); if (!el) { setShowSkip(true); return; } el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 900); };
  const cardFor = (a: Arranged, i: number, of: Arranged[]) => {
    const l = laneOf.get(a.id);
    if (!l) return null;
    return <PersonCard key={l.key} brand={brand} lane={l} lead={l === lead && lanes.length > 1 && a.role !== "skip"} known={known} hours={workHours} onEdit={onEdit} onSave={(email) => onAdd({ email })} onRemove={remove}
      plan={{ a, rank: i + 1, gate: a.role === "backup" ? gateOf.get(a.id) : a.role === "skip" && phases.get(a.id) === "sequence" ? { tone: "wait", text: "In follow-ups now — let this run finish, then stop" } : undefined, first: i === 0, last: i === of.length - 1,
        onRole: (r) => setRole(a.id, r), onMove: (d) => nudge(a.id, d),
        drag: { start: () => setDragId(a.id), end: () => { setDragId(null); setOverId(null); }, over: () => { if (dragId && overId !== a.id) setOverId(a.id); }, drop: () => dropOn(a.role, a.id), dragging: dragId === a.id, target: !!dragId && overId === a.id && dragId !== a.id } }} />;
  };
  // Your own address (or a teammate's) isn't one of the brand's people: its own row below, never in a tier.
  const tier = (role: Role) => arranged.filter((a) => a.role === role && !a.rule.own);
  const yours = arranged.filter((a) => a.rule.own).map((a) => laneOf.get(a.id)).filter((l): l is Lane => !!l?.contact);
  const next = lead ? flagFor(lead.state) : null;
  const known = useMemo(() => new Set(lanes.map((l) => l.email).filter(Boolean).map((e) => String(e).toLowerCase())), [lanes]);
  // One person said no for themselves, others are still open: the brand isn't closed — you decide.
  const saidNo = lanes.filter((l) => lastAnswer(l)?.intent === "no_person");
  const stillOpen = lanes.filter((l) => !saidNo.includes(l) && (l.email || l.contact) && lastAnswer(l)?.intent !== "no_brand");
  const latestNo = saidNo.map((l) => lastAnswer(l)!.at).sort().pop() || "";
  const kept = data.activities.some((a) => a.entity_id === brand.id && a.text.startsWith(`Kept ${brand.name} open`) && a.at >= latestNo);
  const askClose = saidNo.length > 0 && stillOpen.length > 0 && brand.pipeline_status !== "denied" && brand.pipeline_status !== "signed" && !kept;
  const { toast } = useToast();
  // People with no country: Autopilot can't place them in their own working day (it falls back to yours).
  const ownIds = new Set(arranged.filter((a) => a.rule.own).map((a) => a.id));
  const noCountry = contacts.filter((c) => !(c.country || "").trim() && !countryOfPlace(c.city) && c.pipeline_status !== "denied" && !ownIds.has(c.id));
  const hp = ap.brand_hours;
  const hoursLabel = `${hp.from}–${hp.to}${hp.workdays ? " Mon–Fri" : ""}`;
  const closeBrand = () => {
    const before = brand.pipeline_status;
    data.updateBrand(brand.id, { pipeline_status: "denied" }, { activity: `${brand.name} updated to denied — closed after ${saidNo.map((l) => l.label).join(", ")} said no` });
    toast(`${brand.name} closed`, "success", { label: "Undo", run: () => data.updateBrand(brand.id, { pipeline_status: before }) });
  };
  const keepGoing = () => { data.updateBrand(brand.id, {}, { activity: `Kept ${brand.name} open after ${saidNo.map((l) => l.label).join(", ")} said no` }); toast(`${brand.name} stays open — ${stillOpen.length} still to hear from`); };

  return <div className="bpeople">
    {lanes.length > 0 && <div className="bpp-summary">
      <span className="bpp-stack" aria-hidden="true">{lanes.filter((l) => l.kind === "person").slice(0, 4).map((l) => <Avatar key={l.key} name={l.label} size="sm" />)}{people > 4 && <b>+{people - 4}</b>}</span>
      <div className="bpp-sum-txt">
        <strong>{people ? `${people} ${people === 1 ? "person" : "people"}` : "No people yet"}</strong>
        <small>{emailed ? `${emailed} emailed · ${answered} answered` : "Nobody emailed yet"}{next && lead && !arranged.length && !owed.length ? ` · next: ${next.short.replace(/ · [^·]+$/, "").toLowerCase()} with ${lead.label}` : ""}</small>
      </div>
      <div className="bpp-meter" role="img" aria-label={`${answered} of ${emailed || 0} answered`}><i style={{ width: `${emailed ? Math.round((answered / emailed) * 100) : 0}%` }} /></div>
      {brandFlag && <FollowFlag state={brandFlag} />}
    </div>}
    {owed.length > 0 && <OwedStrip owed={owed} brand={brand} later={chase.today.followupsPaused && owed.every((l) => l.state.kind === "due") ? chase.today.resume : ""} onGo={goTo} />}
    {askClose && <div className="bpp-decide" role="status">
      <MessageCircleX size={18} aria-hidden="true" />
      <div><strong>{names(saidNo.map((l) => l.label))} said no for themselves, not for {brand.name}</strong><small>{names(stillOpen.map((l) => l.label))} {stillOpen.length === 1 ? "is" : "are"} still open, so {brand.name} isn't closed. Close it only if their no speaks for the brand.</small></div>
      <span className="bpp-decide-btns"><button type="button" className="bpl-btn" onClick={keepGoing}>Keep going</button><button type="button" className="bpl-btn danger" onClick={closeBrand}>Close {brand.name}</button></span>
    </div>}
    {noCountry.length > 0 && <div className="bpp-missing" role="status">
      <span className="bpp-missing-ico" aria-hidden="true"><AlertTriangle size={16} /></span>
      <div><strong>{noCountry.length === 1 ? `${noCountry[0].first_name || "One person"} has no country` : `${noCountry.length} people have no country`}</strong><small>Autopilot only emails brand people inside their own working hours ({hoursLabel}). Without a country it goes by your clock — add where each person works (not where {brand.name} is based).</small></div>
      <span className="bpp-missing-list">{noCountry.slice(0, 4).map((c) => <button key={c.id} type="button" className="bpl-btn" onClick={() => onEdit(c)}><MapPin size={12} aria-hidden="true" /> {`${c.first_name} ${c.last_name}`.trim() || c.email}</button>)}{noCountry.length > 4 && <small>+{noCountry.length - 4}</small>}</span>
    </div>}
    {yours.length > 0 && <div className="bpp-missing" role="status">
      <span className="bpp-missing-ico" aria-hidden="true"><AlertTriangle size={16} /></span>
      <div><strong>{yours.length === 1 ? `${yours[0].label} is on your side, not ${brand.name}'s` : `${yours.length} saved people are on your side, not ${brand.name}'s`}</strong><small>{yours.map((l) => l.email).join(", ")} {yours.length === 1 ? "is your own address or a teammate's" : "are your own addresses or teammates'"} — left out of the email order. Usually a browser filling in your details; delete {yours.length === 1 ? "it" : "them"}.</small></div>
      <span className="bpp-missing-list">{yours.map((l) => <button key={l.key} type="button" className="bpl-btn danger" onClick={() => remove(l)}><Trash2 size={12} aria-hidden="true" /> Delete {l.label}</button>)}</span>
    </div>}
    {arranged.length > 0 && <PlanBar brand={brand} steps={steps} undecided={tier("skip").length} move={move} onJump={jump} />}
    {twice.length > 0 && <div className="rp-twice" role="status"><AlertTriangle size={16} aria-hidden="true" /><span><strong>Same pitch twice{twice[0].team ? ` at ${twice[0].team}` : ""}</strong><small>{twice.map((t) => `${t.extra.join(" and ")} ${t.extra.length === 1 ? "is" : "are"} being chased while ${t.lead} is still in follow-ups`).join(" · ")}. They sit on the same team — let {twice[0].lead}'s run finish first.</small></span></div>}
    {lanes.length > 0 ? <>
      {arranged.length > 0 && ROLES.map((role) => {
        const list = tier(role);
        if (role !== "lead" && !list.length && !dragId) return null;
        const note = role === "lead" ? (list.length > 5 ? `${list.length} at the top — most brands have 1–5 who decide` : list.length ? undefined : "Nobody here yet — make someone Top, or paste the AI's answer") : role === "skip" ? "Your call — pick where each one goes" : undefined;
        return <Tier key={role} role={role} count={list.length} note={note} onDropEnd={() => dropOn(role)} collapsible={role === "skip" && list.length > 3} open={role !== "skip" || list.length <= 3 || showSkip || !!dragId} onToggle={() => setShowSkip(!showSkip)}>
          {list.map((a, i) => cardFor(a, i, list))}
        </Tier>;
      })}
      {others.length > 0 && <section className="rp-tier tier-other" aria-label="Wrote with you, not saved">
        <div className="rp-tier-head"><span className="rp-tier-ico" aria-hidden="true"><Users size={15} /></span><span className="rp-tier-txt"><b>Not saved <em>{others.length}</em></b><small>They wrote with you — save them as a person, or remove them</small></span></div>
        <div className="bpp-grid">{others.map((l) => <PersonCard key={l.key} brand={brand} lane={l} lead={l === lead && lanes.length > 1} known={known} hours={workHours} onEdit={onEdit} onSave={(email) => onAdd({ email })} onRemove={remove} />)}</div>
      </section>}
      <button type="button" className="bpl-add wide" onClick={() => onAdd()}><UserPlus size={18} aria-hidden="true" /><span><b>Add a person</b><small>Someone you know at {brand.name}</small></span></button>
    </> : <div className="bpp-empty"><Users size={20} aria-hidden="true" /><span><b>No people at {brand.name} yet</b><small>Use the AI prompt above, or add someone you know.</small></span><button type="button" className="bpl-btn" onClick={() => onAdd()}><UserPlus size={14} aria-hidden="true" /> Add a person</button></div>}
    <Modal open={!!asked} onClose={() => setAsked(null)} title={asked?.contact ? `Delete ${asked.label}?` : `Remove ${asked?.label || "this address"}?`} description={asked?.events.length ? `Their emails stay in ${brand.name}'s history.${asked.contact ? "" : " They show here again only if they write again."}` : `${brand.name} keeps everything else.`}>
      <div className="modal-actions"><Button type="button" variant="ghost" onClick={() => setAsked(null)} autoFocus>Keep</Button><Button type="button" variant="danger" onClick={confirmRemove}><Trash2 size={14} aria-hidden="true" /> {asked?.contact ? "Delete" : "Remove"}</Button></div>
    </Modal>
  </div>;
}
