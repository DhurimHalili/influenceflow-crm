import type { Brand, BrandContact, Creator, DayUnit, EmailEvent, EntityStatus, Followup, FollowupRules } from "../types";
import { dateFmt, dayKey, parseDay } from "./days.ts";
import { isAck, quotedOwnDate } from "./replyReader.ts";

// The follow-up engine: who is waiting on whom, and when to follow up.
//
// Every record has a timeline of touches: emails synced from Gmail and
// touches you log by hand (an Instagram DM, a call, a reply on WhatsApp).
// From the last touch:
//   • the last word was theirs  → "Reply needed" (your turn)
//   • the last word was yours   → waiting on them; once the business-day gap
//                                 for that round has passed → "Follow up"
// A flag stays up until something changes the timeline — a follow-up from
// you or a reply from them. Ignoring it doesn't clear it.
//
// Records are only chased while the conversation is live: Denied, Signed and
// Roster are never chased, nor archived or snoozed records. Someone who said
// no gets one "reach back" reminder a month later (Settings → Follow-up rules).
// Signed and Roster still owe an ANSWER: when their last word is a real
// message you never replied to (they agreed a price and asked what's next),
// it is "Reply needed" — a deal isn't done until you confirm it. An emoji
// reaction or a bare "Thanks!" from someone already won needs nothing.
//
// Not everything in the timeline moves the clock:
//   • an out-of-office / autoresponder isn't a reply, nor is an emoji reaction
//   • their management (or an autoresponder) declining isn't a no from them —
//     the conversation becomes "managed": reach them on another channel
//   • a scheduled follow-up that bumps your old email after they already
//     answered ("crossed") is flagged so you can cancel it in Gmail
//   • with email reminders off (you talk on WhatsApp now), your emails are
//     shown and counted but only the other channel's follow-ups set the clock —
//     except a NEW email thread you start after your last message there (email
//     leads again) and an email that answers their message (it is your answer)
//   • with several email threads, the one reminders follow is a fresh start:
//     nothing from before it began sets its clock or counts toward its round

export type TouchSource = "gmail" | "manual" | "legacy";
export type Touch = { id: string; at: string; dir: "out" | "in"; source: TouchSource; label: string; detail: string; channel: string; threadId?: string; removable: boolean; mailbox?: string;
  /** Waiting in Gmail's Scheduled folder: it counts as your touch, but hasn't gone out yet. */
  scheduled?: boolean;
  /** What a message from their side was (see EmailEvent.reply_kind). */
  kind?: EmailEvent["reply_kind"];
  /** The address it came from / went to, when it isn't their main one. */
  counterpart?: string;
  /** A follow-up bumping your earlier email that went (or will go) out after they had already answered. */
  crossed?: boolean;
  /** Shown and counted, but doesn't move the follow-up clock. */
  quiet?: boolean;
  /** Your email muted because email reminders are off (you talk on another channel now). */
  offChannel?: boolean;
  /** An off-channel email that sets the clock after all: it starts a thread after your last message on the other
   *  channel ("thread" — email leads again), or it answers their message ("answer"). */
  revived?: "thread" | "answer";
  /** An email in another thread than the one reminders follow (history, never part of this round's count). */
  otherThread?: boolean;
  /** Their message only acknowledges ("Thanks!", "Got it"): a reply, but nothing to answer once they're won. */
  ack?: boolean;
  /** No longer in Gmail (Trash / deleted for good). Still counts: the other person got it. */
  gone?: "trash" | "deleted";
  goneAt?: string };

/**
 * Several email threads with one person (after 4 follow-ups you start a fresh
 * one). Reminders follow ONE thread: the one you chose, else the one with the
 * latest activity; the others are shown and counted but stay quiet.
 */
export type ThreadInfo = {
  /** The thread reminders follow. */
  active: string;
  /** How many threads you started with them. */
  count: number;
  /** The thread you started last. */
  newest: string;
  /** Ask which thread to continue in: the conversation moved back to an older one, or you have two going. */
  ask: boolean;
  /** They answered in another thread than the one you chose. */
  otherReply?: Touch;
  /** When the thread reminders follow began (your first email in it). */
  activeStarted: string;
  /** You started a new thread and haven't confirmed it yet: the app says so once ("reminders follow it now"). */
  fresh: boolean;
};

/** What happens when the clock runs out: another follow-up, or (after the cap) a fresh thread. */
export type NextStep = "followup" | "new-thread";

/** who = for a brand with several people: whose conversation this is ("Anna Berg", or an address not saved yet). */
/** others = the brand's list flag only: everyone else there who needs you now too (the flag says "2 people", not just one). */
export type FollowupState = ({ thread?: ThreadInfo; who?: string; others?: Owed[] }) & (
  /** covered = someone else at the same brand answered: no need to chase this person (by = who, at = when). */
  /** away = their out-of-office says when they're back (until), and maybe who to write meanwhile (by = that address). */
  /** nice = signed / roster and their last word was a warm sign-off ("Sounds good, look forward to it"): nothing owed, a 👍 or a line is a nice touch. */
  /** bench = on the Bench (lib/bench.ts): never chased, only a message of theirs you owe an answer to still shows. */
  | { kind: "idle"; reason: "no-contact" | "paused" | "closed" | "snoozed" | "covered" | "away" | "bench"; touches: Touch[]; until?: string; cancel?: Touch; by?: string; at?: string; nice?: Touch }
  /** won = they are Signed / on your roster; agreed = that message is the one that closed the price (confirm it). */
  /** ack = their message only acknowledges ("Sounds good, looking forward") — a short line or a 👍 reaction is enough. */
  | { kind: "reply-needed"; since: string; days: number; touches: Touch[]; last: Touch; cancel?: Touch; won?: boolean; agreed?: boolean; ack?: boolean }
  /** round = the cadence step (what sets the clock); sent = every message you sent since their last reply, on any channel (what the words say). */
  /** by = a new thread's window ends then (late after it); unit = the wait's day type (follow-ups count `overdueDays` in workdays unless `gap_days_off`). */
  /** afterNo = they said no (Denied) and your fresh email to them is scheduled: the try-again is done. */
  | { kind: "waiting"; round: number; sent?: number; due: string; by?: string; last: Touch; touches: Touch[]; cancel?: Touch; next?: NextStep; unit?: DayUnit; at?: string; afterNo?: boolean }
  | { kind: "due"; round: number; sent?: number; due: string; by?: string; overdueDays: number; last: Touch; touches: Touch[]; cancel?: Touch; next?: NextStep; unit?: DayUnit; at?: string }
  | { kind: "exhausted"; round: number; sent?: number; last: Touch; touches: Touch[]; cancel?: Touch }
  /** Their management / an autoresponder declined by email: reach them on another channel. */
  | { kind: "managed"; since: string; last: Touch; touches: Touch[]; cancel?: Touch }
  /** They said no a while ago (Denied): time to start a new thread with them. wait = the rule ("1 month"). */
  | { kind: "reach-back"; since: string; due: string; touches: Touch[]; reason: string; cancel?: Touch; wait?: string });

/** Statuses where nobody needs chasing. */
export const NOT_CHASED: EntityStatus[] = ["denied", "signed", "roster"];
export const SNOOZE_OFF = "9999-12-31";
/** Came from their side but isn't a reply: an autoresponder or an emoji reaction. */
const silent = (kind: Touch["kind"]) => kind === "auto" || kind === "reaction";
/** A won relationship's unanswered message stops being flagged after this many days (it would never clear by itself). */
export const OWED_DAYS = 45;
/** How long a warm sign-off from someone signed / on the roster shows "Say thanks" (calendar days). */
export const NICE_DAYS = 14;
/** A manual log within this window of a Gmail email in the same direction is the same touch. */
const SAME_TOUCH_MS = 6 * 3600 * 1000;

// ----- business days ------------------------------------------------------------

const isWorkday = (d: Date, rules: FollowupRules) => rules.workdays.includes(d.getDay()) && !rules.holidays.includes(dayKey(d));

/** The `n`-th business day after `from` (from's own day never counts). */
export const addBusinessDays = (from: Date, n: number, rules: FollowupRules) => {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  if (!rules.workdays.length) return d;
  let left = n;
  let guard = 0;
  while (left > 0 && guard++ < 1000) {
    d.setDate(d.getDate() + 1);
    if (isWorkday(d, rules)) left--;
  }
  return d;
};

