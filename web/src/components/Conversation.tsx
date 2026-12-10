import { ArrowDownLeft, ArrowUpRight, BellOff, BellRing, BookOpen, CalendarClock, Check, ChevronUp, CirclePause, CalendarX, Clock3, ExternalLink, Hourglass, Mail, MailPlus, Maximize2, MessageCircle, MessagesSquare, Reply, RotateCcw, Send, Smartphone, Trash2, Undo2, Users, X } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { brandRulesOf } from "../lib/prefs";
import { useGmail } from "../contexts/GmailContext";
import { useToast } from "../contexts/ToastContext";
import { useChase, useDayMode, type DayInfo } from "../hooks/useChase";
import { businessDaysBetween, CHANNEL_LABELS, dueBy, emailLeads, flagFor, NICE_DONE, lastLabel, lateWords, nextFollowupLabel, pickThread, type Flag, sendsAt, SNOOZE_OFF, threadWindow, type FollowupState, whoTail, type Touch, waitWords } from "../lib/followupEngine";
import { dateKeep, dateLabel, daysAgoLabel, dayKey, stampLabel } from "../lib/utils";
import type { Brand, Creator } from "../types";
import { Button, Modal } from "./ui";
import { useMailApp } from "./MailApp";
import { InlineMail, MailHistory } from "./MailReader";

const CHANNELS = ["email", "dm", "tiktok", "whatsapp", "call", "linkedin", "other"];
const CHANNEL_STORE = "if.touch-channel";

/**
 * The flag as it should read TODAY. On a no-follow-up day (Saturday) a due
 * follow-up is parked for the next working day instead of shouting "today";
 * on a scout day (Sunday) replies wait too. Cancelling a crossed scheduled
 * email is housekeeping, not sending, so it stays as it is.
 */
export function dayFlag(state: FollowupState, today: DayInfo): Flag | null {
  const flag = flagFor(state);
  if (!flag || state.cancel) return flag;
  const why = today.mode === "scout" ? "Scout day — nothing goes out today" : "No follow-ups today";
  if (today.followupsPaused && state.kind === "due") {
    const thread = state.next === "new-thread";
    return { tone: "parked", short: `${thread ? "New thread" : "Follow up"} ${today.resumeShort}${whoTail(state)}`, long: `${why}. ${thread ? "The fresh thread" : `Your ${nextFollowupLabel(state.sent ?? state.round)}`} is first on ${today.resume}'s list — leave it, or write it now and schedule it in Gmail for ${today.resume} morning (a scheduled email counts as done).` };
  }
  // Not due yet, but it comes due by the next working day: it's on that day's list, so it reads the same.
  if (today.followupsPaused && state.kind === "waiting" && dueBy(state, today.resumeKey)) {
    const thread = state.next === "new-thread";
    return { tone: "parked", short: `${thread ? "New thread" : "Follow up"} ${today.resumeShort}${whoTail(state)}`, long: `${why}. ${thread ? "The fresh thread" : `Your ${nextFollowupLabel(state.sent ?? state.round)}`} comes due ${today.resume}, so it's on ${today.resume}'s list — leave it, or write it now and schedule it in Gmail for ${today.resume} morning (a scheduled email counts as done).` };
  }
  if (today.sendingPaused && state.kind === "reply-needed") return { tone: "parked", short: `Reply ${today.replyResumeShort}${whoTail(state)}`, long: `${why}. They're waiting on you — answer ${today.replyResume}, or write it now and schedule it for ${today.replyResume} morning.` };
  return flag;
}

/** Compact flag for lists, cards and boards. */
export function FollowFlag({ state, compact = false }: { state: FollowupState | undefined; compact?: boolean }) {
  const today = useDayMode();
  const flag = state ? dayFlag(state, today) : null;
  if (!flag || (compact && flag.tone === "wait")) return null;
  const Icon = flagIcon(flag.tone);
  return <span className={`follow-flag tone-${flag.tone}`} title={flag.long}><Icon size={11} />{compact && flag.tone === "sched" ? "Scheduled" : flag.short}</span>;
}

const flagIcon = (tone: string) => (tone === "parked" ? CirclePause : tone === "due" ? BellRing : tone === "reply" ? Reply : tone === "muted" ? BellOff : tone === "sched" ? CalendarClock : tone === "managed" ? Users : tone === "reach" ? RotateCcw : tone === "thread" ? MailPlus : Hourglass);

/** Gmail's Scheduled folder in the mailbox that holds the email. */
const scheduledUrl = (mailbox?: string) => `https://mail.google.com/mail/${mailbox ? `?authuser=${encodeURIComponent(mailbox)}` : ""}#scheduled`;

const readChannel = () => {
  try {
    return localStorage.getItem(CHANNEL_STORE) || "email";
  } catch {
    return "email";
  }
};

const plusDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

