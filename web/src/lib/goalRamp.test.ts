// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/goalRamp.test.ts
import { addDays, advanceRamp, fullAt, mailboxLimits, mondayOf, perDay, rampDay, rampPlan, rampStarts, readChecked, readPins, readRamp, shiftStart, shouldAsk, stampNew, weekOf, RAMP_ANCHOR } from "./goalRamp.ts";
import type { RampChecked } from "./goalRamp.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

eq("Monday of Mon / Wed / Sun", [mondayOf("2026-11-16"), mondayOf("2026-11-18"), mondayOf("2026-11-22")], ["2026-11-16", "2026-11-16", "2026-11-16"]);
eq("Monday across a month", mondayOf("2026-12-02"), "2026-11-30");
eq("week numbers", [weekOf("2026-11-09", "2026-11-09"), weekOf("2026-11-09", "2026-11-15"), weekOf("2026-11-09", "2026-11-16"), weekOf("2026-11-11", "2026-11-23")], [1, 1, 2, 3]);
eq("10 a week up to 50", [1, 2, 3, 4, 5, 6, 12].map(perDay), [10, 20, 30, 40, 50, 50, 50]);

const two = { "a@x.com": RAMP_ANCHOR, "b@x.com": RAMP_ANCHOR };
eq("our week: 2 mailboxes in week 2 = 40", rampPlan(two, ["A@x.com", "b@x.com"], "2026-11-16").total, 40);
eq("one mailbox = 20 this week", rampPlan(two, ["a@x.com"], "2026-11-18").total, 20);
eq("next week 2 × 30 = 60", rampPlan(two, ["a@x.com", "b@x.com"], "2026-11-16").nextTotal, 60);
eq("full speed: 4 mailboxes = 200", rampPlan({ a: "2026-01-05", b: "2026-01-05", c: "2026-01-05", d: "2026-01-05" }, ["a", "b", "c", "d"], "2026-11-16").total, 200);
// Owner's example: last week one mailbox at 20 and a newer one at 10 (= 30) → this week 30 + 20 = 50.
eq("old 20 + new 10 last week → 50 this week", rampPlan({ old: "2026-11-02", new: "2026-11-09" }, ["old", "new"], "2026-11-16").total, 50);
eq("a mailbox with no start counts as this week (10)", rampPlan({}, ["c@x.com"], "2026-11-16").boxes[0], { mailbox: "c@x.com", start: "2026-11-16", week: 1, perDay: 10, next: 20, full: false });
eq("same mailbox twice counts once", rampPlan(two, ["a@x.com", "A@X.com"], "2026-11-16").total, 20);

eq("stamp: before/at the anchor week → anchor", stampNew({}, ["a@x.com"], "2026-11-12"), { "a@x.com": RAMP_ANCHOR });
eq("stamp: a new mailbox later → its own week", stampNew(two, ["a@x.com", "n@x.com"], "2026-11-26"), { ...two, "n@x.com": "2026-11-23" });
eq("stamp: tracked before launch → anchor even if found today", stampNew({}, ["a@x.com"], "2026-11-16", { "a@x.com": "2026-09-22" }), { "a@x.com": RAMP_ANCHOR });
eq("stamp: connected after launch with old history → its connection week", stampNew({}, ["n@x.com"], "2026-12-02", { "n@x.com": "2026-11-25" }), { "n@x.com": "2026-11-23" });
eq("stamp: not seen yet, today after launch → this week", stampNew({}, ["n@x.com"], "2026-11-18"), { "n@x.com": "2026-11-16" });
eq("stamp: nothing new → null", stampNew(two, ["a@x.com"], "2026-11-26"), null);