/** Business days strictly after `a` up to and including `b` (0 when b ≤ a). */
export const businessDaysBetween = (a: Date, b: Date, rules: FollowupRules) => {
  const start = new Date(a);
  start.setHours(0, 0, 0, 0);
  const end = new Date(b);
  end.setHours(0, 0, 0, 0);
  let count = 0;
  let guard = 0;
  while (start < end && guard++ < 4000) {
    start.setDate(start.getDate() + 1);
    if (isWorkday(start, rules)) count++;
  }
  return count;
};

/** Wait after the touch that opened `round` (1 = your first email), in `rules.gap_unit`. */
export const gapFor = (round: number, rules: FollowupRules) => rules.gaps[round - 1] ?? rules.then;

/** The day itself, or the next business day when it's a day off. */
export const onWorkday = (day: Date, rules: FollowupRules) => {
  const d = new Date(day);
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 60 && rules.workdays.length && !isWorkday(d, rules); i++) d.setDate(d.getDate() + 1);
  return d;
};

/**
 * `n` days after `from`. Business: wait `n` full business days, the day after is the day (Mon + 1 → Wed).
 * Calendar: exactly `n` days later ("30 days" = 30 days), moved to the next business day when it's a day off — for the
 * new-thread and after-a-no waits. Every-day FOLLOW-UP gaps follow `gap_days_off` instead (`dueMoment` / `dueDate`).
 */
export const addDays = (from: Date, n: number, unit: DayUnit | undefined, rules: FollowupRules) => {
  if (unit !== "calendar") return addBusinessDays(from, n + 1, rules);
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + Math.max(0, n));
  return onWorkday(d, rules);
};

/** Days strictly after `a` up to and including `b`, counted the same way (0 when b ≤ a). */
export const daysBetween = (a: Date, b: Date, unit: DayUnit | undefined, rules: FollowupRules) => {
  if (unit !== "calendar") return businessDaysBetween(a, b, rules);
  const x = new Date(a); x.setHours(0, 0, 0, 0);
  const y = new Date(b); y.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((y.getTime() - x.getTime()) / 86400000));
};

/**
 * Every-day follow-up waits keep the clock time (owner, Dec 2026: "I emailed Mary at 9 PM — 1 day means tomorrow 9 PM,
 * not midnight"). Whether days off count is the user's choice (owner, Dec 8 2026), `rules.gap_days_off`:
 * - off (default): they never count — step `n` workdays after `from`, same time (Fri + 1 → Mon, Fri + 3 → Wed); sent
 *   on a day off, the count starts at the next workday (Sat + 1 → Mon); a 0-day wait on a day off moves to the next workday.
 * - on: every day counts — exactly `n` × 24 h (Fri + 1 → Sat, Fri + 3 → Mon); a light / scout weekend parks it for Monday.
 * Business-day waits stay whole days (a full business day in between). New-thread / after-a-no waits use `addDays`.
 */
export const dueMoment = (from: Date, n: number, rules: FollowupRules) => {
  const d = new Date(from);
  if (rules.gap_days_off || !rules.workdays.length) {
    d.setDate(d.getDate() + Math.max(0, n));
    return d;
  }
  let left = Math.max(0, n);
  for (let guard = 0; left > 0 && guard < 1000; guard++) {
    d.setDate(d.getDate() + 1);
    if (isWorkday(d, rules)) left--;
  }
  for (let i = 0; i < 60 && !isWorkday(d, rules); i++) d.setDate(d.getDate() + 1);
  return d;
};

/** Follow-up day for a message sent on `sent`. */
export const dueDate = (sent: Date, round: number, rules: FollowupRules) => {
  if (rules.gap_unit !== "calendar") return addDays(sent, gapFor(round, rules), rules.gap_unit, rules);
  const d = dueMoment(sent, gapFor(round, rules), rules);
  d.setHours(0, 0, 0, 0);
  return d;
};

/** "2 weeks", "1 month", "10 business days", "3 days". */
export const waitWords = (n: number, unit: DayUnit | undefined) => {
  if (unit === "calendar") {
    if (n > 0 && n % 30 === 0) return `${n / 30} month${n === 30 ? "" : "s"}`;
    if (n > 0 && n % 7 === 0) return `${n / 7} week${n === 7 ? "" : "s"}`;
    return `${n} day${n === 1 ? "" : "s"}`;
  }
  return `${n} business day${n === 1 ? "" : "s"}`;
};

/** The new-thread window after the last follow-up: from `start` days, late after `late` (a record's own wait moves both). */
export const threadWindow = (rules: FollowupRules, own?: number | null) => {
  const start = own ?? rules.new_thread_gap ?? 14;
  const late = Math.max(start, (rules.new_thread_late ?? 21) + (own == null ? 0 : own - (rules.new_thread_gap ?? 14)));
  const unit: DayUnit = own == null ? rules.new_thread_unit ?? "calendar" : "calendar";
  return { start, late, unit };
};

const UNITS = new Set(["business", "calendar"]);
const int = (v: unknown, lo: number, hi: number, fallback: number) => { const n = Math.round(Number(v)); return v === undefined || v === null || v === "" || !Number.isFinite(n) ? fallback : Math.max(lo, Math.min(hi, n)); };

/**
 * Follow-up rules from whatever was saved (app + server use this one reader).
 * Rules saved before day types existed counted the new-thread wait in business days with a 1-day default;
 * the owner's rule (Nov 2026) is 2 to 3 weeks, so those come back as the new default window.
 */
