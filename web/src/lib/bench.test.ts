// Run (from web/): node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/bench.test.ts
import type { Creator, EmailEvent } from "../types";
import { DEFAULT_FOLLOWUP_RULES } from "./prefs";
import { chaseList, followupState } from "./followupEngine";
import { benchAge, benchByStatus, benchedWhen, benchPatch, hitCriteria, isBenched, keepPatch, movedOnBench, readBench, rebaseline, unbenchPatch } from "./bench";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const rules = DEFAULT_FOLLOWUP_RULES;
let n = 0;
const ev = (dir: "in" | "out", at: string, extra: Partial<EmailEvent> = {}): EmailEvent => ({ id: `e${++n}`, gmail_id: `g${n}`, thread_id: "t1", direction: dir, entity_type: "creator", entity_id: "c1", counterpart: "sam@x.com", subject: "Collab?", snippet: "", at, mailbox: "me@agency.com", ...extra } as EmailEvent);
const creator = (extra: Partial<Creator> = {}) => ({ id: "c1", name: "Sam", pipeline_status: "contacted", avg_views: 41_000, archived_at: null, date_contacted: "2026-11-02", ...extra } as Creator);
const NOW = new Date("2026-12-07T10:00:00Z");

// Benching keeps the status and remembers the baseline.
{
  const c = creator({ pipeline_status: "roster" });
  const p = benchPatch(c, "hard", "hand", NOW);
  check("benched_at is now", p.benched_at, NOW.toISOString());
  check("status and baseline remembered", [p.bench.status, p.bench.seen, p.bench.level, p.bench.views, p.bench.how], ["roster", "roster", "hard", 41000, "hand"]);
  const b = { ...c, ...p } as Creator;
  check("is benched", isBenched(b), true);
  check("archived is not on the Bench", isBenched({ ...b, archived_at: NOW.toISOString() }), false);
  const back = unbenchPatch(b, new Date("2026-12-20T10:00:00Z"));
  check("bring back clears the flag", back.benched_at, null);
  check("…and keeps the stay as history", back.bench?.past, [{ from: NOW.toISOString(), to: "2026-12-20T10:00:00.000Z" }]);
  const again = benchPatch({ ...b, ...back } as Creator, "hard", "bulk", new Date("2027-01-05T10:00:00Z"));
  check("a second stay keeps the first in history", again.bench.past?.length, 1);
  check("history is capped at 20", unbenchPatch({ ...b, bench: { past: Array.from({ length: 25 }, (_, i) => ({ from: `2026-01-${String(i + 1).padStart(2, "0")}`, to: `2026-01-${String(i + 1).padStart(2, "0")}` })) } } as Creator).bench?.past?.length, 20);
}

// Hit criteria: only better than the baseline, and fitting or slightly below now.
{
  const b = (level: "hard" | "slight" | "fits" | "none" | "over") => ({ ...creator(), benched_at: NOW.toISOString(), bench: { level } } as Creator);
  check("under the floor → slightly below = hit (views reached)", hitCriteria(b("hard"), "slight"), true);
  check("under the floor → fits = hit", hitCriteria(b("hard"), "fits"), true);
  check("under the floor → still under = no", hitCriteria(b("hard"), "hard"), false);
  check("under the floor → over your maximum = never a hit", hitCriteria(b("hard"), "over"), false);
  check("slightly below → fits = hit", hitCriteria(b("slight"), "fits"), true);
  check("slightly below → slightly below = no", hitCriteria(b("slight"), "slight"), false);
  check("benched while fitting (your own reason) → never pings", hitCriteria(b("fits"), "fits"), false);
  check("benched with no numbers → fits = hit", hitCriteria(b("none"), "fits"), true);
  check("not benched → never a hit", hitCriteria(creator(), "fits"), false);
  check("old row without a level counts as under the floor", hitCriteria({ ...creator(), benched_at: NOW.toISOString(), bench: {} } as Creator, "slight"), true);
  check("keep on the Bench moves the baseline", keepPatch({ ...b("hard"), avg_views: 52_000 }, "slight").bench.level, "slight");
  check("…so slightly below no longer pings", hitCriteria({ ...b("hard"), ...keepPatch({ ...b("hard"), avg_views: 52_000 }, "slight") } as Creator, "slight"), false);
  check("dropping further rebases (slight → hard)", rebaseline(b("slight"), "hard"), "hard");
  check("getting better never rebases", rebaseline(b("hard"), "slight"), null);
  check("over never rebases", rebaseline(b("slight"), "over"), null);
  check("numbers missing for a while never rebases (no false hit later)", rebaseline(b("slight"), "none"), null);
}