const plan = rampPlan(two, ["a@x.com", "b@x.com"], "2026-11-17");
eq("never asks while a mailbox's first week isn't saved (it would read as week 1)", shouldAsk({ goal: 50, plan: rampPlan({ "a@x.com": "2026-11-09" }, ["a@x.com", "b@x.com"], "2026-11-17") }), false);
eq("…and counts it", rampPlan({ "a@x.com": "2026-11-09" }, ["a@x.com", "b@x.com"], "2026-11-17").unstamped, 1);
eq("both saved (week 2) with goal 40 → nothing to ask", shouldAsk({ goal: 40, plan: rampPlan({ "a@x.com": "2026-11-09", "b@x.com": "2026-11-09" }, ["a@x.com", "b@x.com"], "2026-11-19") }), false);
eq("ask when goal 20 ≠ 40", shouldAsk({ goal: 20, plan }), true);
eq("no ask when goal = 40", shouldAsk({ goal: 40, plan }), false);
eq("no ask after 'keep mine' this week", shouldAsk({ goal: 20, plan, skip: { week: "2026-11-16", total: 40 } }), false);
eq("ask again next week", shouldAsk({ goal: 20, plan: rampPlan(two, ["a@x.com", "b@x.com"], "2026-11-23"), skip: { week: "2026-11-16", total: 40 } }), true);
eq("ask again when a mailbox is added this week", shouldAsk({ goal: 40, plan: rampPlan({ ...two, "n@x.com": "2026-11-16" }, ["a@x.com", "b@x.com", "n@x.com"], "2026-11-18"), skip: { week: "2026-11-16", total: 40 } }), true);
eq("no mailboxes → no ask", shouldAsk({ goal: 20, plan: rampPlan(two, [], "2026-11-17") }), false);
eq("goal above the ramp asks too (50 → 40)", shouldAsk({ goal: 50, plan }), true);

eq("shift a week earlier (+1 week in)", shiftStart("2026-11-09", 1, "2026-11-17"), "2026-11-02");
eq("shift later never past this week", shiftStart("2026-11-09", -3, "2026-11-17"), "2026-11-16");
eq("readRamp keeps good rows only", readRamp({ "A@x.com": "2026-11-11", bad: "2026-11-11", "c@x.com": "soon" }), { "a@x.com": "2026-11-09" });