export function rulesFrom(value: unknown): FollowupRules {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const gaps = Array.isArray(v.gaps) ? v.gaps.slice(0, 12).map((g) => int(g, 0, 60, 1)) : [];
  const workdays = Array.isArray(v.workdays) ? Array.from(new Set(v.workdays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort() : [];
  const holidays = Array.isArray(v.holidays) ? v.holidays.filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 200) : [];
  const unit = (x: unknown, fallback: DayUnit): DayUnit => (UNITS.has(String(x)) ? (x as DayUnit) : fallback);
  const known = UNITS.has(String(v.new_thread_unit));
  const start = known ? int(v.new_thread_gap, 0, 120, 14) : 14;
  return {
    gaps: gaps.length ? gaps : [1, 1, 1],
    then: int(v.then, 1, 60, 2),
    stop_after: int(v.stop_after, 0, 60, 0),
    workdays: workdays.length ? workdays : [1, 2, 3, 4, 5],
    holidays,
    gap_unit: unit(v.gap_unit, "business"),
    gap_days_off: v.gap_days_off === true,
    reach_back_days: int(v.reach_back_days, 0, 365, 30),
    reach_back_unit: unit(v.reach_back_unit, "calendar"),
    // An agency stops at 4 follow-ups in one thread and starts a fresh one.
    thread_cap: int(v.thread_cap, 0, 12, 4),
    new_thread_gap: start,
    new_thread_late: known ? Math.max(start, int(v.new_thread_late, 0, 180, start + 7)) : 21,
    new_thread_unit: known ? (v.new_thread_unit as DayUnit) : "calendar",
    auto_cancel_crossed: v.auto_cancel_crossed !== false,
  };
}

// ----- timeline ------------------------------------------------------------------

type Target = { type: "creator" | "brand"; lane?: boolean; record: Pick<Creator, "id" | "pipeline_status" | "date_contacted" | "archived_at"> & { status_source?: string; followup_snooze_until?: string | null; contact_channel?: string; email_followups?: boolean; lost_at?: string | null; lost_reason?: string; status_updated_at?: string; primary_thread?: string; primary_thread_at?: string | null; new_thread_gap?: number | null; benched_at?: string | null } };

/** Which thread reminders follow (an influencer, or one person at a brand — each person has their own threads). Marks the others quiet. */
function threadView(target: Target, touches: Touch[]): ThreadInfo | undefined {
  if (target.type !== "creator" && !target.lane) return undefined;
  const mail = touches.filter((t) => t.source === "gmail" && t.threadId && !t.crossed);
  const started = new Map<string, string>();
  for (const t of mail) if (t.dir === "out" && !started.has(t.threadId!)) started.set(t.threadId!, t.at);
  if (started.size < 2) return undefined;
  const lastAct = new Map<string, string>();
  for (const t of mail) if (!(t.dir === "in" && silent(t.kind))) lastAct.set(t.threadId!, t.at);
  const newest = [...started.entries()].sort((a, b) => a[1].localeCompare(b[1])).pop()![0];
  const chosen = target.record.primary_thread || "";
  const chosenAt = target.record.primary_thread_at || "";
  // Your choice holds — until you start a thread after making it.
  const keep = !!chosen && lastAct.has(chosen) && !(newest !== chosen && started.get(newest)! > chosenAt);
  const active = keep ? chosen : [...lastAct.entries()].sort((a, b) => a[1].localeCompare(b[1])).pop()![0];
  for (const t of touches) if (t.source === "gmail" && t.threadId && t.threadId !== active) { t.quiet = true; t.otherThread = true; }
  let otherReply: Touch | undefined;
  if (keep) {
    // Your last email in each thread, read once (not per reply).
    const lastOut = new Map<string, string>();
    for (const o of mail) if (o.dir === "out" && o.at > (lastOut.get(o.threadId!) || "")) lastOut.set(o.threadId!, o.at);
    for (const t of mail) {
      if (t.threadId === active || t.dir !== "in" || silent(t.kind) || t.at <= chosenAt) continue;
      const answered = (lastOut.get(t.threadId!) || "") > t.at;
      if (!answered) otherReply = t;
    }
  }
  // Ask once you've answered there (the banner says "reply there, then choose" until then).
  const lastInActive = [...mail].reverse().find((t) => t.threadId === active && !(t.dir === "in" && silent(t.kind)));
  const ask = keep ? [...lastAct.entries()].some(([tid, at]) => tid !== active && at > chosenAt) : active !== newest && lastInActive?.dir === "out";
  return { active, count: started.size, newest, ask, otherReply, activeStarted: started.get(active) || "", fresh: !keep && !ask && active === newest };
}

export const CHANNEL_LABELS: Record<string, string> = { email: "Email", dm: "Instagram DM", tiktok: "TikTok DM", whatsapp: "WhatsApp", call: "Call", linkedin: "LinkedIn", other: "Other" };

export function timeline(target: Target, followups: Followup[], events: EmailEvent[]): Touch[] {
  const id = target.record.id;
  const mine = events.filter((e) => e.entity_id === id);
  const mail = mine.map<Touch>((e) => ({
    id: `g-${e.gmail_id}`,
    at: e.at,
    dir: e.direction,
    source: "gmail",
    label: e.direction === "in" ? IN_LABEL[e.reply_kind || ""] : e.scheduled ? "Email scheduled" : "You emailed",
    detail: [e.subject || "(no subject)", e.snippet].filter(Boolean).join(" — "),
    channel: "email",
    threadId: e.thread_id,
    removable: false,
    mailbox: e.mailbox || undefined,
    scheduled: e.direction === "out" && !!e.scheduled,
    kind: e.direction === "in" ? e.reply_kind || "" : "",
    counterpart: e.counterpart || undefined,
    quiet: e.direction === "in" && silent(e.reply_kind),
    ack: e.direction === "in" && !silent(e.reply_kind) && isAck(e.snippet || ""),
    ...(e.gone ? { gone: e.gone, goneAt: e.gone_at || undefined } : {}),
  }));
  markCrossed(mail, mine, events);
  // Stored newest-first; reversed so touches logged in the same second keep their order.
  const manual = followups
    .filter((f) => (target.type === "creator" ? f.creator_id === id : f.brand_id === id))
    .reverse()
    .map<Touch>((f) => {
      const dir = f.kind === "reply" ? "in" : "out";
      const channel = f.channel || (dir === "out" ? "" : "");
      return { id: f.id, at: f.at, dir, source: "manual", label: dir === "out" ? `${/^Answered\b/.test(f.note || "") ? "You answered" : "Follow-up"}${channel ? ` · ${CHANNEL_LABELS[channel] || channel}` : ""}` : `They replied${channel ? ` · ${CHANNEL_LABELS[channel] || channel}` : ""}`, detail: f.note, channel, removable: true };
    })
    // The same email logged by hand and synced from Gmail counts once (a DM or WhatsApp next to an email is its own touch).
    .filter((t) => (t.channel && t.channel !== "email") || !mail.some((m) => m.dir === t.dir && Math.abs(new Date(m.at).getTime() - new Date(t.at).getTime()) < SAME_TOUCH_MS));
  const touches = [...mail, ...manual].sort((a, b) => a.at.localeCompare(b.at));
  // Records contacted before anything was logged: the contact date is the first email.
  if (!touches.some((t) => t.dir === "out") && target.record.date_contacted && target.record.pipeline_status !== "inbound") {
    const day = parseDay(target.record.date_contacted);
    const via = target.record.contact_channel && target.record.contact_channel !== "email" ? target.record.contact_channel : "";
    if (day && (!touches.length || day.toISOString() <= touches[0].at)) touches.unshift({ id: `legacy-${id}`, at: day.toISOString(), dir: "out", source: "legacy", label: via ? `First contact · ${CHANNEL_LABELS[via] || via}` : "First contact", detail: "", channel: via, removable: false });
  }
  // On another channel with email reminders off: your emails still show, but don't set the clock.
  if (target.record.email_followups === false) for (const t of touches) if (t.dir === "out" && t.source === "gmail") { t.quiet = true; t.offChannel = true; }
  return touches;
}

const IN_LABEL: Record<string, string> = { "": "They emailed", no: "They said no", maybe_no: "Reads like a no", team: "Their team replied", auto: "Auto-reply", managed_no: "Declined for them", reaction: "Reacted to your email" };

/**
 * A follow-up that bumps your own earlier email ("you might have missed my
 * email…") but goes out after they had already answered — usually one you
 * scheduled before their reply came in. Found by the email it answers
 * (In-Reply-To) or, for older rows, the "On <date> <you> wrote:" quote.
 */
function markCrossed(mail: Touch[], mine: EmailEvent[], all: EmailEvent[]) {
  const own = Array.from(new Set(all.map((e) => e.mailbox || "").filter(Boolean)));
  const byKey = new Map(mine.filter((e) => e.message_key).map((e) => [e.message_key as string, e]));
  const replies = mail.filter((t) => t.dir === "in" && !silent(t.kind));
  if (!replies.length) return;
  // Looked up once, not per email (thousands of threads with one person stay fast): each thread's first email of
  // yours, the threads holding a message we can name, and their replies' times in order.
  const firstOutAt = new Map<string, string>();
  const keyed = new Set<string>();
  for (const o of mine) {
    if (o.direction === "out" && o.thread_id) { const f = firstOutAt.get(o.thread_id); if (f === undefined || o.at < f) firstOutAt.set(o.thread_id, o.at); }
    if (o.message_key) keyed.add(o.thread_id || "");
  }
  const replyTimes = replies.map((r) => new Date(r.at).getTime()).sort((a, b) => a - b);
  /** Did a reply come in strictly between these two moments? */
  const replyBetween = (from: number, to: number) => {
    let lo = 0, hi = replyTimes.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (replyTimes[mid] <= from) lo = mid + 1; else hi = mid; }
    return lo < replyTimes.length && replyTimes[lo] < to;
  };
  mine.forEach((e, i) => {
    if (e.direction !== "out") return;
    // A bump answers your earlier email in the SAME thread. One that's alone in
    // its thread for this person (say, a shared manager's other creator) isn't
    // following up on anything here.
    if (e.thread_id && !((firstOutAt.get(e.thread_id) ?? e.at) < e.at)) return;
    const bumped = e.in_reply_to ? byKey.get(e.in_reply_to) : undefined;
    // It answers a message we know isn't this person's: not a bump of yours here.
    if (e.in_reply_to && !bumped && keyed.has(e.thread_id || "")) return;
    let since: number | null = null;
    if (bumped) since = bumped.direction === "out" ? new Date(bumped.at).getTime() : null;
    else since = quotedOwnDate(e.snippet, own)?.getTime() ?? null;
    if (since === null) return;
    const at = new Date(e.at).getTime();
    if (replyBetween(since, at)) {
      mail[i].crossed = true;
      mail[i].quiet = true;
      mail[i].label = mail[i].scheduled ? "Scheduled follow-up — they already replied" : "Follow-up sent after they replied";
    }
  });
}

const sameMoment = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) < 1000;

/**
 * Signed / on the roster: their latest real message, when you haven't answered
 * it — in its email thread, or anywhere by hand. Reactions, auto-replies, a
 * bare "Thanks!", their management's automatic no, and anything older than
 * OWED_DAYS never count.
 */
