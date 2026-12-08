// Run (from web/): node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/followupEngine.test.ts
import type { Brand, BrandContact, EmailEvent, Followup } from "../types";
import { DEFAULT_FOLLOWUP_RULES } from "./prefs";
import { addDays, brandLanes, cadencePreview, chaseList, dueBy, flagFor, followupState, leadLane, listCounts, pickThread, rulesFrom, threadPicksFrom, waitWords, type FollowupState } from "./followupEngine";
import { dayKey } from "./days";
import { outreachLog, emailsIn, sentIn, withAutopilot } from "./outreach";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const rules = DEFAULT_FOLLOWUP_RULES;
let n = 0;
const ev = (dir: "in" | "out", at: string, extra: Partial<EmailEvent> = {}): EmailEvent => ({ id: `e${++n}`, gmail_id: `g${n}`, thread_id: "t1", direction: dir, entity_type: "creator", entity_id: "c1", counterpart: "weenie@x.com", subject: "A real clash?", snippet: "", at, mailbox: "dhurimi@mimibridge.com", ...extra });
const record = (extra: Record<string, unknown> = {}) => ({ type: "creator" as const, record: { id: "c1", pipeline_status: "contacted" as const, date_contacted: "2026-10-29", archived_at: null, ...extra } });

// 1. Image 1: a follow-up scheduled before they replied, still waiting → cancel it.
{
  const first = ev("out", "2026-10-29T21:28:00", { message_key: "m1@mail" });
  const reply = ev("in", "2026-11-02T15:52:00", { in_reply_to: "m1@mail" });
  const answer = ev("out", "2026-11-02T16:16:00", { in_reply_to: "m2@mail" });
  const bump = ev("out", "2026-11-02T23:00:00", { scheduled: true, in_reply_to: "m1@mail" });
  const now = new Date("2026-11-02T18:00:00");
  const s = followupState(record(), [], [first, reply, answer, bump], rules, now);
  check("pending crossed bump is flagged to cancel", flagFor(s)?.short, "Cancel scheduled email");
  check("…and the clock follows your real answer", s.kind === "waiting" ? s.last.at : s.kind, answer.at);
  // Sent anyway (old row, no In-Reply-To): recognised from the quote, not counted as a 1st follow-up.
  const sent = ev("out", "2026-11-02T23:00:00", { snippet: "Hi Weenie, You might have missed my email On Thu, Oct 29, 2026 at 9:28 PM Dhurim Halili <dhurimi@mimibridge.com> wrote: Hey" });
  const s2 = followupState(record(), [], [first, reply, answer, sent], rules, new Date("2026-11-03T10:00:00"));
  check("sent crossed bump doesn't open a follow-up round", s2.kind === "waiting" || s2.kind === "due" ? s2.round : s2.kind, 1);
  check("sent crossed bump is labelled", s2.touches.find((t) => t.at === sent.at)?.label, "Follow-up sent after they replied");
}

// 2. Image 4/5: their management auto-declines from another address → managed, not replied/denied.
{
  const first = ev("out", "2026-10-23T21:39:00");
  const declined = ev("in", "2026-10-23T21:40:00", { counterpart: "creatorcollabs@toptechtubers.com", reply_kind: "managed_no" });
  const s = followupState(record(), [], [first, declined], rules, new Date("2026-11-03T10:00:00"));
  check("management decline → managed", s.kind, "managed");
  check("managed flag", flagFor(s)?.short, "Managed · DM them");
  const dm: Followup = { id: "f1", user_id: "u", creator_id: "c1", brand_id: null, kind: "followup", channel: "dm", note: "", at: "2026-11-03T12:00:00" };
  const s2 = followupState(record(), [dm], [first, declined], rules, new Date("2026-11-04T10:00:00"));
  check("an Instagram DM after it restarts the follow-ups", s2.kind === "waiting" ? s2.last.channel : s2.kind, "dm");
}

// 2b. A talent manager you negotiate with: her "we'll pass" (read as managed_no) is
// part of the conversation — your answers after her latest message mean you
// follow up, never "Reply needed" (Retro Renew, Nov 2026).
{
  const m = { counterpart: "alena@agency.com" };
  const list = [
    ev("out", "2026-11-02T20:56:00"),
    ev("in", "2026-11-06T13:20:00", { ...m, reply_kind: "team" }),
    ev("out", "2026-11-06T14:07:00"),
    ev("in", "2026-11-10T20:20:00", { ...m, reply_kind: "managed_no" }),
    ev("out", "2026-11-17T22:59:00"),
    ev("in", "2026-11-19T01:57:00", { ...m, reply_kind: "team" }),
    ev("out", "2026-11-19T07:40:00"),
    ev("in", "2026-11-24T14:35:00", { ...m, reply_kind: "team" }),
    ev("out", "2026-11-24T22:45:00"),
    ev("out", "2026-11-26T22:56:00"),
  ];
  const s = followupState(record({ pipeline_status: "negotiating" }), [], list, rules, new Date("2026-11-30T10:00:00"));
  check("manager conversation → follow-up, not reply-needed", s.kind === "due" || s.kind === "waiting" ? "followup" : s.kind, "followup");
  check("…counted from her latest message", s.kind === "due" || s.kind === "waiting" ? s.round : -1, 2);
  // Her no is the last word: your turn to answer, as her team.
  const s2 = followupState(record({ pipeline_status: "negotiating" }), [], list.slice(0, 4), rules, new Date("2026-11-11T10:00:00"));
  check("a human manager's no → reply needed", s2.kind, "reply-needed");
  check("…worded as their team", flagFor(s2)?.long.startsWith("Their team"), true);
}

// 3. Out-of-office isn't a reply.
{
  const first = ev("out", "2026-11-02T10:00:00");
  const ooo = ev("in", "2026-11-02T10:01:00", { reply_kind: "auto" });
  const s = followupState(record(), [], [first, ooo], rules, new Date("2026-11-05T10:00:00"));
  check("auto-reply keeps the follow-up due", s.kind, "due");
}

// 4. WhatsApp with email reminders off: emails don't set the clock, WhatsApp does.
{
  const first = ev("out", "2026-11-02T10:00:00");
  const wa: Followup = { id: "f2", user_id: "u", creator_id: "c1", brand_id: null, kind: "followup", channel: "whatsapp", note: "", at: "2026-11-03T09:00:00" };
  const later = ev("out", "2026-11-04T10:00:00");
  const s = followupState(record({ contact_channel: "whatsapp", email_followups: false }), [wa], [first, later], rules, new Date("2026-11-04T12:00:00"));
  check("email off: WhatsApp follow-up drives the clock", s.kind === "waiting" || s.kind === "due" ? s.last.channel : s.kind, "whatsapp");
  const reply = ev("in", "2026-11-04T13:00:00");
  const s2 = followupState(record({ contact_channel: "whatsapp", email_followups: false }), [wa], [first, later, reply], rules, new Date("2026-11-04T14:00:00"));
  check("email off: their email reply still counts", s2.kind, "reply-needed");
}

