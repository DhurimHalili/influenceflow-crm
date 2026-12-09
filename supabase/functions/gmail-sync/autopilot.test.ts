// deno run --allow-env --allow-read supabase/functions/gmail-sync/autopilot.test.ts
// The send path's safety checks against a fake Gmail and a fake database: nothing goes to someone who
// answered (even a reply the sync hasn't seen), nothing after you followed up yourself, nothing on another day.
import { mailboxDays, sendOne, statesOf, poolOf, type Kit, type QueueRow, type World } from "./autopilot.ts";
import { fillNeed, pickWithin, roomMap } from "../../../web/src/lib/autopilot.ts";
import { dayKeyIn } from "../../../web/src/lib/zones.ts";
import type { Msg } from "../_shared/replyDraft.ts";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failed++; console.error(`✗ ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } else console.log(`✓ ${name}`);
};

// A database that answers every query with the rows of its table (filters aren't needed here).
// deno-lint-ignore no-explicit-any
const fakeDb = (tables: Record<string, unknown[]>): any => {
  const chain = (rows: unknown[]) => {
    // deno-lint-ignore no-explicit-any
    const p: any = new Proxy(() => {}, {
      get(_t, k) {
        if (k === "then") return (res: (v: unknown) => void) => res({ data: rows, error: null });
        if (k === "maybeSingle" || k === "single") return () => Promise.resolve({ data: rows[0] ?? null, error: null });
        return () => p;
      },
    });
    return p;
  };
  return { from: (t: string) => chain(tables[t] || []) };
};

const NOW = Date.UTC(2026, 10, 16, 17, 30); // 18:30 in Kosovo, 12:30 in New York
const H = (n: string, v: string) => ({ name: n, value: v });
const mine = (id: string, at: number, extra: Partial<Msg> = {}): Msg => ({ id, internalDate: String(at), labelIds: ["SENT"], payload: { headers: [H("From", "Dhurim <me@agency.com>"), H("To", "Sam <sam@creator.com>"), H("Subject", id === "g1" ? "Collab" : "Re: Collab"), H("Message-ID", `<${id}@mail.gmail.com>`), H("Date", "Mon, 9 Nov 2026 15:12:00 +0000")] }, ...extra });
const theirs = (id: string, at: number, headers: { name: string; value: string }[] = []): Msg => ({ id, internalDate: String(at), labelIds: ["INBOX"], payload: { headers: [H("From", "Sam <sam@creator.com>"), H("To", "me@agency.com"), H("Subject", "Re: Collab"), ...headers] } });

function kitWith(thread: Msg[], sent: string[]): Kit {
  return {
    token: () => Promise.resolve("tok"),
    // deno-lint-ignore no-explicit-any
    call: (<T,>(_tok: string, path: string, init?: RequestInit): Promise<T> => {
      if (path.startsWith("/threads/")) return Promise.resolve({ messages: thread } as T);
      if (path === "/settings/sendAs") return Promise.resolve({ sendAs: [{ sendAsEmail: "me@agency.com", displayName: "Dhurim", signature: "<b>Dhurim</b>", isPrimary: true }] } as T);
      if (path.includes("format=full")) return Promise.resolve({ ...thread[thread.length - 1], payload: { ...thread[thread.length - 1].payload, mimeType: "text/plain", body: { data: btoa("Hi Sam,\n\nAre you interested?").replace(/\+/g, "-").replace(/\//g, "_") } } } as T);
      if (path === "/messages/send") { sent.push(String(init?.body || "")); return Promise.resolve({ id: "new1", threadId: "t1" } as T); }
      return Promise.reject(new Error(`unexpected ${path}`));
    }) as Kit["call"],
    record: () => Promise.resolve(),
    gmailError: () => null,
    b64url: (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  };
}

const tz = "Europe/Belgrade";
const world = (events: World["events"], extra: Partial<World> = {}): World => ({
  userId: "u1", name: "Dhurim", prefs: { timezone: tz }, tz, goal: 20, rules: { gaps: [1, 1, 1], then: 2, stop_after: 0, workdays: [1, 2, 3, 4, 5], holidays: [], reach_back_days: 30, thread_cap: 4, new_thread_gap: 1 } as World["rules"],
  templates: { 1: [{ id: "t1aa", name: "Missed it?", text: "Hi {first_name},\n\nWould you be interested?" }], 2: [], 3: [], 4: [] }, auto: { fill: false, start: "21:00", cap: 0 },
  creators: [{ id: "c1", name: "Sam Rivera", country: "United States", pipeline_status: "contacted", archived_at: null, contact_channel: "email", email_followups: true } as World["creators"][number]],
  events, followups: [], bounced: new Set(), ...extra,
});
const out = (gmailId: string, at: number, extra = {}) => ({ id: gmailId, gmail_id: gmailId, thread_id: "t1", direction: "out" as const, entity_type: "creator" as const, entity_id: "c1", counterpart: "sam@creator.com", subject: "Collab", snippet: "", at: new Date(at).toISOString(), mailbox: "me@agency.com", scheduled: false, reply_kind: "" as const, ...extra });
const q: QueueRow = { id: "q1", user_id: "u1", creator_id: "c1", mailbox: "me@agency.com", thread_id: "t1", round: 1, template_id: "t1aa", template_name: "Missed it?", body: "Hi Sam,\n\nWould you be interested?", send_at: new Date(NOW - 60_000).toISOString(), day: dayKeyIn(tz, NOW), origin: "batch", batch_id: null, status: "sending", reason: "", attempts: 0, gmail_id: "", their_zone: "America/New_York,America/Los_Angeles", created_at: new Date(NOW - 3600_000).toISOString(), updated_at: new Date(NOW).toISOString() };
const rows = [{ id: "r1", user_id: "u1", email: "me@agency.com", scopes: "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.modify" }];
const db = () => fakeDb({ autosend_queue: [{ status: "sending", gmail_id: "" }], gmail_tokens: [] });
const firstAt = NOW - 7 * 86400_000;

// 1. Never answered: it goes, as a reply in the thread, to them, with the quote.
{
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt)], sent), q, rows, world([out("g1", firstAt)]), NOW);
  eq("never answered → sent", res.status, "sent");
  const raw = sent.length ? atob(JSON.parse(sent[0]).raw.replace(/-/g, "+").replace(/_/g, "/")) : "";
  eq("…in the thread, to them, threaded on your email", [JSON.parse(sent[0] || "{}").threadId, /\r\nTo: sam@creator\.com/.test(raw), raw.includes("In-Reply-To: <g1@mail.gmail.com>")], ["t1", true, true]);
  eq("…plain text + html, subject Re:", [raw.includes("multipart/alternative"), raw.includes("Subject: =?UTF-8?B?" + btoa("Re: Collab") + "?=")], [true, true]);
}
// 2. They replied in Gmail a minute ago (the sync hasn't seen it yet): cancelled.
{
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt), theirs("r1", NOW - 60_000)], sent), q, rows, world([out("g1", firstAt)]), NOW);
  eq("their reply in Gmail (not synced yet) → cancelled, nothing sent", [res.status, res.reason, sent.length], ["cancelled", "replied", 0]);
}
// 2b. A stranger writes into the thread pretending to be you (your address in the From name, or a forged From):
// it never picks who gets your follow-up. Nothing is sent.
{
  const fake = (id: string, from: string): Msg => ({ id, internalDate: String(NOW - 60_000), labelIds: ["INBOX"], payload: { headers: [H("From", from), H("To", "victim@else.com, sam@creator.com"), H("Subject", "Re: Collab"), H("Message-ID", `<${id}@evil.com>`)] } });
  for (const [label, from] of [["display name", `"me@agency.com" <x@evil.com>`], ["forged From", "Dhurim <me@agency.com>"]]) {
    const sent: string[] = [];
    const res = await sendOne(db(), kitWith([mine("g1", firstAt), fake("f1", from)], sent), q, rows, world([out("g1", firstAt)]), NOW);
    eq(`fake "you" in the thread (${label}) → nothing sent`, [res.status, sent.length], ["cancelled", 0]);
  }
}
// 3. An out-of-office isn't an answer: it still goes.
{
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt), theirs("o1", firstAt + 60_000, [H("Auto-Submitted", "auto-replied")])], sent), q, rows, world([out("g1", firstAt)]), NOW);
  eq("out-of-office only → still sent", [res.status, sent.length], ["sent", 1]);
}
// 3b. An out-of-office with no auto header (owner, Dec 8 2026): read by its words like the sync does — still goes.
// A real answer that mentions being away is still an answer: nothing is sent.
{
  const words = (id: string, subject: string, snippet: string): Msg => ({ ...theirs(id, firstAt + 60_000), snippet, payload: { headers: [H("From", "Sam <sam@creator.com>"), H("To", "me@agency.com"), H("Subject", subject), H("Message-ID", `<${id}@creator.com>`)] } });
  for (const [label, subject, snippet] of [
    ["Finnish subject", "Automaattinen vastaus: Collab", "I&#39;m on parental leave and will be back January 2027. In the mean time, please contact Riikka."],
    ["English words only", "Re: Collab", "Thank you for your email. I am currently out of the office with limited access to email and will respond upon my return."],
  ]) {
    const sent: string[] = [];
    const res = await sendOne(db(), kitWith([mine("g1", firstAt), words("o2", subject, snippet)], sent), q, rows, world([out("g1", firstAt)]), NOW);
    eq(`out-of-office by its words (${label}) → still sent`, [res.status, sent.length], ["sent", 1]);
  }
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt), words("r2", "Re: Collab", "I'm travelling until Monday, but yes — send me the rates and we can book a call.")], sent), q, rows, world([out("g1", firstAt)]), NOW);
  eq("a real answer that mentions travelling → cancelled, nothing sent", [res.status, res.reason, sent.length], ["cancelled", "replied", 0]);
}
// 4. The CRM already knows they replied (any thread): cancelled before Gmail is even asked.
{
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt)], sent), q, rows, world([out("g1", firstAt), { ...out("x9", NOW - 86400_000), direction: "in", thread_id: "t0" }]), NOW);
  eq("a reply on file (old thread) → cancelled", [res.status, res.reason, sent.length], ["cancelled", "replied", 0]);
}
// 4b. PC Rehab (owner, Dec 4 2026): a "no" in an OLD thread, before you started this one → this thread still goes.
{
  const sent: string[] = [];
  const oldNo = { ...out("x8", firstAt - 30 * 86400_000), direction: "in" as const, thread_id: "t0", reply_kind: "no" as const };
  const res = await sendOne(db(), kitWith([mine("g1", firstAt)], sent), q, rows, world([out("x7", firstAt - 32 * 86400_000, { thread_id: "t0" }), oldNo, out("g1", firstAt)]), NOW);
  eq("an old no from before this thread began → still sent", [res.status, sent.length], ["sent", 1]);
}
// 4c. TMT (owner, Dec 9 2026): status "Replied" from the old thread (their team answered it), this thread started
// later and nobody answered it → it goes. A "Replied" set after this thread began, or Negotiating → never.
{
  const oldTeam = { ...out("x8", firstAt - 30 * 86400_000), direction: "in" as const, thread_id: "t0", reply_kind: "team" as const };
  const mail = [out("x7", firstAt - 32 * 86400_000, { thread_id: "t0" }), oldTeam, out("g1", firstAt)];
  const as = (pipeline_status: string, status_updated_at: string) => world(mail, { creators: [{ id: "c1", name: "Sam Rivera", country: "United States", pipeline_status, status_updated_at, archived_at: null, contact_channel: "email", email_followups: true } as World["creators"][number]] });
  const sentA: string[] = [];
  const a = await sendOne(db(), kitWith([mine("g1", firstAt)], sentA), q, rows, as("replied", oldTeam.at), NOW);
  eq("Replied from before this thread began → still sent", [a.status, sentA.length], ["sent", 1]);
  const sentB: string[] = [];
  const b = await sendOne(db(), kitWith([mine("g1", firstAt)], sentB), q, rows, as("replied", new Date(firstAt + 3600_000).toISOString()), NOW);
  eq("Replied set after this thread began → cancelled (status)", [b.status, b.reason, sentB.length], ["cancelled", "status", 0]);
  const sentC: string[] = [];
  const c = await sendOne(db(), kitWith([mine("g1", firstAt)], sentC), q, rows, as("negotiating", oldTeam.at), NOW);
  eq("Negotiating → cancelled (status)", [c.status, c.reason, sentC.length], ["cancelled", "status", 0]);
}
// 5. You followed up yourself in Gmail after it was queued: cancelled.
{
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt), mine("g2", NOW - 10 * 60_000)], sent), q, rows, world([out("g1", firstAt)]), NOW);
  eq("your own newer email in the thread → cancelled", [res.status, res.reason, sent.length], ["cancelled", "you_followed_up", 0]);
}
// 6. A scheduled email of yours waits in Gmail for them: cancelled.
{
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt)], sent), q, rows, world([out("g1", firstAt), out("s1", NOW + 3600_000, { scheduled: true })]), NOW);
  eq("scheduled in Gmail → cancelled", [res.status, res.reason], ["cancelled", "scheduled_in_gmail"]);
}
// 7. Another day: never sent (the cron was down past midnight).
{
  const sent: string[] = [];
  const res = await sendOne(db(), kitWith([mine("g1", firstAt)], sent), { ...q, day: "2026-11-15" }, rows, world([out("g1", firstAt)]), NOW);
  eq("yesterday's follow-up → never sent today", [res.status, res.reason, sent.length], ["cancelled", "day_over", 0]);
}
// 8. Late, and it's night where they are now: cancelled.
{
  const sent: string[] = [];
  const late = Date.UTC(2026, 10, 16, 22, 50); // 23:50 Kosovo, 14:50 LA, 17:50 NY — awake
  const resAwake = await sendOne(db(), kitWith([mine("g1", firstAt)], sent), { ...q, send_at: new Date(late - 3600_000).toISOString() }, rows, world([out("g1", firstAt)]), late);
  const sent2: string[] = [];
  const resAsleep = await sendOne(db(), kitWith([mine("g1", firstAt)], sent2), { ...q, send_at: new Date(late - 3600_000).toISOString(), their_zone: "Australia/Perth" }, rows, world([out("g1", firstAt)]), late);
  eq("late but still their day → sent; late and their night → cancelled", [resAwake.status, resAsleep.status, resAsleep.reason], ["sent", "cancelled", "their_night"]);
}
// 9. The pool on the server reads YOUR calendar: due today in Kosovo even at 00:30 (UTC still says yesterday).
{
  const w = world([out("g1", Date.UTC(2026, 10, 12, 9))]);
  const at = Date.UTC(2026, 10, 15, 23, 30); // Mon 16 Nov 00:30 in Kosovo, still Sun 15 in UTC
  const s = statesOf(w, at).get("c1");
  eq("server: Monday 00:30 in Kosovo counts as Monday (due)", s?.kind, "due");
  const pool = poolOf(w, rows, new Set(), at);
  eq("…and the pool offers them", pool.ready.map((r) => r.id), ["c1"]);
}

// 10. Two mailboxes: every follow-up goes from the mailbox that holds ITS thread — never mixed.
{
  const at = Date.UTC(2026, 10, 15, 23, 30);
  const two = [...rows, { id: "r2", user_id: "u1", email: "second@agency.com", scopes: rows[0].scopes }];
  const creators = [world([]).creators[0], { ...world([]).creators[0], id: "c2", name: "Kim Lee" }];
  const w = world([out("g1", Date.UTC(2026, 10, 12, 9)), out("h1", Date.UTC(2026, 10, 12, 10), { entity_id: "c2", thread_id: "t2", mailbox: "second@agency.com", gmail_id: "h1", id: "h1" })], { creators });
  const pool = poolOf(w, two, new Set(), at);
  eq("each one keeps the mailbox of its own thread", pool.ready.map((r) => [r.id, r.mailbox, r.threadId]).sort(), [["c1", "me@agency.com", "t1"], ["c2", "second@agency.com", "t2"]]);
  const used: string[] = [];
  const kit = kitWith([mine("h1", firstAt)], []);
  const tracked: Kit = { ...kit, token: (row) => { used.push((row as { email: string }).email); return Promise.resolve("tok"); } };
  await sendOne(db(), tracked, { ...q, creator_id: "c2", mailbox: "second@agency.com", thread_id: "t2" }, two, w, NOW);
  eq("…and is sent with that mailbox's own login", used, ["second@agency.com"]);
  const gone = await sendOne(db(), tracked, { ...q, creator_id: "c2", mailbox: "second@agency.com", thread_id: "t2" }, rows, w, NOW);
  eq("its mailbox disconnected → not sent from another one", [gone.status, gone.reason], ["failed", "mailbox"]);
  const wb = world([out("g1", Date.UTC(2026, 10, 12, 9))], { bounced: new Set(["c1"]) });
  eq("a bounced address is never followed up", poolOf(wb, rows, new Set(), at).held.map((h) => h.why), ["bounced"]);
}

// 11. Each mailbox's limit for today: 18 of 20 used → 2 left; 16 sent + 1 waiting of 20 → 3 left. Never more.
{
  const two = [...rows, { id: "r2", user_id: "u1", email: "second@agency.com", scopes: rows[0].scopes }];
  const events = [...Array.from({ length: 18 }, (_, i) => ({ gmail_id: `m${i}`, mailbox: "me@agency.com" })), ...Array.from({ length: 16 }, (_, i) => ({ gmail_id: `s${i}`, mailbox: "second@agency.com" }))];
  const queue = [{ mailbox: "second@agency.com", status: "pending", gmail_id: "" }, { mailbox: "me@agency.com", status: "sent", gmail_id: "m3" }];
  const w = world([], { prefs: { timezone: tz, daily_email_goal: 40, mailbox_ramp: { "me@agency.com": "2026-11-09", "second@agency.com": "2026-11-09" } } as World["prefs"] });
  const days = await mailboxDays(fakeDb({ email_events: events, autosend_queue: queue }), w, two, NOW);
  eq("room per mailbox (a sent Autopilot email the sync already has counts once)", days.map((d) => [d.mailbox, d.limit, d.used, d.room]), [["me@agency.com", 20, 18, 2], ["second@agency.com", 20, 17, 3]]);
  const ready = [...Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, mailbox: "me@agency.com" })), ...Array.from({ length: 6 }, (_, i) => ({ id: `b${i}`, mailbox: "second@agency.com" }))];
  const picked = pickWithin(ready, 6, roomMap(days), null, 11);
  eq("planning 6 stays inside both limits (2 + 3 = 5 at most)", [picked.length, picked.filter((p) => p.mailbox === "me@agency.com").length], [5, 2]);
  // Owner, Dec 7 2026: "I changed the goal to 80 — why are the mailboxes still at 50?" The limit follows the goal.
  const w30 = world([], { prefs: { timezone: tz, daily_email_goal: 30, mailbox_ramp: { "me@agency.com": "2026-11-09", "second@agency.com": "2026-11-09" } } as World["prefs"] });
  const split = await mailboxDays(fakeDb({ email_events: events, autosend_queue: queue }), w30, two, NOW);
  eq("goal 30 on two mailboxes at 20 → 15 each", split.map((d) => [d.mailbox, d.limit, d.room]), [["me@agency.com", 15, 0], ["second@agency.com", 15, 0]]);
  const one = await mailboxDays(fakeDb({ email_events: events, autosend_queue: queue, gmail_tokens: two }), w30, [two[1]], NOW);
  eq("asked about one mailbox, the goal is still split over all of them", one.map((d) => [d.mailbox, d.limit]), [["second@agency.com", 15]]);
  const wPin = world([], { prefs: { timezone: tz, daily_email_goal: 30, mailbox_pins: { "me@agency.com": 5 }, mailbox_ramp: { "me@agency.com": "2026-11-09", "second@agency.com": "2026-11-09" } } as World["prefs"] });
  eq("a number you set stays; the other takes the rest of the goal", (await mailboxDays(fakeDb({ email_events: events, autosend_queue: queue }), wPin, two, NOW)).map((d) => d.limit), [5, 25]);
  // Owner, Dec 7 2026: "Granit is going for 100 — make sure both his mailboxes are 50. The auto depends on the goal."
  const w100 = world([], { prefs: { timezone: tz, daily_email_goal: 100, ramp_checked: { week: "2026-11-09", last: {} }, mailbox_ramp: { "me@agency.com": "2026-11-09", "second@agency.com": "2026-11-09" } } as World["prefs"] });
  eq("goal 100 on two mailboxes → 50 each, whatever week the ramp is in", (await mailboxDays(fakeDb({ email_events: events, autosend_queue: queue }), w100, two, NOW)).map((d) => d.limit), [50, 50]);
  const w500 = world([], { prefs: { timezone: tz, daily_email_goal: 500, mailbox_ramp: { "me@agency.com": "2026-11-09", "second@agency.com": "2026-11-09" } } as World["prefs"] });
  eq("never past 50 a mailbox", (await mailboxDays(fakeDb({ email_events: events, autosend_queue: queue }), w500, two, NOW)).map((d) => d.limit), [50, 50]);
}

// 12. The fill never doubles anyone: only people with a real follow-up due and nothing waiting for them.
{
  const at = Date.UTC(2026, 10, 15, 23, 30); // Mon 00:30 in Kosovo
  const base = world([]).creators[0];
  const creators = ["c1", "c2", "c3", "c4"].map((id) => ({ ...base, id, name: `Person ${id}` }));
  const first = (id: string) => out(`f-${id}`, Date.UTC(2026, 10, 12, 9), { entity_id: id, thread_id: `t-${id}`, gmail_id: `f-${id}`, id: `f-${id}` });
  const events = [
    ...creators.map((c) => first(c.id)),
    out("s-c3", at + 10 * 3600_000, { entity_id: "c3", thread_id: "t-c3", gmail_id: "s-c3", id: "s-c3", scheduled: true }), // you scheduled one in Gmail
    out("y-c4", at - 10 * 60_000, { entity_id: "c4", thread_id: "t-c4", gmail_id: "y-c4", id: "y-c4" }), // you followed up yourself today
  ];
  const pool = poolOf(world(events, { creators }), rows, new Set(["c2"]), at); // c2 already waits in Autopilot
  eq("fill pool: only the one with a real follow-up due (not queued, not scheduled in Gmail, not emailed today)", pool.ready.map((r) => r.id), ["c1"]);
  eq("…the one already waiting is reported as queued, never planned again", pool.queued, ["c2"]);
  // Goal 50: 2 sent + 1 scheduled in Gmail (done today) + 33 waiting in Autopilot → it may add 14, never more.
  eq("fill count = goal − done − already waiting", fillNeed({ goal: 50, doneToday: 3, pendingToday: 33, autoToday: 33, cap: 50, available: 40 }), { need: 14, allowed: 14, short: 0 });
  eq("…and nothing once the waiting ones reach the goal", fillNeed({ goal: 50, doneToday: 3, pendingToday: 47, autoToday: 47, cap: 50, available: 40 }).allowed, 0);
}

// 13. The mailbox reached its daily limit since this was planned (goal 10, 10 already today): it doesn't go.
{
  const sent: string[] = [];
  const full = Array.from({ length: 10 }, (_, i) => ({ gmail_id: `d${i}`, mailbox: "me@agency.com" }));
  const dbFull = fakeDb({ autosend_queue: [{ status: "sending", gmail_id: "", mailbox: "me@agency.com" }], email_events: full, gmail_tokens: [] });
  const res = await sendOne(dbFull, kitWith([mine("g1", firstAt)], sent), q, rows, world([out("g1", firstAt)], { prefs: { timezone: tz, daily_email_goal: 10 } as World["prefs"] }), NOW);
  eq("mailbox at its limit → not sent (mailbox_full)", [res.status, res.reason, sent.length], ["cancelled", "mailbox_full", 0]);
  const off = await sendOne(dbFull, kitWith([mine("g1", firstAt)], []), q, rows, world([out("g1", firstAt)], { prefs: { timezone: tz, mailbox_guard: { on: false } } as World["prefs"] }), NOW);
  eq("…unless the guard is switched off", off.status, "sent");
}


// Brands (Autopilot → Brands): one person at a brand, only when switched on, never after anyone there answered.
{
  const brand = { id: "b1", name: "Acme", pipeline_status: "contacted", archived_at: null, contact_channel: "email", email_followups: true, contact_email: "", secondary_email: "", date_contacted: "2026-11-09" };
  const anna = { id: "p1", brand_id: "b1", first_name: "Sam", last_name: "Rivera", title: "Partnerships", email: "sam@creator.com", pipeline_status: "contacted", date_contacted: "2026-11-09", lost_at: null };
  const bOut = (id: string, at: number) => ({ ...out(id, at), entity_type: "brand" as const, entity_id: "b1" });
  const bw = (extra = {}) => ({ on: true, rules: world([]).rules, templates: world([]).templates, brands: [brand], contacts: [anna], events: [bOut("g1", firstAt)], followups: [], bounced: new Set<string>(), ...extra }) as never;
  const bq: QueueRow = { ...q, id: "qb", creator_id: null as unknown as string, brand_id: "b1", lane_key: "p:p1", to_email: "sam@creator.com" };
  const brandDb = () => fakeDb({ autosend_queue: [{ status: "sending", gmail_id: "" }], gmail_tokens: [] });
  {
    const sent: string[] = [];
    const res = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], sent), bq, rows, world([], { creators: [], brandWorld: bw() }), NOW);
    eq("brand person never answered, brands on → sent in their thread", [res.status, sent.length], ["sent", 1]);
  }
  {
    const sent: string[] = [];
    const res = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], sent), bq, rows, world([], { creators: [], brandWorld: bw({ on: false }) }), NOW);
    eq("brand sending switched off → cancelled, nothing sent", [res.status, res.reason, sent.length], ["cancelled", "brands_off", 0]);
  }
  {
    const sent: string[] = [];
    const colleague = { ...bOut("r9", NOW - 3600_000), direction: "in" as const, counterpart: "ceo@acme.com", thread_id: "t9" };
    const res = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], sent), bq, rows, world([], { creators: [], brandWorld: bw({ events: [bOut("g1", firstAt), colleague] }) }), NOW);
    eq("someone else at the brand answered (another thread) → cancelled", [res.status, res.reason, sent.length], ["cancelled", "replied", 0]);
  }
  {
    const sent: string[] = [];
    const res = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], sent), { ...bq, to_email: "someone@else.com" }, rows, world([], { creators: [], brandWorld: bw() }), NOW);
    eq("the person's address changed since → never sent to the old one", [res.status, sent.length], ["cancelled", 0]);
  }
  {
    const sent: string[] = [];
    const res = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], sent), bq, rows, world([], { creators: [], brandWorld: bw({ brands: [] }) }), NOW);
    eq("brand no longer Contacted / No reply → cancelled", [res.status, res.reason], ["cancelled", "status"]);
  {
    const sent: unknown[] = [];
    // Their working day is over (here: a 1-minute window that's never now) → never sent, whatever was planned.
    const res = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], sent), bq, rows, world([], { creators: [], brandWorld: bw({ hours: { from: 0, to: 1, workdays: false } }) }), NOW);
    eq("brand person outside their working hours → cancelled, nothing sent", [res.status, res.reason, sent.length], ["cancelled", "their_off_hours", 0]);
  }
  }
  // The night fill sends brand follow-ups first (owner, Dec 5 2026): a brand fill row obeys the fill's own rules too.
  {
    const fq = { ...bq, origin: "fill" as const };
    const off = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], []), fq, rows, world([], { creators: [], brandWorld: bw() }), NOW);
    eq("brand night-fill follow-up after the fill was switched off → cancelled", [off.status, off.reason], ["cancelled", "fill_off"]);
    const sent: string[] = [];
    const metDb = fakeDb({ autosend_queue: [{ status: "sending", gmail_id: "" }], email_events: [{ gmail_id: "d1", entity_id: "c9", at: new Date(NOW - 3600_000).toISOString(), scheduled: false, mailbox: "me@agency.com" }], gmail_tokens: [] });
    const met = await sendOne(metDb, kitWith([mine("g1", firstAt)], sent), fq, rows, world([], { creators: [], goal: 1, auto: { fill: true, start: "21:00", cap: 0, brands: true } as World["auto"], brandWorld: bw() }), NOW);
    eq("…and once your goal is met → cancelled, nothing sent", [met.status, met.reason, sent.length], ["cancelled", "goal_met", 0]);
    const go = await sendOne(brandDb(), kitWith([mine("g1", firstAt)], sent), fq, rows, world([], { creators: [], auto: { fill: true, start: "21:00", cap: 0, brands: true } as World["auto"], brandWorld: bw() }), NOW);
    eq("…while the goal still needs it → sent", [go.status, sent.length], ["sent", 1]);
  }
}

if (failed) { console.error(`\n${failed} failed`); Deno.exit(1); }
console.log("\nall autopilot server tests passed");
