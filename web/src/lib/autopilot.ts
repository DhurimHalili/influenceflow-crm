// Autopilot: follow-ups the CRM sends for you — only to influencers who never
// answered at all, with your own words (Settings → Follow-up templates), at
// human times (smartTime.ts), never past your midnight.
//
// Who it may write to (`autopilotPool`):
//   • an influencer whose follow-up is due today, follow-up 1–4 of the thread
//     reminders follow, and the last word was your own email from a mailbox
//     that's connected and may send;
//   • who never replied IN THIS THREAD — not by email, not logged by hand, not
//     their team, not even an emoji. Anyone who answered here is "by hand": that
//     conversation is special and a template would read wrong. Only an
//     out-of-office doesn't count. An answer from before you started this thread
//     (a "no" two months ago) belongs to the old one: a new thread you start after
//     it is Autopilot's until they answer it (`answeredInThread`).
// Which words (`assignTemplates`): your templates for that follow-up number,
// spread as evenly as possible (10 emails, 5 templates → each twice; 7 → two
// of them twice), each one the best fit for the email it follows:
//   • follow-up 1 never repeats your first email's question ("Are you
//     interested?" → a template asking "Would you be interested…");
//   • a later one follows on from the last ("Is this a bad time?" → "Looks
//     like it might — I'll come back another time").
// `ruleFit` judges that from the words; the server adds an AI's opinion when
// it has one and the rules decide when it doesn't. Pure — the server uses it.

import type { Creator, EmailEvent, Followup } from "../types";
// For the server (it reads the app's types through here, like followupEngine).
export type { Creator, EmailEvent, Followup, FollowupRules } from "../types";
import type { FollowupState, Lane } from "./followupEngine.ts";
import { zonesOf } from "./zones.ts";
import { tldCountry } from "./geo.ts";
import type { Hours } from "./smartTime.ts";
import { answerKind, clashWhy, lastQuestion, ownWords, pairFit, questionKind, type QuestionKind } from "./followupPairing.ts";
import { decodeEntities } from "./entities.ts";

export const ROUNDS = [1, 2, 3, 4] as const;
export type Round = (typeof ROUNDS)[number];
export const TEMPLATE_MAX = 2000;
/** More ways to say one follow-up = the same words go to fewer people (what spam filters notice). */
export const TEMPLATES_PER_ROUND = 30;
export const NAME_MAX = 40;
export type FollowupTemplate = { id: string; name: string; text: string };
export type TemplateBook = Record<Round, FollowupTemplate[]>;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").slice(0, max) : "");

/** Whatever is stored → four clean lists (bad entries dropped, ids kept unique). */
export function readTemplates(value: unknown): TemplateBook {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const out = { 1: [], 2: [], 3: [], 4: [] } as TemplateBook;
  const seen = new Set<string>();
  for (const r of ROUNDS) {
    const list = Array.isArray(v[r]) ? (v[r] as unknown[]) : Array.isArray(v[String(r)]) ? (v[String(r)] as unknown[]) : [];
    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      const t = raw as Record<string, unknown>;
      const id = typeof t.id === "string" && /^[\w-]{4,40}$/.test(t.id) ? t.id : "";
      const text = str(t.text, TEMPLATE_MAX).trimEnd();
      if (!id || seen.has(id) || !text.trim()) continue;
      seen.add(id);
      out[r].push({ id, name: str(t.name, NAME_MAX).replace(/\n/g, " ").trim() || `Template ${out[r].length + 1}`, text });
      if (out[r].length >= TEMPLATES_PER_ROUND) break;
    }
  }
  return out;
}

export const templateCount = (book: TemplateBook) => ROUNDS.reduce((n, r) => n + book[r].length, 0);

/** Fill your own words for a creator: {first_name}/{name} → "there" when unknown. */
export function fillTemplate(text: string, vars: { name?: string; my_name?: string; agency?: string; company?: string }): string {
  const name = (vars.name || "").trim();
  const first = name.split(/\s+/)[0] || "";
  const values: Record<string, string> = { first_name: first || "there", name: name || "there", my_name: (vars.my_name || "").trim(), agency: (vars.agency || "").trim(), company: (vars.company || "").trim() || "your team" };
  return text.replace(/\{(first_name|name|my_name|agency|company)\}/g, (_, k: string) => values[k]).replace(/[ \t]+\n/g, "\n").replace(/\r\n?/g, "\n").trimEnd();
}

// ----- settings -------------------------------------------------------------------------