function owedReply(touches: Touch[], now: Date): { owed: Touch | null; nice: Touch | null } {
  for (let i = touches.length - 1; i >= 0; i--) {
    const t = touches[i];
    if (t.dir !== "in" || silent(t.kind) || t.kind === "managed_no") continue;
    const age = now.getTime() - new Date(t.at).getTime();
    if (age > OWED_DAYS * 86400000) return { owed: null, nice: null };
    const answered = touches.slice(i + 1).some((o) => o.dir === "out" && !o.crossed && (o.source !== "gmail" || !t.threadId || !o.threadId || o.threadId === t.threadId));
    if (answered) return { owed: null, nice: null };
    // A warm sign-off owes nothing: at most a 👍 or a "speak soon", for a couple of weeks.
    if (t.ack) return { owed: null, nice: age <= NICE_DAYS * 86400000 ? t : null };
    return { owed: t, nice: null };
  }
  return { owed: null, nice: null };
}

/**
 * Email reminders off (owner, Dec 8 2026 — Nicholas: on WhatsApp since November, said no, then "I wrote him a new
 * email and the CRM tells me his 1st follow-up is 20 days late"). Off-channel emails stay quiet, except:
 * - "thread": an email thread you started AFTER your last message on the other channel — you went back to email,
 *   so that thread's emails set the clock (a later WhatsApp message hands the clock back to WhatsApp);
 * - "answer": your first message after their real reply is your answer, on whatever channel it went.
 * With no message on the other channel at all, nothing changes (the switch alone says "not email").
 */
function reviveOffChannel(touches: Touch[]) {
  const other = [...touches].reverse().find((t) => t.dir === "out" && t.source === "manual" && !!t.channel && t.channel !== "email");
  if (!other) return;
  const started = new Map<string, string>();
  for (const t of touches) if (t.source === "gmail" && t.dir === "out" && t.threadId && !t.crossed && !started.has(t.threadId)) started.set(t.threadId, t.at);
  let owed = false;
  for (const t of touches) {
    // A reply in a thread reminders don't follow is flagged on its own ("Replied in old thread"), not answered here.
    if (t.dir === "in") { if (!silent(t.kind) && !t.otherThread) owed = true; continue; }
    if (t.crossed) continue;
    const answer = owed;
    owed = false;
    if (!t.offChannel || t.otherThread) continue;
    const fresh = !!t.threadId && (started.get(t.threadId) || "") > other.at;
    if (!fresh && !answer) continue;
    t.quiet = false;
    t.revived = fresh ? "thread" : "answer";
  }
}

/**
 * Does email lead this conversation, so a follow-up may go out by itself (Autopilot, app and server)? (owner, Dec 10
 * 2026 — Nicholas: on WhatsApp with email reminders off, said no, then got the new thread "do they work?"; its 1st
 * follow-up was due on his profile, but Autopilot held him as "another channel" and "Send all" skipped him.)
 * Your last word has to be your own Gmail email. Then yes when the record is on email with reminders on, or when the
 * thread that email is in began after your last message on the other channel — email leads again, the same rule
 * `reviveOffChannel` sets the clock by. A message on the other channel after the thread began hands it back. With no
 * message on the other channel at all, the switch alone keeps Autopilot off email.
 */
export function emailLeads(record: { contact_channel?: string; email_followups?: boolean }, state: FollowupState): boolean {
  if (!("last" in state)) return false;
  const last = state.last;
  if (last.source !== "gmail" || last.channel !== "email" || last.dir !== "out") return false;
  if ((!record.contact_channel || record.contact_channel === "email") && record.email_followups !== false) return true;
  if (!last.threadId) return false;
  let other = -Infinity;
  let start = Infinity;
  for (const t of state.touches) {
    const at = Date.parse(t.at);
    if (t.dir === "out" && t.source === "manual" && !!t.channel && t.channel !== "email") other = Math.max(other, at);
    if (t.dir === "out" && t.source === "gmail" && t.threadId === last.threadId && !t.crossed) start = Math.min(start, at);
  }
  return other > -Infinity && start < Infinity && start > other;
}

export function followupState(target: Target, followups: Followup[], events: EmailEvent[], rules: FollowupRules, now = new Date()): FollowupState {
  const state = chaseState(target, followups, events, rules, now);
  // On the Bench: nothing is chased (no follow-up, new thread, try-again, Autopilot) — but their message still waits
  // for your answer, and a scheduled email that crossed their reply is still worth cancelling.
  if (target.type !== "creator" || !target.record.benched_at || target.record.archived_at || state.kind === "reply-needed") return state;
  return { kind: "idle", reason: "bench", touches: state.touches, ...(state.cancel ? { cancel: state.cancel } : {}), ...(state.thread ? { thread: state.thread } : {}) };
}

