// Autopilot for brands: the CRM sends a brand PERSON's 1st–4th follow-up — only when you switched it on
// (Autopilot → Brands; preferences.autopilot.brands) and with your BRAND templates. Who may get one is the
// shared rule `brandAutopilotPool` (web/src/lib/autopilot.ts): nobody at the brand answered since this person's thread
// began (an older answer belongs to the old conversation — `answeredInThread`), the brand is
// still Contacted / No reply, the person's last word is your own Gmail email in their thread, a saved person
// (a shared inbox is saved as a person too), a mailbox that can send. Right before each send it is checked again here
// (`brandReason`) and the Gmail thread is read fresh (autopilot.ts `sendOne`): anyone at the brand answering,
// an email you wrote them yourself, a scheduled one in Gmail, the switch turned off — and it doesn't go.
// The night fill sends brand follow-ups FIRST (owner, Dec 5 2026 — "brand follow-ups, then influencer follow-ups"),
// when brand sending is on and a brand template exists for that follow-up (`fillFor` in autopilot.ts).
// Reads only the live brands' rows (never whole tables). Nothing here logs addresses, names or email text.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { answeredInThread, brandAnswers, brandAutopilotPool, firstOut, brandHoursOf, laneId, readAutopilot, readTemplates, shiftToZone, splitLane, type Answer, type Pool, type TemplateBook } from "../../../web/src/lib/autopilot.ts";
import { brandLanes, rulesFrom, threadPicksFrom, type Lane } from "../../../web/src/lib/followupEngine.ts";
import { followupsPaused, modeOn, normalizeWeekend } from "../../../web/src/lib/dayMode.ts";
import { offsetMin } from "../../../web/src/lib/zones.ts";
import { pushTo } from "../../../web/src/lib/pushTo.ts";
import type { Brand, BrandContact, EmailEvent, Followup, FollowupRules } from "../../../web/src/types/index.ts";
import type { Row, World } from "./autopilot.ts";
import type { Hours } from "../../../web/src/lib/smartTime.ts";

type Admin = SupabaseClient;
const LIVE = ["contacted", "no_reply"];
const BRAND_COLS = "id, name, domain, company_check, pipeline_status, archived_at, contact_channel, email_followups, followup_snooze_until, thread_picks, date_contacted, status_source, status_updated_at, lost_at, lost_reason, created_at, people_hidden";
const EVENT_COLS = "gmail_id, thread_id, direction, entity_type, entity_id, at, created_at, mailbox, scheduled, reply_kind, message_key, in_reply_to, subject, counterpart, gone";
const text = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const mailboxOf = (r: Row) => (r.email || "").toLowerCase();
const canSend = (r: Row) => /gmail\.(send|modify|compose)|mail\.google\.com/.test(r.scopes || "");

export type BrandWorld = {
  on: boolean;
  /** Working hours of their day (Mon–Fri 8:00–17:00 unless you changed it). */
  hours: Hours;
  rules: FollowupRules;
  templates: TemplateBook;
  brands: Brand[];
  contacts: BrandContact[];
  events: EmailEvent[];
  followups: Followup[];
  /** Addresses whose last email bounced and nothing reached them since. */
  bounced: Set<string>;
};