// 5. Denied: quiet for a month, then reach back.
{
  const rec = record({ pipeline_status: "denied", lost_at: "2026-10-01T10:00:00", lost_reason: "Price too high" });
  check("denied recently → closed", followupState(rec, [], [], rules, new Date("2026-10-20T10:00:00")).kind, "idle");
  const s = followupState(rec, [], [], rules, new Date("2026-11-02T10:00:00"));
  check("denied a month ago → reach back", s.kind, "reach-back");
  check("…as a try-again, never mixed with no-reply new threads", flagFor(s)?.short, "Try again · said no");
  // 30 days after Fri Oct 2 is Sun Nov 1 → the next business day.
  const sun = record({ pipeline_status: "denied", lost_at: "2026-10-02T10:00:00" });
  check("30 days landing on a Sunday waits for Monday", [followupState(sun, [], [], rules, new Date("2026-11-01T10:00:00")).kind, followupState(sun, [], [], rules, new Date("2026-11-02T10:00:00")).kind], ["idle", "reach-back"]);
  const bizNo = rulesFrom({ reach_back_days: 20, reach_back_unit: "business" });
  const sb = followupState(sun, [], [], bizNo, new Date("2026-10-20T10:00:00"));
  check("wait 20 business days after a no, then the day", sb.kind === "idle" ? sb.until : sb.kind, "2026-11-02");
  check("never after a no", followupState(sun, [], [], rulesFrom({ reach_back_days: 0 }), new Date("2027-01-01T10:00:00")).kind, "idle");
  // A fresh email scheduled after the no: the try-again is done until it sends; cancelled (row gone) → back.
  const queued = ev("out", "2026-11-03T09:00:00", { scheduled: true, thread_id: "t9", subject: "New idea" });
  const sq = followupState(rec, [], [queued], rules, new Date("2026-11-02T10:00:00"));
  check("scheduled try-again leaves the said-no chip", sq.kind, "waiting");
  check("…shown as scheduled", flagFor(sq)?.short.startsWith("Scheduled"), true);
  check("…and the chip comes back when it's cancelled", followupState(rec, [], [], rules, new Date("2026-11-02T10:00:00")).kind, "reach-back");
  const early = ev("out", "2026-09-20T09:00:00", { scheduled: true });
  check("a scheduled email from before the no doesn't count", followupState(rec, [], [early], rules, new Date("2026-11-02T10:00:00")).kind, "reach-back");
}

// 5b. Day types and old saved rules.
{
  check("old rules (1-day business wait) → 2 to 3 weeks", (({ new_thread_gap, new_thread_late, new_thread_unit }) => [new_thread_gap, new_thread_late, new_thread_unit])(rulesFrom({ new_thread_gap: 2, thread_cap: 4 })), [14, 21, "calendar"]);
  check("rules with a day type keep their wait", (({ new_thread_gap, new_thread_late, new_thread_unit }) => [new_thread_gap, new_thread_late, new_thread_unit])(rulesFrom({ new_thread_gap: 10, new_thread_late: 4, new_thread_unit: "business" })), [10, 10, "business"]);
  check("follow-ups default to business days", rulesFrom({}).gap_unit, "business");
  const cal = rulesFrom({ gaps: [3], gap_unit: "calendar" });
  const first = ev("out", "2026-10-19T10:00:00");
  const w = followupState(record(), [], [first], cal, new Date("2026-10-20T10:00:00"));
  check("3 days (every day counts) after Mon → Thu", w.kind === "waiting" ? w.due : w.kind, "2026-10-22");
  const sat = followupState(record(), [], [ev("out", "2026-10-21T10:00:00")], cal, new Date("2026-10-22T10:00:00"));
  check("…a Saturday moves to Monday", sat.kind === "waiting" ? sat.due : sat.kind, "2026-10-26");
  check("waitWords", [waitWords(30, "calendar"), waitWords(14, "calendar"), waitWords(10, "calendar"), waitWords(3, "business")], ["1 month", "2 weeks", "10 days", "3 business days"]);
}

// 6. Counting: emails = every email, follow-ups = only chasers; DMs aren't emails.
{
  const events = [ev("out", "2026-11-04T09:00:00"), ev("out", "2026-11-04T10:00:00"), ev("in", "2026-11-04T11:00:00"), ev("out", "2026-11-04T12:00:00")];
  const dm: Followup = { id: "f3", user_id: "u", creator_id: "c1", brand_id: null, kind: "followup", channel: "dm", note: "", at: "2026-11-04T13:00:00" };
  const creator = { id: "c1", name: "W", pipeline_status: "replied", date_contacted: "2026-11-04", archived_at: null } as never;
  const log = outreachLog({ creators: [creator], brands: [], followups: [dm], events });
  const s = new Date("2026-11-04T00:00:00").getTime();
  const e = s + 86400000;
  check("emails sent counts every email incl. follow-ups", emailsIn(log, s, e), 3);
  check("follow-ups counts only chasers (email + DM)", sentIn(log, s, e, "followup"), 2);
}

