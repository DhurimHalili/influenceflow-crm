// Did they say no? Read from the Gmail reply rules (`_shared/replyReader.ts`):
//   "no"    — a clear no ("Not at the moment.", "Not interested", "No, thanks").
//             Gmail moves them to Denied by itself (live stages only).
//   "maybe" — reads like a no but a person could still mean "later"
//             ("Probably not", "Maybe next year", "Too busy right now").
//             Nothing moves: the record is flagged until you decide.
// A no belongs to its conversation: once you start a NEW thread with them after it (sent, not just scheduled) and
// they haven't answered since, it's a fresh try — no "Said no" tag, and Autopilot follows that thread up
// (owner, Dec 4 2026). A new answer (in any thread) is read again on its own.
// Pure — no React, no DOM.

import type { EmailEvent, EntityStatus } from "../types";

export type NoLevel = "no" | "maybe";
export type NoVerdict = {
  level: NoLevel;
  /** The reply that said it. */
  event: EmailEvent;
  /** You already answered the question: the status was set by hand after it. */
  settled: boolean;
};

type Rec = { id: string; pipeline_status: EntityStatus; status_updated_at?: string | null; status_source?: "manual" | "gmail" };

/** Their latest real reply (not an auto-reply, not a management decline), per record id. */
export function latestReplies(events: EmailEvent[]) {
  const map = new Map<string, EmailEvent>();
  for (const e of events) {
    if (e.direction !== "in" || e.reply_kind === "auto" || e.reply_kind === "reaction" || e.reply_kind === "managed_no") continue;
    const prev = map.get(e.entity_id);
    if (!prev || e.at > prev.at) map.set(e.entity_id, e);
  }
  return map;
}

/** When you started each Gmail thread with them (your first sent email in it), per record id → thread id → time. */
export function threadsStarted(events: EmailEvent[]) {
  const map = new Map<string, Map<string, string>>();
  for (const e of events) {
    if (e.direction !== "out" || e.scheduled || !e.thread_id) continue;
    const m = map.get(e.entity_id) || new Map<string, string>();
    const prev = m.get(e.thread_id);
    if (!prev || e.at < prev) m.set(e.thread_id, e.at);
    map.set(e.entity_id, m);
  }
  return map;
}

/** You started a new thread with them after this reply (they haven't answered since — it's their latest reply). */
export const newThreadAfter = (last: Pick<EmailEvent, "at" | "thread_id">, started: Map<string, string> | undefined) =>
  !!started && [...started].some(([thread, at]) => thread !== (last.thread_id || "") && at > last.at);

export function noVerdict(record: Rec, last: EmailEvent | undefined, started?: Map<string, string>): NoVerdict | null {
  if (!last || (last.reply_kind !== "no" && last.reply_kind !== "maybe_no")) return null;
  // A fresh thread you started after their no, unanswered so far: a new try, not a no (their status decides if Denied).
  if (newThreadAfter(last, started)) return null;
  // A brand's reply read person by person: "talk to Jane" / interest is no no at all, and one person's no
  // only closes the brand once the brand is Denied (until then the brand page asks you).
  if (last.entity_type === "brand" && (last.intent === "redirect" || last.intent === "interested" || (last.intent === "no_person" && record.pipeline_status !== "denied"))) return null;
  const level: NoLevel = last.reply_kind === "no" ? "no" : "maybe";
  const handSetAfter = record.status_source !== "gmail" && !!record.status_updated_at && new Date(record.status_updated_at).getTime() > new Date(last.at).getTime();
  return { level, event: last, settled: handSetAfter };
}

/**
 * Who belongs under "Not interested": a clear no, a maybe-no you haven't
 * decided on yet, and anyone you marked Denied. A maybe you settled by moving
 * them on (say, to Negotiating) is not listed.
 */
export function notInterested(record: Rec, verdict: NoVerdict | null): NoLevel | "denied" | null {
  if (verdict?.level === "maybe" && !verdict.settled && record.pipeline_status !== "denied") return "maybe";
  if (verdict?.level === "no" && record.pipeline_status !== "denied" && !verdict.settled) return "no";
  if (record.pipeline_status === "denied") return verdict?.level === "no" || verdict?.level === "maybe" ? "no" : "denied";
  return null;
}

/** "maybe" first (needs your call), then clear no's, then other Denied. */
export const NOT_INTERESTED_ORDER: Record<NoLevel | "denied", number> = { maybe: 0, no: 1, denied: 2 };

/** The words they wrote, trimmed to the answer (no quoted thread, no signature padding). */
export function replyQuote(e: EmailEvent, max = 140) {
  const text = String(e.snippet || "")
    .replace(/[‘’]/g, "'")
    .replace(/\bOn (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s[^]*$/, "")
    .replace(/\bOn [^?!]{4,200}? wrote:[^]*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
