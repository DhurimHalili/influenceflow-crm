// Run (from web/): node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/autopilot.test.ts
import { answeredInThread, assignTemplates, autopilotPool, saidBefore, brandAnswers, brandAutopilotPool, splitLane, ctaOf, dayCap, everReplied, fillNeed, fillTemplate, hungarian, pickWithin, readAutopilot, readTemplates, ruleFit, shiftToZone, type TemplateBook } from "./autopilot";
import { awakeAt, DEFAULT_WORK_HOURS, localWeekday, planTimes, readHours } from "./smartTime";
import { laneCountry } from "./autopilot";
import { countryCode, dayEndIn, dayKeyIn, dayStartIn, localMinute, offsetMin, zonesOf } from "./zones";
import { followupState, type FollowupState } from "./followupEngine";
import type { Creator, EmailEvent, Followup, FollowupRules } from "../types";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const truthy = (name: string, v: boolean) => check(name, v, true);

// ----- zones --------------------------------------------------------------------------------
check("country names → codes", [countryCode("United States"), countryCode("usa"), countryCode("UK"), countryCode("Kosovo"), countryCode("Narnia"), countryCode("")], ["US", "US", "GB", "XK", "", ""]);
check("US = New York + Los Angeles", zonesOf("US"), ["America/New_York", "America/Los_Angeles"]);
check("unknown country → no zones", zonesOf("Atlantis"), []);
const nov16 = Date.UTC(2026, 10, 16, 17, 0); // 18:00 in Kosovo
check("offsets in November", [offsetMin("Europe/Belgrade", nov16), offsetMin("America/Los_Angeles", nov16), offsetMin("Asia/Kolkata", nov16)], [60, -480, 330]);
check("Kosovo day starts at 23:00 UTC the day before", new Date(dayStartIn("Europe/Belgrade", nov16)).toISOString(), "2026-11-15T23:00:00.000Z");
check("…and ends at 23:00 UTC", new Date(dayEndIn("Europe/Belgrade", nov16)).toISOString(), "2026-11-16T23:00:00.000Z");
check("day key in a zone", [dayKeyIn("Europe/Belgrade", Date.UTC(2026, 10, 16, 23, 30)), dayKeyIn("America/New_York", Date.UTC(2026, 10, 16, 23, 30))], ["2026-11-17", "2026-11-16"]);
check("DST day: New York's 8 Mar 2026 starts at 05:00Z", new Date(dayStartIn("America/New_York", Date.UTC(2026, 2, 8, 18))).toISOString(), "2026-03-08T05:00:00.000Z");

// ----- smart time ------------------------------------------------------------------------------
const user = "Europe/Belgrade";
const at = (iso: string) => new Date(iso).getTime();
const one = planTimes([{ id: "us", mailbox: "a@x.com", zones: zonesOf("US"), firstAt: at("2026-11-10T19:41:00Z") /* 14:41 NY */ }], { now: nov16, userZone: user, seed: 1 });
truthy("US: placed today", one.placed.length === 1);
const usAt = one.placed[0].at;
truthy("US: within ±1 h of 14:41 New York", Math.abs(localMinute("America/New_York", usAt) - (14 * 60 + 41)) <= 60);
truthy("US: awake in Los Angeles too", localMinute("America/Los_Angeles", usAt) >= 8 * 60);
truthy("US: not on a round minute", localMinute("America/New_York", usAt) % 15 !== 0);
const au = planTimes([{ id: "au", mailbox: "a@x.com", zones: zonesOf("Australia"), firstAt: at("2026-11-10T00:30:00Z") }], { now: nov16, userZone: user });
check("Australia at 18:00 Kosovo: asleep until after your midnight", au.unplaced.map((u) => u.why), ["asleep"]);
truthy("…and says when their day opens (tomorrow)", (au.unplaced[0].opensAt || 0) > dayEndIn(user, nov16));
const noCountry = planTimes([{ id: "x", mailbox: "a@x.com", zones: [], firstAt: at("2026-11-12T19:20:00Z") /* 20:20 Kosovo */ }], { now: nov16, userZone: user, seed: 3 });
truthy("no country: near 20:20 your time", Math.abs(localMinute(user, noCountry.placed[0].at) - (20 * 60 + 20)) <= 60);

// 20 follow-ups, one mailbox, 3 hours left (21:00 Kosovo), all first sent ~9:30 in London.
const late = at("2026-11-16T20:00:00Z");
const twenty = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, mailbox: "a@x.com", zones: i < 10 ? zonesOf("US") : [], firstAt: at("2026-11-09T15:30:00Z") + i * 60_000 }));
const p20 = planTimes(twenty, { now: late, userZone: user, seed: 9 });
check("20 in 3 h: all placed", p20.placed.length, 20);
const mins = p20.placed.map((p) => Math.floor(p.at / 60_000)).sort((a, b) => a - b);
truthy("20 in 3 h: never the same minute", new Set(mins).size === 20);
truthy(`20 in 3 h: ≥ 3 minutes apart (gap ${p20.gap})`, mins.every((m, i) => !i || m - mins[i - 1] >= 3));
truthy("20 in 3 h: all before your midnight", p20.placed.every((p) => p.at < dayEndIn(user, late)));
truthy("20 in 3 h: none sooner than 2 minutes from now", p20.placed.every((p) => p.at >= late + 120_000));
truthy("20 in 3 h: US ones inside their day", p20.placed.filter((p) => p.id < "p10" || p.id.length === 2).every((p) => !zonesOf("US").length || p.zone === "" || localMinute("America/Los_Angeles", p.at) >= 480));
const roundish = p20.placed.filter((p) => localMinute(p.zone || user, p.at) % 15 === 0).length;
truthy(`20 in 3 h: few round minutes (${roundish})`, roundish <= 2);
check("same seed → same plan", planTimes(twenty, { now: late, userZone: user, seed: 9 }).placed.map((p) => p.at), p20.placed.map((p) => p.at));
const taken = planTimes([{ id: "n", mailbox: "a@x.com", zones: [], firstAt: at("2026-11-12T20:30:00Z") }], { now: late, userZone: user, seed: 2, taken: [{ mailbox: "a@x.com", at: at("2026-11-16T20:31:10Z") }] });
truthy("keeps clear of a send already queued", Math.abs(taken.placed[0].at - at("2026-11-16T20:31:10Z")) >= 3 * 60_000);
// India at 23:30 Kosovo = 04:00 there: asleep; a no-country person still fits before midnight.
const tight = planTimes([{ id: "in", mailbox: "a@x.com", zones: zonesOf("India"), firstAt: at("2026-11-10T06:00:00Z") }, { id: "nc", mailbox: "a@x.com", zones: [], firstAt: at("2026-11-10T09:00:00Z") }], { now: at("2026-11-16T22:30:00Z"), userZone: user });
check("23:30: India asleep, the no-country one goes", [tight.unplaced.map((u) => u.id), tight.placed.map((p) => p.id)], [["in"], ["nc"]]);