// 7. Four follow-ups in one thread → no 5th follow-up: a new thread after the gap.
{
  const t = (d: string, extra: Partial<EmailEvent> = {}) => ev("out", d, { thread_id: "A", ...extra });
  const events = [t("2026-10-19T10:00:00"), t("2026-10-21T10:00:00"), t("2026-10-23T10:00:00"), t("2026-10-27T10:00:00"), t("2026-10-30T10:00:00")];
  const s1 = followupState(record(), [], events, rules, new Date("2026-11-02T09:00:00"));
  check("after 4 follow-ups the next step is a new thread", s1.kind === "waiting" || s1.kind === "due" ? s1.next : s1.kind, "new-thread");
  // Default window: 2 to 3 weeks (every day counts) after the 4th follow-up (Fri Oct 30).
  const early = followupState(record(), [], events, rules, new Date("2026-11-12T09:00:00"));
  check("…not before 2 weeks", early.kind === "waiting" ? [early.kind, early.due, early.by] : early.kind, ["waiting", "2026-11-13", "2026-11-20"]);
  const s2 = followupState(record(), [], events, rules, new Date("2026-11-13T09:00:00"));
  check("…due 2 weeks later", [s2.kind, flagFor(s2)?.short], ["due", "Start a new thread"]);
  const inWin = followupState(record(), [], events, rules, new Date("2026-11-20T09:00:00"));
  check("…not late inside the window", inWin.kind === "due" ? inWin.overdueDays : inWin.kind, 0);
  const late = followupState(record(), [], events, rules, new Date("2026-11-25T09:00:00"));
  check("…late after 3 weeks, in days", [late.kind === "due" ? late.overdueDays : late.kind, flagFor(late)?.short], [5, "New thread · 5d late"]);
  const s3 = followupState(record({ new_thread_gap: 21 }), [], events, rules, new Date("2026-11-13T09:00:00"));
  check("per-influencer wait for the new thread", s3.kind === "waiting" ? [s3.kind, s3.due, s3.by] : s3.kind, ["waiting", "2026-11-20", "2026-11-27"]);
  // Counted in business days instead (Settings): 1 business day of waiting = Tue after a Friday.
  const biz = rulesFrom({ new_thread_unit: "business", new_thread_gap: 1, new_thread_late: 3 });
  const b1 = followupState(record(), [], events, biz, new Date("2026-11-03T09:00:00"));
  check("business-day window", b1.kind === "due" ? [b1.due, b1.by, b1.overdueDays] : b1.kind, ["2026-11-03", "2026-11-05", 0]);
  const b2 = followupState(record(), [], events, biz, new Date("2026-11-09T09:00:00"));
  check("…late counted in business days", b2.kind === "due" ? b2.overdueDays : b2.kind, 2);
  // New thread started → follow-ups start over there; the old thread goes quiet.
  const fresh = ev("out", "2026-11-03T10:00:00", { thread_id: "B" });
  const s4 = followupState(record(), [], [...events, fresh], rules, new Date("2026-11-03T12:00:00"));
  check("new thread starts round 1", s4.kind === "waiting" ? [s4.round, s4.thread?.active] : s4.kind, [1, "B"]);
  // They reply in the OLD thread → reply needed, flagged, and you're asked which thread continues.
  const oldReply = ev("in", "2026-11-04T09:00:00", { thread_id: "A" });
  const s5 = followupState(record(), [], [...events, fresh, oldReply], rules, new Date("2026-11-04T10:00:00"));
  check("reply in the old thread", [s5.kind, flagFor(s5)?.short, s5.thread?.ask], ["reply-needed", "Replied in old thread", false]);
  const answer = ev("out", "2026-11-04T11:00:00", { thread_id: "A" });
  const s5b = followupState(record(), [], [...events, fresh, oldReply, answer], rules, new Date("2026-11-04T12:00:00"));
  check("after you answer there, you're asked which thread continues", [s5b.kind, s5b.thread?.active, s5b.thread?.ask], ["waiting", "A", true]);
  // You choose the new thread: reminders follow it, an unanswered old-thread reply still needs you.
  const s6 = followupState(record({ primary_thread: "B", primary_thread_at: "2026-11-04T08:00:00" }), [], [...events, fresh, oldReply], rules, new Date("2026-11-04T10:00:00"));
  check("chosen thread + their reply elsewhere = reply needed", [s6.kind, s6.thread?.active], ["reply-needed", "B"]);
  const log = outreachLog({ creators: [{ id: "c1", name: "W", pipeline_status: "contacted", date_contacted: "2026-10-19", archived_at: null } as never], brands: [], followups: [], events: [...events, fresh] });
  check("a new thread's first email is an email, not a follow-up", [log.filter((x) => x.kind === "email").length, log.filter((x) => x.kind === "followup").length], [2, 4]);
}

// 8. Daniel Owen: an old thread from June (another mailbox era), a new thread in
//    October, no reply. The new thread's email is the first of its round — the
//    next one is the 1st follow-up in it, due 1 business day after the wait.
{
  const old = ev("out", "2026-06-02T03:52:00", { thread_id: "J", subject: "Brand Partnership Opportunity" });
  const fresh = ev("out", "2026-10-16T22:23:00", { thread_id: "O", subject: "Is it over?" });
  const s = followupState(record(), [], [old, fresh], rules, new Date("2026-11-07T17:15:00"));
  check("new thread after an old one: 1st follow-up next", s.kind === "due" ? [s.round, s.sent, s.thread?.active, s.thread?.fresh] : s.kind, [1, 1, "O", true]);
  check("…the words name the new thread", flagFor(s)?.long.startsWith("No reply to the first email of your new thread “Is it over?” — send your 1st follow-up"), true);
  const w = followupState(record(), [], [old, fresh], rules, new Date("2026-10-19T09:00:00"));
  check("…Friday email: Monday is the wait day, Tuesday the follow-up", w.kind === "waiting" ? w.due : w.kind, "2026-10-20");
  // A DM logged before the new thread doesn't count toward it either.
  const dm = { id: "f1", creator_id: "c1", brand_id: null, kind: "followup", channel: "dm", note: "", at: "2026-09-01T10:00:00" } as unknown as Followup;
  const s2 = followupState(record(), [dm], [old, fresh], rules, new Date("2026-11-07T17:15:00"));
  check("…nor a DM sent before the new thread", s2.kind === "due" ? [s2.round, s2.sent] : s2.kind, [1, 1]);
  // Confirmed: no more "new thread" notice.
  const s3 = followupState(record({ primary_thread: "O", primary_thread_at: "2026-11-07T17:20:00" }), [], [old, fresh], rules, new Date("2026-11-07T17:25:00"));
  check("…confirmed thread is no longer fresh", s3.thread?.fresh, false);
  // Second follow-up in the new thread is numbered within it.
  const fu = ev("out", "2026-11-09T09:00:00", { thread_id: "O" });
  const s4 = followupState(record(), [], [old, fresh, fu], rules, new Date("2026-11-09T10:00:00"));
  check("…follow-ups numbered inside the thread", s4.kind === "waiting" ? [s4.round, s4.sent, flagFor(s4)?.long.includes("1st follow-up in this thread")] : s4.kind, [2, 2, true]);
}

// 9. A manager shared by two creators: a scheduled email in creator B's thread
//    that landed on creator A is not "a follow-up after they replied" for A.
{
  const a1 = ev("out", "2026-11-02T20:56:00", { thread_id: "RR", message_key: "rr1@m" });
  const aReply = ev("in", "2026-11-06T13:20:00", { thread_id: "RR", counterpart: "alena@agency.com", reply_kind: "team", message_key: "rr2@m", in_reply_to: "rr1@m" });
  const aAnswer = ev("out", "2026-11-06T14:07:00", { thread_id: "RR", message_key: "rr3@m", in_reply_to: "rr2@m" });
  const stray = ev("out", "2026-11-09T07:00:00", { thread_id: "CR", scheduled: true, counterpart: "alena@agency.com", in_reply_to: "cr3@m", snippet: "You might have missed our email. On Wed, Nov 4, 2026 at 6:27 AM Dhurim Halili <dhurimi@mimibridge.com> wrote:" });
  const s = followupState(record(), [], [a1, aReply, aAnswer, stray], rules, new Date("2026-11-07T17:00:00"));
  check("stray scheduled email in another creator's thread: no cancel flag", [!!s.cancel, s.touches.find((t) => t.at === stray.at)?.crossed ?? false], [false, false]);
}