/** fill: top up your daily goal with follow-ups from `start` to midnight. cap: most follow-ups the CRM sends a day (0 = as many as the goal needs). */
/** brands: Autopilot may also send brand follow-ups (off until you turn it on — Autopilot → Brands). */
/** Brand people get follow-ups only inside these hours of their own day ("08:00"–"17:00", Monday–Friday by default). */
export type BrandHoursPref = { from: string; to: string; workdays: boolean };
export type AutopilotPrefs = { fill: boolean; start: string; cap: number; brands: boolean; brand_hours: BrandHoursPref };
export const DEFAULT_BRAND_HOURS: BrandHoursPref = { from: "08:00", to: "17:00", workdays: true };
export const DEFAULT_AUTOPILOT: AutopilotPrefs = { fill: false, start: "21:00", cap: 0, brands: false, brand_hours: DEFAULT_BRAND_HOURS };

export function readAutopilot(value: unknown): AutopilotPrefs {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const start = typeof v.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.start) ? v.start : DEFAULT_AUTOPILOT.start;
  const cap = Number.isFinite(Number(v.cap)) ? Math.max(0, Math.min(500, Math.round(Number(v.cap)))) : 0;
  const h = (v.brand_hours && typeof v.brand_hours === "object" ? v.brand_hours : {}) as Record<string, unknown>;
  const hm = (x: unknown, d: string) => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : d;
  let from = hm(h.from, DEFAULT_BRAND_HOURS.from), to = hm(h.to, DEFAULT_BRAND_HOURS.to);
  if (minutesOf(to) - minutesOf(from) < 60) { from = DEFAULT_BRAND_HOURS.from; to = DEFAULT_BRAND_HOURS.to; }
  return { fill: v.fill === true, start, cap, brands: v.brands === true, brand_hours: { from, to, workdays: h.workdays !== false } };
}
/** The planner's form of your brand working hours. */
export const brandHoursOf = (p: AutopilotPrefs): Hours => ({ from: minutesOf(p.brand_hours.from), to: minutesOf(p.brand_hours.to), workdays: p.brand_hours.workdays });

/** "21:00" → minutes after midnight. */
export const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h || 0) * 60 + (m || 0); };

/**
 * Today's ceiling for follow-ups the CRM sends: your setting, raised by a batch
 * you started today (you chose that number), lifted entirely once you tap
 * "Fill the rest too". Infinity = as many as your goal needs.
 */
export function dayCap(prefsCap: number, batchToday: number, extraOk: boolean): number {
  if (extraOk) return Infinity;
  if (prefsCap > 0) return Math.max(prefsCap, batchToday);
  return batchToday > 0 ? batchToday : Infinity;
}

/**
 * How many follow-ups the night fill would add now, and how many it holds back
 * because of the day's ceiling ("short" → the "Fill the last N too?" button).
 */
export function fillNeed(o: { goal: number; doneToday: number; pendingToday: number; autoToday: number; cap: number; available: number }) {
  const need = Math.max(0, o.goal - o.doneToday - o.pendingToday);
  const capLeft = Math.max(0, o.cap - o.autoToday);
  const allowed = Math.min(need, capLeft, o.available);
  const short = Math.max(0, Math.min(need, o.available) - allowed);
  return { need, allowed, short };
}

// ----- who ------------------------------------------------------------------------------

export type HoldWhy = "new-thread" | "past-4" | "other-channel" | "no-thread" | "mailbox" | "no-template" | "no-answer" | "paused" | "bounced" | "unsaved";
export type Ready = {
  id: string; name: string; round: Round; threadId: string; mailbox: string; subject: string;
  /** Your email in that thread they'd be answering: the latest one (theirs never exists). */
  lastGmailId: string; firstAt: number; lastAt: number; overdueDays: number; zones: string[]; country: string;
  /** Brand people: only inside these working hours of THEIR day (Mon–Fri 8:00–17:00 by default). */
  hours?: Hours;
  /** Where `country` came from: the person you saved, the brand's own facts / website, or unknown (your own working day). */
  countryBy?: "person" | "brand" | "";
  /** A brand's person (Autopilot → Brands): which brand, which lane (`brandLanes` key), their address, how the words address them. */
  brand?: { id: string; name: string; lane: string; to: string; person: string };
};
/** replied = they answered (email or logged); conversation = the deal moved on; marked = you set "Replied" but no reply is on file anywhere. */
export type ByHand = { id: string; name: string; round: number; why: "replied" | "conversation" | "marked" };
/** no-answer: your last email asked `asked` (a `kind` question) and none of that follow-up's templates can answer it. */
export type Held = { id: string; name: string; round: number; why: HoldWhy; mailbox?: string; asked?: string; kind?: QuestionKind };
export type Pool = { ready: Ready[]; byHand: ByHand[]; held: Held[]; queued: string[] };

const LIVE = new Set(["contacted", "no_reply"]);