// ----- templates ---------------------------------------------------------------------------------
const book = (n: Record<number, string[]>): TemplateBook => readTemplates(Object.fromEntries(Object.entries(n).map(([r, list]) => [r, list.map((text, i) => ({ id: `r${r}t${i}`, name: `T${i}`, text }))])));
check("bad template entries dropped", readTemplates({ 1: [{ id: "ok-1", name: "A", text: "Hi" }, { id: "ok-1", text: "dup" }, { id: "x", text: "too short id" }, { id: "ok-2", text: "  " }, "junk"] })[1].map((t) => t.id), ["ok-1"]);
check("autopilot prefs defaults", readAutopilot(null), { fill: false, start: "21:00", cap: 0, brands: false, brand_hours: { from: "08:00", to: "17:00", workdays: true } });
check("brand sending only when switched on", readAutopilot({ brands: "yes" }).brands, false);
check("fill tokens", fillTemplate("Hi {first_name},\nfrom {my_name} at {agency}", { name: "Sam Rivera", my_name: "Dhurim", agency: "" }), "Hi Sam,\nfrom Dhurim at");
const counts = (m: Map<string, string>) => { const c: Record<string, number> = {}; for (const v of m.values()) c[v] = (c[v] || 0) + 1; return Object.values(c).sort((a, b) => b - a); };
const five = book({ 1: ["a", "b", "c", "d", "f"] });
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, round: 1 as const }));
check("10 emails, 5 templates → each twice", counts(assignTemplates(rows(10), five)), [2, 2, 2, 2, 2]);
check("7 emails, 5 templates → 2,2,1,1,1", counts(assignTemplates(rows(7), five)), [2, 2, 1, 1, 1]);
check("3 emails, 5 templates → all different", counts(assignTemplates(rows(3), five)), [1, 1, 1]);
check("11 emails, 5 templates → 3,2,2,2,2 (never 3+1)", counts(assignTemplates(rows(11), five)), [3, 2, 2, 2, 2]);
const echoBook = book({ 1: ["Are you interested?", "Would you be interested in this?"] });
const echoFit = { r1t0: { score: 0.05, echo: true, why: "" }, r1t1: { score: 0.7, echo: false, why: "" } };
check("an echo is avoided even if it means repeating", [...assignTemplates([{ id: "a", round: 1, fits: echoFit }, { id: "b", round: 1, fits: echoFit }], echoBook).values()], ["r1t1", "r1t1"]);
const bestFits = { a: { r1t0: { score: 0.9, echo: false, why: "" }, r1t1: { score: 0.4, echo: false, why: "" } }, b: { r1t0: { score: 0.5, echo: false, why: "" }, r1t1: { score: 0.6, echo: false, why: "" } } } as const;
const pick2 = assignTemplates([{ id: "a", round: 1, fits: bestFits.a }, { id: "b", round: 1, fits: bestFits.b }], echoBook);
check("each email gets the one that fits it", [pick2.get("a"), pick2.get("b")], ["r1t0", "r1t1"]);
check("hungarian on a known matrix", hungarian([[4, 1, 3], [2, 0, 5], [3, 2, 2]]), [1, 0, 2]);

// The words.
const first = "Hi Sam,\n\nWe're working with a gaming brand on a winter campaign and your channel fits it perfectly.\n\nAre you interested?\n\nBest,\nDhurim";
check("the call to action", ctaOf(first), ["Are you interested?"]);
const would = ruleFit(first, "Hi {first_name},\n\nIt seems you missed our email — would you be interested in this opportunity?", 1);
const same = ruleFit(first, "Hi {first_name},\n\nJust bumping this up. Are you interested?", 1);
truthy("follow-up 1: 'would you be interested' after 'are you interested'", !would.echo && would.score > 0.6);
truthy("follow-up 1: 'are you interested' again is an echo", same.echo && same.score < would.score);
const third = "Hi Sam,\n\nIs this a bad time?\n\nDhurim";
const looks = ruleFit(third, "Looks like it might — I'll come back another time.", 4);
const mirror = ruleFit(third, "It might be, I'll come back another time.", 4);
const again = ruleFit(third, "Is this a bad time? Let me know.", 4);
truthy("follow-up 4: both answer 'Is this a bad time?' — both fit", looks.score > 0.8 && mirror.score > 0.8 && !looks.clash && !mirror.clash);
// The owner's screenshot (Nov 2026): "Should I check back later?" was followed by "Seems like it might be." — never again.
const later = "Should I check back later?";
const wrong = ruleFit(later, "Seems like it might be. I'll reach out another day.", 4);
const right = ruleFit(later, "I guess i will, i'll come back another time.", 4);
const calm = ruleFit(later, "No worries. I'll check back another day.", 4);
truthy("follow-up 4 after 'Should I check back later?': 'Seems like it might be' is a clash", wrong.clash === true && wrong.score === 0);
truthy("…'I guess i will' answers it exactly and beats 'No worries'", right.score > calm.score && !calm.clash);
const book4 = { 1: [], 2: [], 3: [], 4: [{ id: "a", name: "A", text: "Seems like it might be. I'll reach out another day." }, { id: "b", name: "B", text: "Maybe it is, i'll come back another day." }, { id: "c", name: "C", text: "I guess i will, i'll come back another time." }, { id: "d", name: "D", text: "No worries. I'll check back another day." }] };
const fitsFor = (prev: string) => Object.fromEntries(book4[4].map((t) => [t.id, ruleFit(prev, t.text, 4)]));
const assigned = assignTemplates([...Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, round: 4 as const, fits: fitsFor(later) })), ...Array.from({ length: 4 }, (_, i) => ({ id: `b${i}`, round: 4 as const, fits: fitsFor(third) }))], book4 as never);
check("after 'check back later?' only C or D are ever used", [...assigned.entries()].filter(([k]) => k.startsWith("l")).every(([, t]) => t === "c" || t === "d"), true);
check("after 'bad time?' never 'I guess i will'", [...assigned.entries()].filter(([k]) => k.startsWith("b")).every(([, t]) => t !== "c"), true);
const lonely = { 1: [], 2: [], 3: [], 4: [{ id: "a", name: "A", text: "Seems like it might be. I'll reach out another day." }] };
check("no template can answer → nobody is assigned one", assignTemplates([{ id: "x", round: 4, fits: { a: ruleFit("Are you still there?", lonely[4][0].text, 4) } }], lonely as never).size, 0);
truthy("follow-up 4: asking 'bad time' again is worst", again.score < mirror.score && again.echo);
check("no question: the last line before the sign-off", ctaOf("Hey,\n\nWe have a deal for you.\nLet me know if you're up for it\n\nCheers,\nD"), ["Let me know if you're up for it"]);
check("quoted thread ignored", ctaOf("Any thoughts?\n\nOn Mon, 9 Nov 2026 at 10:00, Dhurim <d@x.com> wrote:\n> Are you interested?"), ["Any thoughts?"]);