function chaseState(target: Target, followups: Followup[], events: EmailEvent[], rules: FollowupRules, now: Date): FollowupState {
  const touches = timeline(target, followups, events);
  const status = target.record.pipeline_status;
  // A crossed follow-up still waiting in Gmail: the one thing worth doing right away.
  const cancel = touches.find((t) => t.crossed && t.scheduled && new Date(t.at) > now);
  if (target.record.archived_at) return { kind: "idle", reason: "closed", touches };
  const snooze = target.record.followup_snooze_until;
  const snoozed = !!snooze && snooze >= dayKey(now);
  if (status === "denied") {
    // They said no: one reminder to try again once the reach-back time has passed.
    const since = target.record.lost_at || target.record.status_updated_at || touches[touches.length - 1]?.at || "";
    // A fresh email to them already waits in Gmail's Scheduled folder: the try-again is done, like any
    // scheduled follow-up. Cancel it and the reminder comes back; once it goes out, sync reopens them.
    const sinceT = since ? new Date(since).getTime() : 0;
    const queued = touches.find((t) => t.dir === "out" && t.scheduled && !t.crossed && new Date(t.at).getTime() > sinceT);
    if (queued) return { kind: "waiting", round: 1, sent: 1, due: dayKey(dueDate(new Date(queued.at), 1, rules)), last: queued, touches, next: "followup", afterNo: true };
    const days = rules.reach_back_days ?? 30;
    const sinceDay = since ? new Date(since) : null;
    if (!days || !sinceDay || Number.isNaN(sinceDay.getTime())) return { kind: "idle", reason: "closed", touches };
    const due = addDays(sinceDay, days, rules.reach_back_unit ?? "calendar", rules);
    if (snoozed) return { kind: "idle", reason: "snoozed", touches, until: snooze! };
    if (now < due) return { kind: "idle", reason: "closed", touches, until: dayKey(due) };
    return { kind: "reach-back", since, due: dayKey(due), touches, reason: target.record.lost_reason || "", wait: waitWords(days, rules.reach_back_unit ?? "calendar") };
  }
  const thread = threadView(target, touches);
  if (target.record.email_followups === false) reviveOffChannel(touches);
  if (NOT_CHASED.includes(status)) {
    // Won, so nobody is chased — but a message of theirs you never answered is still yours to answer.
    const { owed, nice } = snoozed ? { owed: null, nice: null } : owedReply(touches, now);
    if (owed) return { kind: "reply-needed", since: owed.at, days: businessDaysBetween(new Date(owed.at), now, rules), touches, last: owed, cancel, thread, won: true, agreed: target.record.status_source === "gmail" && !!target.record.status_updated_at && sameMoment(target.record.status_updated_at, owed.at) };
    return { kind: "idle", reason: "paused", touches, thread, ...(nice ? { nice } : {}) };
  }
  if (snoozed) return { kind: "idle", reason: "snoozed", touches, until: snooze!, cancel, thread };
  // They answered in another thread than the one you chose: your turn there.
  if (thread?.otherReply) return { kind: "reply-needed", since: thread.otherReply.at, days: businessDaysBetween(new Date(thread.otherReply.at), now, rules), touches, last: thread.otherReply, cancel, thread };
  // With several threads, the one reminders follow is a fresh start: a message from before it began (a WhatsApp
  // ping, an email in the thread they said no in) never sets its clock — it's history.
  const threadFrom = thread?.activeStarted || "";
  let live = touches.filter((t) => !t.quiet && (!threadFrom || t.at >= threadFrom));
  // Their management (or an autoresponder) declined: email is a dead end until
  // something happens on another channel — or a real reply comes in.
  // A manager you're actually talking to (they wrote a real message before or
  // after it) isn't an automatic wall: their "we'll pass" is part of the
  // conversation, and your emails after it are answers / follow-ups as usual.
  const conversed = live.some((t) => t.dir === "in" && !silent(t.kind) && t.kind !== "managed_no");
  const managedAt = conversed ? -1 : live.map((t) => t.kind).lastIndexOf("managed_no");
  if (managedAt >= 0) {
    const after = live.slice(managedAt + 1).filter((t) => !(t.dir === "out" && t.channel === "email"));
    if (!after.length) return { kind: "managed", since: live[managedAt].at, last: live[managedAt], touches, cancel, thread };
    live = after;
  }
  const last = live[live.length - 1];
  if (!last) return { kind: "idle", reason: "no-contact", touches, cancel, thread };
  if (last.dir === "in") {
    return { kind: "reply-needed", since: last.at, days: businessDaysBetween(new Date(last.at), now, rules), touches, last, cancel, thread, ...(last.ack ? { ack: true } : {}) };
  }
  // Round = how many messages you've sent since their last reply (1 = first email).
  // A new thread is a fresh start: nothing from before it counts toward its round.
  let round = 0;
  for (let i = live.length - 1; i >= 0 && live[i].dir === "out" && live[i].at >= threadFrom; i--) round++;
  const followupsSent = round - 1;
  // What to call it: every message since their last real reply, on any channel —
  // so turning email reminders off (or switching to WhatsApp) never renumbers your follow-ups.
  // A new thread starts the count over: emails in your other threads (and
  // anything before this thread began) are history, not follow-ups in it.
  const lastReal = touches.map((t) => t.dir === "in" && !silent(t.kind) && (conversed || t.kind !== "managed_no")).lastIndexOf(true);
  const sent = Math.max(round, touches.slice(lastReal + 1).filter((t) => t.dir === "out" && !t.crossed && !t.otherThread && t.at >= threadFrom).length);
  // After the cap (4 by default) of email follow-ups in one thread, the next
  // step is a fresh thread, not another follow-up — after its own wait.
  const cap = rules.thread_cap ?? 4;
  const byEmail = last.channel === "email" || last.source === "legacy";
  const next: NextStep = cap > 0 && byEmail && followupsSent >= cap ? "new-thread" : "followup";
  if (next === "followup" && rules.stop_after > 0 && followupsSent >= rules.stop_after) return { kind: "exhausted", round, sent, last, touches, cancel, thread };
  // A scheduled email hasn't gone out yet: the clock starts once it does.
  const from = last.scheduled && new Date(last.at) < now ? now : new Date(last.at);
  // A new thread has a window ("2 to 3 weeks after the 4th follow-up"): due from its start, late only after its end.
  const win = threadWindow(rules, target.record.new_thread_gap);
  const unit = next === "new-thread" ? win.unit : rules.gap_unit ?? "business";
  // Every-day follow-ups are due at the same clock time (`at`); business days and new threads are whole days.
  const at = next === "followup" && unit === "calendar" ? dueMoment(from, gapFor(round, rules), rules) : null;
  const due = next === "new-thread" ? addDays(from, win.start, win.unit, rules) : at ? (() => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d; })() : dueDate(from, round, rules);
  const by = next === "new-thread" ? addDays(from, win.late, win.unit, rules) : due;
  const window = next === "new-thread" ? { by: dayKey(by) } : {};
  const timed = at ? { at: at.toISOString() } : {};
  if (last.scheduled) return { kind: "waiting", round, sent, due: dayKey(due), ...window, last, touches, cancel, next, thread, unit, ...timed };
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (at ? new Date(now) >= at : today >= due) return { kind: "due", round, sent, due: dayKey(due), ...window, overdueDays: daysBetween(by, today, next === "followup" && !(unit === "calendar" && rules.gap_days_off) ? "business" : unit, rules), last, touches, cancel, next, thread, unit, ...timed };
  return { kind: "waiting", round, sent, due: dayKey(due), ...window, last, touches, cancel, next, thread, unit, ...timed };
}

// ----- words ---------------------------------------------------------------------

export const ordinal = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] || "th";
  return `${n}${tail}`;
};

/** "your first email" / "your 1st follow-up" / "your 2nd follow-up" … */
export const roundLabel = (round: number, channel = "") => (round <= 1 ? (channel && channel !== "email" ? `your first ${CHANNEL_LABELS[channel] || channel} message` : "your first email") : `your ${ordinal(round - 1)} follow-up`);

/** "your first email" — or, with several threads, "the first email of your new thread “Subject”". */
export const lastLabel = (state: { round: number; sent?: number; last: Touch; thread?: ThreadInfo }) => {
  const n = state.sent ?? state.round;
  const t = state.thread;
  if (t && t.count > 1 && n <= 1 && state.last.threadId === t.active && state.last.source === "gmail") {
    const subject = (state.last.detail || "").split(" — ")[0];
    return `the first email of your ${t.active === t.newest ? "new" : "older"} thread${subject ? ` “${subject}”` : ""}`;
  }
  if (t && t.count > 1 && n > 1 && state.last.channel === "email") return `${roundLabel(n, state.last.channel)} in this thread`;
  return roundLabel(n, state.last.channel);
};

/** What sending now would be: "1st follow-up", "2nd follow-up"… */
export const nextFollowupLabel = (round: number) => `${ordinal(round)} follow-up`;

const weekday = (key: string) => {
  const d = parseDay(key);
  if (!d) return key;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  return dateFmt(diff > 0 && diff < 7 ? { weekday: "long" } : { weekday: "short", month: "short", day: "numeric" }).format(d);
};

/** "today 9:00", "tomorrow 14:30", "Tue 9:00" — or "" once the time has passed (Gmail's date may be when it was written). */
export const sendsAt = (iso: string, now = new Date()) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d <= now) return "";
  const time = dateFmt({ hour: "numeric", minute: "2-digit" }, undefined).format(d);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - today.getTime()) / 86400000);
  const date = diff === 0 ? "today" : diff === 1 ? "tomorrow" : dateFmt(diff < 7 ? { weekday: "short" } : { month: "short", day: "numeric" }).format(d);
  return `${date} ${time}`;
};

export type Flag = { tone: "due" | "reply" | "wait" | "sched" | "muted" | "managed" | "reach" | "thread" | "parked"; short: string; long: string };

const agoWords = (iso: string) => {
  const days = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 86400000));
  return days === 0 ? "today" : days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : days < 60 ? `${Math.round(days / 7)} weeks ago` : `${Math.round(days / 30)} months ago`;
};

/** "3 business days" / "3 days". */
export const lateWords = (n: number, unit?: DayUnit) => `${n} ${unit === "calendar" ? "" : "business "}day${n === 1 ? "" : "s"}`;

/**
 * On a no-follow-up day (a light / scout weekend day), the next working day's list: what is due now plus
 * what comes due by then (owner, Dec 8 2026: "on the weekend it said 8 for Monday, on Monday I had 30").
 * `day` = that working day's key. A scheduled try-again after a no is already done, so it never counts.
 */
export const dueBy = (state: FollowupState, day: string) => state.kind === "due" || (state.kind === "waiting" && !state.afterNo && !!state.due && state.due <= day);

export function flagFor(state: FollowupState): Flag | null {
  const f = flagOf(state);
  if (!f || !state.who) return f;
  const others = state.others || [];
  const me = actOf(state);
  if (!others.length || !me) return { ...f, short: `${f.short} · ${firstWord(state.who)}`, long: `${state.who}: ${f.long}` };
  // Several people at the brand need you (owner, Dec 3 2026 — "it said Emma; Magdalena was due too and I thought that was her"):
  // the count on the flag, every name in the details, the most urgent one first.
  const all: Owed[] = [{ who: state.who, act: me }, ...others];
  const acts = [...new Set(all.map((o) => o.act))];
  const head = acts.length === 1 ? f.short : acts.map((a, i) => (i ? ACT[a].verb.toLowerCase() : ACT[a].verb)).join(" + ");
  const list = acts.length === 1 ? `${all.length} people need ${ACT[acts[0]].noun}: ${names(all.map((o) => o.who))}` : all.map((o) => `${o.who} needs ${ACT[o.act].noun}`).join(", ");
  return { ...f, short: `${head} · ${all.length} people`, long: `${list}. ${state.who} first — ${f.long}` };
}

/** " · Emma" / " · 2 people" — whose conversation a brand's flag is about (for flags worded elsewhere, like a parked day). */
export const whoTail = (state: FollowupState) => (!state.who ? "" : state.others?.length && actOf(state) ? ` · ${state.others.length + 1} people` : ` · ${firstWord(state.who)}`);

