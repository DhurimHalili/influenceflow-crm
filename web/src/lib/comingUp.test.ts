// Run (from web/): node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/comingUp.test.ts
// Also run with TZ=America/Los_Angeles and TZ=Asia/Tokyo: every day here is a LOCAL day.
import type { Brand, BrandContact, Creator, EmailEvent } from "../types";
import { chaseList, rulesFrom } from "./followupEngine";
import { comingUp, firstAt, soonWhat } from "./comingUp";
import { dayKey } from "./days";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
let n = 0;
const ev = (dir: "in" | "out", at: string, extra: Partial<EmailEvent> = {}): EmailEvent => ({ id: `e${++n}`, gmail_id: `g${n}`, thread_id: `t-${extra.entity_id || "c1"}`, direction: dir, entity_type: "creator", entity_id: "c1", counterpart: "sam@x.com", subject: "Hello", snippet: "", at, mailbox: "me@agency.com", ...extra });
const creator = (id: string, extra: Partial<Creator> = {}) => ({ id, name: `Creator ${id}`, pipeline_status: "contacted", date_contacted: "2026-12-01", archived_at: null, ...extra }) as unknown as Creator;
// Same time, every day counts (owner's brand rule: "24 h"), and the business-day default.
const everyDay = rulesFrom({ gaps: [1, 1, 1, 1], then: 1, gap_unit: "calendar", gap_days_off: true });
const workdaysOnly = rulesFrom({ gaps: [1, 1, 1, 1], then: 1, gap_unit: "calendar" });
const business = rulesFrom({ gaps: [1, 1, 1, 1], then: 1 });
const opts = (nextDay: string, nextWord = "tomorrow") => ({ nextDay, nextWord });

// Thu Dec 10 2026, 3 AM: the brand emailed yesterday 5:12 PM isn't due yet — but it will be at 5:12 PM today.
{
  const now = new Date("2026-12-10T03:00:00");
  const mail = [ev("out", "2026-12-09T17:12:00")];
  const list = chaseList([creator("c1")], [], [], mail, everyDay, now);
  check("3 AM: nothing due now", list[0].state.kind, "waiting");
  const soon = comingUp(list, now, opts("2026-12-11"));
  check("…but it comes due later today, at 5:12 PM", soon.later.map((s) => [s.id, s.timed, new Date(s.at).getHours(), new Date(s.at).getMinutes()]), [["c1", true, 17, 12]]);
  check("…and the lists wake at that minute", soon.wake, new Date("2026-12-10T17:12:00").getTime());
  check("…which follow-up it is", soonWhat(soon.later[0]), "your 1st follow-up");
  check("…not tomorrow's", soon.next.length, 0);
  check("…the record ids for the chip", [...soon.laterIds], ["c1"]);
  // 5:13 PM: it is due — "Follow up now", not "later today".
  const after = new Date("2026-12-10T17:13:00");
  const l2 = chaseList([creator("c1")], [], [], mail, everyDay, after);
  check("5:13 PM: due now", l2[0].state.kind, "due");
  check("5:13 PM: gone from later today", comingUp(l2, after, opts("2026-12-11")).later.length, 0);
  // At 5:11 PM the engine still says waiting; nothing past the minute is ever "later".
  check("5:11 PM: still later today", comingUp(chaseList([creator("c1")], [], [], mail, everyDay, new Date("2026-12-10T17:11:00")), new Date("2026-12-10T17:11:00"), opts("2026-12-11")).later.length, 1);
  // A stale list (worked out at 3 AM) read at 6 PM: never shown as "later" — the wake re-reads it.
  check("stale list after the minute: not later", comingUp(list, new Date("2026-12-10T18:00:00"), opts("2026-12-11")).later.length, 0);
}

// Emailed today at 10 AM → due tomorrow 10 AM: tomorrow's list, with its time.
{
  const now = new Date("2026-12-10T11:00:00");
  const list = chaseList([creator("c1")], [], [], [ev("out", "2026-12-10T10:00:00")], everyDay, now);
  const soon = comingUp(list, now, opts("2026-12-11"));
  check("emailed today: tomorrow, at 10 AM", soon.next.map((s) => [s.day, s.timed, new Date(s.at).getHours()]), [["2026-12-11", true, 10]]);
  check("…nothing later today", soon.later.length, 0);
  check("…wake is tomorrow 10 AM", soon.wake, new Date("2026-12-11T10:00:00").getTime());
}

// Saturday with every day counting (owner: "if today is Saturday it shows Sunday and today").
{
  const now = new Date("2026-12-12T08:00:00"); // Saturday
  const mail = [ev("out", "2026-12-11T20:00:00", { entity_id: "a" }), ev("out", "2026-12-12T07:30:00", { entity_id: "b" })];
  const list = chaseList([creator("a"), creator("b")], [], [], mail, everyDay, now);
  const soon = comingUp(list, now, opts("2026-12-13"));
  check("Saturday: Friday 8 PM's follow-up is later today (8 PM)", soon.later.map((s) => s.id), ["a"]);
  check("Saturday: this morning's is Sunday's", soon.next.map((s) => [s.id, s.day]), [["b", "2026-12-13"]]);
}

