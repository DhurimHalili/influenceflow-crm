import { useMemo, useSyncExternalStore } from "react";
import { shared } from "../lib/shared";
import type { Brand, BrandContact, Creator, EmailEvent, Followup, FollowupRules } from "../types";
import { useData } from "../contexts/DataContext";
import { chaseList, dueBy, type Chase } from "../lib/followupEngine";
import { dayKey } from "../lib/days";
import { dayShort, dayWord, followupsPaused, followupsResume, modeOn, normalizeWeekend, sendingPaused, sendingResumes, type DayMode } from "../lib/dayMode";
import { mailboxesByRecord } from "../lib/mailboxOf";
import { brandRulesOf, DEFAULT_FOLLOWUP_RULES } from "../lib/prefs";
import { latestReplies, noVerdict, notInterested, threadsStarted, type NoLevel, type NoVerdict } from "../lib/saidNo";

export type NoEntry = { verdict: NoVerdict | null; group: NoLevel | "denied"; type: "creator" | "brand"; denied: boolean };

/** Re-render at local midnight so "due today" flips without a reload. One clock for the whole app
 *  (it used to be one timer per row — 400 timers on a long brand list). */
const dayListeners = new Set<() => void>();
let currentDay = new Date().toDateString();
let dayTimer = 0;
const checkDay = () => {
  const now = new Date().toDateString();
  if (now !== currentDay) { currentDay = now; for (const l of dayListeners) l(); }
};
// A laptop that slept past midnight, or a tab the browser paused: check again the moment you're back.
const onBack = () => { if (document.visibilityState !== "hidden") checkDay(); };
const subscribeDay = (fn: () => void) => {
  dayListeners.add(fn);
  if (!dayTimer) {
    dayTimer = window.setInterval(checkDay, 30_000);
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
  }
  return () => {
    dayListeners.delete(fn);
    if (!dayListeners.size) { window.clearInterval(dayTimer); dayTimer = 0; document.removeEventListener("visibilitychange", onBack); window.removeEventListener("focus", onBack); }
  };
};
export function useToday() {
  return useSyncExternalStore(subscribeDay, () => currentDay, () => currentDay);
}

export type DayInfo = {
  mode: DayMode;
  /** Follow-ups wait today (light and scout days). */
  followupsPaused: boolean;
  /** Nothing goes out today (scout day). */
  sendingPaused: boolean;
  /** "Monday" / "tomorrow" and "Mon": when parked follow-ups come back. */
  resume: string;
  resumeShort: string;
  /** That day's key (YYYY-MM-DD): follow-ups due by then are its list. */
  resumeKey: string;
  /** When replies can go out again (scout days). */
  replyResume: string;
  replyResumeShort: string;
};

/** What kind of day today is (Settings → Follow-up rules → Weekends). */
export function useDayMode(): DayInfo {
  const data = useData();
  const day = useToday();
  const weekend = data.profile.preferences?.weekend;
  return useMemo(() => dayInfoFor(weekend, day), [weekend, day]);
}

// Every flag on a list asks for the same answer: work it out once per day and settings.
let dayCache: { key: string; info: DayInfo } | null = null;
function dayInfoFor(weekend: unknown, day: string): DayInfo {
  const key = `${day}|${JSON.stringify(weekend ?? null)}`;
  if (dayCache?.key === key) return dayCache.info;
  const info = (() => {
    const now = new Date();
    const w = normalizeWeekend(weekend as Parameters<typeof normalizeWeekend>[0]);
    const mode = modeOn(now, w);
    const r = followupsResume(now, w), rr = sendingResumes(now, w);
    return { mode, followupsPaused: followupsPaused(mode), sendingPaused: sendingPaused(mode), resume: dayWord(r, now), resumeShort: dayShort(r), resumeKey: dayKey(r), replyResume: dayWord(rr, now), replyResumeShort: dayShort(rr) };
  })();
  dayCache = { key, info };
  return info;
}

/** Follow-up state of every influencer and brand, by id — worked out once for the whole app per change. */
const chaseOf = shared((creators: Creator[], brands: Brand[], followups: Followup[], events: EmailEvent[], rules: FollowupRules, _day: string, today: DayInfo, brandRules: FollowupRules, contacts: BrandContact[]) => {
    const list = chaseList(creators, brands, followups, events, rules, new Date(), brandRules, contacts);
    const byId = new Map<string, Chase>(list.map((c) => [c.id, c]));
    const dueAll = list.filter((c) => c.state.kind === "due");
    const replyAll = list.filter((c) => c.state.kind === "reply-needed");
    // On a weekend day the work is parked, not due: nothing nags, and the
    // lists say when it comes back ("Monday").
    const due = today.followupsPaused ? [] : dueAll;
    const reply = today.sendingPaused ? [] : replyAll;
    /** Follow-ups (and on a scout day, replies) waiting for the next working day: everything that day's list will
     *  hold — due now, and what comes due by then — so Saturday's number is Monday's number. */
    const parked = { due: today.followupsPaused ? list.filter((c) => dueBy(c.state, today.resumeKey)) : [], reply: today.sendingPaused ? replyAll : [] };
    const parkedIds = new Set([...parked.due, ...parked.reply].map((c) => c.id));
    /** A scheduled follow-up would go out after their reply: cancel it in Gmail. */
    const cancel = list.filter((c) => !!c.state.cancel);
    /** Management / an autoresponder declined by email: reach them on another channel. */
    const managed = list.filter((c) => c.state.kind === "managed");
    /** Said no a while ago: time to try again. */
    const reach = list.filter((c) => c.state.kind === "reach-back");
    /** Said no by email (clear or maybe), or marked Denied: the "Not interested" list. */
    const last = latestReplies(events);
    const started = threadsStarted(events);
    const no = new Map<string, NoEntry>();
    for (const [type, records] of [["creator", creators], ["brand", brands]] as const) {
      for (const r of records) {
        if (r.archived_at) continue;
        const verdict = noVerdict(r, last.get(r.id), started.get(r.id));
        const group = notInterested(r, verdict);
        if (group) no.set(r.id, { verdict, group, type, denied: r.pipeline_status === "denied" });
      }
    }
    /** Which mailbox each record is emailed from (where the conversation runs now, and every one that ever wrote). */
    const boxes = mailboxesByRecord(list);
    return { list, byId, due, reply, cancel, managed, reach, rules, today, parked, parkedIds, no, boxes };
});

const NO_EVENTS: EmailEvent[] = [];
export function useChase() {
  const data = useData();
  const day = useToday();
  const prefs = data.profile.preferences;
  const rules = prefs?.followup_rules || DEFAULT_FOLLOWUP_RULES;
  const brandRules = useMemo(() => (prefs?.brand_followup_rules ? brandRulesOf(prefs) : rules), [prefs, rules]);
  const today = useDayMode();
  return chaseOf(data.creators, data.brands, data.followups, data.emailEvents || NO_EVENTS, rules, day, today, brandRules, data.contacts);
}