// Status moves while benched (Gmail read a yes).
{
  const b = { ...creator({ pipeline_status: "roster" }), benched_at: NOW.toISOString(), bench: { status: "negotiating", seen: "negotiating" } } as Creator;
  check("negotiating → roster while benched is a move", movedOnBench(b), { from: "negotiating", to: "roster" });
  check("seen it → no move", movedOnBench({ ...b, bench: { status: "negotiating", seen: "roster" } } as Creator), null);
  check("not benched → no move", movedOnBench(creator()), null);
}

// Bench emails: inside a stay, now or earlier.
{
  const b = { ...creator(), benched_at: "2026-12-01T00:00:00Z", bench: { past: [{ from: "2026-10-01T00:00:00Z", to: "2026-10-10T00:00:00Z" }] } } as Creator;
  check("sent during this stay", benchedWhen(b, "2026-12-03T09:00:00Z"), true);
  check("sent during an earlier stay", benchedWhen(b, "2026-10-05T09:00:00Z"), true);
  check("sent while in the pipeline", benchedWhen(b, "2026-11-05T09:00:00Z"), false);
  check("no date", benchedWhen(b, null), false);
}

// Counts per status, and the age words.
{
  const list = [creator({ id: "a", pipeline_status: "roster", benched_at: NOW.toISOString() }), creator({ id: "b", pipeline_status: "roster" }), creator({ id: "c", pipeline_status: "replied", benched_at: NOW.toISOString() }), creator({ id: "d", pipeline_status: "roster", benched_at: NOW.toISOString(), archived_at: NOW.toISOString() })];
  check("bench count by status (archived excluded)", [...benchByStatus(list).entries()], [["roster", 1], ["replied", 1]]);
  check("skip lets hit ones show in the pipeline instead", [...benchByStatus(list, (c) => c.id === "a").entries()], [["replied", 1]]);
  check("age words", [benchAge({ archived_at: null, benched_at: "2026-12-07T01:00:00Z" }, NOW), benchAge({ archived_at: null, benched_at: "2026-12-04T10:00:00Z" }, NOW), benchAge({ archived_at: null, benched_at: "2026-11-01T10:00:00Z" }, NOW)], ["today", "3 days", "5 weeks"]);
  check("readBench drops junk", readBench({ status: "nope", level: "x", views: "12", past: [{ from: 1 }], how: "hand" }), { views: 12, how: "hand" });
}

// The follow-up engine: nothing is chased on the Bench, but a reply you owe still shows.
{
  const out = ev("out", "2026-11-02T10:00:00");
  const target = (extra: Record<string, unknown> = {}) => ({ type: "creator" as const, record: { id: "c1", pipeline_status: "contacted" as const, date_contacted: "2026-11-02", archived_at: null, ...extra } });
  check("in the pipeline: due", followupState(target(), [], [out], rules, NOW).kind, "due");
  const benched = followupState(target({ benched_at: "2026-11-20T00:00:00Z" }), [], [out], rules, NOW);
  check("on the Bench: idle, reason bench", [benched.kind, benched.kind === "idle" ? benched.reason : ""], ["idle", "bench"]);
  const reply = ev("in", "2026-12-05T10:00:00");
  check("their reply on the Bench → Reply needed", followupState(target({ benched_at: "2026-11-20T00:00:00Z" }), [], [out, reply], rules, NOW).kind, "reply-needed");
  check("said no long ago (Denied) on the Bench: no try-again", followupState(target({ benched_at: "2026-11-20T00:00:00Z", pipeline_status: "denied", lost_at: "2026-09-01T00:00:00Z" }), [], [out], rules, NOW).kind, "idle");
  const won = followupState(target({ benched_at: "2026-11-20T00:00:00Z", pipeline_status: "roster" }), [], [out, reply], rules, NOW);
  check("roster on the Bench still owes an answer", won.kind, "reply-needed");
  const list = chaseList([creator({ benched_at: "2026-11-20T00:00:00Z" }) as Creator], [], [], [out], rules, NOW);
  check("chase list: benched never due", list.map((c) => c.state.kind), ["idle"]);
}

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all bench tests pass");