// Workdays only (days off don't count): Friday 8 PM + 1 → Monday 8 PM. On Friday the next follow-up day is Monday
// (weekend = no follow-ups): Monday's list holds it.
{
  const now = new Date("2026-12-11T21:00:00"); // Friday
  const list = chaseList([creator("c1")], [], [], [ev("out", "2026-12-11T20:00:00")], workdaysOnly, now);
  const soon = comingUp(list, now, opts("2026-12-14", "Monday"));
  check("Friday → Monday's list", soon.next.map((s) => [s.day, new Date(s.at).getHours()]), [["2026-12-14", 20]]);
  check("…and says Monday", soon.nextWord, "Monday");
  // Due Tuesday: not on Monday's list.
  const tue = chaseList([creator("c1")], [], [], [ev("out", "2026-12-14T09:00:00")], workdaysOnly, new Date("2026-12-14T10:00:00"));
  check("due after the next follow-up day: not listed", comingUp(tue, new Date("2026-12-14T10:00:00"), opts("2026-12-14", "today")).next.length, 0);
}

// Every day counts, but Saturday is a no-follow-up day: Friday's "next" = Monday's list holds Sat, Sun and Mon.
{
  const now = new Date("2026-12-11T12:00:00"); // Friday noon
  const mail = [ev("out", "2026-12-11T09:00:00", { entity_id: "sat" }), ev("out", "2026-12-12T09:00:00", { entity_id: "sun", scheduled: false }), ev("out", "2026-12-10T08:00:00", { entity_id: "fri" })];
  const list = chaseList([creator("sat"), creator("sun"), creator("fri")], [], [], mail, everyDay, now);
  const soon = comingUp(list, now, opts("2026-12-14", "Monday"));
  check("weekend paused: Sat and Sun due land on Monday's list", soon.next.map((s) => [s.id, s.day]), [["sat", "2026-12-12"], ["sun", "2026-12-13"]]);
  check("…Thursday's is due already, not coming", soon.later.length + soon.next.filter((s) => s.id === "fri").length, 0);
  // On the no-follow-up day itself nothing is "later": the parked list holds it.
  const sat = new Date("2026-12-12T08:00:00");
  check("paused day: later stays empty", comingUp(chaseList([creator("sat")], [], [], [ev("out", "2026-12-11T09:00:00", { entity_id: "sat" })], everyDay, sat), sat, { ...opts("2026-12-14", "Monday"), paused: true }).later.length, 0);
}

// Business days (owner, Dec 10 2026 — "influencers are on business days, why is it showing there?"): whole days,
// due from 00:00 and in "Follow up now" the moment the day starts — never in Coming up, today or tomorrow.
{
  const now = new Date("2026-12-10T09:00:00"); // Thursday; sent Wed → 1 business day in between → due Fri
  const list = chaseList([creator("c1")], [], [], [ev("out", "2026-12-09T15:00:00")], business, now);
  const soon = comingUp(list, now, opts("2026-12-11"));
  check("business: not on tomorrow's list", soon.next.length, 0);
  check("business: not later today either", soon.later.length, 0);
  check("business: no wake (whole days flip at midnight)", soon.wake, null);
  // Same person, same mail, every-day rules: shows (the rule is the difference, not the person).
  const daily = comingUp(chaseList([creator("c1")], [], [], [ev("out", "2026-12-09T15:00:00")], everyDay, now), now, opts("2026-12-11"));
  check("every-day rules: the same email shows at 3 PM today", daily.later.map((s) => new Date(s.at).getHours()), [15]);
  check("firstAt: one record, one moment", [...firstAt(daily.later).values()].length, 1);
}

// Scheduled in Gmail: your follow-up is done, nothing coming. Archived / won / snoozed: never.
{
  const now = new Date("2026-12-10T09:00:00");
  const sched = chaseList([creator("c1")], [], [], [ev("out", "2026-12-09T15:00:00"), ev("out", "2026-12-10T15:00:00", { scheduled: true })], everyDay, now);
  check("scheduled follow-up: nothing coming", [comingUp(sched, now, opts("2026-12-11")).later.length, comingUp(sched, now, opts("2026-12-11")).next.length], [0, 0]);
  const won = chaseList([creator("c1", { pipeline_status: "signed" })], [], [], [ev("out", "2026-12-09T15:00:00")], everyDay, now);
  check("signed: nothing coming", comingUp(won, now, opts("2026-12-11")).later.length, 0);
  const snoozed = chaseList([creator("c1", { followup_snooze_until: "2026-12-20" } as Partial<Creator>)], [], [], [ev("out", "2026-12-09T15:00:00")], everyDay, now);
  check("snoozed: nothing coming", comingUp(snoozed, now, opts("2026-12-11")).later.length, 0);
  const benched = chaseList([creator("c1", { benched_at: "2026-12-01" } as Partial<Creator>)], [], [], [ev("out", "2026-12-09T15:00:00")], everyDay, now);
  check("on the Bench: nothing coming", comingUp(benched, now, opts("2026-12-11")).later.length, 0);
}