// Signed / on the roster: never chased, but a message you never answered is still yours.
{
  // The real record: they agreed $3,500 and asked what's next; Gmail moved them to Roster with that email.
  const mail = [
    ev("out", "2026-09-30T16:05:02Z"), ev("out", "2026-10-28T15:33:11Z"),
    ev("in", "2026-11-08T09:47:46Z", { snippet: "Hi Dhurim, Thanks for following up! Yes, I'm interested. My rate is $5,000 per integration." }),
    ev("out", "2026-11-08T18:57:59Z", { snippet: "Therefore, we can offer $3500 for our first collaboration." }),
    ev("in", "2026-11-09T10:27:42Z", { snippet: "Hi Dhurim, I think $3500 is a reasonable offer for our first collaboration, so I'm open to moving forward at that rate. Could you let me know which brand this campaign is for" }),
  ];
  const roster = record({ pipeline_status: "roster", status_source: "gmail", status_updated_at: "2026-11-09 10:27:42+00" });
  const s = followupState(roster, [], mail, rules, new Date("2026-11-12T09:00:00Z"));
  check("roster: they agreed and asked, you never answered → reply needed", [s.kind, s.kind === "reply-needed" && s.won, s.kind === "reply-needed" && s.agreed], ["reply-needed", true, true]);
  check("…and it says what to do", [flagFor(s)?.tone, flagFor(s)?.short], ["reply", "Confirm deal · 3d"]);
  const answered = [...mail, ev("out", "2026-11-12T12:27:45Z", { snippet: "Great to have you on board." })];
  check("you answer → nothing owed", followupState(roster, [], answered, rules, new Date("2026-11-12T13:00:00Z")).kind, "idle");
  const reacted = [...answered, ev("in", "2026-11-12T13:15:51Z", { reply_kind: "reaction", snippet: "👌 Deniel reacted via Gmail On Thu, Nov 12, 2026" })];
  const r = followupState(roster, [], reacted, rules, new Date("2026-11-12T14:00:00Z"));
  check("their emoji reaction needs no answer", [r.kind, r.touches[r.touches.length - 1].label], ["idle", "Reacted to your email"]);
  const thanks = [...answered, ev("in", "2026-11-12T13:15:51Z", { snippet: "Perfect, thank you! Talk soon." })];
  check("a bare thanks from someone won needs no answer", followupState(roster, [], thanks, rules, new Date("2026-11-12T14:00:00Z")).kind, "idle");
  // It's Joel, Dec 2 2026: "Sounds good, look forward to working with you" — no reply owed, a gentle "Say thanks 👍" for two weeks.
  const joel = [...answered, ev("in", "2026-11-12T13:15:51Z", { snippet: "Sounds good, look forward to working with you. Speak soon, Joel Sent from Outlook for iOS From: Granit Demaj <g@x.com> Sent: Tuesday" })];
  const j = followupState(roster, [], joel, rules, new Date("2026-11-20T09:00:00Z"));
  check("warm sign-off from someone won: not reply-needed, a nudge to say thanks", [j.kind, j.kind === "idle" && !!j.nice, flagFor(j)?.short, flagFor(j)?.tone], ["idle", true, "Say thanks 👍", "wait"]);
  check("…which fades after two weeks", flagFor(followupState(roster, [], joel, rules, new Date("2026-12-02T09:00:00Z"))), null);
  const joelOpen = followupState(record({ pipeline_status: "negotiating" }), [], joel, rules, new Date("2026-11-13T09:00:00Z"));
  check("same sign-off mid-deal: react or reply", [joelOpen.kind, joelOpen.kind === "reply-needed" && joelOpen.ack, flagFor(joelOpen)?.short], ["reply-needed", true, "React or reply · 1d"]);
  const marked = [{ id: "f8", creator_id: "c1", brand_id: null, kind: "followup", channel: "email", note: "Answered", at: "2026-11-13T10:00:00Z" }] as unknown as Followup[];
  const mk = followupState(record({ pipeline_status: "negotiating" }), marked, joel, rules, new Date("2026-11-13T11:00:00Z"));
  check("mark answered → off the reply list, worded as your answer", [mk.kind, mk.touches[mk.touches.length - 1].label], ["waiting", "You answered · Email"]);
  const asks = [...answered, ev("in", "2026-11-12T13:15:51Z", { snippet: "Thanks! When should I expect the brief?" })];
  const a = followupState(roster, [], asks, rules, new Date("2026-11-13T09:00:00Z"));
  check("a new question from someone won → reply needed, plainly worded", [a.kind, flagFor(a)?.short, a.kind === "reply-needed" && a.agreed], ["reply-needed", "Reply · 1d", false]);
  check("signed counts the same", followupState(record({ pipeline_status: "signed" }), [], asks, rules, new Date("2026-11-13T09:00:00Z")).kind, "reply-needed");
  check("moved to roster by hand: reply needed, not 'confirm the deal'", flagFor(followupState(record({ pipeline_status: "roster", status_source: "manual", status_updated_at: "2026-11-09 10:27:42+00" }), [], mail, rules, new Date("2026-11-12T09:00:00Z")))?.short, "Reply · 3d");
  check("old unanswered mail stops being flagged", followupState(roster, [], mail, rules, new Date("2027-02-01T09:00:00Z")).kind, "idle");
  check("snoozed stays quiet", followupState(record({ pipeline_status: "roster", followup_snooze_until: "9999-12-31" }), [], mail, rules, new Date("2026-11-12T09:00:00Z")).kind, "idle");
  const byHand = [{ id: "f9", creator_id: "c1", brand_id: null, kind: "followup", channel: "whatsapp", note: "confirmed on WhatsApp", at: "2026-11-10T08:00:00Z" }] as unknown as Followup[];
  check("answered on WhatsApp (logged) → nothing owed", followupState(roster, byHand, mail, rules, new Date("2026-11-12T09:00:00Z")).kind, "idle");
  const otherThread = [...mail, ev("out", "2026-11-10T08:00:00Z", { thread_id: "t2", subject: "Another brand" })];
  check("an email in a different thread doesn't answer this one", followupState(roster, [], otherThread, rules, new Date("2026-11-12T09:00:00Z")).kind, "reply-needed");
  check("roster with your word last: still never chased", followupState(roster, [], answered, rules, new Date("2026-12-20T09:00:00Z")).kind, "idle");
  check("denied is untouched by this", followupState(record({ pipeline_status: "denied", lost_at: "2026-11-09T10:27:42Z" }), [], mail, rules, new Date("2026-11-12T09:00:00Z")).kind, "idle");
  // A reaction to cold outreach: seen, but not a reply — the follow-up clock keeps running.
  const cold = [ev("out", "2026-11-02T10:00:00Z"), ev("in", "2026-11-02T12:00:00Z", { reply_kind: "reaction", snippet: "👍 Sam reacted via Gmail" })];
  const c = followupState(record(), [], cold, rules, new Date("2026-11-20T10:00:00Z"));
  check("a reaction to a cold email doesn't stop the follow-up", c.kind, "due");
}

// Mail that left Gmail (Trash / deleted for good) after the CRM saw it: still sent, still on the clock.
{
  const mail = [ev("out", "2026-11-03T18:41:38Z", { gone: "deleted", gone_at: "2026-11-11T10:00:00Z" }), ev("out", "2026-11-05T17:16:55Z", { gone: "trash", gone_at: "2026-11-11T10:00:00Z" })];
  const s = followupState(record(), [], mail, rules, new Date("2026-11-12T10:00:00Z"));
  const kept = followupState(record(), [], mail.map(({ gone: _g, gone_at: _a, ...e }) => e), rules, new Date("2026-11-12T10:00:00Z"));
  check("gone mail doesn't change the follow-up state", [s.kind, flagFor(s)?.short], [kept.kind, flagFor(kept)?.short]);
  check("…and each touch says where it went", s.touches.map((t) => t.gone), ["deleted", "trash"]);
  check("gone mail still counts as sent", outreachLog({ creators: [{ id: "c1", name: "techless", pipeline_status: "contacted", date_contacted: null, archived_at: null } as never], brands: [], followups: [], events: mail }).length, 2);
}