/**
 * May Autopilot write in the thread that began at `started`? Contacted / No reply, yes. "Replied" too, when that
 * status is older than the thread (owner, Dec 9 2026 — TMT: his team answered in November, you started a new thread
 * in December and it sat "Follow up by hand": "the new thread treat it as a new email"). Call it only once
 * `answeredInThread` said nobody answered this thread. A "Replied" set after the thread began (by you, by hand), an
 * unknown date, or any later stage (negotiating, signed…) stays yours.
 */
export function liveStatus(c: { pipeline_status: string; status_updated_at?: string | null }, started: string): boolean {
  if (LIVE.has(c.pipeline_status)) return true;
  if (c.pipeline_status !== "replied" || !started || !c.status_updated_at) return false;
  const set = new Date(c.status_updated_at).getTime(), t0 = new Date(started).getTime();
  return !Number.isNaN(set) && !Number.isNaN(t0) && set < t0;
}

/** Did this person ever answer you — email (anyone on their side, any kind but an out-of-office) or logged by hand? */
export function everReplied(id: string, events: EmailEvent[], followups: Followup[]): boolean {
  return events.some((e) => e.entity_id === id && e.direction === "in" && (e.reply_kind || "") !== "auto")
    || followups.some((f) => f.creator_id === id && f.kind === "reply");
}

/** One answer from their side: when, and in which Gmail thread ("" = logged by hand). */
export type Answer = { at: string; thread: string };

/**
 * Does an answer still stop Autopilot in this thread? (owner, Dec 4 2026: "When a new thread is there unless he replied
 * to this new thread its a new thread so it should be included in autopilot".) An answer counts when it came in the
 * thread the reminders follow, or at / after that thread began (in any thread, or logged by hand). An answer from
 * before you started this thread — a "no" two months ago, a chat that went quiet — belongs to the old conversation.
 * Without a known start (one thread only, or no date), every answer counts, as before.
 */
export function answeredInThread(answers: Answer[], thread: string, started: string): boolean {
  if (!answers.length) return false;
  const t0 = started ? new Date(started).getTime() : NaN;
  if (!thread || Number.isNaN(t0)) return true;
  return answers.some((a) => (!!a.thread && a.thread === thread) || !(new Date(a.at).getTime() < t0));
}

/** Your first email in this Gmail thread ("" = none on file). */
export const firstOut = (events: Pick<EmailEvent, "direction" | "thread_id" | "at">[], thread: string) =>
  events.reduce((m, e) => (e.direction === "out" && !!thread && e.thread_id === thread && (!m || e.at < m) ? e.at : m), "");

/** When the thread the reminders follow began: the engine's start (two+ threads), else your first email in it. */
export const threadStart = (s: Pick<FollowupState, "thread">, mail: Pick<EmailEvent, "at">[]) => s.thread?.activeStarted || mail[0]?.at || "";

type PoolInput = {
  creators: (Pick<Creator, "id" | "name" | "country" | "pipeline_status" | "archived_at" | "contact_channel" | "email_followups" | "youtube"> & { status_updated_at?: string | null })[];
  followups: Followup[];
  events: EmailEvent[];
  states: Map<string, FollowupState>;
  /** Connected mailboxes that may send (lowercase). */
  mailboxes: string[];
  templates: TemplateBook;
  /** Creators with a follow-up already waiting in the CRM's queue. */
  queued?: Set<string>;
  /** Follow-ups are parked today (a light / scout weekend day). */
  paused?: boolean;
  /** Their address bounced ("Wrong email") — nothing goes out until it's fixed. */
  bounced?: Set<string>;
};