// After the 4th follow-up: the new-thread window opens tomorrow → "a new thread" on tomorrow's list.
{
  const r = rulesFrom({ gaps: [1, 1, 1, 1], then: 1, gap_unit: "calendar", gap_days_off: true, new_thread_gap: 14, new_thread_late: 21, new_thread_unit: "calendar" });
  const mail = ["2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-27"].map((d) => ev("out", `${d}T10:00:00`));
  const now = new Date("2026-12-10T09:00:00"); // the last follow-up Nov 27 + 14 days = Dec 11
  const soon = comingUp(chaseList([creator("c1")], [], [], mail, r, now), now, opts("2026-12-11"));
  check("a new thread is a whole day: not in Coming up", [soon.later.length, soon.next.length], [0, 0]);
  check("…words still there for old links", soonWhat({ act: "thread", nth: 0 }), "a new thread");
}

// Said no: the try-again opens tomorrow.
{
  const now = new Date("2026-12-10T09:00:00");
  const c = creator("c1", { pipeline_status: "denied", lost_at: "2026-11-11T10:00:00" } as Partial<Creator>);
  const soon = comingUp(chaseList([c], [], [], [ev("out", "2026-11-01T10:00:00")], rulesFrom({ reach_back_days: 30 }), now), now, opts("2026-12-11"));
  check("a try-again is a whole day: not in Coming up", [soon.later.length, soon.next.length], [0, 0]);
}

// A brand: each person has their own clock — Rina at 5:12 PM today, Jenna tomorrow; the brand shows on both lists.
{
  const brand = { id: "b1", name: "CookUnity", pipeline_status: "contacted", date_contacted: "2026-12-09", archived_at: null, lost_at: null, status_updated_at: "2026-12-09T10:00:00" } as unknown as Brand;
  const person = (id: string, email: string, first: string, last: string): BrandContact => ({ id, user_id: "u", brand_id: "b1", first_name: first, last_name: last, title: "", email, linkedin_url: "", pipeline_status: "contacted", date_contacted: "2026-12-09", notes: "", lost_reason: "", lost_at: null, created_at: "2026-12-01" });
  const rina = person("p1", "rina@cookunity.com", "Rina", "Nagashima"), jenna = person("p2", "jenna@cookunity.com", "Jenna", "Moreno");
  const be = (at: string, who: string, thread: string, extra: Partial<EmailEvent> = {}) => ev("out", at, { entity_type: "brand", entity_id: "b1", counterpart: who, thread_id: thread, ...extra });
  const now = new Date("2026-12-10T03:00:00");
  const list = chaseList([], [brand], [], [be("2026-12-09T17:12:00", "rina@cookunity.com", "ta"), be("2026-12-10T02:30:00", "jenna@cookunity.com", "tb")], everyDay, now, everyDay, [rina, jenna]);
  const soon = comingUp(list, now, opts("2026-12-11"));
  check("brand: Rina later today, by name", soon.later.map((s) => [s.name, s.who]), [["CookUnity", "Rina Nagashima"]]);
  check("brand: Jenna's 2:30 AM email is tomorrow's", soon.next.map((s) => [s.who, s.day]), [["Jenna Moreno", "2026-12-11"]]);
  check("brand: the brand's own state is Rina's timed wait", list[0].state.kind === "waiting" && !!list[0].state.at && list[0].state.who, "Rina Nagashima");
  // Rina answered: Jenna is covered (someone there answered) — no follow-up coming for her.
  const replied = chaseList([], [brand], [], [be("2026-12-09T17:12:00", "rina@cookunity.com", "ta"), be("2026-12-10T02:30:00", "jenna@cookunity.com", "tb"), ev("in", "2026-12-10T02:45:00", { entity_type: "brand", entity_id: "b1", counterpart: "rina@cookunity.com", thread_id: "ta" })], everyDay, now, everyDay, [rina, jenna]);
  const s2 = comingUp(replied, now, opts("2026-12-11"));
  check("brand: once someone there answers, nobody is coming up", [s2.later.length, s2.next.length], [0, 0]);
}

// Sorting: earliest first, whole-day items before timed ones on the same day.
{
  const now = new Date("2026-12-10T09:00:00");
  const list = chaseList([creator("late"), creator("early")], [], [], [ev("out", "2026-12-09T22:00:00", { entity_id: "late" }), ev("out", "2026-12-09T13:00:00", { entity_id: "early" })], everyDay, now);
  check("later today, earliest first", comingUp(list, now, opts("2026-12-11")).later.map((s) => s.id), ["early", "late"]);
}
check("dayKey sanity (local)", dayKey(new Date("2026-12-10T23:59:00")), "2026-12-10");

console.log(fail ? `${fail} failed` : "all passed");
if (fail) process.exit(1);
