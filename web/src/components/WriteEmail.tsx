import { CalendarClock, Check, ChevronDown, CornerUpLeft, ExternalLink, History, Loader2, Mail, MailPlus, MessagesSquare, PenLine, PlaneTakeoff, Smartphone, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { gmailComposeUrl, gmailThreadUrl, useGmail } from "../contexts/GmailContext";
import { useToast } from "../contexts/ToastContext";
import { useChase } from "../hooks/useChase";
import { emailPlan, when, type Upcoming } from "../lib/emailAction";
import { readTemplate, templateFor } from "../lib/replyTemplate";
import { fillFirst, firstEmailCompose, readFirstEmail, type FirstVars } from "../lib/firstEmail";
import { useAutopilot } from "../contexts/AutopilotContext";
import { ordinal, type FollowupState } from "../lib/followupEngine";
import type { EmailEvent } from "../types";
import { timeIn, placeOf } from "../lib/zones";
import { dateFmt } from "../lib/days";
import { FollowupSheet } from "./FollowupSheet";
import { useMailApp } from "./MailApp";
import { MailHistory } from "./MailReader";
import { composeHref, openHref, replyMode, reSubject, type MailApp } from "../lib/mailApp";

// The email button on a profile does what the conversation needs:
//   nothing sent yet           → Write email (Gmail's composer, in your usual mailbox)
//   a conversation is running  → Reply: a reply draft in that Gmail thread, to the newest message
//                                (theirs, or your last follow-up) — exactly what Gmail's own Reply makes
//   the thread is full and due → Write new email (a fresh thread), with "reply there instead" one tap away
// Anything already waiting in Gmail's Scheduled folder for them is shown right under it.

const short = (mailbox: string) => mailbox.split("@")[0];
const scheduledUrl = (mailbox: string) => `https://mail.google.com/mail/?authuser=${encodeURIComponent(mailbox)}#scheduled`;
const KIND: Record<Upcoming["kind"], string> = { first: "First email", "follow-up": "Follow-up", reply: "Reply", "new thread": "New thread" };

/** `lane` = one person at a brand: their emails and their follow-up state (else the whole record's). */
export function WriteEmail({ to, recordId, lane, compact }: { to: string; recordId: string; lane?: { events: EmailEvent[]; state: FollowupState }; compact?: boolean }) {
  const gmail = useGmail();
  const data = useData();
  const chase = useChase();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const boxes = gmail.mailboxes;
  const events = data.emailEvents;
  const navigate = useNavigate();
  const state = lane ? lane.state : chase.byId.get(recordId)?.state;
  const type = chase.byId.get(recordId)?.type || (data.brands.some((b) => b.id === recordId) ? "brand" : "creator");
  const prefs = data.profile.preferences;
  const tpl = readTemplate(prefs?.reply_template);
  const usesTpl = !!templateFor(tpl, type);
  const auto = useAutopilot();
  const [sheet, setSheet] = useState(false);
  // Email history (read only): this person's conversations at a brand, or every thread with the influencer.
  const [history, setHistory] = useState(false);
  const historyThreads = useMemo(() => { const evs = lane ? lane.events : (events || []).filter((e) => e.entity_id === recordId); return [...new Set(evs.map((e) => e.thread_id).filter((t): t is string => !!t))]; }, [lane, events, recordId]);
  const historyCount = useMemo(() => (lane ? lane.events : (events || []).filter((e) => e.entity_id === recordId)).filter((e) => !!e.thread_id).length, [lane, events, recordId]);
  // Autopilot: the CRM can send this follow-up (they never answered), one is already waiting, or it's yours to write.
  const autoWaiting = type === "creator" ? auto.pendingByCreator.get(recordId) : undefined;
  // Ready, or only missing a template (you write it in the sheet), or one you cancelled today (sending it yourself is still fine).
  const dueState = chase.byId.get(recordId)?.state;
  const cancelledToday = type === "creator" && !autoWaiting && auto.pool.queued.includes(recordId) && dueState?.kind === "due" && !auto.today.some((i) => i.creator_id === recordId && i.status === "sent");
  const autoReady = type === "creator" ? auto.pool.ready.find((r) => r.id === recordId) || auto.pool.held.find((h) => h.id === recordId && h.why === "no-template") || (cancelledToday && dueState?.kind === "due" ? { round: dueState.sent ?? dueState.round } : undefined) : undefined;
  const autoByHand = type === "creator" ? auto.pool.byHand.find((h) => h.id === recordId) : undefined;
  const mail = useMailApp();
  // Who it's for, in the CRM's words: the brand person with this address, else the record.
  const whoName = useMemo(() => {
    const low = to.toLowerCase();
    const c = data.contacts.find((x) => x.brand_id === recordId && (x.email || "").toLowerCase() === low);
    if (c) return `${c.first_name} ${c.last_name}`.trim();
    return data.creators.find((x) => x.id === recordId)?.name || data.brands.find((x) => x.id === recordId)?.name || "";
  }, [data.contacts, data.creators, data.brands, recordId, to]);
  // First email to a brand person (lib/firstEmail.ts): their name from the CRM person, never from the address.
  const firstVars = useMemo<FirstVars>(() => {
    const low = to.toLowerCase();
    const c = data.contacts.find((x) => x.brand_id === recordId && (x.email || "").toLowerCase() === low);
    return { first_name: c?.first_name, last_name: c?.last_name, company: data.brands.find((b) => b.id === recordId)?.name, my_name: data.profile.display_name, agency: prefs?.agency_name };
  }, [data.contacts, data.brands, data.profile.display_name, prefs?.agency_name, recordId, to]);
  const plan = useMemo(() => emailPlan({ events: lane ? lane.events : (events || []).filter((e) => e.entity_id === recordId), state, mailboxes: boxes.map((m) => m.email) }), [events, recordId, state, boxes, lane]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  // Nothing sent or scheduled to this brand person yet → Write email opens with your first email, when it's on.
  const firstSaved = type === "brand" ? readFirstEmail(prefs?.brand_first_email) : undefined;
  const isFirst = type === "brand" && plan.mode === "write" && !plan.thread && !plan.upcoming.length;
  // The subject line is drawn once per "last used" (so the link you see is the one you get), never the last one again.
  const lastLine = prefs?.brand_first_subject_last;
  const draw = useMemo(() => Math.random(), [lastLine]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = isFirst ? firstEmailCompose(prefs?.brand_first_email, firstVars, lastLine, draw) : null;
  const write = (mailbox?: string) => {
    mail.compose({ to, mailbox, name: whoName, ...(first ? { subject: first.subject || undefined, body: first.body } : {}) });
    // Remember the line (one tiny key, never the template) when there's a list to rotate through.
    if (first?.line && (firstSaved?.subjects.length || 0) > 1 && first.line !== lastLine) data.updateProfile({ preferences: { ...prefs, brand_first_subject_last: first.line } });
    if (first?.cut) toast("Your first email is longer than a mail link carries — the end was left out. Shorten it in Settings → First email.", "error", { label: "Edit it", run: () => navigate("/app/settings#first-email") });
  };
  if (!gmail.connected) return <a className="write-plain" href={`mailto:${to}`} onClick={(e) => { e.preventDefault(); write(); }}>Send email <ExternalLink size={13} /></a>;

  const thread = plan.thread;
  const box = plan.mailbox;
  const many = boxes.length > 1;

  // Reply in the app this device uses (lib/mailApp.ts `replyMode`): Gmail in a tab lands on the draft; a phone's Gmail
  // (and Apple Mail / Outlook / Spark on iPhone) gets the draft made inside the conversation, then the app opens; an
  // app the CRM can only hand a new email to gets a "Re:" email to them. On a phone their address is copied in the tap
  // itself (a phone allows that only there): no app opens one conversation, but one paste in its search finds it.
  const reply = () => {
    if (!thread || busy) return;
    setOpen(false);
    mail.withApp((app) => {
      const mode = replyMode(app, mail.platform);
      const copied = mail.copyFor(to, app);
      if (mode === "web") void replyWeb();
      else if (mode === "compose") mail.launch(composeHref(app, mail.platform, { to, subject: reSubject(thread.subject || "") }), app);
      else void replyInApp(app, copied);
    }, "Reply with…");
  };
  const replyInApp = async (app: MailApp, copied: boolean) => {
    if (!thread) return;
    const name = mail.nameOf(app);
    setBusy(true);
    const res = await gmail.replyDraft(thread.id);
    setBusy(false);
    const mb = res.mailbox || thread.mailbox || box;
    if (!res.ok) {
      // No draft (not allowed / gone): offer the same reply as a new email in the app — one tap, so it's never blocked.
      toast(`${res.message} Write it as a new email in ${name} instead?`, "error", { label: `Write in ${name}`, run: () => mail.launch(composeHref(app, mail.platform, { to, subject: reSubject(thread.subject || "") }), app) });
      return;
    }
    const href = openHref(app, mail.platform, mb, thread.id);
    const where = app === "gmail" && mail.platform !== "ios" ? `at the top of “${thread.subject || "the conversation"}”` : `in the conversation${many ? ` in ${mb}` : ""}`;
    const find = copied ? ` ${whoName || "Their"}${whoName ? "'s" : ""} address is copied — paste it in ${name}'s search to find it.` : "";
    toast(`${res.reused ? "Your unsent reply" : res.template ? "Reply with your template" : "Reply"} is waiting ${where} in ${name}.${find}`, "success", href ? { label: `Open ${name}`, run: () => mail.launch(href, app) } : undefined);
    if (href) mail.launch(href, app, true);
  };
  // Gmail in a tab: the tab opens at once (a popup opened after the server answers would be blocked),
  // then lands on the conversation with your reply draft open at the bottom.
  const replyWeb = async () => {
    if (!thread || busy) return;
    const tab = window.open("", "_blank");
    try { if (tab) { tab.document.title = "Opening Gmail…"; tab.document.body.style.cssText = "font:15px system-ui,sans-serif;color:#555;display:grid;place-items:center;height:90vh;margin:0"; tab.document.body.textContent = "Making your reply in Gmail…"; } } catch { /* the blank tab is enough */ }
    setBusy(true);
    const res = await gmail.replyDraft(thread.id);
    setBusy(false);
    const url = res.url || gmailThreadUrl(thread.mailbox || box, thread.id);
    if (tab && !tab.closed) { tab.opener = null; tab.location.replace(url); }
    else window.open(url, "_blank", "noopener");
    if (res.ok) toast(res.reused ? "Your unsent draft in that conversation is open in Gmail" : res.template ? "Reply ready in Gmail with your template — add a line and press Send" : "Reply ready in Gmail — type and press Send", "success");
    else toast(`${res.message} ${res.url ? "Opened the conversation — press Reply there." : ""}`.trim(), "error");
  };

  const Icon = busy ? Loader2 : plan.mode === "reply" ? CornerUpLeft : plan.mode === "fresh" ? MailPlus : Mail;
  const label = busy ? "Opening reply…" : plan.mode === "reply" ? "Reply" : plan.mode === "fresh" ? "Write new email" : "Write email";
  const inApp = mail.choice === "ask" ? "the app you pick" : mail.choice === "web" ? "Gmail" : mail.nameOf(mail.choice);
  const hint = plan.mode === "reply" ? `Opens “${thread?.subject || "the conversation"}” in ${inApp} (${box}) with a reply to the newest message ${usesTpl ? "that starts with your reply template" : "ready to type"}` : plan.mode === "fresh" ? `A new email in ${inApp} from ${box} — starts a fresh thread` : `Opens a new email in ${inApp}${mail.choice === "web" ? ` as ${box}` : ""}${first ? `, starting with your first email to ${firstVars.first_name?.trim() || "them"}` : ""}. Sync picks up what you send.`;
  const flipFirst = () => {
    if (!firstSaved) return;
    const next = { ...firstSaved, on: !firstSaved.on };
    data.updateProfile({ preferences: { ...prefs, brand_first_email: next } });
    toast(next.on ? "Write email to someone new at a brand starts with your first email" : "Write email opens blank", "success", { label: "Undo", run: () => data.updateProfile({ preferences: { ...prefs, brand_first_email: firstSaved } }) });
  };
  // The first two lines it opens with, for this person — so the menu shows what you'll get.
  const firstPeek = (() => { const ls = firstSaved?.text.trim() ? fillFirst(firstSaved.text, firstVars).split("\n").filter((l) => l.trim()) : []; const words = ls.length > 2 ? `${ls[0]} … ${ls[ls.length - 1]}` : ls.join(" "); return first?.subject ? `“${first.subject}” · ${words}` : words; })();
  const strong = plan.status.tone === "theirs" || plan.status.tone === "due" || plan.status.tone === "fresh";
  // The reply template switch for this kind of record (influencers: on/off · brands: the "brands too" tick).
  const flipTemplate = () => {
    const next = type === "brand" ? { ...tpl, brands: !usesTpl } : { ...tpl, on: !usesTpl };
    data.updateProfile({ preferences: { ...prefs, reply_template: next } });
    toast(usesTpl ? `Replies to ${type === "brand" ? "brands" : "influencers"} start blank` : `Replies to ${type === "brand" ? "brands" : "influencers"} start with your template`, "success", { label: "Undo", run: () => data.updateProfile({ preferences: { ...prefs, reply_template: tpl } }) });
  };
  const main = <>
    <Icon size={14} className={busy ? "spin" : undefined} aria-hidden="true" /><span>{label}</span>{many && <em>{short(box)}</em>}
  </>;

  const historyEl = <MailHistory open={history} onClose={() => setHistory(false)} entityId={recordId} name={whoName || to} sub={lane ? to : undefined} threads={lane ? historyThreads : undefined} person={lane ? to : undefined} />;
  return <div className={`write-email mode-${plan.mode}${strong ? " is-strong" : ""}${compact ? " is-compact" : ""}`} ref={ref}>
    <div className="write-line"><div className="write-row">
      {plan.mode === "reply"
        ? <button type="button" className="write-go" onClick={reply} disabled={busy} title={hint} aria-busy={busy}>{main}</button>
        : <a className="write-go" href={gmailComposeUrl(to, box, first?.subject, first?.body)} target="_blank" rel="noopener noreferrer" title={hint} onClick={(e) => { e.preventDefault(); write(box); }}>{main}</a>}
      <button type="button" className="write-more" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label="More ways to email"><ChevronDown size={14} /></button>
      {open && <div className="write-menu" role="menu">
        {historyThreads.length > 0 && <button type="button" role="menuitem" className="write-history" onClick={() => { setOpen(false); setHistory(true); }}><History size={14} aria-hidden="true" /><span>Email history<small>{historyCount} email{historyCount === 1 ? "" : "s"} in {historyThreads.length} thread{historyThreads.length === 1 ? "" : "s"} · read every one in full</small></span></button>}
        {plan.mode === "fresh" && thread && <button type="button" role="menuitem" onClick={reply}><CornerUpLeft size={14} aria-hidden="true" /><span>Reply in the old thread<small>“{thread.subject || "No subject"}”</small></span></button>}
        {thread && !plan.offline && <a role="menuitem" href={gmailThreadUrl(thread.mailbox || box, thread.id)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}><MessagesSquare size={14} aria-hidden="true" /><span>Open the conversation<small>“{thread.subject || "No subject"}” · read it first</small></span></a>}
        {thread && !plan.offline && <>
          <span className="write-menu-head">Reply template</span>
          {tpl.text.trim() && (type === "creator" || tpl.on)
            ? <button type="button" role="menuitemcheckbox" aria-checked={usesTpl} className={`write-tpl${usesTpl ? " on" : ""}`} onClick={flipTemplate}><span className="write-tick" aria-hidden="true">{usesTpl && <Check size={12} />}</span><span>Start with my template{type === "brand" ? " (brands)" : ""}<small className="write-tpl-text">{tpl.text.trim().split("\n").filter(Boolean).slice(0, 2).join(" ")}</small></span></button>
            : null}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); navigate("/app/settings#reply"); }}><PenLine size={14} aria-hidden="true" /><span>{tpl.text.trim() ? "Edit the template" : "Write a reply template"}<small>{!tpl.text.trim() ? "Replies start with your words — off until you turn it on" : type === "brand" && !tpl.on ? "It's off — turn it on in Settings first" : "Settings → Reply template"}</small></span></button>
        </>}
        {isFirst && firstSaved && <>
          <span className="write-menu-head">First email</span>
          {firstSaved.text.trim()
            ? <button type="button" role="menuitemcheckbox" aria-checked={firstSaved.on} className={`write-tpl${firstSaved.on ? " on" : ""}`} onClick={flipFirst}><span className="write-tick" aria-hidden="true">{firstSaved.on && <Check size={12} />}</span><span>Start with my first email<small className="write-tpl-text">{firstPeek}</small></span></button>
            : null}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); navigate("/app/settings#first-email"); }}><PenLine size={14} aria-hidden="true" /><span>{firstSaved.text.trim() ? "Edit my first email" : "Write my first email"}<small>{firstSaved.text.trim() ? "Settings → First email to brands" : "Hi {first_name}, your sign-off, a P.S. — Write email opens with it"}</small></span></button>
        </>}
        <span className="write-menu-head">{thread ? "New email from" : "Write from"}</span>
        {boxes.map((m) => <a role="menuitem" key={m.id} href={gmailComposeUrl(to, m.email, first?.subject, first?.body)} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); setOpen(false); write(m.email); }}><MailPlus size={14} aria-hidden="true" /><span>{m.email}{m.email === box && <small>{thread ? "where the conversation is" : "last used"}</small>}</span></a>)}
        <button type="button" role="menuitem" className="write-app" onClick={() => { setOpen(false); mail.pick(); }}><Smartphone size={14} aria-hidden="true" /><span>{mail.choice === "ask" ? "Ask which app every time" : `Opens in ${mail.nameOf(mail.choice)}`}<small>{mail.choice !== "web" && mail.choice !== "ask" && many ? "Pick the account in the app · " : ""}Change the app for this device</small></span></button>
        {autoByHand && <p className="write-menu-note"><PlaneTakeoff size={13} aria-hidden="true" />{autoByHand.why === "marked" ? "Autopilot skips them — you marked them Replied (no reply is on file). This follow-up is yours, or set them back to Contacted on the profile." : autoByHand.why === "conversation" ? "Autopilot skips them — the deal moved past outreach, so this follow-up is yours to write." : "Autopilot skips them — they answered in this thread, so this follow-up is yours to write."}</p>}
      </div>}
    </div>
      {autoReady && !autoWaiting && <button type="button" className="write-auto" onClick={() => setSheet(true)} title="Send it from the CRM with one of your follow-up templates — now or at a smart time"><PlaneTakeoff size={14} aria-hidden="true" /><span>Send {ordinal(autoReady.round)} follow-up</span></button>}
    </div>
    {autoWaiting && <p className="write-auto-line">
      <PlaneTakeoff size={14} aria-hidden="true" />
      <span><b>{autoWaiting.status === "sending" ? "Sending now" : `Autopilot · ${dateFmt({ hour: "numeric", minute: "2-digit" }).format(new Date(autoWaiting.send_at))}`}</b> your {ordinal(autoWaiting.round)} follow-up{autoWaiting.template_name ? ` (“${autoWaiting.template_name}”)` : ""}{autoWaiting.their_zone ? ` · ${timeIn(autoWaiting.their_zone.split(",")[0], new Date(autoWaiting.send_at).getTime())} in ${placeOf(autoWaiting.their_zone.split(",")[0])}` : ""}<em>Cancelled by itself if they reply first</em></span>
      {autoWaiting.status === "pending" && <button type="button" onClick={() => void auto.cancel({ id: autoWaiting.id }).then((r) => toast(r.ok ? "Cancelled — it won't be sent" : r.message, r.ok ? "success" : "error"))} aria-label="Cancel this follow-up"><X size={14} /> Cancel</button>}
    </p>}
    {sheet && <FollowupSheet creatorId={recordId} name={data.creators.find((c) => c.id === recordId)?.name || "them"} open={sheet} onClose={() => setSheet(false)} />}
    {(!plan.upcoming.length || strong) && <p className={`write-status tone-${plan.status.tone}`}><i aria-hidden="true" /><span>{plan.status.text}{plan.mode !== "write" && thread?.subject && <small title={thread.subject}>in “{thread.subject}”</small>}{first && <small>Opens with your first email</small>}</span></p>}
    {plan.upcoming.map((u) => <p key={u.gmailId} className={`write-sched${u.crossed ? " crossed" : ""}`}>
      <CalendarClock size={14} aria-hidden="true" />
      <span><b>{KIND[u.kind]} scheduled</b> · {when(u.at, new Date())}{many && u.mailbox ? ` · ${short(u.mailbox)}` : ""}{u.crossed && <em>Goes out after their reply — cancel it under Follow-ups & replies</em>}</span>
      <a href={scheduledUrl(u.mailbox || box)} target="_blank" rel="noopener noreferrer" aria-label={`Open the scheduled ${KIND[u.kind].toLowerCase()} in Gmail`}>View</a>
    </p>)}
    {historyEl}
  </div>;
}