/** Everyone due a follow-up today, split into: the CRM can send it / you write it / why neither. */
export function autopilotPool(input: PoolInput): Pool {
  const byId = new Map<string, EmailEvent[]>();
  for (const e of input.events) if (e.entity_type === "creator") byId.set(e.entity_id, [...(byId.get(e.entity_id) || []), e]);
  const answers = new Map<string, Answer[]>();
  const add = (id: string, a: Answer) => answers.set(id, [...(answers.get(id) || []), a]);
  for (const e of input.events) if (e.entity_type === "creator" && e.direction === "in" && (e.reply_kind || "") !== "auto") add(e.entity_id, { at: e.at, thread: e.thread_id || "" });
  for (const f of input.followups) if (f.creator_id && f.kind === "reply") add(f.creator_id, { at: f.at, thread: "" });
  const boxes = new Set(input.mailboxes.map((m) => m.toLowerCase()));
  const out: Pool = { ready: [], byHand: [], held: [], queued: [] };
  for (const c of input.creators) {
    if (c.archived_at) continue;
    const s = input.states.get(c.id);
    if (!s || s.kind !== "due") continue;
    const round = s.sent ?? s.round;
    // Past the thread's follow-ups, the next step is a new thread — for everyone, also people you write by hand
    // (they answered once, then you sent 4 follow-ups with no answer): never "follow up by hand" again in that thread.
    if (s.next === "new-thread") { out.held.push({ id: c.id, name: c.name, round, why: "new-thread" }); continue; }
    // Anyone who answered in this thread (or since it began) — or whose conversation went past outreach — is yours to
    // write. An answer from before you started this thread (an old "no") doesn't count: the new thread is Autopilot's.
    const mine = answers.get(c.id) || [];
    const thread = s.thread?.active || s.last.threadId || "";
    const yours = (byId.get(c.id) || []).filter((e) => e.direction === "out" && !!thread && e.thread_id === thread).sort((a, b) => a.at.localeCompare(b.at));
    const started = threadStart(s, yours);
    if (answeredInThread(mine, thread, started)) { out.byHand.push({ id: c.id, name: c.name, round, why: "replied" }); continue; }
    // Status "Replied" with no reply anywhere (no email from their side, nothing logged): probably a click by mistake.
    // Still yours (never guess), but the app says why and offers one tap back to Contacted. A "Replied" from before
    // this thread began (nobody answered it) is Autopilot's: the new thread is a new email.
    if (!liveStatus(c, started)) { out.byHand.push({ id: c.id, name: c.name, round, why: c.pipeline_status !== "replied" ? "conversation" : mine.length ? "replied" : "marked" }); continue; }
    if (input.queued?.has(c.id)) { out.queued.push(c.id); continue; }
    const hold = (why: HoldWhy, mailbox?: string) => out.held.push({ id: c.id, name: c.name, round, why, ...(mailbox ? { mailbox } : {}) });
    if (input.paused) { hold("paused"); continue; }
    if (round < 1 || round > 4) { hold("past-4"); continue; }
    if (c.contact_channel && c.contact_channel !== "email") { hold("other-channel"); continue; }
    if (c.email_followups === false || s.last.source !== "gmail" || s.last.channel !== "email" || s.last.dir !== "out") { hold("other-channel"); continue; }
    const mail = yours.filter((e) => !e.scheduled && e.mailbox);
    if (!thread || !mail.length) { hold("no-thread"); continue; }
    if (input.bounced?.has(c.id)) { hold("bounced"); continue; }
    const last = mail[mail.length - 1];
    const mailbox = (last.mailbox || "").toLowerCase();
    if (!boxes.has(mailbox)) { hold("mailbox", mailbox); continue; }
    if (!input.templates[round as Round].length) { hold("no-template"); continue; }
    // Your last email asked something none of these templates can answer ("Should I check back later?" and only
    // "Seems like it might be." on file): never sent — held, with the question, until you add an answer.
    // (Read from Gmail's preview when the app has it; the server checks the full email again before planning.)
    const snip = (last as { snippet?: string }).snippet || "";
    if (snip) {
      const kind = questionKind(snip);
      if (!input.templates[round as Round].some((t) => pairFit(kind, answerKind(t.text)) > 0)) { out.held.push({ id: c.id, name: c.name, round, why: "no-answer", asked: lastQuestion(snip), kind }); continue; }
    }
    out.ready.push({
      id: c.id, name: c.name, round: round as Round, threadId: thread, mailbox, subject: (mail[0].subject || "").replace(/^\s*(re|fwd?)\s*:\s*/gi, ""),
      lastGmailId: last.gmail_id, firstAt: new Date(mail[0].at).getTime(), lastAt: new Date(last.at).getTime(),
      overdueDays: s.overdueDays, zones: zonesOf(c.country || c.youtube?.country), country: c.country || c.youtube?.country || "",
    });
  }
  return out;
}

/**
 * The follow-up engine's days in another time zone. followupState reads days
 * in the process's own zone (the browser's = yours); the server runs in UTC,
 * so every instant is shifted to read as your wall clock there.
 */
export function shiftToZone(zone: string, offsetOf: (zone: string, ms: number) => number) {
  const shift = (ms: number) => ms + offsetOf(zone, ms) * 60_000 + new Date(ms).getTimezoneOffset() * 60_000;
  const iso = (v: string | null | undefined) => { if (!v) return v; const t = new Date(v).getTime(); return Number.isNaN(t) ? v : new Date(shift(t)).toISOString(); };
  return { shift, iso };
}

// ----- which words ------------------------------------------------------------------------

/**
 * clash = it answers a different question than your last email asked — never sent, whatever an AI thinks.
 * again = they already got these words from you in an earlier thread — avoided whenever another template can go.
 */
export type Fit = { score: number; echo: boolean; why: string; clash?: boolean; again?: boolean };

const STOP = new Set("a an the and or but so to of in on for with at by from this that these those it its is are was were be been am i you we they he she my your our their me us them just still any some do does did would could should will can may might there here what which who how about if then than as".split(" "));
const words = (s: string) => s.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) || [];
const content = (s: string) => new Set(words(s).filter((w) => w.length > 2 && !STOP.has(w)));
const jaccard = (a: Set<string>, b: Set<string>) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
const SIGN_OFF = /^(best|cheers|thanks|thank you|kind regards|regards|warm regards|all the best|talk soon|speak soon|sincerely|--)\b[\s,!.]*$/i;