// Business days count by the calendar, never by the clock: an email at 23:59 is due on the right DAY at 00:00.
{
  const r1 = { ...rules, gaps: [1, 1, 1, 1], then: 1 };
  const late = ev("out", "2026-11-17T23:59:00");
  check("23:59 Tue, 1-day wait: not due on Wed", followupState(record(), [], [late], r1, new Date("2026-11-18T23:00:00")).kind, "waiting");
  check("…due the moment Thursday starts", followupState(record(), [], [late], r1, new Date("2026-11-19T00:01:00")).kind, "due");
  const early = ev("out", "2026-11-17T00:01:00");
  check("00:01 Tue is due on Thu too (same day = same due day)", followupState(record(), [], [early], r1, new Date("2026-11-19T00:01:00")).kind, "due");
  const fri = ev("out", "2026-11-13T22:00:00");
  check("Fri night, 1-day wait: Monday is the wait, Tuesday 00:01 due", [followupState(record(), [], [fri], r1, new Date("2026-11-16T23:59:00")).kind, followupState(record(), [], [fri], r1, new Date("2026-11-17T00:01:00")).kind], ["waiting", "due"]);
}

// Every-day waits keep the clock time (owner, Dec 2026 — Mary emailed at 9 PM): 1 day = tomorrow 9 PM, not midnight.
{
  const cal1 = { ...rules, gaps: [1, 1, 1, 1], then: 1, gap_unit: "calendar" as const };
  const mary = ev("out", "2026-11-17T21:00:00");
  check("9 PM Tue + 1 day: not due at midnight", followupState(record(), [], [mary], cal1, new Date("2026-11-18T00:05:00")).kind, "waiting");
  check("…not due at 8:59 PM Wed", followupState(record(), [], [mary], cal1, new Date("2026-11-18T20:59:00")).kind, "waiting");
  check("…due from 9 PM Wed", followupState(record(), [], [mary], cal1, new Date("2026-11-18T21:00:00")).kind, "due");
  const waiting = followupState(record(), [], [mary], cal1, new Date("2026-11-18T10:00:00"));
  check("the reminder says the time", /from 9:00\sPM/.test(flagFor(waiting)?.long || ""), true);
  const fri = ev("out", "2026-11-20T21:00:00");
  check("Fri 9 PM + 1 day lands on Saturday: Monday 9 PM", [followupState(record(), [], [fri], cal1, new Date("2026-11-23T20:00:00")).kind, followupState(record(), [], [fri], cal1, new Date("2026-11-23T21:01:00")).kind], ["waiting", "due"]);
}

// Autopilot's emails count once: waiting = scheduled (by Autopilot), sent = sent until the sync brings the real one.
{
  const q = (id: string, status: string, gmail_id = "") => ({ id, creator_id: "c1", mailbox: "Me@X.com", thread_id: "t1", send_at: "2026-11-17T21:00:00Z", status, gmail_id, sent_at: status === "sent" ? "2026-11-17T21:00:05Z" : null });
  const real = [ev("out", "2026-11-17T21:00:05Z", { gmail_id: "gm1" })];
  const out = withAutopilot([], [q("a", "pending"), q("b", "sent", "gm1"), q("c", "sent", "gm2"), q("d", "cancelled")], real);
  check("autopilot: waiting counts as scheduled by Autopilot", out.filter((x) => x.scheduled && x.autopilot).length, 1);
  check("autopilot: sent and already tracked → not twice", out.some((x) => x.key === "autopilot:b"), false);
  check("autopilot: sent, not tracked yet → counts as sent", out.find((x) => x.key === "autopilot:c")?.scheduled, false);
  check("autopilot: cancelled never counts", out.some((x) => x.key === "autopilot:d"), false);
}

console.log(fail ? `${fail} failed` : "all passed");