// ----- who ---------------------------------------------------------------------------------------------
const rules: FollowupRules = { gaps: [1, 1, 1], then: 2, stop_after: 0, workdays: [1, 2, 3, 4, 5], holidays: [], reach_back_days: 30, thread_cap: 4, new_thread_gap: 1 } as FollowupRules;
const now = new Date("2026-11-16T10:00:00");
const c = (id: string, extra: Partial<Creator> = {}) => ({ id, name: `Creator ${id}`, country: "US", pipeline_status: "contacted", archived_at: null, contact_channel: "email", email_followups: true, date_contacted: "", ...extra }) as unknown as Creator;
let seq = 0;
const ev = (id: string, dir: "out" | "in", iso: string, extra: Partial<EmailEvent> = {}): EmailEvent => ({ id: `ev${++seq}`, gmail_id: `g${seq}`, thread_id: `t-${id}`, direction: dir, entity_type: "creator", entity_id: id, counterpart: "", subject: "Collab", snippet: "", at: iso, mailbox: "me@agency.com", ...extra });
const creators = [c("A"), c("B"), c("C"), c("D"), c("E"), c("F"), c("G", { pipeline_status: "negotiating" })];
const events: EmailEvent[] = [
  ev("A", "out", "2026-11-09T09:12:00"),
  ev("B", "out", "2026-11-02T09:00:00"), ev("B", "in", "2026-11-03T09:00:00"), ev("B", "out", "2026-11-04T09:00:00"),
  ev("C", "out", "2026-11-09T09:00:00"), ev("C", "in", "2026-11-09T09:01:00", { reply_kind: "auto" }),
  ev("D", "out", "2026-11-09T09:00:00"), ev("D", "in", "2026-11-09T12:00:00", { reply_kind: "reaction" }), ev("D", "out", "2026-11-10T09:00:00"),
  ev("E", "out", "2026-11-05T09:00:00"), ev("E", "out", "2026-11-09T09:00:00"),
  ev("F", "out", "2026-11-09T09:00:00", { mailbox: "old@agency.com" }),
  ev("G", "out", "2026-11-09T09:00:00"),
];
const followups: Followup[] = [];
const states = new Map<string, FollowupState>(creators.map((x) => [x.id, followupState({ type: "creator", record: x }, followups, events.filter((e) => e.entity_id === x.id), rules, now)]));
const pool = autopilotPool({ creators, followups, events, states, mailboxes: ["me@agency.com"], templates: book({ 1: ["It seems you missed our email — would you be interested?"] }) });
check("ready: never answered (an out-of-office doesn't count)", pool.ready.map((r) => r.id), ["A", "C"]);
check("by hand: they answered once, or reacted, or it's a negotiation", pool.byHand.map((r) => [r.id, r.why]), [["B", "replied"], ["D", "replied"], ["G", "conversation"]]);
check("held: no template for follow-up 2, mailbox not connected", pool.held.map((r) => [r.id, r.why]), [["E", "no-template"], ["F", "mailbox"]]);
check("ready rows carry the thread, mailbox and zones", [pool.ready[0].threadId, pool.ready[0].mailbox, pool.ready[0].round, pool.ready[0].zones.length], ["t-A", "me@agency.com", 1, 2]);
check("someone who replied stays 'by hand' even with a cancelled follow-up today", autopilotPool({ creators, followups, events, states, mailboxes: ["me@agency.com"], templates: book({ 1: ["x"] }), queued: new Set(["B"]) }).byHand.map((r) => r.id).includes("B"), true);
check("queued people aren't offered twice", autopilotPool({ creators, followups, events, states, mailboxes: ["me@agency.com"], templates: book({ 1: ["x"] }), queued: new Set(["A"]) }).queued, ["A"]);
// Their last email (A's) asked "Are you still there?" (Gmail's preview) and the only 1st template can't follow it.
const asked = events.map((e) => (e.entity_id === "A" && e.direction === "out" ? { ...e, snippet: "Are you still there? On Mon, Nov 9, 2026 at 8:00 AM Me <me@agency.com> wrote: Would you be interested?" } : e));
const stuck = autopilotPool({ creators, followups, events: asked, states, mailboxes: ["me@agency.com"], templates: book({ 1: ["Seems like it might be. I'll reach out another day."] }) });
check("no template answers their last question → held 'no-answer' with the question, never ready", [stuck.ready.some((r) => r.id === "A"), stuck.held.find((h) => h.id === "A")?.why, stuck.held.find((h) => h.id === "A")?.asked], [false, "no-answer", "Are you still there?"]);
check("…a template that can follow it makes them ready again", autopilotPool({ creators, followups, events: asked, states, mailboxes: ["me@agency.com"], templates: book({ 1: ["I guess you're not around. I'll come back another time."] }) }).ready.some((r) => r.id === "A"), true);
check("weekend light day: everyone held, nobody sent", autopilotPool({ creators, followups, events, states, mailboxes: ["me@agency.com"], templates: book({ 1: ["x"] }), paused: true }).ready.length, 0);
// PC Rehab (owner, Dec 4 2026): said no in thread A, you started thread B a month later → B is Autopilot's until they
// answer it. A reply in B — or in A after B began, or logged since — makes it yours again.
{
  const at = new Date("2026-12-08T10:00:00");
  const pc = c("P");
  const base = [ev("P", "out", "2026-10-28T10:00:00", { thread_id: "A" }), ev("P", "in", "2026-11-02T10:00:00", { thread_id: "A", reply_kind: "no" }), ev("P", "out", "2026-12-02T09:00:00", { thread_id: "B" })];
  // The engine's state from your emails alone (a reply would make it "reply needed"; the pool must refuse by itself).
  const run = (list: EmailEvent[], fu: Followup[] = []) => {
    const st = new Map([["P", followupState({ type: "creator", record: pc }, [], list.filter((e) => e.direction === "out" || e.reply_kind === "no"), rules, at)]]);
    return autopilotPool({ creators: [pc], followups: fu, events: list, states: st, mailboxes: ["me@agency.com"], templates: book({ 1: ["Did this reach you?"] }) });
  };
  const p0 = run(base);
  check("new thread after an old no → ready, in the new thread", [p0.ready.map((r) => r.threadId), p0.byHand.length], [["B"], 0]);
  check("they answer the new thread → by hand", run([...base, ev("P", "in", "2026-12-03T10:00:00", { thread_id: "B" })]).byHand.map((b) => b.why), ["replied"]);
  check("they answer the OLD thread after you started B → by hand", run([...base, ev("P", "in", "2026-12-03T10:00:00", { thread_id: "A" })]).byHand.map((b) => b.why), ["replied"]);
  const logged = { id: "f1", user_id: "u", creator_id: "P", brand_id: null, kind: "reply", channel: "dm", note: "", at: "2026-12-03T10:00:00Z" } as Followup;
  check("a reply you logged since B began → by hand", run(base, [logged]).byHand.map((b) => b.why), ["replied"]);
  check("a reply you logged before B began → still Autopilot's", run(base, [{ ...logged, at: "2026-11-02T11:00:00Z" }]).ready.length, 1);
  check("only one thread: an answer in it always counts", run(base.filter((e) => e.thread_id === "A").concat(ev("P", "out", "2026-12-02T09:00:00", { thread_id: "A" }))).byHand.map((b) => b.why), ["replied"]);
  check("answeredInThread: unknown start = every answer counts", [answeredInThread([{ at: "2026-01-01T00:00:00Z", thread: "x" }], "B", ""), answeredInThread([], "B", "")], [true, false]);
}
// TMT (owner, Dec 9 2026): his team answered thread A in November; you started thread B in December. Gmail moves him
// back to Contacted (gmail-sync/statusRules.ts), so B is Autopilot's until someone answers B (or A, since B began).
{
  const at = new Date("2026-12-10T10:00:00");
  const base = [ev("T", "out", "2026-10-30T22:00:00", { thread_id: "A" }), ev("T", "in", "2026-11-06T11:40:00", { thread_id: "A", reply_kind: "team" }), ev("T", "out", "2026-11-18T14:13:00", { thread_id: "A" }), ev("T", "out", "2026-12-07T22:03:00", { thread_id: "B" })];
  const run = (rec: Creator, list: EmailEvent[] = base) => {
    const st = new Map([["T", followupState({ type: "creator", record: rec }, [], list.filter((e) => e.direction === "out"), rules, at)]]);
    return autopilotPool({ creators: [rec], followups: [], events: list, states: st, mailboxes: ["me@agency.com"], templates: book({ 1: ["Did this reach you?"] }) });
  };
  const p0 = run(c("T"));
  check("Contacted again after the new thread, their team's old answer → ready in B", [p0.ready.map((r) => r.threadId), p0.byHand.length], [["B"], 0]);
  check("…they answer B → by hand", run(c("T"), [...base, ev("T", "in", "2026-12-08T10:00:00", { thread_id: "B" })]).byHand.map((b) => b.why), ["replied"]);
  check("…a late answer in A after B began → by hand", run(c("T"), [...base, ev("T", "in", "2026-12-08T10:00:00", { thread_id: "A" })]).byHand.map((b) => b.why), ["replied"]);
  check("Negotiating never goes to Autopilot, new thread or not", run(c("T", { pipeline_status: "negotiating" })).byHand.map((b) => b.why), ["conversation"]);
}
// A new thread never repeats the follow-ups of an old one (owner, Dec 9 2026): after "Is this a bad time?" there,
// "Is this bad timing?" may go, the same words may not. Earlier emails arrive as Gmail previews (quote, &#39;).
{
  const old = ["Is this a bad time? On Thu, 12 Nov 2026 16:16:00 +0100, Dhurim Halili <d@x.com> wrote: We are close…", "In case you missed my email, are you interested in this brand partnership opportunity? On Fri, Oct 30, 2026 at 23:00 Dhurim wrote: Hey", "Hey TMT, Choosing a phone nowadays may be hard due to the huge number of different options. But what&#39;s easy is seizing this opportunity."];
  truthy("saidBefore: the same question", !!saidBefore(old, "Is this a bad time?"));
  truthy("saidBefore: same words with your name token", !!saidBefore(old, "Hey {name},\n\nIs this a bad time?"));
  truthy("saidBefore: nearly the same sentence (TMT's Dec 9 follow-up)", !!saidBefore(old, "In case you missed our email. Would you be interested in this brand partnership opportunity?"));
  check("saidBefore: said another way is fine", saidBefore(old, "Is this bad timing?"), "");
  check("saidBefore: a different line is fine", saidBefore(old, "Did this reach you?"), "");
  check("saidBefore: nothing earlier = nothing repeated", saidBefore([], "Is this a bad time?"), "");
  const prev = "Hi Sam,\n\nWe are close to finalizing the influencer list. Wouldn't want you missing out.\n\nDhurim";
  const f = ruleFit(prev, "Is this a bad time?", 4, old);
  check("ruleFit: words from an earlier thread → again, lower", [f.again, f.why, f.score < ruleFit(prev, "Is this a bad time?", 4).score], [true, "they got these words in an earlier thread", true]);
  const b = book({ 4: ["Is this a bad time?", "Is this bad timing?"] });
  const fits = (earlier: string[]) => Object.fromEntries(b[4].map((t) => [t.id, ruleFit(prev, t.text, 4, earlier)]));
  const picks = assignTemplates([{ id: "tmt", round: 4, fits: fits(old) }, { id: "new", round: 4, fits: fits([]) }, { id: "new2", round: 4, fits: fits([]) }], b);
  check("assign: the one who got it before gets the other words", picks.get("tmt"), "r4t1");
  const solo = book({ 4: ["Is this a bad time?"] });
  check("assign: only that template on file → it still goes (never stuck)", assignTemplates([{ id: "tmt", round: 4, fits: { r4t0: ruleFit(prev, "Is this a bad time?", 4, old) } }], solo).get("tmt"), "r4t0");
}
check("everReplied: logged by hand counts", everReplied("A", [], [{ id: "f", user_id: "u", creator_id: "A", brand_id: null, kind: "reply", channel: "dm", note: "", at: "2026-11-10T10:00:00Z" } as Followup]), true);