/** What you wrote, minus the quoted thread and your signature. */
export function freshPart(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (const l of lines) {
    if (/^\s*>/.test(l) || /^\s*On .{4,120}wrote:\s*$/i.test(l) || /^-{2,}\s*(original|forwarded) message/i.test(l)) break;
    if (/^--\s*$/.test(l)) break;
    out.push(l);
  }
  return out.join("\n").trim();
}

/** The question(s) your email ends on — its call to action. */
export function ctaOf(text: string): string[] {
  const body = freshPart(text);
  const sentences = body.replace(/\n+/g, " \n ").split(/(?<=[?!.])\s+|\n/).map((s) => s.trim()).filter(Boolean);
  const questions = sentences.filter((s) => /\?\s*$/.test(s));
  if (questions.length) return questions.slice(-2);
  // No question mark: the last line before the sign-off ("Let me know if you're up for it").
  const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
  while (lines.length && (SIGN_OFF.test(lines[lines.length - 1]) || lines[lines.length - 1].split(/\s+/).length <= 2)) lines.pop();
  return lines.length ? [lines[lines.length - 1]] : [];
}

const lead = (q: string) => words(q).slice(0, 3).join(" ");
/** A yes/no question about timing or interest ("Is this a bad time?") — the next one should answer it. */
const ASKS_TIMING = /\b(bad|good|wrong|right|better|busy) time\b|\btoo busy\b|\bstill interested\b|\bnot (for|a fit)\b|\bwrong person\b|\bany interest\b|\bnot interested\b/i;

const sentences = (t: string) => t.replace(/\n+/g, " \n ").split(/(?<=[?!.])\s+|\n/).map((x) => x.trim()).filter(Boolean);
const bare = (t: string) => t.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Did one of your emails in an earlier thread already say this template's words? (owner, Dec 9 2026: a person on
 * their 2nd, 3rd or 5th thread must not get the old thread's follow-ups again — after "Is this a bad time?" there,
 * the new thread says it another way, or it reads like a bot.) `earlier` = your emails to them in OTHER threads,
 * full text or Gmail's one-line preview (the quote is cut off here). Same = one contains the other, the same
 * content words (Jaccard ≥ .6), or a sentence of it in nearly the same words. Returns the earlier words, or "".
 */
export function saidBefore(earlier: string[], template: string): string {
  const mine = ownWords(freshPart(template.replace(/\{[a-z_]+\}/g, " ")));
  const tFlat = bare(mine), tSet = content(mine);
  const tLines = sentences(mine).map(content).filter((x) => x.size >= 2);
  if (!tFlat) return "";
  for (const raw of earlier) {
    const was = ownWords(decodeEntities(String(raw || "")));
    const wFlat = bare(was);
    if (!wFlat) continue;
    const short = was.length <= 400; // a follow-up, not a whole pitch (a preview is cut at ~200 characters)
    if ((tFlat.length > 12 && wFlat.includes(tFlat)) || (short && wFlat.length > 12 && tFlat.includes(wFlat))) return was;
    if (short && jaccard(tSet, content(was)) >= 0.6) return was;
    const wLines = sentences(was).map(content).filter((x) => x.size >= 2);
    if (tLines.some((a) => wLines.some((b) => jaccard(a, b) >= 0.6))) return was;
  }
  return "";
}

/**
 * How well one of your templates follows the email it answers (your last one).
 * echo = it asks the same question again in the same words — avoided whenever
 * another template can go. `earlier` = your emails to them in other threads
 * (`saidBefore`): words they already got there are marked `again`.
 */
export function ruleFit(previous: string, template: string, round: number, earlier: string[] = []): Fit {
  const again = earlier.length ? !!saidBefore(earlier, template) : false;
  const fit = ruleFitOne(previous, template, round);
  if (!again || fit.clash) return fit;
  return { ...fit, score: Math.max(0, fit.score - 0.3), again: true, why: "they got these words in an earlier thread" };
}