export function ConversationSection({ type, record }: { type: "creator" | "brand"; record: Creator | Brand }) {
  const data = useData();
  const gmail = useGmail();
  const { toast } = useToast();
  const mail = useMailApp();
  const chaseAll = useChase();
  const chase = chaseAll.byId.get(record.id);
  const threadRule = threadWindow(type === "brand" ? brandRulesOf(data.profile.preferences) : chaseAll.rules);
  const today = useDayMode();
  const state = chase?.state;
  const flag = state ? dayFlag(state, today) : null;
  const parkedHere = flag?.tone === "parked";
  const touches = state?.touches || [];
  const gmailTouches = touches.filter((t) => t.source === "gmail" && !!t.threadId).length;
  const via = record.contact_channel && record.contact_channel !== "email" ? record.contact_channel : "";
  const emailOff = record.email_followups === false;
  const [channel, setChannel] = useState(() => via || readChannel());
  const [menu, setMenu] = useState<"" | "log" | "reply" | "snooze" | "via">("");
  const [askChannel, setAskChannel] = useState("");
  const [showAll, setShowAll] = useState(false);
  // The email history popup (optionally opened at one email from a row).
  const [history, setHistory] = useState<{ threadId?: string; gmailId?: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const viaRef = useRef<HTMLDivElement>(null);
  const target = { type, id: record.id };
  const update = (patch: Partial<Creator & Brand>) => (type === "creator" ? data.updateCreator(record.id, patch) : data.updateBrand(record.id, patch));

  useEffect(() => {
    if (!menu) return;
    const away = (event: MouseEvent) => {
      const inside = [menuRef.current, viaRef.current].some((el) => el && el.contains(event.target as Node));
      if (!inside) setMenu("");
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu("");
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const pickChannel = (value: string) => {
    setChannel(value);
    try {
      localStorage.setItem(CHANNEL_STORE, value);
    } catch {
      // per-session only
    }
  };

  // Messages you sent since their last reply, on every channel: what the next
  // one is ("Log 3rd follow-up"). Counted over the whole conversation, so
  // switching channels or turning email reminders off never resets it.
  // A new email thread starts the count over: other threads are history.
  const lastReplyAt = [...touches].reverse().find((t) => t.dir === "in" && t.kind !== "auto" && t.kind !== "reaction")?.at || "";
  // Their message is the latest word (owed or not — "Sounds good, speak soon" from someone on your roster): what you
  // log next is your answer, not a follow-up (It's Joel, Dec 2 2026).
  const latest = [...touches].reverse().find((t) => !(t.dir === "in" && (t.kind === "auto" || t.kind === "reaction")) && !(t.dir === "out" && t.crossed));
  const theirWord = state?.kind === "reply-needed" || (latest?.dir === "in" && touches.some((t) => t.dir === "out"));
  const threadFrom = state?.thread?.activeStarted || "";
  const sentSinceReply = state && (state.kind === "due" || state.kind === "waiting") ? state.sent ?? state.round : touches.filter((t) => t.dir === "out" && t.at > lastReplyAt && t.at >= threadFrom && !t.crossed && !t.otherThread).length;
  const nextLabel = sentSinceReply ? nextFollowupLabel(sentSinceReply) : "first message";
  const dataRef = useRef(data);
  dataRef.current = data;
  const log = (via: string) => {
    setMenu("");
    // Two taps on the same channel within minutes is almost always a double log.
    const recent = [...touches].reverse().find((t) => t.source === "manual" && t.dir === "out" && t.channel === via && Date.now() - new Date(t.at).getTime() < 15 * 60_000);
    if (recent) {
      const mins = Math.max(1, Math.round((Date.now() - new Date(recent.at).getTime()) / 60_000));
      if (!confirm(`You already logged a ${CHANNEL_LABELS[via] || via} follow-up ${mins === 1 ? "a minute" : `${mins} minutes`} ago. Log another one?`)) return;
    }
    pickChannel(via);
    // Their message is waiting on you: what you log is your answer, not a follow-up.
    const answer = theirWord;
    const id = data.logTouch(target, { kind: "followup", channel: via, ...(answer ? { answer: true, note: "Answered" } : {}) });
    if (record.pipeline_status === "new") update({ pipeline_status: "contacted" });
    toast(answer ? `Your answer logged · ${CHANNEL_LABELS[via] || via} — off your reply list` : `${sentSinceReply ? nextFollowupLabel(sentSinceReply) : "First message"} logged · ${CHANNEL_LABELS[via] || via}`, "success", { label: "Undo", run: () => dataRef.current.removeTouch(target, id) });
  };
  // "Say thanks 👍" is a nicety: Done hides it on this device (it fades by itself after two weeks).
  const [, setNiceTick] = useState(0);
  const niceDoneNow = (id: string) => {
    try { localStorage.setItem(NICE_DONE + id, "1"); } catch { /* private mode: hidden until reload */ }
    setNiceTick((n) => n + 1);
    toast("Done — nothing owed", "success", { label: "Undo", run: () => { try { localStorage.removeItem(NICE_DONE + id); } catch { /* ignore */ } setNiceTick((n) => n + 1); } });
  };
  const replied = (via: string) => {
    setMenu("");
    const recent = [...touches].reverse().find((t) => t.source === "manual" && t.dir === "in" && t.channel === via && Date.now() - new Date(t.at).getTime() < 15 * 60_000);
    if (recent && !confirm(`You already logged a ${CHANNEL_LABELS[via] || via} reply a few minutes ago. Log another one?`)) return;
    const id = data.logTouch(target, { kind: "reply", channel: via });
    if (["contacted", "no_reply", "new"].includes(record.pipeline_status)) update({ pipeline_status: record.pipeline_status === "new" ? "inbound" : "replied" });
    toast(`Reply logged · ${CHANNEL_LABELS[via] || via}`, "success", { label: "Undo", run: () => dataRef.current.removeTouch(target, id) });
  };
  // Where you talk to them. Moving off email asks once whether email reminders
  // should keep running; their emails are tracked and counted either way.
  const pickVia = (value: string) => {
    setMenu("");
    if (value === (record.contact_channel || "email")) return;
    if (value === "email") {
      update({ contact_channel: "email", email_followups: true });
      toast(`Back on email with ${record.name} — email follow-up reminders are on`);
      return;
    }
    setAskChannel(value);
  };
  const confirmVia = (keepEmail: boolean) => {
    const label = CHANNEL_LABELS[askChannel] || askChannel;
    update({ contact_channel: askChannel, email_followups: keepEmail });
    setChannel(askChannel);
    setAskChannel("");
    toast(keepEmail ? `Talking on ${label} — email reminders stay on too` : `Talking on ${label} — email reminders off for ${record.name}`);
  };
  const reachAgain = () => {
    data.logTouch(target, { kind: "followup", channel: via || channel || "email", note: "Reached back out" });
    update({ pipeline_status: "contacted" });
    toast(`${record.name} is back in Contacted — follow-ups start over`);
  };
  // ----- several email threads -----
  const info = state?.thread;
  // One pass over the touches (thousands of threads with one person stay fast), then one row per thread.
  const threadRows = info ? (() => {
    const byThread = new Map<string, { first: Touch; last: Touch }>();
    for (const t of touches) {
      if (!t.threadId) continue;
      const row = byThread.get(t.threadId);
      if (row) row.last = t;
      else if (t.source === "gmail") byThread.set(t.threadId, { first: t, last: t });
    }
    return Array.from(byThread, ([id, { first, last }]) => ({ id, subject: (first.detail || "").split(" — ")[0] || "(no subject)", started: first.at || "", last: last.at || "", mailbox: first.mailbox || "", newest: id === info.newest }))
      .sort((a, b) => b.started.localeCompare(a.started));
  })() : [];
  // A brand has several people, each with their own threads: the pick is kept per thread (brands.thread_picks),
  // so choosing Anna's thread never undoes the one you chose for Magdalena.
  const brandPicks = type === "brand" ? (record as Brand).thread_picks || {} : null;
  const choose = (id: string) => (brandPicks ? { thread_picks: pickThread(brandPicks, id) } : { primary_thread: id, primary_thread_at: new Date().toISOString() });
  const chosenBefore = () => (brandPicks ? { thread_picks: brandPicks } : { primary_thread: record.primary_thread || "", primary_thread_at: record.primary_thread_at || null });
  const continueIn = (id: string) => {
    const before = chosenBefore();
    update(choose(id));
    setAskThread(false);
    toast(`Reminders now follow “${threadRows.find((t) => t.id === id)?.subject || "that thread"}”`, "success", { label: "Undo", run: () => update(before) });
  };
  const [askThread, setAskThread] = useState(false);
  // The chooser shows the newest threads first (and the one reminders follow, wherever it is); older ones on request,
  // so hundreds of threads never become hundreds of buttons at once.
  const [pickShown, setPickShown] = useState(PICK_FIRST);
  const pickRows = threadRows.filter((t, i) => i < pickShown || t.id === info?.active);
  // A thread you just started: say once that reminders follow it now (one tap to confirm, or pick another).
  const freshRow = info?.fresh ? threadRows.find((t) => t.id === info.newest) : undefined;
  const olderRows = freshRow ? threadRows.filter((t) => t.id !== freshRow.id) : [];
  const confirmFresh = () => {
    if (!info || !freshRow) return;
    const before = chosenBefore();
    update(choose(info.newest));
    toast(`Reminders follow “${freshRow.subject}” — the old thread stays as history`, "success", { label: "Undo", run: () => update(before) });
  };
  // The new thread came after a no (in an older thread, or the record was Denied): a fresh start, said so plainly.
  const noBefore = freshRow ? [...touches].reverse().find((t) => t.dir === "in" && t.at < freshRow.started && (t.kind === "no" || t.kind === "maybe_no")) : undefined;
  // You talk on WhatsApp… (email reminders off, or on too), but a thread you started after your last message there leads
  // again — the same rule Autopilot sends by (`emailLeads`), so this note and Autopilot never disagree.
  const otherLast = via ? [...touches].reverse().find((t) => t.dir === "out" && t.source === "manual" && !!t.channel && t.channel !== "email") : undefined;
  const emailBack = !!otherLast && ((emailOff && touches.some((t) => t.revived === "thread" && (!info || t.threadId === info.active))) || (!!state && emailLeads(record, state)));
  const backToEmail = () => {
    const before = { contact_channel: record.contact_channel || "email", email_followups: record.email_followups !== false };
    update({ contact_channel: "email", email_followups: true });
    toast(`${record.name} is on email again — every email sets the reminders`, "success", { label: "Undo", run: () => update(before) });
  };
  // When the next follow-up in the fresh thread is due, in words ("due Thu, Dec 10").
  const freshNext = state && (state.kind === "waiting" || state.kind === "due") && state.next !== "new-thread" ? state.kind === "due" ? "due now" : `due ${dateKeep(state.due)}` : "";
  // "Your last email was Fri, Oct 16 — 15 business days ago — the first email of your new thread “…”."
  const rules = type === "brand" ? brandRulesOf(data.profile.preferences) : data.profile.preferences?.followup_rules;
  const lastWords = (s: Extract<FollowupState, { kind: "due" | "waiting" }>) => {
    const at = new Date(s.last.at);
    const day = at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(at.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }).replace(/ /g, "\u00a0");
    const biz = rules ? businessDaysBetween(at, new Date(), rules) : 0;
    const ago = biz === 0 ? "today" : biz === 1 ? "1 business day ago" : `${biz} business days ago`;
    return `Your last message went out ${day} (${ago}) — ${lastLabel(s)}.`;
  };
  const askKey = info?.ask ? `if.thread-asked.${record.id}.${touches[touches.length - 1]?.at || ""}` : "";
  useEffect(() => {
    if (!askKey) return;
    try {
      if (sessionStorage.getItem(askKey)) return;
      sessionStorage.setItem(askKey, "1");
    } catch {
      // private mode: ask anyway
    }
    setAskThread(true);
  }, [askKey]);
  const nextStep = state && (state.kind === "waiting" || state.kind === "due") ? state.next : undefined;
  const lastBox = () => [...touches].reverse().find((t) => t.mailbox)?.mailbox || "";
  // A brand has people, not one address: write to whoever the conversation was last with, else its first person.
  const toAddr = () => "contact_email" in record ? record.contact_email || "" : [...touches].reverse().find((t) => t.counterpart && t.counterpart.includes("@"))?.counterpart || data.contacts.find((c) => c.brand_id === record.id && c.email)?.email || "";
  const composeUrl = () => {
    const box = lastBox();
    const to = toAddr();
    return `https://mail.google.com/mail/?${box ? `authuser=${encodeURIComponent(box)}&` : ""}view=cm&fs=1&to=${encodeURIComponent(to)}`;
  };
  // In the app this device uses (Gmail in a tab on a computer, the Gmail / Mail app on a phone).
  const writeNew = (e: { preventDefault: () => void }) => { e.preventDefault(); mail.compose({ to: toAddr(), mailbox: lastBox(), name: record.name }); };
  const appName = mail.choice === "ask" || mail.choice === "web" ? "Gmail" : mail.nameOf(mail.choice);
  const snooze = (until: string | null, message: string) => {
    update({ followup_snooze_until: until });
    setMenu("");
    toast(message);
  };
  const lastOut = [...touches].reverse().find((t) => t.dir === "out" && !(t.crossed && t.scheduled));
  const lastIn = [...touches].reverse().find((t) => t.dir === "in" && t.kind !== "auto" && t.kind !== "reaction");
  const manualFollowups = touches.filter((t) => t.source === "manual" && t.dir === "out");
  const visible = [...touches].reverse().slice(0, showAll ? undefined : 6);
  // Several threads: a line where the thread reminders follow began — above it counts, below it is history.
  const activeRow = info ? threadRowOf(touches, info.active) : undefined;
  const divideAt = activeRow ? visible.findIndex((t) => t.at < activeRow.started) : -1;
  // Mail the CRM saw that has since left Gmail (Trash, or deleted for good).
  const goneMail = touches.filter((t) => t.source === "gmail" && t.gone);
  const goneBoxes = Array.from(new Set(goneMail.map((t) => t.mailbox || "").filter(Boolean)));
  const goneWhere = [goneMail.some((t) => t.gone === "trash") ? "moved to Trash" : "", goneMail.some((t) => t.gone === "deleted") ? "deleted for good" : ""].filter(Boolean).join(" or ") + (goneBoxes.length ? ` in ${goneBoxes.join(" and ")}` : "");
  const paused = state?.kind === "idle" && state.reason === "snoozed";
  const closed = state?.kind === "idle" && (state.reason === "closed" || state.reason === "paused");
  const benchIdle = state?.kind === "idle" && state.reason === "bench";
  const reachOn = record.pipeline_status === "denied" && state?.kind === "idle" && state.until ? state.until : "";
  const mailboxes = Array.from(new Set(touches.map((t) => t.mailbox).filter(Boolean)));
  const cancel = state?.cancel;
  const canCancel = !!cancel && gmail.mailboxes.some((m) => m.email === cancel.mailbox && m.canModify);
  const [cancelling, setCancelling] = useState(false);
  const cancelNow = async () => {
    if (!cancel || !confirm(`Cancel “${cancel.detail.split(" — ")[0]}”? Gmail moves it to Trash, where it stays for 30 days.`)) return;
    setCancelling(true);
    const res = await gmail.cancelScheduled(cancel.id.replace(/^g-/, ""));
    setCancelling(false);
    toast(res.ok ? "Scheduled follow-up cancelled — it won't go out" : res.message || "Couldn't cancel it — try Gmail's Scheduled folder", res.ok ? "success" : "error");
  };
  const waUrl = (record.socials || []).find((x) => x.platform === "WhatsApp")?.url || "";
  const BannerIcon = flag ? flagIcon(flag.tone) : paused ? BellOff : MessageCircle;

  return <section className="detail-section conversation-section">
    <div className="detail-section-head"><div><span>Conversation</span><h2>Follow-ups & replies</h2></div><div className="conv-head-side">{gmailTouches > 0 && <button type="button" className="conv-history" onClick={() => setHistory({})} title="Every email with them, whole, thread by thread"><MessagesSquare size={14} aria-hidden="true" /><span>Read all emails</span><b>{gmailTouches}</b></button>}{flag ? <span className={`follow-flag tone-${flag.tone} big`}>{flag.short}</span> : <span className="followup-count-pill">{touches.length} touch{touches.length === 1 ? "" : "es"}</span>}</div></div>
    <MailHistory open={!!history} onClose={() => setHistory(null)} entityId={record.id} name={record.name} focus={history?.threadId ? { threadId: history.threadId, gmailId: history.gmailId } : undefined} />

    <div className={`chase-banner tone-${flag?.tone || (paused ? "muted" : "idle")}`}>
      <span className="chase-icon"><BannerIcon size={18} /></span>
      <div>
        <strong>{flag ? flag.long : paused ? state.kind === "idle" && state.until === SNOOZE_OFF ? "Follow-up reminders are off for this one" : `Reminders snoozed until ${dateKeep(state.kind === "idle" ? state.until : "")}` : benchIdle ? "On the Bench — no follow-ups, new threads or Autopilot" : closed ? record.pipeline_status === "denied" ? reachOn ? `They said no — a new-thread reminder comes ${dateKeep(reachOn)}` : "Closed — denied, so no follow-ups" : `${record.pipeline_status === "signed" ? "Signed" : "On your roster"} — not chased for follow-ups` : "No conversation yet"}</strong>
        <small>{cancel ? canCancel ? `“${cancel.detail.split(" — ")[0]}” is still scheduled in ${cancel.mailbox || "Gmail"}. Cancel it here and it never goes out.` : `Open the Scheduled folder${cancel.mailbox ? ` of ${cancel.mailbox}` : ""} and cancel “${cancel.detail.split(" — ")[0]}”. Once it's gone, this clears by itself.` : state?.kind === "managed" ? "This isn't a no from them, so they stay in your pipeline. Log the DM here and the follow-ups restart on that channel." : state?.kind === "reach-back" ? `They said no ${daysAgoLabel(state.since)}${state.wait ? ` (your rule: a new thread after ${state.wait})` : ""}. Start a new thread: a fresh email with a new subject, not a reply to the old one. They move back to Contacted by themselves.` : state?.kind === "waiting" && state.last.scheduled ? `Waiting in Gmail's Scheduled folder${state.last.mailbox ? ` (${state.last.mailbox})` : ""}. Once it goes out, the next follow-up is due ${dateKeep(state.due)} if they stay quiet.` : state?.kind === "due" || state?.kind === "waiting" ? lastWords(state) : state?.kind === "reply-needed" ? `Their message: ${state.last.detail || state.last.label}` : benchIdle ? "Emails to and from them still sync and count. When they write, it shows as Reply needed like anyone else." : !touches.length ? gmail.connected ? "Email them and it shows up here by itself." : "Log a follow-up below, or connect Gmail so emails fill this in by themselves." : `Last touch ${daysAgoLabel(touches[touches.length - 1].at)}.`}</small>
      </div>
    </div>

    {nextStep === "new-thread" && <div className="chase-cta">
      {state?.kind === "due" && <a className={`btn ${parkedHere ? "btn-secondary" : "btn-primary"} btn-sm`} href={composeUrl()} target="_blank" rel="noopener noreferrer" onClick={writeNew}><MailPlus size={14} /> {parkedHere ? `Write it now, schedule for ${today.resume}` : `Start a new thread${appName ? ` in ${appName}` : ""}`} {(appName || parkedHere) && <ExternalLink size={12} />}</a>}
      <span className="gap-pick" role="group" aria-label={`When to start the new thread with ${record.name}`}>New thread from{([[null, `Your rule · ${waitWords(threadRule.start, threadRule.unit)}`], [7, "1 wk"], [14, "2 wk"], [21, "3 wk"], [30, "1 mo"]] as const).map(([d, label]) => <button type="button" key={label} className={(record.new_thread_gap ?? null) === d ? "on" : ""} aria-pressed={(record.new_thread_gap ?? null) === d} onClick={() => { update({ new_thread_gap: d }); toast(d === null ? `${record.name} follows your new-thread rule again` : `New thread for ${record.name}: from ${waitWords(d, "calendar")} after the last follow-up`); }}>{label}</button>)}</span>
    </div>}

    {!cancel && state?.kind === "reply-needed" && <div className="chase-cta">
      <Button size="sm" variant={state.ack ? "primary" : "secondary"} onClick={() => log(via || "email")}><Check size={14} /> {state.ack ? "Reacted or replied — mark answered" : "Already answered — mark it"}</Button>
      <span className="chase-cta-hint">{state.ack ? "A 👍 reaction in Gmail clears this by itself once it syncs." : `Answered on ${CHANNEL_LABELS[via || "email"]} outside Gmail? This logs your answer, not a follow-up.`}</span>
    </div>}
    {state?.kind === "idle" && state.nice && flag && <div className="chase-cta">
      <Button size="sm" variant="secondary" onClick={() => niceDoneNow(state.nice!.id)}><Check size={14} /> Done</Button>
      <span className="chase-cta-hint">Not a reply you owe — it won't show in Reply needed.</span>
    </div>}

    {(cancel || state?.kind === "reach-back") && <div className="chase-cta">
      {cancel && canCancel && <Button size="sm" onClick={() => void cancelNow()} loading={cancelling}><CalendarX size={14} /> Cancel it now</Button>}
      {cancel && <a className={`btn ${canCancel ? "btn-ghost" : "btn-primary"} btn-sm`} href={scheduledUrl(cancel.mailbox)} target="_blank" rel="noopener noreferrer">{!canCancel && <CalendarX size={14} />} Open Gmail's Scheduled folder <ExternalLink size={12} /></a>}
      {cancel && !canCancel && <Link className="chase-cta-note" to="/app/settings#gmail">Reconnect this mailbox to cancel from here</Link>}
      {state?.kind === "reach-back" && <>
        <a className={`btn ${parkedHere ? "btn-secondary" : "btn-primary"} btn-sm`} href={composeUrl()} target="_blank" rel="noopener noreferrer" onClick={writeNew}><MailPlus size={14} /> Start a new thread{appName ? ` in ${appName}` : ""} {appName && <ExternalLink size={12} />}</a>
        <Button size="sm" variant="secondary" onClick={reachAgain}><RotateCcw size={14} /> Reached out another way</Button>
        <Button size="sm" variant="ghost" onClick={() => snooze(plusDays(30), "Reach-back reminder moved a month on")}><Clock3 size={14} /> Remind me next month</Button>
      </>}
    </div>}

    {freshRow && <div className="thread-fresh" role="status">
      <span className="thread-fresh-ico" aria-hidden="true"><MailPlus size={16} /></span>
      <div className="thread-fresh-body">
        <strong>{noBefore ? "Fresh start after their no" : "New thread"}: “{freshRow.subject}”</strong>
        <small>Started {dayKey(new Date(freshRow.started)) === dayKey(new Date()) ? "today" : dateKeep(freshRow.started)}{freshRow.mailbox ? ` from ${freshRow.mailbox}` : ""}{noBefore ? `, ${gapWords(noBefore.at, freshRow.started)} after they said no` : ""}. Follow-ups count from here{freshNext ? ` — your ${nextLabel} is ${freshNext}` : ""}.{olderRows.length ? ` ${olderRows.length === 1 ? `“${olderRows[0].subject}”` : `${olderRows.length} older threads`} stay${olderRows.length === 1 ? "s" : ""} as history; if they answer there, you'll be asked where to continue.` : ""}{emailBack && otherLast ? ` You were on ${CHANNEL_LABELS[otherLast.channel] || otherLast.channel} — this email thread sets the reminders now.` : ""}</small>
      </div>
      <div className="thread-fresh-actions">
        <Button size="sm" onClick={confirmFresh}>Got it</Button>
        {emailBack && <Button size="sm" variant="secondary" onClick={backToEmail}>Move to email</Button>}
        <Button size="sm" variant="ghost" onClick={() => setAskThread(true)}>Use another thread</Button>
      </div>
    </div>}

    <div className="fu-summary">
      <div className="fu-stat"><small>Last from you</small><strong>{lastOut ? dateLabel(lastOut.at) : "—"}</strong><em>{lastOut?.scheduled ? sendsAt(lastOut.at) ? `scheduled · sends ${sendsAt(lastOut.at)}` : "scheduled in Gmail" : lastOut ? daysAgoLabel(lastOut.at) : "nothing sent"}</em></div>
      <div className="fu-stat"><small>Last from them</small><strong>{lastIn ? dateLabel(lastIn.at) : "—"}</strong><em>{lastIn ? daysAgoLabel(lastIn.at) : "no reply yet"}</em></div>
      <div className={`fu-stat${state?.kind === "due" ? parkedHere ? " is-parked" : " is-due" : ""}`}><small>{nextStep === "new-thread" ? "Next step" : state?.kind === "due" || state?.kind === "waiting" ? "Next follow-up" : "Follow-ups sent"}</small><strong>{state?.kind === "due" ? parkedHere ? today.resume[0].toUpperCase() + today.resume.slice(1) : "Today" : state?.kind === "waiting" ? dateLabel(state.due) : `${touches.filter((t) => t.dir === "out").length ? Math.max(0, touches.filter((t) => t.dir === "out").length - 1) : 0}`}</strong><em>{nextStep === "new-thread" && (state?.kind === "due" || state?.kind === "waiting") ? `new thread${state.kind === "due" && state.overdueDays ? ` · ${lateWords(state.overdueDays, state.unit)} late` : state.by && state.by !== state.due ? ` · window till ${dateLabel(state.by)}` : ` · after ${state.round - 1} follow-ups`}` : state?.kind === "due" ? `${nextLabel}${state.overdueDays ? ` · ${lateWords(state.overdueDays, state.unit)} late` : ""}` : state?.kind === "waiting" ? nextLabel : "in total"}</em></div>
    </div>

    <div className="fu-channel">
      <div className="menu-anchor" ref={viaRef}>
        <button type="button" className="fu-channel-pick" onClick={() => setMenu(menu === "via" ? "" : "via")} aria-expanded={menu === "via"} aria-haspopup="menu">{via ? <Smartphone size={13} /> : <Mail size={13} />}<span>Talking on <b>{CHANNEL_LABELS[via || "email"]}</b></span></button>
        {menu === "via" && <ChannelMenu title="Where do you talk to them now?" current={via || "email"} onPick={pickVia} />}
      </div>
      {via && <span className="fu-channel-note">{emailBack && otherLast ? <>Email leads again — your newest thread came after your last {CHANNEL_LABELS[otherLast.channel] || otherLast.channel}{!freshRow && <button type="button" onClick={backToEmail}>Move to email</button>}</> : emailOff ? <>Email reminders off<button type="button" onClick={() => { update({ email_followups: true }); toast("Email follow-up reminders back on"); }}>Turn on</button></> : <>Email reminders on too<button type="button" onClick={() => { update({ email_followups: false }); toast(`Email reminders off — only ${CHANNEL_LABELS[via] || via} follow-ups count`); }}>Turn off</button></>}</span>}
      {via === "whatsapp" && waUrl && <a className="fu-channel-link" href={waUrl} target="_blank" rel="noopener noreferrer">Open WhatsApp chat <ExternalLink size={11} /></a>}
      {info && <span className="fu-channel-note thread-note" title={threadRows.slice(0, 10).map((t) => t.subject).join(" · ") + (threadRows.length > 10 ? ` · and ${threadRows.length - 10} more` : "")}>{info.count} email threads · reminders follow <b>{info.active === info.newest ? "the newest" : "an older one"}</b><button type="button" onClick={() => setAskThread(true)}>Change</button></span>}
      {mailboxes.length > 1 && <span className="fu-channel-note" title={mailboxes.join(", ")}>Emailed from {mailboxes.length} mailboxes — tracked as one conversation</span>}
    </div>

    {goneMail.length > 0 && <p className="gone-note" role="note"><Trash2 size={14} aria-hidden="true" /><span><b>{goneMail.length === 1 ? "1 email here is" : `${goneMail.length} emails here are`} no longer in Gmail</b> — {goneWhere}. The CRM never deletes sent mail (it only trashes a scheduled email you cancel), so something else with access to {goneBoxes.length === 1 ? "that mailbox" : "those mailboxes"} did it. {goneMail.some((t) => t.gone === "trash") ? "Open Gmail's Trash to restore it within 30 days. " : ""}They still count as sent: the other person got them.</span></p>}
    {touches.length > 0 && <ol className="touch-list">{visible.map((touch, i) => <Fragment key={touch.id}>{i > 0 && divideAt === i && <ThreadDivider subject={activeRow?.subject || ""} started={activeRow?.started || ""} />}<TouchRow touch={touch} reader={touch.source === "gmail" && touch.threadId ? { entityId: record.id, name: record.name, onHistory: () => setHistory({ threadId: touch.threadId, gmailId: touch.id.replace(/^g-/, "") }) } : undefined} otherThread={!!info && !!touch.threadId && touch.threadId !== info.active} onRemove={touch.removable ? () => { if (confirm(`Remove this ${touch.dir === "in" ? "reply" : "follow-up"} from ${dateLabel(touch.at)}?`)) { data.removeTouch(target, touch.id); toast("Removed"); } } : undefined} /></Fragment>)}{touches.length > 6 && <li className="fu-more"><button type="button" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${touches.length}`}</button></li>}</ol>}

    <div className="followup-actions conversation-actions" ref={menuRef}>
      <div className="menu-anchor">
        <Button onClick={() => setMenu(menu === "log" ? "" : "log")} aria-expanded={menu === "log"}><Send size={15} /> {nextStep === "new-thread" ? "Log new email" : theirWord ? "Log your reply" : touches.some((t) => t.dir === "out") ? `Log ${nextLabel}` : "Log first message"}</Button>
        {menu === "log" && <ChannelMenu title={theirWord ? "Where did you answer?" : "How did you follow up?"} current={channel} onPick={log} />}
      </div>
      <div className="menu-anchor">
        <Button variant="secondary" onClick={() => setMenu(menu === "reply" ? "" : "reply")} aria-expanded={menu === "reply"}><ArrowDownLeft size={15} /> They replied</Button>
        {menu === "reply" && <ChannelMenu title="Where did they reply?" current={channel} onPick={replied} />}
      </div>
      {manualFollowups.length > 0 && <Button variant="secondary" onClick={() => { data.removeTouch(target); toast("Last follow-up removed"); }} title="Removes the follow-up you logged most recently"><Undo2 size={15} /> Undo last</Button>}
      <div className="menu-anchor">
        <Button variant="ghost" size="sm" onClick={() => setMenu(menu === "snooze" ? "" : "snooze")} aria-expanded={menu === "snooze"}><Clock3 size={14} /> {paused ? "Snoozed" : "Snooze"}</Button>
        {menu === "snooze" && <div className="touch-menu" role="menu">
          <span>Pause follow-up reminders</span>
          <button type="button" role="menuitem" onClick={() => snooze(plusDays(1), "Snoozed until tomorrow")}>Until tomorrow</button>
          <button type="button" role="menuitem" onClick={() => snooze(plusDays(3), "Snoozed for 3 days")}>3 days</button>
          <button type="button" role="menuitem" onClick={() => snooze(plusDays(7), "Snoozed for a week")}>1 week</button>
          <button type="button" role="menuitem" onClick={() => snooze(plusDays(30), "Snoozed for a month")}>1 month</button>
          <button type="button" role="menuitem" onClick={() => snooze(SNOOZE_OFF, "Reminders off for this one")}><BellOff size={13} /> Turn off reminders</button>
          {paused && <button type="button" role="menuitem" className="strong" onClick={() => snooze(null, "Reminders back on")}><BellRing size={13} /> Resume reminders</button>}
        </div>}
      </div>
      {!gmail.connected && <Link className="conversation-gmail" to="/app/settings#gmail"><Mail size={13} /> Connect Gmail to track emails automatically</Link>}
    </div>

    <Modal open={askThread && threadRows.length > 1} onClose={() => { setAskThread(false); setPickShown(PICK_FIRST); }} title={`Which thread do you continue in with ${record.name}?`} description={threadRows.length > 2 ? `All ${threadRows.length} stay tracked and counted. Follow-up reminders follow the one you pick; a reply in another still flags you.` : "Both stay tracked and counted. Follow-up reminders follow the one you pick; a reply in the other still flags you."}>
      <div className="thread-pick">{pickRows.map((t) => <button type="button" key={t.id} className={info?.active === t.id ? "on" : ""} onClick={() => continueIn(t.id)}>
        <strong>{t.subject}</strong>
        <small>{t.newest ? "Newest thread" : "Older thread"} · started {dateKeep(t.started)} · last activity {daysAgoLabel(t.last)}{t.mailbox ? ` · ${t.mailbox}` : ""}</small>
        {info?.active === t.id && <em>Reminders follow this one now</em>}
      </button>)}
        {threadRows.length > pickRows.length && <Button variant="ghost" size="sm" onClick={() => setPickShown((n) => n + PICK_MORE)}>Show {Math.min(PICK_MORE, threadRows.length - pickRows.length)} older thread{Math.min(PICK_MORE, threadRows.length - pickRows.length) === 1 ? "" : "s"} · {threadRows.length - pickRows.length} not shown</Button>}
      </div>
      <div className="modal-actions"><Button variant="ghost" onClick={() => { setAskThread(false); setPickShown(PICK_FIRST); }}>Decide later</Button></div>
    </Modal>

    <Modal open={!!askChannel} onClose={() => setAskChannel("")} title={`Moving ${record.name} to ${CHANNEL_LABELS[askChannel] || askChannel}`} description="You can change this any time from the conversation.">
      <div className="channel-ask">
        <p>Keep the email follow-up reminders running for {record.name} too?</p>
        <ul>
          <li><b>{CHANNEL_LABELS[askChannel] || askChannel} only</b> — reminders follow the follow-ups you log on {CHANNEL_LABELS[askChannel] || askChannel}. Emails still show here and count, and a reply by email still flags you.</li>
          <li><b>Both</b> — email follow-ups keep their own reminders, as now.</li>
        </ul>
      </div>
      <div className="modal-actions"><Button variant="ghost" onClick={() => confirmVia(true)}>Keep email reminders</Button><Button onClick={() => confirmVia(false)}>{CHANNEL_LABELS[askChannel] || askChannel} only</Button></div>
    </Modal>
  </section>;
}

function ChannelMenu({ title, current, onPick }: { title: string; current: string; onPick: (channel: string) => void }) {
  return <div className="touch-menu" role="menu"><span>{title}</span>{CHANNELS.map((c) => <button type="button" role="menuitem" key={c} className={c === current ? "strong" : ""} onClick={() => onPick(c)}>{CHANNEL_LABELS[c]}</button>)}</div>;
}

function TouchRow({ touch, onRemove, otherThread = false, reader }: { touch: Touch; onRemove?: () => void; otherThread?: boolean; reader?: { entityId: string; name: string; onHistory: () => void } }) {
  const sends = touch.scheduled ? sendsAt(touch.at) : "";
  const [read, setRead] = useState(false);
  return <li className={`touch dir-${touch.dir} src-${touch.source}${touch.scheduled ? " is-scheduled" : ""}${read ? " is-reading" : ""}`}>
    <i aria-hidden="true">{touch.scheduled ? <CalendarClock size={13} /> : touch.dir === "out" ? <ArrowUpRight size={13} /> : <ArrowDownLeft size={13} />}</i>
    <div>
      <strong>{touch.label}{touch.source === "gmail" && <em className="src-chip">Gmail</em>}{touch.scheduled && <em className="sched-chip">Not sent yet</em>}{(touch.kind === "auto" || touch.kind === "reaction") && <em className="sched-chip">Not a reply</em>}{touch.gone && <em className="gone-chip" title={`${touch.gone === "trash" ? "Moved to Trash" : "Deleted for good"} in ${touch.mailbox || "Gmail"}${touch.goneAt ? ` — first seen ${dateLabel(touch.goneAt)}` : ""}. Not by the CRM. It still counts: they received it.`}>{touch.gone === "trash" ? "In Gmail's Trash" : "Deleted from Gmail"}</em>}{otherThread && <em className="src-chip other-thread">Other thread</em>}</strong>
      {touch.detail && !read && <small className="touch-detail">{touch.detail}</small>}
      <small className={touch.scheduled ? "touch-when" : undefined}>{touch.scheduled ? sends ? `Sends ${sends}` : "Waiting in Gmail's Scheduled folder" : `${stampLabel(touch.at)} · ${daysAgoLabel(touch.at)}`}{touch.mailbox && touch.source === "gmail" ? ` · ${touch.mailbox}` : ""}{touch.dir === "in" && (touch.kind === "team" || touch.kind === "managed_no") && touch.counterpart ? ` · from ${touch.counterpart}` : ""}</small>
    </div>
    {reader && <span className="touch-read"><button type="button" className={`touch-read-btn${read ? " on" : ""}`} onClick={() => setRead(!read)} aria-expanded={read} aria-label={read ? "Fold this email" : `Read this whole email from ${dateLabel(touch.at)}`} title={read ? "Fold" : "Read the whole email"}>{read ? <ChevronUp size={14} /> : <><BookOpen size={13} aria-hidden="true" /><span>Read</span></>}</button>{read && <button type="button" className="touch-read-btn" onClick={reader.onHistory} aria-label="Open it in the email history" title="Open in the email history"><Maximize2 size={13} /></button>}</span>}
    {onRemove && <button type="button" className="fu-remove" onClick={onRemove} aria-label={`Remove ${touch.label} from ${dateLabel(touch.at)}`} title="Remove"><X size={13} /></button>}
    {read && reader && <div className="touch-reader"><InlineMail entityId={reader.entityId} threadId={touch.threadId!} gmailId={touch.id.replace(/^g-/, "")} name={reader.name} /></div>}
  </li>;
}

/** "3 days" / "4 weeks" between two moments. */
function gapWords(from: string, to: string) {
  const days = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000));
  return days >= 14 ? `${Math.round(days / 7)} weeks` : `${days} day${days === 1 ? "" : "s"}`;
}

/** The thread's subject and the moment you started it (your first email in it). */
function threadRowOf(touches: Touch[], threadId: string) {
  const mine = touches.filter((t) => t.threadId === threadId);
  const first = mine.find((t) => t.dir === "out") || mine[0];
  return first ? { subject: (first.detail || "").split(" — ")[0] || "(no subject)", started: first.at } : undefined;
}

/** Threads the chooser shows at first, and how many more each "Show older threads" adds. */
const PICK_FIRST = 8;
const PICK_MORE = 20;

function ThreadDivider({ subject, started }: { subject: string; started: string }) {
  return <li className="thread-divider" role="separator" aria-label={`Follow-ups count from “${subject}”. Older messages are history.`}>
    <span aria-hidden="true" />
    <em><MailPlus size={12} aria-hidden="true" /><b title={subject}>Follow-ups count from “{subject}”</b>{started && <time dateTime={started}>{dateLabel(started)}</time>}</em>
    <span aria-hidden="true" />
  </li>;
}