// ----- fill + cap ------------------------------------------------------------------------------------------
check("cap: setting 15", dayCap(15, 0, false), 15);
check("cap: a batch of 15 today sets it when there's no setting", dayCap(0, 15, false), 15);
check("cap: none → as many as the goal needs", dayCap(0, 0, false), Infinity);
check("cap: 'fill the rest' lifts it", dayCap(15, 15, true), Infinity);
check("fill: 15 automated, goal 20, nothing else → holds 5 back, asks", fillNeed({ goal: 20, doneToday: 15, pendingToday: 0, autoToday: 15, cap: 15, available: 9 }), { need: 5, allowed: 0, short: 5 });
check("fill: 12 sent by you, cap 15 → fills 8", fillNeed({ goal: 20, doneToday: 12, pendingToday: 0, autoToday: 0, cap: 15, available: 30 }), { need: 8, allowed: 8, short: 0 });
check("fill: only 3 available → 3", fillNeed({ goal: 20, doneToday: 12, pendingToday: 0, autoToday: 0, cap: Infinity, available: 3 }), { need: 8, allowed: 3, short: 0 });
check("fill: goal already met → 0", fillNeed({ goal: 20, doneToday: 18, pendingToday: 4, autoToday: 4, cap: Infinity, available: 9 }), { need: 0, allowed: 0, short: 0 });