function ruleFitOne(previous: string, template: string, round: number): Fit {
  const prevQ = ctaOf(previous);
  const tplQ = ctaOf(template);
  const tplText = freshPart(template).toLowerCase();
  let score = 0.6;
  const why: string[] = [];
  let echo = false;
  for (const p of prevQ) {
    const pl = lead(p), pc = content(p);
    const flat = p.toLowerCase().replace(/[^a-z0-9 ]+/g, "").trim();
    if (flat.length > 12 && tplText.replace(/[^a-z0-9 ]+/g, "").includes(flat)) echo = true;
    for (const q of tplQ) if ((pl && lead(q) === pl && pl.split(" ").length >= 2) || jaccard(pc, content(q)) >= 0.6) echo = true;
  }
  if (echo) { score = 0.05; why.push("asks your last question again"); }
  else if (prevQ.length && tplQ.length) {
    const prevLeads = new Set(prevQ.map((q) => words(q).slice(0, 2).join(" ")));
    if (tplQ.every((q) => !prevLeads.has(words(q).slice(0, 2).join(" ")))) { score += 0.12; why.push("asks it differently"); }
  }
  // Does it make sense right after that email? ("Should I check back later?" → "I guess I will." yes;
  // → "Seems like it might be." never.) A clash is final; otherwise the answer that fits exactly wins.
  const kind = questionKind(previous);
  const pair = pairFit(kind, answerKind(template));
  if (pair === 0) return { score: 0, echo, why: clashWhy(previous, template), clash: true };
  if (!echo && kind !== "statement" && kind !== "other") {
    score = 0.35 * score + 0.65 * pair;
    if (pair >= 1 && round >= 2 && kind !== "interested") why.unshift("answers your last question exactly");
  }
  if (round >= 2 && prevQ.some((q) => ASKS_TIMING.test(q)) && tplQ.some((q) => ASKS_TIMING.test(q))) { score -= 0.25; why.push("asks about timing again"); }
  // Whole phrases copied from the email it follows read like a bot.
  const prevWords = words(freshPart(previous));
  const grams = new Set<string>();
  for (let i = 0; i + 6 <= prevWords.length; i++) grams.add(prevWords.slice(i, i + 6).join(" "));
  const tw = words(tplText);
  let copied = false;
  for (let i = 0; i + 6 <= tw.length && !copied; i++) if (grams.has(tw.slice(i, i + 6).join(" "))) copied = true;
  if (copied && !echo) { score -= 0.15; why.push("repeats a line of your last email"); }
  return { score: Math.max(0, Math.min(1, score)), echo, why: why[0] || "" };
}

// ----- spreading the templates -------------------------------------------------------------

/** Minimum-cost assignment (Hungarian / Kuhn–Munkres), rows ≤ cols. Returns the column of each row. */
export function hungarian(cost: number[][]): number[] {
  const n = cost.length;
  if (!n) return [];
  const m = cost[0].length;
  const INF = Number.MAX_SAFE_INTEGER;
  const u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0), p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(m + 1).fill(INF);
    const used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out = new Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) out[p[j] - 1] = j - 1;
  return out;
}

export type ToAssign = { id: string; round: Round; fits?: Record<string, Fit> };

/**
 * One template per email, per follow-up number: every template before any
 * repeats, repeats spread evenly (never 3× one while another sits at 1×), and
 * inside that, each email gets the template that fits it best. A template
 * that would ask the same question again is only used when nothing else is
 * left. `recent` = how often each template went out lately (spam filters
 * notice the same words) — the less used wins a tie.
 */
export function assignTemplates(rows: ToAssign[], book: TemplateBook, recent: Record<string, number> = {}, seed = 0): Map<string, string> {
  const out = new Map<string, string>();
  const used: Record<string, number> = { ...recent };
  for (const r of ROUNDS) {
    const all = book[r];
    if (!all.length) continue;
    // Only templates that can follow each person's last email; people with the same choice are spread together.
    // Someone no template can answer gets nothing (Autopilot holds them and says why).
    const groups = new Map<string, { tpls: TemplateBook[Round]; rows: ToAssign[] }>();
    for (const row of rows.filter((x) => x.round === r)) {
      const ok = all.filter((t) => !row.fits?.[t.id]?.clash);
      if (!ok.length) continue;
      const key = ok.map((t) => t.id).join("|");
      const g = groups.get(key) || { tpls: ok, rows: [] };
      g.rows.push(row);
      groups.set(key, g);
    }
    for (const { tpls, rows: list } of [...groups.values()].sort((a, b) => a.tpls.length - b.tpls.length)) {
      const m = list.length, k = tpls.length;
      const base = Math.floor(m / k), top = Math.ceil(m / k);
      // Each template offered as `top + 1` seats; seats past the even share cost more and more.
      const seats: { tpl: number; q: number }[] = [];
      for (let j = 0; j < k; j++) for (let q = 0; q <= top; q++) seats.push({ tpl: j, q });
      const seatCost = (q: number) => (q < base ? 0 : q < top ? 0.02 : 2.5 + (q - top) * 2);
      const cost = list.map((row, i) => seats.map((s) => {
        const t = tpls[s.tpl];
        const fit = row.fits?.[t.id];
        const jitter = ((Math.imul(seed + i * 7919 + s.tpl * 104729, 2654435761) >>> 0) % 1000) / 200000;
        return seatCost(s.q) + (1 - (fit ? fit.score : 0.6)) + (fit?.echo ? 5 : 0) + (fit?.again ? 3 : 0) + (used[t.id] || 0) * 0.004 + jitter;
      }));
      const pick = hungarian(cost);
      list.forEach((row, i) => { const id = tpls[seats[pick[i]].tpl].id; out.set(row.id, id); used[id] = (used[id] || 0) + 1; });
    }
  }
  return out;
}