/** Live brands (Contacted / No reply) and only their people, mail and logged touches. */
export async function loadBrandWorld(admin: Admin, w: World, only?: string[]): Promise<BrandWorld> {
  const prefs = w.prefs as Record<string, unknown>;
  const ap = readAutopilot(prefs.autopilot);
  const on = ap.brands;
  const hours = brandHoursOf(ap);
  const rules = rulesFrom(prefs.brand_followup_rules && typeof prefs.brand_followup_rules === "object" ? prefs.brand_followup_rules : prefs.followup_rules);
  const templates = readTemplates(prefs.brand_followup_templates);
  let q = admin.from("brands").select(BRAND_COLS).eq("user_id", w.userId).is("archived_at", null).in("pipeline_status", LIVE);
  if (only) q = q.in("id", only.length ? only : ["00000000-0000-0000-0000-000000000000"]);
  const { data: bs } = await q.limit(3000);
  const brands = ((bs || []) as Record<string, unknown>[]).map((b) => ({ ...b, name: text(b.name), contact_channel: text(b.contact_channel) || "email", email_followups: b.email_followups !== false, thread_picks: threadPicksFrom(b.thread_picks) })) as unknown as Brand[];
  const ids = brands.map((b) => b.id);
  const contacts: BrandContact[] = [], events: EmailEvent[] = [], followups: Followup[] = [];
  const bounces: { to: string; at: string }[] = [];
  for (const part of chunk(ids, 120)) {
    const [{ data: cs }, { data: ev }, { data: fu }, { data: bo }] = await Promise.all([
      admin.from("brand_contacts").select("id, brand_id, first_name, last_name, title, email, country, city, pipeline_status, date_contacted, lost_at").eq("user_id", w.userId).in("brand_id", part).limit(5000),
      admin.from("email_events").select(EVENT_COLS).eq("user_id", w.userId).eq("entity_type", "brand").in("entity_id", part).is("bounced_at", null).order("at").limit(8000),
      admin.from("followups").select("id, brand_id, contact_id, kind, channel, at").eq("user_id", w.userId).in("brand_id", part).limit(5000),
      admin.from("email_events").select("bounce_to, bounced_at").eq("user_id", w.userId).eq("entity_type", "brand").in("entity_id", part).not("bounced_at", "is", null).limit(2000),
    ]);
    for (const c of (cs || []) as Record<string, unknown>[]) contacts.push({ ...c, first_name: text(c.first_name), last_name: text(c.last_name), title: text(c.title), email: text(c.email) } as unknown as BrandContact);
    for (const e of (ev || []) as Record<string, unknown>[]) events.push({ id: text(e.gmail_id), gmail_id: text(e.gmail_id), thread_id: text(e.thread_id), direction: e.direction === "in" ? "in" : "out", entity_type: "brand", entity_id: text(e.entity_id), counterpart: text(e.counterpart).toLowerCase(), subject: text(e.subject), snippet: "", at: text(e.at), created_at: text(e.created_at), mailbox: text(e.mailbox).toLowerCase(), scheduled: e.scheduled === true, reply_kind: (text(e.reply_kind) || "") as EmailEvent["reply_kind"], message_key: text(e.message_key), in_reply_to: text(e.in_reply_to), gone: (text(e.gone) || "") as EmailEvent["gone"] } as EmailEvent);
    for (const f of (fu || []) as Record<string, unknown>[]) followups.push({ id: text(f.id), user_id: w.userId, creator_id: null, brand_id: text(f.brand_id), contact_id: text(f.contact_id) || null, kind: f.kind === "reply" ? "reply" : "followup", channel: text(f.channel), note: "", at: text(f.at) });
    for (const b of (bo || []) as Record<string, unknown>[]) if (text(b.bounce_to)) bounces.push({ to: text(b.bounce_to).toLowerCase(), at: text(b.bounced_at) });
  }
  events.sort((a, b) => a.at.localeCompare(b.at));
  followups.sort((a, b) => b.at.localeCompare(a.at));
  // Still wrong: a bounce with no email that reached that address after it.
  const bounced = new Set(bounces.filter((b) => !events.some((e) => e.direction === "out" && e.counterpart === b.to && e.at > b.at && !e.scheduled)).map((b) => b.to));
  return { on, hours, rules, templates, brands, contacts, events, followups, bounced };
}

/** Each brand's people as lanes, read on YOUR calendar (the server runs in UTC). */
export function lanesOf(w: World, bw: BrandWorld, now: number): Map<string, Lane[]> {
  const { shift, iso: at } = shiftToZone(w.tz, offsetMin);
  const sNow = new Date(shift(now));
  const ev = new Map<string, EmailEvent[]>(), fu = new Map<string, Followup[]>(), people = new Map<string, BrandContact[]>();
  for (const e of bw.events) { const l = ev.get(e.entity_id) || []; l.push({ ...e, at: at(e.at) || e.at }); ev.set(e.entity_id, l); }
  for (const f of bw.followups) { const k = f.brand_id || ""; const l = fu.get(k) || []; l.push({ ...f, at: at(f.at) || f.at }); fu.set(k, l); }
  for (const c of bw.contacts) { const l = people.get(c.brand_id) || []; l.push(c); people.set(c.brand_id, l); }
  const out = new Map<string, Lane[]>();
  for (const b of bw.brands) {
    const record = { ...b, status_updated_at: at(b.status_updated_at) || b.status_updated_at, lost_at: at(b.lost_at) ?? b.lost_at } as Brand;
    out.set(b.id, brandLanes(record, people.get(b.id) || [], ev.get(b.id) || [], fu.get(b.id) || [], bw.rules, sNow));
  }
  return out;
}

const pausedToday = (w: World, now: number) => {
  const { shift } = shiftToZone(w.tz, offsetMin);
  return followupsPaused(modeOn(new Date(shift(now)), normalizeWeekend((w.prefs as { weekend?: unknown }).weekend as never)));
};