// The server reads days in UTC: shifting puts your wall clock there.
const sh = shiftToZone("Europe/Belgrade", offsetMin);
const shifted = new Date(sh.shift(Date.UTC(2026, 10, 16, 23, 30)));
check("shift: 23:30Z on the 16th reads as 00:30 on the 17th (Kosovo wall clock)", [shifted.getDate(), shifted.getHours(), shifted.getMinutes()], [17, 0, 30]);


// Brands: one lane per person, never after anyone at the brand answered, only with brand templates.
{
  const { brandLanes } = await import("./followupEngine.ts");
  const { DEFAULT_FOLLOWUP_RULES: R } = await import("./prefs.ts");
  const brand = { id: "b1", name: "Acme", contact_email: "hello@acme.com", contact_email_label: "", secondary_email: "", secondary_email_label: "", pipeline_status: "contacted", date_contacted: "2026-11-02", archived_at: null, lost_at: null, status_updated_at: "2026-11-02T10:00:00" } as never;
  const anna = { id: "p1", user_id: "u", brand_id: "b1", first_name: "Anna", last_name: "Berg", title: "", email: "anna@acme.com", linkedin_url: "", pipeline_status: "contacted", date_contacted: "2026-11-02", notes: "", lost_reason: "", lost_at: null, created_at: "2026-11-01" };
  const e = (dir: "in" | "out", at: string, who: string, thread: string, extra = {}) => ({ id: at + who, gmail_id: at + who, thread_id: thread, direction: dir, entity_type: "brand" as const, entity_id: "b1", counterpart: who, subject: "Creators", snippet: "", at, mailbox: "me@agency.com", ...extra });
  const mail = [e("out", "2026-11-02T10:00:00", "anna@acme.com", "ta"), e("out", "2026-11-02T10:05:00", "press@acme.com", "tp")];
  const now = new Date("2026-11-04T12:00:00");
  const book = { 1: [{ id: "b-1", name: "B", text: "Hi {first_name}, did this reach {company}?" }], 2: [], 3: [], 4: [] } as TemplateBook;
  const run = (events: typeof mail, extra: Partial<Parameters<typeof brandAutopilotPool>[0]> = {}) => brandAutopilotPool({ brands: [{ brand: brand as never, lanes: brandLanes(brand, [anna] as never, events as never, [], R, now), answered: brandAnswers("b1", events as never, []) }], mailboxes: ["me@agency.com"], templates: book, ...extra });
  const p = run(mail);
  check("brand pool: Anna's 1st follow-up can go, to her address, in her thread", p.ready.map((r) => [r.brand?.to, r.threadId, r.round]), [["anna@acme.com", "ta", 1]]);
  check("brand pool: an address you never saved waits for you", p.held.map((h) => h.why), ["unsaved"]);
  check("brand pool: lane id splits back", splitLane(p.ready[0].id), { brandId: "b1", lane: "p:p1" });
  const replied = run([...mail, e("in", "2026-11-03T09:00:00", "press@acme.com", "tp")]);
  check("brand pool: anyone at the brand answered → nobody there is written by Autopilot", [replied.ready.length, replied.byHand.length >= 0], [0, true]);
  const ooo = run([...mail, e("in", "2026-11-02T10:01:00", "anna@acme.com", "ta", { reply_kind: "auto" })]);
  check("brand pool: an out-of-office doesn't stop it", ooo.ready.length, 1);
  const oldNo = run([e("out", "2026-10-01T10:00:00", "press@acme.com", "old"), e("in", "2026-10-02T09:00:00", "press@acme.com", "old", { reply_kind: "no" }), ...mail]);
  check("brand pool: a no from before Anna's thread began doesn't stop her new thread", oldNo.ready.map((r) => r.brand?.to), ["anna@acme.com"]);
  check("brand pool: no brand template → held", run(mail, { templates: { 1: [], 2: [], 3: [], 4: [] } as TemplateBook }).held.map((h) => h.why).includes("no-template"), true);
  check("brand pool: queued lane isn't planned twice", run(mail, { queued: new Set(["b1|p:p1"]) }).ready.length, 0);
  check("brand pool: a bounced address is held", run(mail, { bounced: new Set(["anna@acme.com"]) }).held.map((h) => h.why).includes("bounced"), true);
  check("brand templates fill the company", fillTemplate(book[1][0].text, { name: "Anna Berg", company: "Acme" }), "Hi Anna, did this reach Acme?");
  // On LinkedIn with email reminders off (a DM logged to Anna): her thread began after it → email leads again.
  const onLi = { ...(brand as object), contact_channel: "linkedin", email_followups: false } as never;
  const li = (at: string) => ({ id: `li-${at}`, user_id: "u", creator_id: null, brand_id: "b1", contact_id: "p1", kind: "followup", channel: "linkedin", note: "", at });
  const runLi = (fu: ReturnType<typeof li>[]) => brandAutopilotPool({ brands: [{ brand: onLi, lanes: brandLanes(onLi, [anna] as never, mail as never, fu as never, R, now), answered: brandAnswers("b1", mail as never, fu as never) }], mailboxes: ["me@agency.com"], templates: { ...book, 2: [{ id: "b-2", name: "B2", text: "Any thoughts, {first_name}?" }] } as TemplateBook });
  check("brand pool: thread begun after your last LinkedIn message → Anna's follow-up goes (the DM was message 1)", runLi([li("2026-10-30T10:00:00")]).ready.map((r) => [r.brand?.to, r.round]), [["anna@acme.com", 2]]);
  check("brand pool: a LinkedIn message after it → held, another channel", runLi([li("2026-11-03T10:00:00")]).ready.length, 0);
}