/** Pick a fresh id for a new template. */
export const newTemplateId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ----- each mailbox's limit ------------------------------------------------------------------------------

/**
 * Who goes, within each mailbox's room for today (its daily limit minus what it already sent or has waiting).
 * `list` comes in priority order. A follow-up always goes from its own thread's mailbox, so the room decides how
 * many people of each mailbox can go. Default: mailboxes take turns at random, weighted by the room they have left,
 * so both fill up evenly and none goes over. `perBox` (optional) asks for an exact number from a mailbox.
 */
export function pickWithin<T extends { mailbox: string }>(list: T[], count: number, room: Map<string, number> | null, perBox: Record<string, number> | null = null, seed = 1): T[] {
  const queues = new Map<string, T[]>();
  for (const r of list) { const m = r.mailbox.toLowerCase(); queues.set(m, [...(queues.get(m) || []), r]); }
  const left = new Map<string, number>();
  for (const m of queues.keys()) {
    let cap = room ? Math.max(0, room.get(m) ?? 0) : Number.POSITIVE_INFINITY;
    if (perBox) cap = Math.min(cap, Math.max(0, Math.round(perBox[m] ?? 0)));
    left.set(m, cap);
  }
  let state = ((Math.imul(Math.abs(Math.round(seed)) + 1, 2654435761) >>> 0) % 2147483646) + 1;
  const rand = () => (state = (state * 48271) % 2147483647) / 2147483647;
  rand(); rand();
  const out: T[] = [];
  const want = perBox ? Math.min(count, Object.values(perBox).reduce((s, n) => s + Math.max(0, Math.round(n) || 0), 0)) : count;
  while (out.length < want) {
    const open = [...queues.keys()].filter((m) => queues.get(m)!.length && left.get(m)! > 0);
    if (!open.length) break;
    const weight = (m: string) => Math.min(left.get(m)!, queues.get(m)!.length);
    let r = rand() * open.reduce((s, m) => s + (Number.isFinite(weight(m)) ? weight(m) : queues.get(m)!.length), 0);
    let pick = open[open.length - 1];
    for (const m of open) { r -= Number.isFinite(weight(m)) ? weight(m) : queues.get(m)!.length; if (r <= 0) { pick = m; break; } }
    out.push(queues.get(pick)!.shift()!);
    left.set(pick, left.get(pick)! - 1);
  }
  return out;
}

/** A mailbox's day: its limit (the weekly ramp), what it used (sent + Gmail-scheduled + Autopilot waiting) and the room left. */
export type BoxDay = { mailbox: string; limit: number; used: number; room: number };
export const roomMap = (days: BoxDay[]) => new Map(days.map((d) => [d.mailbox.toLowerCase(), d.room]));

// ----- brands ---------------------------------------------------------------------------------------
//
// Brand follow-ups (Autopilot → Brands, off until you turn it on): each person at a brand is a lane
// (followupEngine `brandLanes`). The CRM may send a lane's 1st–4th follow-up only when NOBODY at the brand
// answered since that person's thread began (any email from their side but an out-of-office, or a reply you
// logged; an answer before it belongs to an older conversation — `answeredInThread`), the brand is still
// Contacted / No reply, the lane's last word is your own Gmail email in that person's thread from a mailbox
// that can send, and you saved who it is (an unsaved address waits for you). Your BRAND templates, never the
// influencer ones. Ids are `${brandId}|${laneKey}` so a brand's people never collide with each other.

export const laneId = (brandId: string, lane: string) => `${brandId}|${lane}`;
export const splitLane = (id: string) => { const i = id.indexOf("|"); return i < 0 ? null : { brandId: id.slice(0, i), lane: id.slice(i + 1) }; };

export type BrandPoolIn = {
  brands: { brand: { id: string; name: string; pipeline_status: string; archived_at: string | null; contact_channel?: string; email_followups?: boolean; domain?: string | null; company_check?: unknown }; lanes: Lane[]; answered: Answer[] }[];
  /** Brand working hours (`preferences.autopilot.brand_hours`, `readHours`). */
  hours?: Hours;
  mailboxes: string[];
  templates: TemplateBook;
  /** Lane ids with a follow-up waiting (or done with today). */
  queued?: Set<string>;
  paused?: boolean;
  /** Addresses that bounced and weren't fixed (lowercase). */
  bounced?: Set<string>;
};