// Brands: every person is their own lane, and someone answering covers the rest.
{
  const brand = { id: "b1", name: "Acme", pipeline_status: "contacted", date_contacted: "2026-11-02", archived_at: null, lost_at: null, status_updated_at: "2026-11-02T10:00:00" } as unknown as Brand;
  const person = (id: string, email: string, first: string): BrandContact => ({ id, user_id: "u", brand_id: "b1", first_name: first, last_name: "Doe", title: "Partnerships", email, linkedin_url: "", pipeline_status: "contacted", date_contacted: "2026-11-02", notes: "", lost_reason: "", lost_at: null, created_at: "2026-11-01" });
  const anna = person("p1", "anna@acme.com", "Anna"), ben = person("p2", "ben@acme.com", "Ben");
  // A brand's team inbox is one of its people too (there is no "general email" any more).
  const inbox: BrandContact = { ...person("p3", "hello@acme.com", "Partnerships"), last_name: "", title: "Shared inbox" };
  const be = (dir: "in" | "out", at: string, who: string, thread: string, extra: Partial<EmailEvent> = {}) => ev(dir, at, { entity_type: "brand", entity_id: "b1", counterpart: who, thread_id: thread, ...extra });
  const mail = [be("out", "2026-11-02T10:00:00", "anna@acme.com", "ta"), be("out", "2026-11-02T10:05:00", "ben@acme.com", "tb"), be("out", "2026-11-02T10:10:00", "hello@acme.com", "tg")];
  const now = new Date("2026-11-04T12:00:00");
  const lanes = brandLanes(brand, [anna, ben, inbox], mail, [], rules, now);
  check("brand: one lane per person, the team inbox included", lanes.map((l) => l.label), ["Anna Doe", "Ben Doe", "Partnerships"]);
  check("brand: each lane has its own follow-up due", lanes.map((l) => l.state.kind), ["due", "due", "due"]);
  // Ben answers: he needs a reply, Anna and the inbox are covered.
  const withReply = [...mail, be("in", "2026-11-03T09:00:00", "ben@acme.com", "tb")];
  const l2 = brandLanes(brand, [anna, ben, inbox], withReply, [], rules, now);
  check("brand: the person who answered needs a reply", l2.find((l) => l.key === "p:p2")?.state.kind, "reply-needed");
  check("brand: everyone else there is covered", l2.filter((l) => l.key !== "p:p2").map((l) => l.state.kind === "idle" ? (l.state as { reason: string }).reason : l.state.kind), ["covered", "covered"]);
  check("brand: the brand shows the lane that needs you", leadLane(l2)?.label, "Ben Doe");
  const chase = chaseList([], [brand], [], withReply, rules, now, rules, [anna, ben]);
  check("brand chase: reply needed, named", flagFor(chase[0].state)?.short, "Reply · 1d · Ben");
  // A colleague answering in Anna's thread belongs to Anna's conversation.
  const colleague = brandLanes(brand, [anna, ben], [...mail, be("in", "2026-11-03T09:00:00", "carla@acme.com", "ta")], [], rules, now);
  check("brand: a colleague's answer joins that thread's person", colleague.find((l) => l.key === "p:p1")?.state.kind, "reply-needed");
  check("…and is named as who answered", colleague.find((l) => l.key === "p:p1")?.via, ["carla@acme.com"]);
  // Someone you never saved gets their own lane — nothing is lost.
  const stranger = brandLanes(brand, [anna], [be("out", "2026-11-02T10:00:00", "press@acme.com", "tp")], [], rules, now);
  check("brand: an unsaved address is its own lane", stranger.map((l) => l.kind), ["person", "other"]);
  // A LinkedIn DM logged to Ben is Ben's touch.
  const dm: Followup = { id: "f9", user_id: "u", creator_id: null, brand_id: "b1", contact_id: "p2", kind: "followup", channel: "linkedin", note: "", at: "2026-11-04T09:00:00" };
  const l3 = brandLanes(brand, [anna, ben], mail, [dm], rules, now);
  check("brand: a touch logged to a person moves only their clock", l3.find((l) => l.key === "p:p2")?.state.kind, "waiting");
  // Brand rules are their own.
  const slow = rulesFrom({ gaps: [5, 5, 5] });
  check("brand rules: brands wait their own gaps", chaseList([], [brand], [], mail, rules, now, slow, [anna])[0].state.kind, "waiting");
  // Ben says no for himself: only Ben is closed, Anna and the inbox are still chased (not "covered").
  const benNo = brandLanes(brand, [anna, ben], [...mail, be("in", "2026-11-03T09:00:00", "ben@acme.com", "tb", { reply_kind: "no", intent: "no_person" })], [], rules, now);
  check("person no: the inbox is still chased too", benNo[2].state.kind, "due");
  check("person no: Ben is not chased", ["due", "waiting", "reply-needed"].includes(benNo[1].state.kind), false);
  check("person no: Anna still due", benNo[0].state.kind, "due");
  // Anna is away until January with a stand-in: no follow-up into her empty inbox.
  const away = brandLanes(brand, [anna, ben], [...mail, be("in", "2026-11-02T10:01:00", "anna@acme.com", "ta", { reply_kind: "auto", intent: "away", intent_until: "2027-01-05", intent_to: "riikka@acme.com" })], [], rules, now);
  const as = away[0].state as { kind: string; reason?: string; until?: string; by?: string };
  check("away: Anna waits until she's back, with her stand-in", [as.kind, as.reason, as.until, as.by], ["idle", "away", "2027-01-05", "riikka@acme.com"]);
  check("away: an out-of-office covers nobody", away[1].state.kind, "due");
  // Several people due at once: the brand's flag counts them and names everyone (owner, Dec 3 2026 — Emma + Magdalena).
  const two = chaseList([], [brand], [], mail.slice(0, 2), rules, now, rules, [anna, ben])[0];
  check("two due: the flag says 2 people, not one name", flagFor(two.state)?.short, "Follow up today · 2 people");
  check("two due: both names in the details, most urgent first", flagFor(two.state)?.long.startsWith("2 people need a follow-up: Anna Doe and Ben Doe. Anna Doe first — "), true);
  check("three due (with the inbox): 3 people", flagFor(chaseList([], [brand], [], mail, rules, now, rules, [anna, ben])[0].state)?.short, "Follow up today · 3 people");
  check("one due: still the name", flagFor(chaseList([], [brand], [], mail.slice(0, 1), rules, now, rules, [anna])[0].state)?.short, "Follow up today · Anna");
  // Ben answered before you first wrote to Anna (so she isn't covered): a reply to Ben and a follow-up to Anna, both owed.
  const mixed = chaseList([], [brand], [], [be("out", "2026-10-30T10:00:00", "ben@acme.com", "tb"), be("in", "2026-11-02T09:00:00", "ben@acme.com", "tb"), mail[0]], rules, now, rules, [anna, ben])[0];
  check("mixed: reply + follow-up, both counted", [flagFor(mixed.state)?.short, flagFor(mixed.state)?.long.split(". ")[0]], ["Reply + follow up · 2 people", "Ben Doe needs a reply, Anna Doe needs a follow-up"]);
  check("covered people are not counted", flagFor(chase[0].state)?.short, "Reply · 1d · Ben");
}

// Owner, Dec 8 2026: emailed Mon 2:14 AM, brand rule "1 business day of waiting" → a whole business
// day in between (Tuesday) → follow up Wednesday. "Every day" would be 24 h: Tuesday 2:14 AM.
{
  const biz = rulesFrom({ gaps: [1, 2, 4], then: 4, gap_unit: "business", workdays: [1, 2, 3, 4, 5] });
  const sent = ev("out", "2026-12-07T02:14:00", { thread_id: "th" });
  const tue = followupState(record(), [], [sent], biz, new Date("2026-12-08T00:28:00"));
  check("business 1: Mon email waits for Wednesday", [tue.kind, tue.kind === "waiting" ? tue.due : ""], ["waiting", "2026-12-09"]);
  check("business 1: still waiting Tuesday evening", followupState(record(), [], [sent], biz, new Date("2026-12-08T23:59:00")).kind, "waiting");
  check("business 1: due Wednesday", followupState(record(), [], [sent], biz, new Date("2026-12-09T00:01:00")).kind, "due");
  const daily = rulesFrom({ gaps: [1, 2, 4], then: 4, gap_unit: "calendar", workdays: [1, 2, 3, 4, 5] });
  const before = followupState(record(), [], [sent], daily, new Date("2026-12-08T02:00:00"));
  const after = followupState(record(), [], [sent], daily, new Date("2026-12-08T02:15:00"));
  check("every day 1: 24 h later, same clock time", [before.kind, after.kind], ["waiting", "due"]);
}

// Owner, Dec 8 2026: "on the weekend it said 8 for Monday, on Monday I had 30". On a no-follow-up day the
// count for Monday is what's due now plus what comes due by Monday.
{
  const biz = rulesFrom({ gaps: [1, 1, 1], gap_unit: "business", workdays: [1, 2, 3, 4, 5] });
  const sat = new Date("2026-12-05T12:00:00");
  const thu = followupState(record(), [], [ev("out", "2026-12-03T10:00:00", { thread_id: "a" })], biz, sat);
  const fri = followupState(record(), [], [ev("out", "2026-12-04T10:00:00", { thread_id: "b" })], biz, sat);
  const tue = followupState(record(), [], [ev("out", "2026-12-01T10:00:00", { thread_id: "c" })], biz, sat);
  check("weekend: Thursday's email comes due Monday", [thu.kind, thu.kind === "waiting" ? thu.due : ""], ["waiting", "2026-12-07"]);
  check("weekend: …so it's on Monday's list", dueBy(thu, "2026-12-07"), true);
  check("weekend: Friday's email comes due Tuesday, not Monday's", [fri.kind === "waiting" ? fri.due : fri.kind, dueBy(fri, "2026-12-07")], ["2026-12-08", false]);
  check("weekend: already due counts", [tue.kind, dueBy(tue, "2026-12-07")], ["due", true]);
  const mon = followupState(record(), [], [ev("out", "2026-12-03T10:00:00", { thread_id: "a" })], biz, new Date("2026-12-07T08:00:00"));
  check("weekend: and on Monday it is due", mon.kind, "due");
}