// ---- earned steps (owner, Dec 7 2026: "I had it at 80 but failed to reach even 60 — it asked 100; it should ask 80")
{
  const A = "dhurim@mimibridge.com", B = "dhurimi@mimibridge.com";
  const starts = { [A]: "2026-11-09", [B]: "2026-11-09" }; // Nov 30 = week 4 (40 each = 80)
  const at = (c: RampChecked | null | undefined, today: string, boxes = [A, B]) => rampPlan(rampStarts(starts, c), boxes, rampDay(today, c));
  // Last week: never a full day at 40 (30 a day).
  const lowWeek = (_m: string, d: string) => (d >= "2026-11-30" && d <= "2026-12-06" ? 30 : 0);
  const r = advanceRamp(starts, [A, B], "2026-12-07", undefined, lowWeek)!;
  const plan = at(r, "2026-12-07");
  eq("never hit 80 → this week is 80 again, not 100", [plan.total, plan.boxes.map((b) => b.week)], [80, [4, 4]]);
  eq("…and the week says why", r.last, { [A]: { level: 40, days: 0, held: false }, [B]: { level: 40, days: 0, held: false } });
  eq("the stamped first weeks are never changed", r.starts, { [A]: "2026-11-16", [B]: "2026-11-16" });
  eq("goal 60 → the popup asks 80", shouldAsk({ goal: 60, plan, checked: r }), true);
  eq("goal 80 → nothing to ask", shouldAsk({ goal: 80, plan, checked: r }), false);
  eq("not counted yet this week → no ask (no guessed step)", shouldAsk({ goal: 60, plan: rampPlan(starts, [A, B], "2026-12-07"), checked: { week: "2026-11-30", last: {} } }), false);
  eq("counted once a week", advanceRamp(starts, [A, B], "2026-12-09", r, lowWeek), null);
  // Dec 7 2026, live: a copy without the count (an old tab, a stale cache) counted again — 40 became 30. Counting
  // from the same inputs now always gives the same answer.
  eq("a copy that missed the count gets the same answer, not a second step back", advanceRamp(starts, [A, B], "2026-12-07", undefined, lowWeek), r);
  eq("…and one that still has last week's count too", advanceRamp(starts, [A, B], "2026-12-07", { week: "2026-11-30", last: {}, starts }, lowWeek)!.starts, r.starts);
  // 4 full days (36+ of 40) → up; 2 → stays.
  const four = (m: string, d: string) => (["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].includes(d) ? (m === A ? 36 : 40) : m === B && d === "2026-12-11" ? 12 : 0);
  const three = (m: string, d: string) => (m === B && ["2026-12-08", "2026-12-09"].includes(d) ? 10 : four(m, d));
  const r2 = advanceRamp(starts, [A, B], "2026-12-14", r, three)!;
  eq("4 full days → up a step; 2 → stays", [at(r2, "2026-12-14").boxes.map((b) => b.perDay), r2.last[A], r2.last[B]], [[50, 40], { level: 40, days: 4, held: true }, { level: 40, days: 2, held: false }]);
  eq("a full day is 90 % of the number", [fullAt(40), fullAt(10), fullAt(50)], [36, 9, 45]);
  // Away three weeks with nothing sent: no step for any of them.
  const away = advanceRamp(starts, [A, B], "2026-12-28", r, () => 0)!;
  eq("weeks away earn nothing", at(away, "2026-12-28").boxes.map((b) => b.perDay), [40, 40]);
  // Moving a ramp week by hand after the count: kept in the count's starts.
  eq("the ramp week you set is read from the count", rampStarts(starts, { ...r, starts: { ...r.starts, [A]: "2026-11-02" } })[A], "2026-11-02");
  eq("a mailbox stamped after the count keeps its stamp", rampStarts({ ...starts, "n@x.com": "2026-12-07" }, r)["n@x.com"], "2026-12-07");
  // Full speed stays full speed.
  const full = advanceRamp({ [A]: "2026-10-05" }, [A], "2026-12-07", undefined, () => 0)!;
  eq("full speed stays", rampPlan(rampStarts({ [A]: "2026-10-05" }, full), [A], "2026-12-07").boxes[0].perDay, 50);
  eq("a mailbox new this week isn't counted", advanceRamp({ [A]: "2026-12-07" }, [A], "2026-12-07", undefined, () => 0)!.last, {});
  eq("the server keeps last week's numbers until the app counted", [rampDay("2026-12-08", { week: "2026-11-30", last: {} }), rampDay("2026-12-08", { week: "2026-12-07", last: {} }), rampDay("2026-12-08", undefined)], ["2026-11-30", "2026-12-08", "2026-12-08"]);
  eq("readChecked keeps good rows only", readChecked({ week: "2026-12-09", last: { "A@x.com": { level: 40, days: 2, held: false }, bad: { level: 1 }, "c@x.com": { level: 99, days: 1 } }, starts: { "A@x.com": "2026-11-18", x: "2026-11-18" } }), { week: "2026-12-07", last: { "a@x.com": { level: 40, days: 2, held: false } }, starts: { "a@x.com": "2026-11-16" } });
  eq("addDays", addDays("2026-12-31", 1), "2027-01-01");
}

// ---- each mailbox's limit follows the goal (owner, Dec 7 2026: "it says 30 is following the goal when the goal is
// 80 … Granit is going for 100: make sure his mailboxes are both 50 — the auto depends on the goal")
{
  const A = "a@x.com", B = "b@x.com", N = "n@x.com";
  const at50 = rampPlan({ [A]: "2026-10-05", [B]: "2026-10-05" }, [A, B], "2026-12-07");
  const at30 = rampPlan({ [A]: "2026-11-23", [B]: "2026-11-23" }, [A, B], "2026-12-07");
  const lim = (plan: ReturnType<typeof rampPlan>, goal: number, pins = {}) => mailboxLimits(plan, goal, pins).map((l) => `${l.limit}${l.pinned ? "*" : ""}`);
  eq("goal 80 on two mailboxes → 40 + 40, whatever the ramp says", [lim(at50, 80), lim(at30, 80)], [["40", "40"], ["40", "40"]]);
  eq("goal 100 on two → 50 + 50 (Granit)", lim(at30, 100), ["50", "50"]);
  eq("never past 50 a mailbox", lim(at30, 150), ["50", "50"]);
  eq("goal 75 → whole emails that add up", lim(at50, 75), ["38", "37"]);
  eq("a number you set stays; the rest takes the goal", lim(at50, 80, { [A]: 20 }), ["20*", "50"]);
  eq("…set to 0 = off", lim(at50, 70, { [A]: 0 }), ["0*", "50"]);
  const mixed = rampPlan({ [A]: "2026-10-05", [N]: "2026-12-07" }, [A, N], "2026-12-07"); // 50 + a new one at 10
  eq("split by the ramp: a new mailbox takes less", lim(mixed, 30), ["25", "5"]);
  eq("…until the old one is full", lim(mixed, 80), ["50", "30"]);
  eq("goal 100 on 50 + 10 → 50 + 50", lim(mixed, 100), ["50", "50"]);
  eq("one mailbox alone still gets only its share of the goal", lim(at50, 60).length, 2);
  eq("readPins keeps 0–50 only", readPins({ "A@x.com": 20, "b@x.com": 70, bad: 5, "c@x.com": "x" }), { "a@x.com": 20 });
}

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all goal ramp tests passed");