/** Who at which brand may get a follow-up now (the same rule as the app shows). */
export function brandPoolOf(w: World, bw: BrandWorld, rows: Row[], queued: Set<string>, now: number): Pool {
  const lanes = lanesOf(w, bw, now);
  return brandAutopilotPool({
    brands: bw.brands.map((b) => ({ brand: b, lanes: lanes.get(b.id) || [], answered: brandAnswers(b.id, bw.events, bw.followups) })),
    mailboxes: rows.filter(canSend).map(mailboxOf), templates: bw.templates, queued, paused: pausedToday(w, now), bounced: bw.bounced, hours: bw.hours,
  });
}

/** Brand people with a follow-up waiting — or that Autopilot is done with today (same rule as influencers). */
export async function brandQueued(admin: Admin, userId: string, day: string, opts: { fill?: boolean } = {}): Promise<Set<string>> {
  const { data } = await admin.from("autosend_queue").select("brand_id, lane_key, status, reason, day").eq("user_id", userId).not("brand_id", "is", null).or(`status.in.(pending,sending),day.eq.${day}`).limit(3000);
  // One YOU cancelled stays out of the night fill (you meant "not tonight"), but "Send for me" can plan it again.
  const back = new Set(["goal_met", "fill_off", "day_over", "brands_off", ...(opts.fill ? [] : ["by_you"])]);
  return new Set(((data || []) as { brand_id: string; lane_key: string; status: string; reason: string }[])
    .filter((r) => r.status === "pending" || r.status === "sending" || r.status !== "cancelled" || !back.has(r.reason))
    .map((r) => laneId(r.brand_id, r.lane_key)));
}

type Q = { id: string; brand_id: string | null; lane_key: string; to_email: string; thread_id: string; created_at: string; send_at: string };

/**
 * When each of these Gmail threads began (your first email in it) — one small query per 150 threads, only for the
 * threads asked (callers ask only when an answer sits outside the queued thread). Uses (user_id, thread_id).
 */
export async function threadStarts(admin: Admin, userId: string, threads: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const part of chunk(Array.from(new Set(threads.filter(Boolean))), 150)) {
    const { data } = await admin.from("email_events").select("thread_id, at").eq("user_id", userId).eq("direction", "out").in("thread_id", part).order("at").limit(2000);
    for (const e of (data || []) as { thread_id: string; at: string }[]) if (!out.has(e.thread_id)) out.set(e.thread_id, e.at);
  }
  return out;
}

/** Why this brand follow-up must not go now — or "" when it may (checked right before Gmail gets it). */
export function brandReason(q: Q, w: World, bw: BrandWorld, ours: Set<string>, now: number): string {
  if (!bw.on) return "brands_off";
  const b = bw.brands.find((x) => x.id === q.brand_id);
  if (!b) return "status"; // archived, or no longer Contacted / No reply
  // Anyone at the brand answered in this thread, or since it began (an older "no" belongs to the old conversation).
  if (answeredInThread(brandAnswers(b.id, bw.events, bw.followups), q.thread_id, firstOut(bw.events.filter((e) => e.entity_id === b.id), q.thread_id))) return "replied";
  const lane = (lanesOf(w, { ...bw, brands: [b] }, now).get(b.id) || []).find((l) => l.key === q.lane_key);
  if (!lane || lane.email.toLowerCase() !== q.to_email.toLowerCase()) return "gone";
  if (bw.bounced.has(q.to_email.toLowerCase())) return "gone";
  const queuedAt = new Date(q.created_at).getTime() - 60_000;
  const mine = bw.events.filter((e) => e.entity_id === b.id && e.direction === "out" && (e.counterpart === q.to_email.toLowerCase() || lane.events.some((x) => x.gmail_id === e.gmail_id)));
  if (mine.some((e) => !e.scheduled && !ours.has(e.gmail_id) && new Date(e.at).getTime() > queuedAt)) return "you_followed_up";
  if (mine.some((e) => e.scheduled && new Date(e.at).getTime() > now)) return "scheduled_in_gmail";
  // A touch you logged by hand since (with this person, or not said): you followed up yourself.
  const person = q.lane_key.startsWith("p:") ? q.lane_key.slice(2) : "";
  if (bw.followups.some((f) => f.kind === "followup" && (!f.contact_id || f.contact_id === person) && new Date(f.at).getTime() > queuedAt)) return "you_followed_up";
  return "";
}