// Owner, Dec 8 2026: "Every day" follow-ups never count weekends — "if I emailed someone on Friday and it needs
// 1 day, it doesn't make it available on Saturday, it says okay on Monday; after 3 days from Friday it's not Monday
// but Wednesday". Same clock time; the new-thread and after-a-no waits still count every day.
{
  const daily = rulesFrom({ gaps: [1, 2, 3, 4], then: 1, gap_unit: "calendar", workdays: [1, 2, 3, 4, 5] });
  const at = (gap: number, sent: string, now: string) => followupState(record(), [], [ev("out", sent, { thread_id: "th" })], { ...daily, gaps: [gap] }, new Date(now));
  const due = (s: FollowupState) => (s.kind === "waiting" || s.kind === "due" ? `${s.kind} ${s.due}` : s.kind);
  check("every day: Fri 10:00 + 1 → Mon 10:00", [due(at(1, "2026-12-04T10:00:00", "2026-12-05T12:00:00")), at(1, "2026-12-04T10:00:00", "2026-12-07T09:59:00").kind, at(1, "2026-12-04T10:00:00", "2026-12-07T10:00:00").kind], ["waiting 2026-12-07", "waiting", "due"]);
  check("every day: Fri + 3 → Wed, not Mon", [due(at(3, "2026-12-04T10:00:00", "2026-12-07T12:00:00")), at(3, "2026-12-04T10:00:00", "2026-12-09T10:00:00").kind], ["waiting 2026-12-09", "due"]);
  check("every day: Thu + 2 → Mon", due(at(2, "2026-12-03T15:00:00", "2026-12-04T12:00:00")), "waiting 2026-12-07");
  check("every day: Mon + 3 → Thu", due(at(3, "2026-12-07T09:00:00", "2026-12-08T12:00:00")), "waiting 2026-12-10");
  check("every day: sent Saturday + 1 → Monday", due(at(1, "2026-12-05T11:00:00", "2026-12-06T12:00:00")), "waiting 2026-12-07");
  check("every day: Fri + 5 → next Fri", due(at(5, "2026-12-04T10:00:00", "2026-12-07T12:00:00")), "waiting 2026-12-11");
  const holiday = { ...daily, gaps: [1], holidays: ["2026-12-07"] };
  check("every day: a holiday Monday doesn't count either", due(followupState(record(), [], [ev("out", "2026-12-04T10:00:00", { thread_id: "th" })], holiday, new Date("2026-12-05T12:00:00"))), "waiting 2026-12-08");
  const late = at(1, "2026-12-03T10:00:00", "2026-12-07T12:00:00");
  check("every day: due Fri, on Monday it is 1 day late (the weekend doesn't count)", late.kind === "due" ? late.overdueDays : -1, 1);
  check("every day: settings preview Mon → Tue → Thu → Tue → Mon", cadencePreview({ ...daily, thread_cap: 4 }, new Date("2026-12-07T00:00:00")).slice(0, 5).map((p) => dayKey(p.date)), ["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-15", "2026-12-21"]);
  // …and it's a choice (owner, Dec 8 2026: "make it a choice: include weekends or not").
  const incl = (gap: number, sent: string, now: string) => followupState(record(), [], [ev("out", sent, { thread_id: "th" })], { ...daily, gaps: [gap], gap_days_off: true }, new Date(now));
  check("weekends counted: Fri 10:00 + 1 → Sat 10:00", [due(incl(1, "2026-12-04T10:00:00", "2026-12-05T09:00:00")), incl(1, "2026-12-04T10:00:00", "2026-12-05T10:00:00").kind], ["waiting 2026-12-05", "due"]);
  check("weekends counted: Fri + 3 → Mon", due(incl(3, "2026-12-04T10:00:00", "2026-12-05T12:00:00")), "waiting 2026-12-07");
  const lateIncl = incl(1, "2026-12-03T10:00:00", "2026-12-07T12:00:00");
  check("weekends counted: due Fri, Monday is 3 days late", lateIncl.kind === "due" ? lateIncl.overdueDays : -1, 3);
  check("weekends counted: on a light Saturday it's on Monday's list", dueBy(incl(1, "2026-12-04T10:00:00", "2026-12-05T12:00:00"), "2026-12-07"), true);
  check("weekends counted: settings preview Fri → Sat → Mon", cadencePreview({ ...daily, gap_days_off: true, thread_cap: 4 }, new Date("2026-12-04T00:00:00")).slice(0, 3).map((p) => dayKey(p.date)), ["2026-12-04", "2026-12-05", "2026-12-07"]);
  check("rulesFrom keeps the choice, off by default", [rulesFrom({ gap_days_off: true }).gap_days_off, rulesFrom({}).gap_days_off, rulesFrom({ gap_days_off: "yes" }).gap_days_off], [true, false, false]);
  check("every day: the new-thread wait still counts every day", dayKey(addDays(new Date("2026-12-04T00:00:00"), 3, "calendar", daily)), "2026-12-07");
}

{
  // Dec 8 2026 (owner: "I had about 40 new threads today, after saving the settings none"): the new-thread wait
  // went from 14 to 27 days. Nothing resets — the window still counts from the 4th follow-up, it just ends later.
  const creator = { id: "c1", name: "W", pipeline_status: "contacted", date_contacted: "2026-11-10", archived_at: null } as never;
  const mail = ["2026-11-10T10:00:00", "2026-11-11T10:00:00", "2026-11-12T10:00:00", "2026-11-13T10:00:00", "2026-11-17T10:00:00"].map((at) => ev("out", at));
  const now = new Date("2026-12-08T12:00:00");
  const two = rulesFrom({ gaps: [1, 1, 1], then: 1, new_thread_gap: 14, new_thread_late: 21, new_thread_unit: "calendar" });
  const four = rulesFrom({ gaps: [1, 1, 1], then: 1, new_thread_gap: 27, new_thread_late: 28, new_thread_unit: "calendar" });
  check("2 weeks: the new thread is due now", listCounts(chaseList([creator], [], [], mail, two, now), "creator"), { follow: 0, thread: 1, again: 0, threadWaiting: 0 });
  check("27 days: the same clock, due Dec 14 instead", listCounts(chaseList([creator], [], [], mail, four, now), "creator"), { follow: 0, thread: 0, again: 0, threadWaiting: 1, nextThread: "2026-12-14" });
  check("brands are counted apart", listCounts(chaseList([creator], [], [], mail, two, now), "brand").thread, 0);
}