/** Someone at a brand who needs you now, and what for. */
export type Owed = { who: string; act: OwedAct };
export type OwedAct = "cancel" | "reply" | "followup" | "thread" | "again";
const ACT: Record<OwedAct, { verb: string; noun: string }> = {
  cancel: { verb: "Cancel", noun: "a scheduled email cancelled" },
  reply: { verb: "Reply", noun: "a reply" },
  followup: { verb: "Follow up", noun: "a follow-up" },
  thread: { verb: "New thread", noun: "a new thread" },
  again: { verb: "Try again", noun: "a fresh email" },
};
/** What this conversation needs from you now; null = nothing yet (waiting, covered, closed…). */
export function actOf(state: FollowupState): OwedAct | null {
  if (state.cancel) return "cancel";
  if (state.kind === "reply-needed") return "reply";
  if (state.kind === "due") return state.next === "new-thread" ? "thread" : "followup";
  if (state.kind === "reach-back") return "again";
  return null;
}
/** "Emma", "Emma and Magdalena", "Emma, Magdalena and Jo". */
const names = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
/** "Say thanks 👍" dismissed on this device (it is only a nicety, and it fades by itself after NICE_DAYS). */
export const NICE_DONE = "if.nice-done.";
export const niceDone = (t: Touch) => { try { return !!localStorage.getItem(NICE_DONE + t.id); } catch { return false; } };
/** Their words, short: "Sounds good, look forward to working with you". */
const ackWords = (t: Touch) => { const body = (t.detail || "").split(" — ").slice(1).join(" — ") || t.detail || ""; const w = body.replace(/\s+/g, " ").replace(/\b(Sent from|Get Outlook|From:|On (Mon|Tue|Wed|Thu|Fri|Sat|Sun)).*$/i, "").trim(); return w.length > 70 ? `${w.slice(0, 68).replace(/\s+\S*$/, "")}…` : w; };
const firstWord = (who: string) => (/@/.test(who) ? who.split("@")[0] : who.split(/\s+/)[0]).slice(0, 18);