/** Every sync: waiting brand follow-ups that someone at the brand answered (or you wrote yourself) are cancelled at once. */
export async function cancelBrandOnReply(admin: Admin, userId: string, log: (q: { id: string; brand_id: string; round: number }, reason: string) => Promise<void>): Promise<number> {
  const { data } = await admin.from("autosend_queue").select("id, brand_id, lane_key, to_email, thread_id, created_at, round").eq("user_id", userId).eq("status", "pending").not("brand_id", "is", null).limit(500);
  const waiting = (data || []) as { id: string; brand_id: string; lane_key: string; to_email: string; thread_id: string; created_at: string; round: number }[];
  if (!waiting.length) return 0;
  const ids = Array.from(new Set(waiting.map((x) => x.brand_id)));
  const answers = new Map<string, Answer[]>(), live = new Set<string>();
  const add = (id: string, a: Answer) => pushTo(answers, id, a);
  const outs: { entity_id: string; gmail_id: string; counterpart: string; thread_id: string; scheduled: boolean; at: string; created_at: string }[] = [];
  const manual: { brand_id: string; contact_id: string | null; at: string }[] = [];
  const since = waiting.map((x) => x.created_at).sort()[0];
  for (const part of chunk(ids, 150)) {
    const [{ data: ins }, { data: fu }, { data: bs }, { data: os }] = await Promise.all([
      admin.from("email_events").select("entity_id, reply_kind, thread_id, at").eq("user_id", userId).eq("entity_type", "brand").eq("direction", "in").in("entity_id", part).limit(2000),
      admin.from("followups").select("brand_id, contact_id, kind, at").eq("user_id", userId).in("brand_id", part).limit(2000),
      admin.from("brands").select("id, pipeline_status, archived_at").eq("user_id", userId).in("id", part),
      admin.from("email_events").select("entity_id, gmail_id, counterpart, thread_id, scheduled, at, created_at").eq("user_id", userId).eq("entity_type", "brand").eq("direction", "out").in("entity_id", part).or(`at.gt."${since}",created_at.gt."${since}"`).limit(2000),
    ]);
    for (const e of (ins || []) as { entity_id: string; reply_kind: string | null; thread_id: string | null; at: string }[]) if ((e.reply_kind || "") !== "auto") add(e.entity_id, { at: e.at, thread: e.thread_id || "" });
    for (const f of (fu || []) as { brand_id: string; contact_id: string | null; kind: string; at: string }[]) { if (f.kind === "reply") add(f.brand_id, { at: f.at, thread: "" }); else manual.push(f); }
    for (const b of (bs || []) as { id: string; pipeline_status: string; archived_at: string | null }[]) if (!b.archived_at && LIVE.includes(b.pipeline_status)) live.add(b.id);
    outs.push(...((os || []) as typeof outs));
  }
  const { data: sentRows } = await admin.from("autosend_queue").select("gmail_id").eq("user_id", userId).not("brand_id", "is", null).eq("status", "sent").in("brand_id", ids).limit(2000);
  const ours = new Set(((sentRows || []) as { gmail_id: string }[]).map((r) => r.gmail_id).filter(Boolean));
  // An answer outside the queued thread counts only from that thread's start: read the starts just for those rows.
  const starts = await threadStarts(admin, userId, waiting.filter((q) => (answers.get(q.brand_id) || []).some((a) => a.thread !== q.thread_id)).map((q) => q.thread_id));
  let n = 0;
  for (const q of waiting) {
    const after = (t: string) => new Date(t).getTime() > new Date(q.created_at).getTime();
    const person = q.lane_key.startsWith("p:") ? q.lane_key.slice(2) : "";
    let reason = answeredInThread(answers.get(q.brand_id) || [], q.thread_id, starts.get(q.thread_id) || "") ? "replied" : !live.has(q.brand_id) ? "status" : "";
    if (!reason && manual.some((f) => f.brand_id === q.brand_id && (!f.contact_id || f.contact_id === person) && after(f.at))) reason = "you_followed_up";
    if (!reason) {
      const yours = outs.filter((e) => e.entity_id === q.brand_id && (e.counterpart?.toLowerCase() === q.to_email.toLowerCase() || e.thread_id === q.thread_id) && (after(e.at) || after(e.created_at)) && !ours.has(e.gmail_id));
      if (yours.some((e) => !e.scheduled)) reason = "you_followed_up";
      else if (yours.length) reason = "scheduled_in_gmail";
    }
    if (!reason) continue;
    const { data: done } = await admin.from("autosend_queue").update({ status: "cancelled", reason, updated_at: new Date().toISOString() }).eq("id", q.id).eq("status", "pending").select("id");
    if ((done || []).length) { n++; await log(q, reason); }
  }
  return n;
}

export { splitLane };