{
  // Dec 8 2026 (owner — Nicholas): on WhatsApp with email reminders off since November, said no by email on Nov 11,
  // then a NEW email thread four weeks later. The CRM said "1st follow-up is due · 20d late" (the clock ran from the
  // Nov 5 WhatsApp ping, from before the no and before the new thread). It must follow the new thread, as for anyone.
  const nick = (extra: Record<string, unknown> = {}) => ({ type: "creator" as const, record: { id: "c1", pipeline_status: "contacted" as const, date_contacted: "2026-10-20", archived_at: null, contact_channel: "whatsapp", email_followups: false, ...extra } });
  const old = (dir: "in" | "out", at: string, extra: Partial<EmailEvent> = {}) => ev(dir, at, { thread_id: "1a1586941eebd4a9", subject: "Its that obvious?", ...extra });
  const mail = [old("out", "2026-10-20T21:59:00Z"), old("out", "2026-10-22T20:16:13Z"), old("out", "2026-11-03T15:22:40Z"), old("out", "2026-11-11T19:34:29Z"), old("in", "2026-11-11T19:35:21Z", { reply_kind: "no" })];
  const fresh = ev("out", "2026-12-08T20:35:28Z", { thread_id: "1a257594548ec558", subject: "do they work?" });
  const logged: Followup[] = [
    { id: "f1", user_id: "u", creator_id: "c1", brand_id: null, kind: "followup", channel: "", note: "", at: "2026-10-22T20:16:25Z" },
    { id: "f2", user_id: "u", creator_id: "c1", brand_id: null, kind: "followup", channel: "whatsapp", note: "", at: "2026-11-05T19:23:44Z" },
  ];
  const now = new Date("2026-12-08T21:00:00Z");
  const s = followupState(nick(), logged, [...mail, fresh], rules, now);
  check("Nicholas: the new thread is followed, not 20 days late", [s.kind, s.kind === "waiting" ? s.round : 0, s.thread?.active], ["waiting", 1, "1a257594548ec558"]);
  check("Nicholas: its first email sets the clock (email leads again)", [s.kind === "waiting" ? s.last.at : "", s.touches.find((t) => t.at === fresh.at)?.revived], [fresh.at, "thread"]);
  check("Nicholas: the profile says once that reminders follow it now", s.thread?.fresh, true);
  check("Nicholas: the first follow-up is due after the usual wait", s.kind === "waiting" ? s.due : s.kind, dayKey(new Date("2026-12-10T00:00:00")));
  // He answers in the OLD thread: your turn there, flagged as such.
  const back = old("in", "2026-12-09T10:00:00Z");
  const s2 = followupState(nick(), logged, [...mail, fresh, back], rules, new Date("2026-12-09T12:00:00Z"));
  check("Nicholas: a reply in the old thread → reply needed there", [s2.kind, flagFor(s2)?.short], ["reply-needed", "Replied in old thread"]);
  // You answer there by email (email reminders still off): that's your answer, not nothing — and the app asks where to go on.
  const answer = old("out", "2026-12-09T13:00:00Z");
  const s3 = followupState(nick(), logged, [...mail, fresh, back, answer], rules, new Date("2026-12-09T14:00:00Z"));
  check("Nicholas: answering by email clears it even with email reminders off", [s3.kind, s3.kind === "waiting" ? s3.last.at : ""], ["waiting", answer.at]);
  check("…and asks which thread continues", s3.thread?.ask, true);
  // A WhatsApp message after the new thread hands the clock back to WhatsApp.
  const wa: Followup = { id: "f3", user_id: "u", creator_id: "c1", brand_id: null, kind: "followup", channel: "whatsapp", note: "", at: "2026-12-10T09:00:00Z" };
  const s4 = followupState(nick(), [...logged, wa], [...mail, fresh], rules, new Date("2026-12-10T10:00:00Z"));
  check("Nicholas: a later WhatsApp message sets the clock again", [s4.kind === "waiting" ? s4.last.channel : s4.kind, s4.touches.find((t) => t.at === fresh.at)?.quiet], ["whatsapp", true]);
  // Email reminders on (the usual case): the same new thread, followed the same way.
  const s5 = followupState(record({ date_contacted: "2026-10-20" }), [logged[1]], [...mail, fresh], rules, now);
  check("new thread after a no (email on): followed from its first email", [s5.kind, s5.kind === "waiting" ? s5.round : 0, s5.kind === "waiting" ? s5.last.at : ""], ["waiting", 1, fresh.at]);
  // Nothing on another channel ever: the switch alone keeps email quiet (as before).
  const s6 = followupState(nick(), [], [old("out", "2026-12-01T10:00:00Z")], rules, now);
  check("email off, never messaged elsewhere: emails stay quiet", s6.kind === "idle" || s6.touches.every((t) => t.quiet), true);
}

{
  // Brands: each person keeps their own thread choice (owner, Dec 8 2026 — "perfect for brands too").
  const brand = { id: "b1", name: "Acme", pipeline_status: "contacted", date_contacted: "2026-11-02", archived_at: null, lost_at: null, status_updated_at: "2026-11-02T10:00:00" } as unknown as Brand;
  const person = (id: string, email: string, first: string): BrandContact => ({ id, user_id: "u", brand_id: "b1", first_name: first, last_name: "Doe", title: "Partnerships", email, linkedin_url: "", pipeline_status: "contacted", date_contacted: "2026-11-02", notes: "", lost_reason: "", lost_at: null, created_at: "2026-11-01" });
  const anna = person("p1", "anna@acme.com", "Anna"), ben = person("p2", "ben@acme.com", "Ben");
  const be = (dir: "in" | "out", at: string, who: string, thread: string) => ev(dir, at, { entity_type: "brand", entity_id: "b1", counterpart: who, thread_id: thread });
  const mail = [be("out", "2026-11-02T10:00:00Z", "anna@acme.com", "aa0000000001"), be("out", "2026-11-20T10:00:00Z", "anna@acme.com", "aa0000000002"), be("out", "2026-11-02T10:05:00Z", "ben@acme.com", "bb0000000001"), be("out", "2026-11-21T10:05:00Z", "ben@acme.com", "bb0000000002")];
  const now = new Date("2026-11-22T12:00:00Z");
  const auto = brandLanes(brand, [anna, ben], mail, [], rules, now);
  check("brand: each person's newest thread is followed and announced", auto.map((l) => [l.state.thread?.active, l.state.thread?.fresh]), [["aa0000000002", true], ["bb0000000002", true]]);
  // "Got it" on Anna, then "Use another thread" on Ben (his first one): each pick stays with its person.
  let picks = pickThread({}, "aa0000000002", "2026-11-22T12:00:00Z");
  picks = pickThread(picks, "bb0000000001", "2026-11-22T12:01:00Z");
  const picked = brandLanes({ ...brand, thread_picks: picks }, [anna, ben], mail, [], rules, now);
  check("brand: Anna's Got it holds (no more New thread strip)", [picked[0].state.thread?.active, picked[0].state.thread?.fresh], ["aa0000000002", false]);
  check("brand: Ben follows the thread you chose for him", picked[1].state.thread?.active, "bb0000000001");
  check("thread picks: junk is dropped, the newest are kept", [Object.keys(threadPicksFrom({ "<x>": "2026-01-01", aa0000000001: "nope", bb0000000002: "2026-11-01T00:00:00Z" })), Object.keys(threadPicksFrom(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`abc${String(i).padStart(3, "0")}`, `2026-11-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`])))).length], [["bb0000000002"], 40]);
}

if (fail) throw new Error(`${fail} failed`);
