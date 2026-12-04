// Run: node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/saidNo.test.ts
import { latestReplies, notInterested, noVerdict, replyQuote, threadsStarted } from "./saidNo.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
let n = 0;
const ev = (entity: string, dir: "in" | "out", at: string, extra = {}) => ({ id: `e${++n}`, gmail_id: `g${n}`, thread_id: "t", direction: dir, entity_type: "creator", entity_id: entity, at, mailbox: "me@x.com", scheduled: false, reply_kind: "", subject: "", snippet: "", counterpart: "", message_key: "", in_reply_to: "", ...extra }) as never;

const han = ev("c1", "in", "2026-11-05T12:55:00.000Z", { reply_kind: "no", snippet: "Hi, Not at the moment. Thanks, Han On Wed, Nov 4, 2026 at 11:00 PM Dhurim Halili <dhurimi@mimibridge.com> wrote: It seems" });
const events = [ev("c1", "out", "2026-11-02T21:01:00.000Z"), ev("c1", "out", "2026-11-04T22:00:00.000Z"), han, ev("c1", "in", "2026-11-06T09:00:00.000Z", { reply_kind: "auto" })];
const last = latestReplies(events);
eq("auto-reply after a no doesn't hide the no", (last.get("c1") as { id: string }).id, (han as { id: string }).id);

const gmailDenied = { id: "c1", pipeline_status: "denied" as const, status_source: "gmail" as const, status_updated_at: "2026-11-05T12:55:00.000Z" };
const v = noVerdict(gmailDenied, last.get("c1"));
eq("clear no", v?.level, "no");
eq("Gmail-denied is listed as said no", notInterested(gmailDenied, v), "no");

const stillReplied = { id: "c1", pipeline_status: "replied" as const, status_source: "gmail" as const, status_updated_at: "2026-11-05T12:55:00.000Z" };
eq("a no not yet applied is listed", notInterested(stillReplied, noVerdict(stillReplied, last.get("c1"))), "no");

const maybe = ev("c2", "in", "2026-11-05T10:00:00.000Z", { reply_kind: "maybe_no" });
const r2 = { id: "c2", pipeline_status: "replied" as const, status_source: "gmail" as const, status_updated_at: "2026-11-05T10:00:00.000Z" };
eq("maybe is listed as maybe", notInterested(r2, noVerdict(r2, maybe)), "maybe");
const r2moved = { ...r2, pipeline_status: "negotiating" as const, status_source: "manual" as const, status_updated_at: "2026-11-06T10:00:00.000Z" };
eq("a maybe you settled by moving them on is not listed", notInterested(r2moved, noVerdict(r2moved, maybe)), null);

const later = ev("c3", "in", "2026-11-06T10:00:00.000Z");
eq("a later normal reply wins over an older no", noVerdict({ id: "c3", pipeline_status: "replied" }, latestReplies([ev("c3", "in", "2026-11-05T10:00:00.000Z", { reply_kind: "no" }), later]).get("c3")), null);
eq("hand-set Denied with no email no = denied", notInterested({ id: "c4", pipeline_status: "denied" }, null), "denied");
eq("nothing to say", notInterested({ id: "c5", pipeline_status: "contacted" }, null), null);
eq("quote keeps only their words", replyQuote(han), "Hi, Not at the moment. Thanks, Han");

// ---- PC Rehab (Dec 4 2026): no in thread A on Nov 2, you start thread B on Dec 2 → a fresh try, no "Said no" tag
const pcNo = ev("pc", "in", "2026-11-02T10:00:00.000Z", { reply_kind: "no", thread_id: "A" });
const pc = [ev("pc", "out", "2026-10-28T10:00:00.000Z", { thread_id: "A" }), pcNo, ev("pc", "out", "2026-12-02T09:00:00.000Z", { thread_id: "B" })];
const reopened = { id: "pc", pipeline_status: "contacted" as const, status_source: "gmail" as const, status_updated_at: "2026-12-02T09:00:00.000Z" };
eq("new thread after the no: no tag", notInterested(reopened, noVerdict(reopened, latestReplies(pc).get("pc"), threadsStarted(pc).get("pc"))), null);
eq("…without the thread starts (old callers): still the no", noVerdict(reopened, latestReplies(pc).get("pc"))?.level, "no");
const pcNo2 = ev("pc", "in", "2026-12-03T10:00:00.000Z", { reply_kind: "no", thread_id: "B" });
eq("they say no in the new thread too: tagged again", noVerdict(reopened, latestReplies([...pc, pcNo2]).get("pc"), threadsStarted([...pc, pcNo2]).get("pc"))?.level, "no");
const oldAgain = ev("pc", "in", "2026-12-03T10:00:00.000Z", { reply_kind: "no", thread_id: "A" });
eq("a new no in the OLD thread after you started B: tagged", noVerdict(reopened, latestReplies([...pc, oldAgain]).get("pc"), threadsStarted([...pc, oldAgain]).get("pc"))?.level, "no");
const sameThread = [pcNo, ev("pc", "out", "2026-12-02T09:00:00.000Z", { thread_id: "A" })];
eq("a reply in the same thread after the no is no new thread", noVerdict(reopened, pcNo, threadsStarted(sameThread).get("pc"))?.level, "no");
const scheduledOnly = [pcNo, ev("pc", "out", "2026-12-09T09:00:00.000Z", { thread_id: "B", scheduled: true })];
eq("a new thread only scheduled in Gmail: still the no", noVerdict(reopened, pcNo, threadsStarted(scheduledOnly).get("pc"))?.level, "no");
const deniedStill = { id: "pc", pipeline_status: "denied" as const, status_source: "manual" as const, status_updated_at: "2026-11-03T09:00:00.000Z" };
eq("still Denied by you: the status decides", notInterested(deniedStill, noVerdict(deniedStill, pcNo, threadsStarted(pc).get("pc"))), "denied");

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all said-no tests pass");