function flagOf(state: FollowupState): Flag | null {
  if (state.cancel) {
    const when = sendsAt(state.cancel.at);
    const reply = [...state.touches].reverse().find((t) => t.dir === "in" && !silent(t.kind));
    return { tone: "due", short: "Cancel scheduled email", long: `They replied ${reply ? agoWords(reply.at) : "already"} — your scheduled follow-up${when ? ` (sends ${when})` : ""} would land after their answer. Cancel it in Gmail's Scheduled folder.` };
  }
  switch (state.kind) {
    case "managed":
      return { tone: "managed", short: "Managed · DM them", long: `Their management turned this down by email ${agoWords(state.since)}${state.last.counterpart ? ` (${state.last.counterpart})` : ""} — it looks automatic, so they may never have seen it. Reach them on Instagram, TikTok or WhatsApp instead.` };
    case "reach-back":
      return { tone: "reach", short: "Try again · said no", long: `They said no ${agoWords(state.since)}${state.reason ? ` — ${state.reason.toLowerCase()}` : ""}. ${state.wait ? `It's been ${state.wait}` : "Time has passed"}: write them a fresh email with a new subject (not a follow-up — they answered). Plans and budgets change.` };
    case "due":
      if (state.next === "new-thread") return { tone: "thread", short: state.overdueDays > 0 ? `New thread · ${state.overdueDays}d late` : "Start a new thread", long: `${state.round - 1} follow-ups and no reply in this thread — start a fresh email with a new subject instead of another follow-up${state.overdueDays > 0 ? ` (the window closed ${lateWords(state.overdueDays, state.unit)} ago)` : state.by && state.by !== state.due ? `, best by ${weekday(state.by)}` : ""}` };
      return { tone: "due", short: state.overdueDays > 0 ? `Follow up · ${state.overdueDays}d late` : "Follow up today", long: `No reply to ${lastLabel(state)} — send your ${nextFollowupLabel(state.sent ?? state.round)}${state.overdueDays > 0 ? ` (due ${lateWords(state.overdueDays, state.unit)} ago)` : " today"}` };
    case "reply-needed":
      if (state.thread && (state.thread.otherReply || state.last.threadId !== state.thread.newest) && state.last.source === "gmail") return { tone: "reply", short: state.days > 0 ? `Old thread reply · ${state.days}d` : "Replied in old thread", long: `They answered in an older email thread${state.days > 0 ? ` ${state.days} business day${state.days === 1 ? "" : "s"} ago` : " today"}, not in your newest one — reply there, then choose which thread to continue in` };
      if (state.won && state.agreed) return { tone: "reply", short: state.days > 0 ? `Confirm deal · ${state.days}d` : "Confirm the deal", long: `They agreed the price by email ${state.days > 0 ? `${state.days} business day${state.days === 1 ? "" : "s"} ago` : "today"} and you haven't answered — confirm it and tell them what happens next` };
      if (state.won) return { tone: "reply", short: state.days > 0 ? `Reply · ${state.days}d` : "Reply needed", long: `${state.last.kind === "team" ? "Their team" : "They"} wrote ${state.days > 0 ? `${state.days} business day${state.days === 1 ? "" : "s"} ago` : "today"} and it's still unanswered — they're on your roster, so nothing else will remind you` };
      if (state.last.kind === "no") return { tone: "reply", short: state.days > 0 ? `Reply · ${state.days}d` : "Reply needed", long: `They said no ${state.days > 0 ? `${state.days} business day${state.days === 1 ? "" : "s"} ago` : "today"} while the deal was open — thank them and mark them Denied; you'll get a reminder to reach back in a month` };
      if (state.last.kind === "maybe_no") return { tone: "reply", short: state.days > 0 ? `Reply · ${state.days}d` : "Reply needed", long: `Their reply ${state.days > 0 ? `${state.days} business day${state.days === 1 ? "" : "s"} ago` : "today"} reads like a no, but it isn't certain — answer them, or open the profile and decide` };
      if (state.ack) return { tone: "reply", short: state.days > 0 ? `React or reply · ${state.days}d` : "React or reply", long: `They signed off warmly ${state.days > 0 ? `${state.days} business day${state.days === 1 ? "" : "s"} ago` : "today"} ("${ackWords(state.last)}") — a 👍 in Gmail or one line is enough, then you're even. Already did? Mark it answered.` };
      return { tone: "reply", short: state.days > 0 ? `Reply · ${state.days}d` : "Reply needed", long: `${state.last.kind === "team" || state.last.kind === "managed_no" ? "Their team" : "They"} wrote ${state.days > 0 ? `${state.days} business day${state.days === 1 ? "" : "s"} ago` : "today"} — your turn to answer` };
    case "waiting": {
      if (state.last.scheduled) {
        const when = sendsAt(state.last.at);
        if (state.afterNo) return { tone: "sched", short: when ? `Scheduled · ${when}` : "Scheduled", long: `They said no before — your fresh email is scheduled in Gmail${when ? ` and sends ${when}` : ""}. That covers "Try again"; cancel it in Gmail and the reminder comes back.` };
        return { tone: "sched", short: when ? `Scheduled · ${when}` : "Scheduled", long: `${roundLabel(state.sent ?? state.round, state.last.channel).replace(/^your/, "Your")} is scheduled in Gmail${when ? ` — it sends ${when}` : ""}. It counts as done; cancel it in Gmail and the reminder comes back.` };
      }
      if (state.next === "new-thread") return { tone: "wait", short: `New thread ${weekday(state.due)}`, long: `That was your ${ordinal(state.round - 1)} follow-up in this thread — no more follow-ups here. If they stay quiet, start a new thread ${state.by && state.by !== state.due ? `between ${weekday(state.due)} and ${weekday(state.by)}` : weekday(state.due)}` };
      {
        // Every-day waits are due at a time: "Follow up 9:05 PM" on the day itself, the time in the details.
        const time = state.at ? dateFmt({ hour: "numeric", minute: "2-digit" }, undefined).format(new Date(state.at)) : "";
        const today = weekday(state.due) === "today";
        return { tone: "wait", short: time && today ? `Follow up ${time}` : `Follow up ${weekday(state.due)}`, long: `Waiting for a reply to ${lastLabel(state)} — follow up ${weekday(state.due)}${time ? ` from ${time}` : ""} if they stay quiet` };
      }
    }
    case "idle":
      if (state.nice && !niceDone(state.nice)) return { tone: "wait", short: "Say thanks 👍", long: `They signed off warmly ${agoWords(state.nice.at)} ("${ackWords(state.nice)}") — nothing owed. A 👍 reaction in Gmail or a quick "speak soon" is a nice touch.` };
      return null;
    case "exhausted":
      return { tone: "muted", short: "No reply", long: `No reply after ${(state.sent ?? state.round) - 1} follow-ups — consider marking them No reply` };
    default:
      return null;
  }
}

/** Example cadence for the settings preview: "Mon → Wed → Fri → Tue…". */
export const cadencePreview = (rules: FollowupRules, start = nextWorkday(new Date(), rules), steps = 5) => {
  const out: { label: string; date: Date; until?: Date }[] = [{ label: "First email", date: start }];
  let sent = start;
  const cap = rules.thread_cap ?? 4;
  const last = cap > 0 ? cap : steps;
  for (let round = 1; round <= last; round++) {
    if (rules.stop_after > 0 && round > rules.stop_after) break;
    sent = dueDate(sent, round, rules);
    out.push({ label: `${ordinal(round)} follow-up`, date: sent });
  }
  if (cap > 0 && out.length === cap + 1) {
    const win = threadWindow(rules);
    out.push({ label: "Start a new thread", date: addDays(sent, win.start, win.unit, rules), until: addDays(sent, win.late, win.unit, rules) });
  }
  return out;
};

function nextWorkday(from: Date, rules: FollowupRules) {
  // Previews start on a Monday-like first workday so the pattern reads naturally.
  const d = new Date(from);
  d.setHours(9, 0, 0, 0);
  for (let i = 0; i < 14; i++) {
    if (isWorkday(d, rules) && d.getDay() === rules.workdays[0]) return d;
    d.setDate(d.getDate() + 1);
  }
  return d;
}

// ----- whole workspace ------------------------------------------------------------

/** lanes = a brand's people, each with their own state (who = their name) — what "Coming up" reads per person. */
export type Chase = { type: "creator" | "brand"; id: string; name: string; state: FollowupState; flag: Flag | null; lanes?: FollowupState[] };

export function chaseList(creators: Creator[], brands: Brand[], followups: Followup[], events: EmailEvent[], rules: FollowupRules, now = new Date(), brandRules: FollowupRules = rules, contacts: BrandContact[] = []): Chase[] {
  const byEntity = new Map<string, EmailEvent[]>();
  for (const e of events) { const l = byEntity.get(e.entity_id); if (l) l.push(e); else byEntity.set(e.entity_id, [e]); }
  const fuByEntity = new Map<string, Followup[]>();
  for (const f of followups) {
    const key = f.creator_id || f.brand_id || "";
    if (!key) continue;
    const l = fuByEntity.get(key); if (l) l.push(f); else fuByEntity.set(key, [f]);
  }
  const people = new Map<string, BrandContact[]>();
  for (const c of contacts) { const l = people.get(c.brand_id); if (l) l.push(c); else people.set(c.brand_id, [c]); }
  const make = (type: "creator" | "brand", record: Creator | Brand): Chase => {
    if (type === "brand") {
      // A brand with people: each person has their own conversation; the brand shows the one that needs you most.
      const lanes = brandLanes(record as Brand, people.get(record.id) || [], byEntity.get(record.id) || [], fuByEntity.get(record.id) || [], brandRules, now);
      const lead = leadLane(lanes);
      if (lead) {
        // Everyone else there who needs you too goes on the brand's flag ("Follow up · 2 people").
        const others = owedLanes(lanes).filter((l) => l !== lead).map((l) => ({ who: l.label, act: actOf(l.state)! }));
        const state = others.length && actOf(lead.state) ? { ...lead.state, others } : lead.state;
        return { type, id: record.id, name: record.name, state, flag: flagFor(state), lanes: lanes.map((l) => l.state) };
      }
    }
    const state = followupState({ type, record: record as Creator }, fuByEntity.get(record.id) || [], byEntity.get(record.id) || [], type === "brand" ? brandRules : rules, now);
    return { type, id: record.id, name: record.name, state, flag: flagFor(state) };
  };
  return [...creators.filter((c) => !c.archived_at).map((c) => make("creator", c)), ...brands.filter((b) => !b.archived_at).map((b) => make("brand", b))];
}

// ----- a brand's people ----------------------------------------------------------
//
// An agency writes to several people at one brand (the partnerships lead, the
// influencer manager, a shared inbox saved as a person). Each one is a LANE: their own emails,
// their own follow-up clock and threads. Mail is matched to a person by address;
// a colleague who answers in someone's thread joins that person's lane. Once
// anyone at the brand really answers, nobody else there is chased ("covered").

export type LaneKind = "person" | "other";
export type Lane = {
  key: string;
  kind: LaneKind;
  contact?: BrandContact;
  email: string;
  /** "Anna Berg" · an address you haven't saved. */
  label: string;
  title: string;
  events: EmailEvent[];
  followups: Followup[];
  state: FollowupState;
  sent: number;
  replies: number;
  firstAt: string;
  lastAt: string;
  lastDir: "in" | "out" | "";
  /** Other addresses that wrote in this person's threads (a colleague who answered for them). */
  via: string[];
};

const laneOrder: Record<string, number> = { "reply-needed": 0, due: 1, "reach-back": 2, waiting: 3, managed: 4, exhausted: 5, idle: 6 };
const realIn = (e: EmailEvent) => e.direction === "in" && e.reply_kind !== "auto" && e.reply_kind !== "reaction" && !e.bounced_at;

/**
 * Today's lists for one side (influencers or brands), as Settings shows them before and after a rules change
 * (owner, Dec 8 2026 — "I had about 40 new threads today and after saving the settings I see none": the new-thread
 * wait went from 14 to 27 days, so they moved to Dec 15 — nothing was reset). follow = follow up now; thread = start
 * a new thread now; again = try again after a no; nextThread = the first day a waiting new thread comes due.
 */
export type ListCounts = { follow: number; thread: number; again: number; threadWaiting: number; nextThread?: string };
export function listCounts(list: Chase[], type: "creator" | "brand"): ListCounts {
  const out: ListCounts = { follow: 0, thread: 0, again: 0, threadWaiting: 0 };
  for (const c of list) {
    if (c.type !== type) continue;
    const s = c.state;
    if (s.kind === "reach-back") out.again++;
    else if (s.kind === "due") s.next === "new-thread" ? out.thread++ : out.follow++;
    else if (s.kind === "waiting" && s.next === "new-thread" && !s.afterNo) {
      out.threadWaiting++;
      if (!out.nextThread || s.due < out.nextThread) out.nextThread = s.due;
    }
  }
  return out;
}

/** Gmail thread ids are hex; a pick is "thread id → when you chose it". At most this many are kept per brand. */
export const THREAD_PICKS_MAX = 40;
const THREAD_ID = /^[0-9a-f]{6,32}$/i;
/** A brand's saved thread picks, cleaned (anything else stored there is dropped). */
export function threadPicksFrom(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  // Times are compared as text with Gmail's dates, so they're kept as ISO ("…Z") whatever Postgres wrote.
  const out = Object.entries(value as Record<string, unknown>).filter((e): e is [string, string] => THREAD_ID.test(e[0]) && typeof e[1] === "string" && !Number.isNaN(Date.parse(e[1]))).map(([k, v]) => [k, new Date(v).toISOString()] as [string, string]);
  return Object.fromEntries(out.sort((a, b) => b[1].localeCompare(a[1])).slice(0, THREAD_PICKS_MAX));
}
/** The picks after choosing `threadId` now (the oldest fall off past THREAD_PICKS_MAX). */
export const pickThread = (picks: Record<string, string> | undefined, threadId: string, at = new Date().toISOString()) => threadPicksFrom({ ...(picks || {}), [threadId]: at });
/** One person's chosen thread at a brand: of their threads, the one picked last. */
export function lanePick(picks: Record<string, string> | undefined, threadIds: Iterable<string>): { thread: string; at: string } | null {
  let best: { thread: string; at: string } | null = null;
  for (const id of new Set(threadIds)) { const at = picks?.[id]; if (at && (!best || at > best.at)) best = { thread: id, at }; }
  return best;
}

export function brandLanes(brand: Brand, contacts: BrandContact[], events: EmailEvent[], followups: Followup[], rules: FollowupRules, now = new Date()): Lane[] {
  const low = (x: string | undefined | null) => String(x || "").trim().toLowerCase();
  const seeds: { key: string; kind: LaneKind; contact?: BrandContact; email: string; label: string; title: string }[] = [];
  const byAddr = new Map<string, string>();
  // A person is a lane even without an email (a LinkedIn DM logged to them); an inbox only with an address.
  const seed = (x: (typeof seeds)[number]) => {
    if (x.email && byAddr.has(x.email)) return;
    if (!x.email && x.kind !== "person") return;
    if (x.email) byAddr.set(x.email, x.key);
    seeds.push(x);
  };
  for (const c of contacts) seed({ key: `p:${c.id}`, kind: "person", contact: c, email: low(c.email), label: `${c.first_name} ${c.last_name}`.trim() || low(c.email), title: c.title || "" });
  const mail = [...events].sort((a, b) => a.at.localeCompare(b.at));
  // Who each thread belongs to: the first saved person it was with.
  const threadLane = new Map<string, string>();
  for (const e of mail) { const k = byAddr.get(low(e.counterpart)); if (k && e.thread_id && !threadLane.has(e.thread_id)) threadLane.set(e.thread_id, k); }
  const laneEvents = new Map<string, EmailEvent[]>();
  const via = new Map<string, Set<string>>();
  for (const e of mail) {
    const addr = low(e.counterpart);
    let k = byAddr.get(addr) || (e.thread_id ? threadLane.get(e.thread_id) : undefined);
    if (k && !byAddr.has(addr) && addr) { const v = via.get(k) || new Set<string>(); v.add(addr); via.set(k, v); }
    if (!k) {
      // Someone at the brand you haven't saved yet: their own lane, so nothing is lost.
      k = `o:${addr || "unknown"}`;
      if (!seeds.some((s) => s.key === k)) seeds.push({ key: k, kind: "other", email: addr, label: addr || "Unknown address", title: "" });
      if (e.thread_id && !threadLane.has(e.thread_id)) threadLane.set(e.thread_id, k);
    }
    const l = laneEvents.get(k); if (l) l.push(e); else laneEvents.set(k, [e]);
  }
  // Touches logged by hand: to the person you picked; older ones (no person) to the one person there is.
  const withMail = seeds.filter((s) => laneEvents.has(s.key));
  const fallback = withMail.length === 1 ? withMail[0] : seeds.length === 1 ? seeds[0] : undefined;
  const laneFollowups = new Map<string, Followup[]>();
  for (const f of followups) {
    const k = f.contact_id && seeds.some((s) => s.key === `p:${f.contact_id}`) ? `p:${f.contact_id}` : fallback?.key;
    if (!k) continue;
    const l = laneFollowups.get(k); if (l) l.push(f); else laneFollowups.set(k, [f]);
  }
  if (!seeds.length) return [];
  const anyTouch = laneEvents.size > 0 || laneFollowups.size > 0;
  // An address you removed from the brand's people stays away until it writes again after that.
  const hidden = new Map((brand.people_hidden || []).map((h) => [low(h.email), h.at]));
  const away = (s: (typeof seeds)[number]) => s.kind === "other" && hidden.has(s.email) && !(laneEvents.get(s.key) || []).some((e) => e.direction === "in" && e.at > (hidden.get(s.email) || ""));
  const lanes: Lane[] = seeds.filter((s) => (laneEvents.has(s.key) || laneFollowups.has(s.key) || s.kind === "person") && !away(s)).map((s) => {
    const ev = laneEvents.get(s.key) || [];
    const fu = laneFollowups.get(s.key) || [];
    // A person who said no for themselves is closed, saved or not (the brand stays open for the others).
    const lastIn = [...ev].reverse().find(realIn);
    const saidNo = !!lastIn && (lastIn.intent === "no_person" || lastIn.intent === "no_brand") && !ev.some((e) => e.direction === "out" && !e.scheduled && e.at > lastIn.at);
    const personal = s.contact && (s.contact.pipeline_status === "denied" || s.contact.pipeline_status === "no_reply") ? s.contact.pipeline_status : saidNo ? "denied" : "";
    const record = {
      ...brand,
      pipeline_status: personal || brand.pipeline_status,
      // A person's own contact date counts only when nobody there has any touch on file (else it would invent a
      // "first contact" with someone you never wrote to); an unsaved address has none.
      date_contacted: s.contact ? (ev.length || fu.length ? s.contact.date_contacted : anyTouch ? null : s.contact.date_contacted) : null,
      lost_at: personal === "denied" ? s.contact?.lost_at || brand.lost_at : brand.lost_at,
      // Each person has their own threads: the one you chose for THEM (Got it / Use another thread), never another person's.
      ...(() => { const p = lanePick(brand.thread_picks, ev.map((e) => e.thread_id || "").filter(Boolean)); return { primary_thread: p?.thread || "", primary_thread_at: p?.at || null }; })(),
    };
    let state = followupState({ type: "brand", lane: true, record: record as unknown as Creator }, fu, ev, rules, now);
    // Out of office with a return date and nothing from you since: wait for them (not a follow-up into an empty inbox).
    const away = [...ev].reverse().find((e) => e.direction === "in" && e.intent === "away");
    const backOn = away?.intent_until || "";
    if (away && backOn && backOn > now.toISOString().slice(0, 10) && !ev.some((e) => e.direction === "out" && !e.scheduled && e.at > away.at) && (state.kind === "due" || state.kind === "waiting" || state.kind === "exhausted")) {
      state = { kind: "idle", reason: "away", touches: state.touches, cancel: state.cancel, thread: state.thread, until: backOn, by: away.intent_to || "", at: away.at };
    }
    const live = ev.filter((e) => !e.scheduled);
    const last = live[live.length - 1];
    return { ...s, events: ev, followups: fu, state: { ...state, who: s.label }, sent: ev.filter((e) => e.direction === "out").length, replies: ev.filter(realIn).length, firstAt: ev[0]?.at || "", lastAt: last?.at || "", lastDir: last?.direction || "", via: [...(via.get(s.key) || [])] };
  });
  // Covered: someone else at the brand answered after you first wrote to this person — don't chase them.
  for (const l of lanes) {
    if (l.replies || !(l.state.kind === "due" || l.state.kind === "waiting" || l.state.kind === "exhausted")) continue;
    const firstOut = l.events.find((e) => e.direction === "out")?.at || l.firstAt;
    // One person saying no for themselves covers nobody else: the others are still worth a follow-up.
    const answer = lanes.filter((o) => o !== l).flatMap((o) => o.events.filter((e) => realIn(e) && e.intent !== "no_person").map((e) => ({ e, o }))).filter((x) => !firstOut || x.e.at > firstOut).sort((a, b) => b.e.at.localeCompare(a.e.at))[0];
    if (answer) l.state = { kind: "idle", reason: "covered", touches: l.state.touches, cancel: l.state.cancel, thread: l.state.thread, who: l.label, by: answer.o.label, at: answer.e.at };
  }
  return lanes;
}

/** The lane that needs you most: a scheduled email to cancel, a reply owed (oldest first), a follow-up due (latest first), the next one waiting. */
export function leadLane(lanes: Lane[]): Lane | undefined {
  const active = lanes.filter((l) => l.events.length || l.followups.length || l.state.kind !== "idle");
  return active.length ? byUrgency(active)[0] : undefined;
}
/** Everyone at the brand who needs you now (a reply, a follow-up, a new thread, a try-again, a scheduled email to cancel), most urgent first. */
export const owedLanes = (lanes: Lane[]) => byUrgency(lanes.filter((l) => actOf(l.state)));

function byUrgency(lanes: Lane[]): Lane[] {
  const score = (l: Lane) => (l.state.cancel ? -1 : laneOrder[l.state.kind] ?? 9);
  return [...lanes].sort((a, b) => {
    const d = score(a) - score(b);
    if (d) return d;
    const sa = a.state as { since?: string; due?: string; overdueDays?: number }, sb = b.state as { since?: string; due?: string; overdueDays?: number };
    if (a.state.kind === "reply-needed") return (sa.since || "").localeCompare(sb.since || "");
    if (a.state.kind === "due") return (sb.overdueDays || 0) - (sa.overdueDays || 0);
    if (a.state.kind === "waiting") return (sa.due || "").localeCompare(sb.due || "");
    return b.lastAt.localeCompare(a.lastAt);
  });
}