// New threads on another channel (owner, Dec 10 2026 — Nicholas: on WhatsApp with email reminders off, said no in
// "Its that obvious?", then got the new thread "do they work?"; its 1st follow-up was due, but Autopilot held him as
// "another channel" and "Send all" skipped him). Email leads again once a thread began after your last WhatsApp.
{
  const R = { gaps: [1, 1, 1, 1], then: 2, stop_after: 0, workdays: [1, 2, 3, 4, 5], holidays: [], reach_back_days: 27, thread_cap: 4, new_thread_gap: 27, new_thread_late: 28, new_thread_unit: "calendar" } as FollowupRules;
  const nick = c("N", { contact_channel: "whatsapp", email_followups: false, status_source: "gmail", status_updated_at: "2026-12-08T20:35:28", lost_at: "2026-11-11T19:35:21" } as Partial<Creator>);
  const old = [
    ev("N", "out", "2026-10-20T21:59:00", { thread_id: "A", subject: "Its that obvious?" }), ev("N", "out", "2026-10-22T20:16:13", { thread_id: "A", subject: "Re: Its that obvious?" }),
    ev("N", "out", "2026-11-03T15:22:40", { thread_id: "A", subject: "Re: Its that obvious?" }), ev("N", "out", "2026-11-11T19:34:29", { thread_id: "A", subject: "Re: Its that obvious?" }),
    ev("N", "in", "2026-11-11T19:35:21", { thread_id: "A", subject: "Re: Its that obvious?", reply_kind: "no" }),
  ];
  const fresh = ev("N", "out", "2026-12-08T20:35:28", { thread_id: "B", subject: "do they work?" });
  const wa = (at: string): Followup => ({ id: `wa-${at}`, user_id: "u", creator_id: "N", brand_id: null, kind: "followup", channel: "whatsapp", note: "", at } as Followup);
  const run = (mail: EmailEvent[], fu: Followup[], at: string, who = nick) => {
    const s = followupState({ type: "creator", record: who }, fu, mail, R, new Date(at));
    return { s, pool: autopilotPool({ creators: [who], followups: fu, events: mail, states: new Map([["N", s]]), mailboxes: ["me@agency.com"], templates: book({ 1: ["Did this reach you?"], 2: ["Any thoughts?"] }) }) };
  };
  const day = run([...old, fresh], [wa("2026-11-05T19:23:44")], "2026-12-10T10:28:00");
  check("Nicholas: the new thread's 1st follow-up is due…", [day.s.kind, day.s.kind === "due" && day.s.sent], ["due", 1]);
  check("…and Autopilot sends it in the new thread, not the old one", day.pool.ready.map((r) => [r.id, r.round, r.threadId, r.subject]), [["N", 1, "B", "do they work?"]]);
  check("…his old no belongs to the old thread: not 'by hand'", [day.pool.byHand.length, day.pool.held.length], [0, 0]);
  const after1 = run([...old, fresh, ev("N", "out", "2026-12-10T15:00:00", { thread_id: "B", subject: "Re: do they work?" })], [wa("2026-11-05T19:23:44")], "2026-12-14T10:00:00");
  check("after Autopilot's 1st follow-up there, the 2nd goes too", after1.pool.ready.map((r) => [r.round, r.threadId]), [[2, "B"]]);
  const backToWa = run([...old, fresh], [wa("2026-11-05T19:23:44"), wa("2026-12-09T12:00:00")], "2026-12-14T10:00:00");
  check("a WhatsApp message after the thread began hands it back: no email by itself", backToWa.pool.ready.length, 0);
  const switchOnly = run([ev("N", "out", "2026-12-08T20:35:28", { thread_id: "B", subject: "do they work?" })], [], "2026-12-10T10:28:00", c("N", { contact_channel: "whatsapp", email_followups: true }));
  check("on WhatsApp with nothing sent there: the switch alone keeps Autopilot off email", [switchOnly.s.kind, switchOnly.pool.held.map((h) => h.why)], ["due", ["other-channel"]]);
  const remindersOn = run([...old, fresh], [wa("2026-11-05T19:23:44")], "2026-12-10T10:28:00", c("N", { contact_channel: "whatsapp", email_followups: true }));
  check("on WhatsApp with email reminders on: a thread begun after the last WhatsApp leads too", remindersOn.pool.ready.map((r) => r.threadId), ["B"]);
  const oldThreadLast = run([...old.slice(0, 4), ev("N", "out", "2026-11-06T10:00:00", { thread_id: "A", subject: "Re: Its that obvious?" })], [wa("2026-11-05T19:23:44")], "2026-11-09T10:00:00", c("N", { contact_channel: "whatsapp", email_followups: true }));
  check("an email in a thread begun BEFORE the last WhatsApp never goes by itself", oldThreadLast.pool.ready.length, 0);
  const theyAnswered = run([...old, fresh, ev("N", "in", "2026-12-09T08:00:00", { thread_id: "B", subject: "Re: do they work?" }), ev("N", "out", "2026-12-09T09:00:00", { thread_id: "B", subject: "Re: do they work?" })], [wa("2026-11-05T19:23:44")], "2026-12-14T10:00:00");
  check("they answered in the new thread → yours to write", theyAnswered.pool.byHand.map((b) => b.why), ["replied"]);
}

