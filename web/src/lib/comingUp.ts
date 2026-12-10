// Coming up (owner, Dec 10 2026 — "today is a new day and it says 0 follow-ups, but the brand I emailed yesterday
// at 5 PM hits 24 h at 5 PM today. Until then it says 0, or it's 3 AM and I go to sleep thinking there's nothing
// today"): the follow-ups that are not due YET but will be — later today at a clock time, and on the next
// follow-up day. "Follow up now" stays what it is (due now); this is what comes after it.
//
//   • ONLY normal-day ("every day", Settings → Follow-up rules) follow-ups (owner, Dec 10 2026 — "influencers are on
//     business days, why is it showing there? business days, brand or influencer, never show"): those are due at a
//     minute — the minute you sent + n × 24 h — so "nothing due" at 8 PM can turn into a follow-up at 10 PM, or at
//     3 AM for a brand in China. Business-day waits, new threads and try-agains are whole days (due from 00:00, already
//     in "Follow up now" the moment the day starts): never here.
//   • Later today: the ones whose minute falls later today, earliest first, with the time.
//   • Next follow-up day: tomorrow — or, when tomorrow is a no-follow-up day (Settings → Weekends), the day they
//     come back ("Monday"), with the time each opens.
//   • A brand counts per PERSON (each has their own clock): "CookUnity · Rina 5:12 PM".
//   • Not counted: scheduled emails (they're done), a try-again already scheduled, people away until a date,
//     covered by a colleague's answer, snoozed, on the Bench, archived, won.
//   • `wake`: the next moment anything turns due (any record, any lane) — the app re-reads its lists then, so a
//     5:12 PM follow-up moves into "Follow up now" at 5:12 PM without a reload, and never needs a data download.
// Pure: no React, no network.

import type { Chase, FollowupState } from "./followupEngine.ts";
import { dayKey } from "./days.ts";

/** Kept as a type for the tooltip words; only "followup" is listed now (normal-day follow-ups). */
export type SoonAct = "followup" | "thread" | "again";
export type Soon = {
  type: "creator" | "brand"; id: string; name: string;
  /** A brand's person ("Rina Nagashima"); "" for an influencer. */
  who: string;
  act: SoonAct;
  /** The day it comes due (YYYY-MM-DD, local). */
  day: string;
  /** The moment it comes due (ISO) — the clock time for every-day waits, else the day's start. */
  at: string;
  /** True when it has a clock time ("Same time" waits); false = due all day from 00:00. */
  timed: boolean;
  /** Which follow-up it will be (1 = the 1st follow-up); 0 for a new thread or a try-again. */
  nth: number;
};
export type ComingUp = {
  /** Due later today, earliest first (empty on a no-follow-up day — those wait in "Waiting for <day>"). */
  later: Soon[];
  /** Due after today and by the next follow-up day, earliest first. */
  next: Soon[];
  /** The next follow-up day's key, and how to say it ("tomorrow", "Monday"). */
  nextDay: string;
  nextWord: string;
  /** Records (influencers / brands) in each list — what the list chips count and filter. */
  laterIds: Set<string>;
  nextIds: Set<string>;
  /** Epoch ms of the next moment a waiting follow-up turns due, or null. */
  wake: number | null;
};

/** The states of one record that can come due: a brand's every person, else the record's own state. */
const statesOf = (c: Chase): FollowupState[] => (c.type === "brand" && c.lanes?.length ? c.lanes : [c.state]);

/**
 * When this state comes due at a minute, or null. Only a normal-day follow-up has a minute (`state.at`, set by the
 * engine for "every day" rules only); a business-day wait, a new thread or a try-again is a whole day — null.
 */
function dueOf(s: FollowupState): { act: SoonAct; day: string; at: string; timed: boolean; nth: number } | null {
  if (s.cancel || s.kind !== "waiting") return null;
  // A scheduled email is your follow-up, done; a scheduled try-again after a no too.
  if (s.last.scheduled || s.afterNo || s.next === "new-thread" || !s.at || !s.due) return null;
  const at = new Date(s.at);
  if (Number.isNaN(at.getTime())) return null;
  return { act: "followup", day: dayKey(at), at: at.toISOString(), timed: true, nth: s.sent ?? s.round };
}

/**
 * What comes due later today and by the next follow-up day.
 * `nextDay` = the next day follow-ups go out (tomorrow, or after a no-follow-up weekend day); `paused` = today is a
 * no-follow-up day (then "later today" stays empty — the parked list already holds today and tomorrow's work).
 */
export function comingUp(list: Chase[], now: Date, opts: { nextDay: string; nextWord: string; paused?: boolean }): ComingUp {
  const today = dayKey(now);
  const nowMs = now.getTime();
  const later: Soon[] = [];
  const next: Soon[] = [];
  let wake: number | null = null;
  for (const c of list) {
    for (const s of statesOf(c)) {
      const d = dueOf(s);
      if (!d) continue;
      const atMs = new Date(d.at).getTime();
      // The next moment the lists change by themselves (a timed wait reaching its minute).
      if (d.timed && atMs > nowMs && (wake === null || atMs < wake)) wake = atMs;
      const item: Soon = { type: c.type, id: c.id, name: c.name, who: c.type === "brand" ? s.who || "" : "", ...d };
      if (d.day === today) {
        // Due today but not yet: only a timed wait can be (a whole-day one is due from 00:00).
        if (!opts.paused && d.timed && atMs > nowMs) later.push(item);
      } else if (d.day > today && d.day <= opts.nextDay) next.push(item);
    }
  }
  const byTime = (a: Soon, b: Soon) => a.day.localeCompare(b.day) || (a.timed === b.timed ? a.at.localeCompare(b.at) : a.timed ? 1 : -1) || a.name.localeCompare(b.name) || a.who.localeCompare(b.who);
  later.sort(byTime);
  next.sort(byTime);
  return { later, next, nextDay: opts.nextDay, nextWord: opts.nextWord, laterIds: new Set(later.map((s) => s.id)), nextIds: new Set(next.map((s) => s.id)), wake };
}

/** "the 2nd follow-up" / "a new thread" / "a fresh email (said no)". */
export const soonWhat = (s: Pick<Soon, "act" | "nth">) => {
  if (s.act === "thread") return "a new thread";
  if (s.act === "again") return "a fresh email — they said no";
  const n = Math.max(1, s.nth);
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] || "th";
  return `your ${n}${tail} follow-up`;
};

/** Every record id in one list, with its earliest moment (the list sorts by it when the chip is on). */
export const firstAt = (items: Soon[]) => { const m = new Map<string, number>(); for (const s of items) { const t = new Date(s.at).getTime(); const was = m.get(s.id); if (was === undefined || t < was) m.set(s.id, t); } return m; };