/** Every answer from anyone at this brand — by email (any kind but an out-of-office) or logged by hand. */
export function brandAnswers(brandId: string, events: EmailEvent[], followups: Followup[]): Answer[] {
  return [
    ...events.filter((e) => e.entity_type === "brand" && e.entity_id === brandId && e.direction === "in" && (e.reply_kind || "") !== "auto").map((e) => ({ at: e.at, thread: e.thread_id || "" })),
    ...followups.filter((f) => f.brand_id === brandId && f.kind === "reply").map((f) => ({ at: f.at, thread: "" })),
  ];
}

/**
 * Where a brand person works: the country saved on the person (their own — a brand's people can sit in different
 * countries), else the brand's own country (the one you set in its company facts, then its country website), else
 * unknown → the planner uses YOUR working day.
 */
export function laneCountry(lane: Pick<Lane, "contact">, brand: { domain?: string | null; company_check?: unknown }): { country: string; by: "person" | "brand" | "" } {
  const person = String(lane.contact?.country || "").trim();
  if (person && zonesOf(person).length) return { country: person, by: "person" };
  const mine = ((brand.company_check as { mine?: { country?: string } } | null)?.mine?.country || "").trim();
  if (mine && zonesOf(mine).length) return { country: mine, by: "brand" };
  const tld = tldCountry(String(brand.domain || ""));
  if (tld && zonesOf(tld).length) return { country: tld, by: "brand" };
  return { country: "", by: "" };
}

export function brandAutopilotPool(input: BrandPoolIn): Pool {
  const boxes = new Set(input.mailboxes.map((m) => m.toLowerCase()));
  const out: Pool = { ready: [], byHand: [], held: [], queued: [] };
  for (const { brand: b, lanes, answered } of input.brands) {
    if (b.archived_at) continue;
    for (const l of lanes) {
      const s = l.state;
      if (s.kind !== "due") continue;
      const id = laneId(b.id, l.key);
      const name = `${l.label} · ${b.name}`;
      const round = s.sent ?? s.round;
      if (s.next === "new-thread") { out.held.push({ id, name, round, why: "new-thread" }); continue; }
      const thread = s.thread?.active || s.last.threadId || "";
      const yours = l.events.filter((e) => e.direction === "out" && !!thread && e.thread_id === thread).sort((a, c) => a.at.localeCompare(c.at));
      if (answeredInThread(answered, thread, threadStart(s, yours))) { out.byHand.push({ id, name, round, why: "replied" }); continue; }
      if (!LIVE.has(b.pipeline_status)) { out.byHand.push({ id, name, round, why: b.pipeline_status !== "replied" ? "conversation" : answered.length ? "replied" : "marked" }); continue; }
      if (input.queued?.has(id)) { out.queued.push(id); continue; }
      const hold = (why: HoldWhy, mailbox?: string) => out.held.push({ id, name, round, why, ...(mailbox ? { mailbox } : {}) });
      if (input.paused) { hold("paused"); continue; }
      if (round < 1 || round > 4) { hold("past-4"); continue; }
      if (l.kind === "other" || !l.email) { hold("unsaved"); continue; }
      if ((b.contact_channel && b.contact_channel !== "email") || b.email_followups === false || s.last.source !== "gmail" || s.last.channel !== "email" || s.last.dir !== "out") { hold("other-channel"); continue; }
      const mail = yours.filter((e) => !e.scheduled && e.mailbox);
      if (!thread || !mail.length) { hold("no-thread"); continue; }
      if (input.bounced?.has(l.email.toLowerCase())) { hold("bounced"); continue; }
      const last = mail[mail.length - 1];
      const mailbox = (last.mailbox || "").toLowerCase();
      if (!boxes.has(mailbox)) { hold("mailbox", mailbox); continue; }
      if (!input.templates[round as Round].length) { hold("no-template"); continue; }
      const snip = (last as { snippet?: string }).snippet || "";
      if (snip) {
        const kind = questionKind(snip);
        if (!input.templates[round as Round].some((t) => pairFit(kind, answerKind(t.text)) > 0)) { out.held.push({ id, name, round, why: "no-answer", asked: lastQuestion(snip), kind }); continue; }
      }
      out.ready.push({
        id, name, round: round as Round, threadId: thread, mailbox, subject: (mail[0].subject || "").replace(/^\s*(re|fwd?)\s*:\s*/gi, ""),
        lastGmailId: last.gmail_id, firstAt: new Date(mail[0].at).getTime(), lastAt: new Date(last.at).getTime(),
        overdueDays: s.overdueDays, ...(() => { const c = laneCountry(l, b); return { zones: zonesOf(c.country), country: c.country, countryBy: c.by }; })(), hours: input.hours,
        brand: { id: b.id, name: b.name, lane: l.key, to: l.email.toLowerCase(), person: l.kind === "person" ? l.label : "" },
      });
    }
  }
  return out;
}