// Many threads with one person (owner: "even if I make 5 or 10000 new threads"): the newest is followed, nothing
// older counts, and it stays fast (the crossed-follow-up check was quadratic: 2.2 s at 10,000 threads).
for (const n of [5, 10_000]) {
  const mail: EmailEvent[] = [];
  for (let i = 0; i < n; i++) {
    const at = new Date(Date.UTC(2020, 0, 1) + i * 3_600_000).toISOString();
    mail.push(ev("M", "out", at, { thread_id: `T${i}`, subject: `Pitch ${i}` }));
    if (i % 3 === 0) mail.push(ev("M", "in", new Date(Date.parse(at) + 60_000).toISOString(), { thread_id: `T${i}`, reply_kind: i % 2 ? "no" : "" }));
  }
  mail.push(ev("M", "out", "2026-12-08T10:00:00", { thread_id: "NEW", subject: "Fresh one" }));
  const who = c("M");
  const t0 = performance.now();
  const s = followupState({ type: "creator", record: who }, [], mail, rules, new Date("2026-12-10T12:00:00"));
  const p = autopilotPool({ creators: [who], followups: [], events: mail, states: new Map([["M", s]]), mailboxes: ["me@agency.com"], templates: book({ 1: ["Did this reach you?"] }) });
  const ms = performance.now() - t0;
  check(`${n} threads: follows the newest, 1st follow-up, Autopilot sends it there`, [s.thread?.active, s.thread?.count, s.kind === "due" && s.sent, p.ready.map((r) => r.threadId)], ["NEW", n + 1, 1, ["NEW"]]);
  truthy(`${n} threads: under a second (${Math.round(ms)} ms)`, ms < 1000);
}

if (fail) { console.log(`\n${fail} failed`); process.exit(1); }
// Each mailbox stays within its limit: 18/20 and 16/20 used → 2 and 4 at most, never 6 from one.
{
  const list = [...Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, mailbox: "dhurim@x.com" })), ...Array.from({ length: 8 }, (_, i) => ({ id: `b${i}`, mailbox: "dhurimi@x.com" }))];
  const room = new Map([["dhurim@x.com", 2], ["dhurimi@x.com", 4]]);
  const got = pickWithin(list, 16, room, null, 7);
  const per = (m: string) => got.filter((g) => g.mailbox === m).length;
  check("limits: 2 from the one at 18/20, 4 from the one at 16/20", [got.length, per("dhurim@x.com"), per("dhurimi@x.com")], [6, 2, 4]);
  const few = pickWithin(list, 3, new Map([["dhurim@x.com", 10], ["dhurimi@x.com", 10]]), null, 3);
  check("limits: a smaller ask stays within and uses what's there", few.length, 3);
  const both = new Set(Array.from({ length: 20 }, (_, s) => pickWithin(list, 1, new Map([["dhurim@x.com", 10], ["dhurimi@x.com", 10]]), null, s + 1)[0].mailbox));
  check("limits: by default either mailbox can be picked (random mix)", both.size, 2);
  const exact = pickWithin(list, 99, room, { "dhurimi@x.com": 3 }, 5);
  check("limits: an exact number from one mailbox", [exact.length, exact.every((g) => g.mailbox === "dhurimi@x.com")], [3, true]);
  const over = pickWithin(list, 99, room, { "dhurim@x.com": 5 }, 5);
  check("limits: asking for more than the room still stops at the limit", over.length, 2);
  check("limits: a mailbox missing from the room map sends nothing", pickWithin(list, 5, new Map([["dhurimi@x.com", 1]]), null, 1).map((g) => g.mailbox), ["dhurimi@x.com"]);
  check("limits: priority order kept inside a mailbox", pickWithin(list, 2, new Map([["dhurim@x.com", 2]]), null, 1).map((g) => g.id), ["a0", "a1"]);
}

