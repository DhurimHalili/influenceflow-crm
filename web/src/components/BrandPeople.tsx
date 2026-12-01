import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ChevronDown, Copy, Crown, Inbox, Linkedin, MapPin, MessageCircleX, MessageSquarePlus, MoreHorizontal, Pencil, Plus, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { useChase } from "../hooks/useChase";
import { copyText } from "../lib/clipboard";
import { brandLanes, flagFor, leadLane, type Lane } from "../lib/followupEngine";
import { seniorityOf } from "../lib/peopleFinder";
import { findCountry } from "../lib/countries";
import { brandRulesOf } from "../lib/prefs";
import { readAutopilot } from "../lib/autopilot";
import { dateLabel, daysAgoLabel } from "../lib/utils";
import { BRAND_LABELS, BRAND_STATUSES, type Brand, type BrandContact, type EmailEvent, type EntityStatus } from "../types";
import { FollowFlag } from "./Conversation";
import { Avatar, StatusBadge } from "./ui";
import { WriteEmail } from "./WriteEmail";

// Who you're talking to at a brand. An agency writes to several people at one company
// (the partnerships lead, the influencer manager, the general inbox): each person is a
// lane with their own emails, follow-up clock and threads (lib/followupEngine `brandLanes`).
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

function PersonCard({ brand, lane, lead, known, onEdit, onSave }: { brand: Brand; lane: Lane; lead: boolean; known: Set<string>; onEdit: (c: BrandContact) => void; onSave: (email: string) => void }) {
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
  const senior = c ? seniorityOf(c.title) : 0;
  const deals = c ? /partner|influenc|creator|affiliat|talent|ambassador/i.test(c.title) : false;
  const history = useMemo(() => [...lane.events].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12), [lane.events]);
  const log = (channel: string, kind: "followup" | "reply") => {
    const id = data.logTouch({ type: "brand", id: brand.id }, { kind, channel, contactId: c?.id });
    toast(kind === "reply" ? `${lane.label}'s reply logged` : `Touch with ${lane.label} logged`, "success", { label: "Undo", run: () => live.current.removeTouch({ type: "brand", id: brand.id }, id) });
  };
  const copy = () => void copyText(lane.email).then((ok) => toast(ok ? `${lane.email} copied` : "Copy failed", ok ? "success" : "error"));
  const remove = () => {
    if (!c || !confirm(`Remove ${lane.label} from ${brand.name}? Their emails stay in the brand's history.`)) return;
    data.deleteContact(c.id); toast(`${lane.label} removed`);
  };
  const name = lane.label;
  // Someone they pointed you to ("contact Riikka", an out-of-office stand-in) who isn't saved at the brand yet.
  const pointed = [...lane.events].reverse().find((e) => e.direction === "in" && e.intent_to && (e.intent === "redirect" || e.intent === "away"));
  const suggest = pointed?.intent_to && !known.has(pointed.intent_to.toLowerCase()) ? pointed.intent_to.toLowerCase() : "";
  return <article className={`bpl tone-${line.tone}${lead ? " is-lead" : ""} kind-${lane.kind}`}>
    <header className="bpl-head">
      {lane.kind === "person" ? <Avatar name={lane.label} size="md" /> : <span className={`bpl-inbox${lane.kind === "other" ? " other" : ""}`} aria-hidden="true">{lane.kind === "other" ? <Users size={18} /> : <Inbox size={18} />}</span>}
      <div className="bpl-who">
        <strong title={name}>{name}</strong>
        <small>{lane.kind === "person" ? c?.title || "No role yet" : lane.kind === "other" ? "Wrote with you · not saved as a person" : "Shared inbox"}</small>
        <span className="bpl-tags">
          {lead && <em className="bpl-tag lead">Next up</em>}
          {senior >= 5 && <em className="bpl-tag senior" title="C-level or founder"><Crown size={10} aria-hidden="true" /> Decision-maker</em>}
          {deals && <em className="bpl-tag deals" title="Their role covers creator deals"><ShieldCheck size={10} aria-hidden="true" /> Creator deals</em>}
          {c?.country ? <em className="bpl-tag place" title={`Based in ${placeName(c.country)}`}><MapPin size={10} aria-hidden="true" /> {placeName(c.country)}</em>
            : c && <button type="button" className="bpl-tag missing" onClick={() => onEdit(c)} title="Autopilot sends to them only in their working hours — add where they work"><AlertTriangle size={10} aria-hidden="true" /> Country missing</button>}
          {c && !["new", "contacted"].includes(c.pipeline_status) && <StatusBadge status={c.pipeline_status} />}
        </span>
      </div>
      <div className="bpl-more" ref={moreRef}>
        <button type="button" className="mx-icon-btn" onClick={() => setMore((v) => !v)} aria-haspopup="menu" aria-expanded={more} aria-label={`More for ${lane.label}`}><MoreHorizontal size={15} /></button>
        {more && <div className="bpl-menu right" role="menu">
          {c && <button type="button" role="menuitem" onClick={() => { setMore(false); onEdit(c); }}><Pencil size={13} aria-hidden="true" /> Edit person</button>}
          {lane.kind === "other" && <button type="button" role="menuitem" onClick={() => { setMore(false); onSave(lane.email); }}><UserPlus size={13} aria-hidden="true" /> Save as a person</button>}
          {lane.email && <button type="button" role="menuitem" onClick={() => { setMore(false); copy(); }}><Copy size={13} aria-hidden="true" /> Copy email</button>}
          {c && <label className="bpl-menu-status">Their status<select value={c.pipeline_status} onChange={(e) => { const v = e.target.value as EntityStatus; data.updateContact(c.id, { pipeline_status: v }); setMore(false); toast(`${lane.label}: ${BRAND_LABELS[v]}`); }}>{BRAND_STATUSES.map((s) => <option key={s} value={s}>{BRAND_LABELS[s]}</option>)}</select></label>}
          {c && <button type="button" role="menuitem" className="danger" onClick={() => { setMore(false); remove(); }}><Trash2 size={13} aria-hidden="true" /> Remove</button>}
        </div>}
      </div>
    </header>
    <div className="bpl-reach">
      {lane.email ? <button type="button" className="bpl-addr" onClick={copy} title="Copy">{lane.email}<Copy size={11} aria-hidden="true" /></button> : <span className="bpl-addr none">No email yet</span>}
      {c?.linkedin_url && <a className="bpl-li" href={/^https?:\/\//.test(c.linkedin_url) ? c.linkedin_url : `https://${c.linkedin_url}`} target="_blank" rel="noopener noreferrer" aria-label={`${lane.label} on LinkedIn`}><Linkedin size={13} aria-hidden="true" /> LinkedIn</a>}
      {lane.via.length > 0 && <span className="bpl-via" title={lane.via.join(", ")}>+ {lane.via.length === 1 ? lane.via[0] : `${lane.via.length} colleagues`} answered here</span>}
    </div>
    <p className={`bpl-line tone-${line.tone}`}><i aria-hidden="true" />{line.text}</p>
    {suggest && <div className="bpl-suggest"><UserPlus size={14} aria-hidden="true" /><span><b>{pointed?.intent === "away" ? "Their stand-in" : "They pointed you to"}</b><small>{suggest}</small></span><button type="button" className="bpl-btn" onClick={() => onSave(suggest)}>Add as a person</button></div>}
    <div className="bpl-stats">
      <span><b>{lane.sent}</b> sent</span><span><b>{lane.replies}</b> {lane.replies === 1 ? "reply" : "replies"}</span>
      {lane.firstAt && <span title={`First email ${dateLabel(lane.firstAt)}`}>since {dateLabel(lane.firstAt)}</span>}
      <Track lane={lane} />
      <FollowFlag state={plainState} compact />
    </div>
    <footer className="bpl-actions">
      {lane.email ? <WriteEmail to={lane.email} recordId={brand.id} lane={{ events: lane.events, state: plainState }} compact /> : c?.linkedin_url ? <a className="bpl-btn primary" href={/^https?:\/\//.test(c.linkedin_url) ? c.linkedin_url : `https://${c.linkedin_url}`} target="_blank" rel="noopener noreferrer"><Linkedin size={14} aria-hidden="true" /> Message on LinkedIn</a> : c ? <button type="button" className="bpl-btn" onClick={() => onEdit(c)}><Plus size={14} aria-hidden="true" /> Add their email</button> : null}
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

export function BrandPeople({ brand, contacts, onAdd, onEdit }: { brand: Brand; contacts: BrandContact[]; onAdd: (prefill?: { email?: string }) => void; onEdit: (c: BrandContact) => void }) {
  const data = useData();
  const chase = useChase();
  const prefs = data.profile.preferences;
  const rules = useMemo(() => brandRulesOf(prefs), [prefs]);
  const events = useMemo(() => (data.emailEvents || []).filter((e) => e.entity_id === brand.id), [data.emailEvents, brand.id]);
  const followups = useMemo(() => data.followups.filter((f) => f.brand_id === brand.id), [data.followups, brand.id]);
  // The same lanes the lists use — the minute clock comes from useChase's day.
  const lanes = useMemo(() => brandLanes(brand, contacts, events, followups, rules), [brand, contacts, events, followups, rules]);
  const lead = leadLane(lanes);
  const brandFlag = chase.byId.get(brand.id)?.state;
  const emailed = lanes.filter((l) => l.sent > 0).length;
  const answered = lanes.filter((l) => l.replies > 0).length;
  const people = lanes.filter((l) => l.kind === "person").length;
  // Ones that need you first, then the rest as they were added.
  const order = (l: Lane) => (l === lead ? 0 : l.state.kind === "reply-needed" ? 1 : l.state.kind === "due" ? 2 : l.kind === "person" ? 3 : l.kind === "general" ? 4 : 5);
  const sorted = [...lanes].sort((a, b) => order(a) - order(b));
  const next = lead ? flagFor(lead.state) : null;
  const known = useMemo(() => new Set([...lanes.map((l) => l.email), brand.contact_email, brand.secondary_email].filter(Boolean).map((e) => String(e).toLowerCase())), [lanes, brand.contact_email, brand.secondary_email]);
  // One person said no for themselves, others are still open: the brand isn't closed — you decide.
  const saidNo = lanes.filter((l) => lastAnswer(l)?.intent === "no_person");
  const stillOpen = lanes.filter((l) => !saidNo.includes(l) && (l.email || l.contact) && lastAnswer(l)?.intent !== "no_brand");
  const latestNo = saidNo.map((l) => lastAnswer(l)!.at).sort().pop() || "";
  const kept = data.activities.some((a) => a.entity_id === brand.id && a.text.startsWith(`Kept ${brand.name} open`) && a.at >= latestNo);
  const askClose = saidNo.length > 0 && stillOpen.length > 0 && brand.pipeline_status !== "denied" && brand.pipeline_status !== "signed" && !kept;
  const { toast } = useToast();
  // People with no country: Autopilot can't place them in their own working day (it falls back to yours).
  const noCountry = contacts.filter((c) => !(c.country || "").trim() && c.pipeline_status !== "denied");
  const hp = readAutopilot(prefs?.autopilot).brand_hours;
  const hoursLabel = `${hp.from}–${hp.to}${hp.workdays ? " Mon–Fri" : ""}`;
  const closeBrand = () => {
    const before = brand.pipeline_status;
    data.updateBrand(brand.id, { pipeline_status: "denied" }, { activity: `${brand.name} updated to denied — closed after ${saidNo.map((l) => l.label).join(", ")} said no` });
    toast(`${brand.name} closed`, "success", { label: "Undo", run: () => data.updateBrand(brand.id, { pipeline_status: before }) });
  };
  const keepGoing = () => { data.updateBrand(brand.id, {}, { activity: `Kept ${brand.name} open after ${saidNo.map((l) => l.label).join(", ")} said no` }); toast(`${brand.name} stays open — ${stillOpen.length} still to hear from`); };

  return <div className="bpeople">
    <div className="bpp-summary">
      <span className="bpp-stack" aria-hidden="true">{lanes.filter((l) => l.kind === "person").slice(0, 4).map((l) => <Avatar key={l.key} name={l.label} size="sm" />)}{people > 4 && <b>+{people - 4}</b>}</span>
      <div className="bpp-sum-txt">
        <strong>{people ? `${people} ${people === 1 ? "person" : "people"}` : "No people yet"}{brand.contact_email ? ` + ${(brand.contact_email_label || "general email").toLowerCase()}` : ""}</strong>
        <small>{emailed ? `${emailed} emailed · ${answered} answered` : "Nobody emailed yet"}{next && lead ? ` · next: ${next.short.replace(/ · [^·]+$/, "").toLowerCase()} with ${lead.label}` : ""}</small>
      </div>
      <div className="bpp-meter" role="img" aria-label={`${answered} of ${emailed || 0} answered`}><i style={{ width: `${emailed ? Math.round((answered / emailed) * 100) : 0}%` }} /></div>
      {brandFlag && <FollowFlag state={brandFlag} />}
    </div>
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
    {sorted.length > 0 ? <div className="bpp-grid">{sorted.map((l) => <PersonCard key={l.key} brand={brand} lane={l} lead={l === lead && lanes.length > 1} known={known} onEdit={onEdit} onSave={(email) => onAdd({ email })} />)}
      <button type="button" className="bpl-add" onClick={() => onAdd()}><UserPlus size={18} aria-hidden="true" /><span><b>Add a person</b><small>Partnerships, influencer marketing, founder…</small></span></button>
    </div> : <div className="bpp-empty"><Users size={20} aria-hidden="true" /><span><b>Who decides on creator deals at {brand.name}?</b><small>Add the person you know, or find them below — the partnerships or influencer-marketing lead closes these deals.</small></span><button type="button" className="bpl-btn primary" onClick={() => onAdd()}><UserPlus size={14} aria-hidden="true" /> Add a person</button></div>}
  </div>;
}