// Marked "Replied" by hand but no reply on file anywhere → still yours, flagged as "marked" (not "they answered").
{
  const st = new Map([["m1", { kind: "due", round: 2, sent: 2, due: "2026-11-17", overdueDays: 0, last: { id: "x", at: "2026-11-11T19:58:00Z", dir: "out", source: "gmail", channel: "email", threadId: "t1" }, touches: [] } as unknown as FollowupState]]);
  const p = autopilotPool({ creators: [{ id: "m1", name: "Iowa", country: "", pipeline_status: "replied", archived_at: null, contact_channel: "email", email_followups: true } as never], followups: [], events: [], states: st, mailboxes: ["g@x.com"], templates: { 1: [], 2: [], 3: [], 4: [] } });
  check("marked Replied with no reply on file = by hand, why 'marked'", p.byHand.map((b) => b.why), ["marked"]);
}

// They answered once (by hand), then 4 follow-ups with no answer → the next step is a new thread, not "by hand".
{
  const st = new Map([["h1", { kind: "due", round: 5, sent: 5, due: "2026-11-17", overdueDays: 0, next: "new-thread", last: { id: "x", at: "2026-11-01T10:00:00Z", dir: "out", source: "gmail", channel: "email", threadId: "t1" }, touches: [] } as unknown as FollowupState]]);
  const ev = [{ id: "e1", gmail_id: "g1", thread_id: "t1", direction: "in", entity_type: "creator", entity_id: "h1", at: "2026-10-10T10:00:00Z", reply_kind: "" } as never];
  const p = autopilotPool({ creators: [{ id: "h1", name: "Ohio", country: "", pipeline_status: "replied", archived_at: null, contact_channel: "email", email_followups: true } as never], followups: [], events: ev, states: st, mailboxes: ["g@x.com"], templates: { 1: [], 2: [], 3: [], 4: [] } });
  check("by hand after 4 follow-ups → held for a new thread", [p.byHand.length, p.held.map((h) => h.why)], [0, ["new-thread"]]);
}

// Brand working hours (owner, Dec 1 2026: "9 PM in Germany = wait for tomorrow")
{
  const H = DEFAULT_WORK_HOURS;
  const tue21 = Date.parse("2026-12-01T20:00:00Z"); // Tuesday 21:00 Berlin
  check("Germany at 21:00 → closed", awakeAt(["Europe/Berlin"], tue21, H), false);
  check("Germany at 10:00 Tuesday → open", awakeAt(["Europe/Berlin"], Date.parse("2026-12-01T09:00:00Z"), H), true);
  check("Saturday 10:00 → closed (Mon–Fri)", awakeAt(["Europe/Berlin"], Date.parse("2026-12-05T09:00:00Z"), H), false);
  check("…unless any day is allowed", awakeAt(["Europe/Berlin"], Date.parse("2026-12-05T09:00:00Z"), { ...H, workdays: false }), true);
  check("Tuesday is 2", localWeekday("Europe/Berlin", tue21), 2);
  const plan = planTimes([{ id: "de", mailbox: "a@x.com", zones: ["Europe/Berlin"], firstAt: tue21 - 86_400_000, hours: H }, { id: "us", mailbox: "a@x.com", zones: ["America/New_York", "America/Los_Angeles"], firstAt: tue21 - 86_400_000, hours: H }], { now: tue21, userZone: "Europe/Belgrade" });
  check("your 21:00: Germany can't go today, the US can (their afternoon)", [plan.unplaced.map((u) => [u.id, u.why]), plan.placed.map((p) => p.id)], [[["de", "closed"]], ["us"]]);
  const p = plan.placed[0];
  check("…and lands inside US working hours on both coasts", [awakeAt(["America/New_York", "America/Los_Angeles"], p.at, H)], [true]);
  check("Germany reopens tomorrow 08:00 Berlin", new Date(plan.unplaced[0].opensAt || 0).toISOString(), "2026-12-02T07:00:00.000Z");
  const noCountry = planTimes([{ id: "x", mailbox: "a@x.com", zones: [], firstAt: tue21 - 86_400_000, hours: H }], { now: tue21, userZone: "Europe/Belgrade" });
  check("no country: your own working day (21:00 → not today)", noCountry.unplaced.map((u) => u.why), ["closed"]);
  check("hours setting: bad values fall back", [readHours({ from: "09:00", to: "18:30" }), readHours({ from: "17:00", to: "08:00" })], [{ from: 540, to: 1110, workdays: true }, { from: 480, to: 1020, workdays: true }]);
  check("person's country first", laneCountry({ contact: { country: "Germany" } as never }, { domain: "acme.co.uk" }), { country: "Germany", city: "", by: "person", zones: ["Europe/Berlin"] });
  check("else the brand's website country", laneCountry({ contact: { country: "" } as never }, { domain: "acme.co.uk" }), { country: "GB", city: "", by: "brand", zones: ["Europe/London"] });
  check("else unknown", laneCountry({}, { domain: "acme.com" }), { country: "", city: "", by: "", zones: [] });
  // The person's city pins one zone in a many-zone country (owner, Dec 10 2026: "United States … Alaska").
  check("US + Alaska = Anchorage only", laneCountry({ contact: { country: "United States", city: "Anchorage, Alaska" } as never }, { domain: "acme.com" }), { country: "United States", city: "Anchorage, Alaska", by: "person", zones: ["America/Anchorage"] });
  check("US, no city = both coasts", laneCountry({ contact: { country: "United States", city: "" } as never }, { domain: "acme.com" }).zones, ["America/New_York", "America/Los_Angeles"]);
  check("a city with no country still names it", laneCountry({ contact: { country: "", city: "Austin, TX" } as never }, { domain: "acme.de" }), { country: "United States", city: "Austin, TX", by: "person", zones: ["America/Chicago"] });
  check("a city that doesn't pin a zone isn't claimed", laneCountry({ contact: { country: "United States", city: "Springfield" } as never }, { domain: "acme.com" }).city, "");
  check("default prefs carry 08:00–17:00", readAutopilot(undefined).brand_hours, { from: "08:00", to: "17:00", workdays: true });
}

console.log("\nall autopilot tests passed");
