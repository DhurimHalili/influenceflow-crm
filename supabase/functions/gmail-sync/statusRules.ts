// Pure status rules the sync applies to each email (applyStatuses in index.ts), kept apart so they can be tested.

type Mail = { direction: string; scheduled?: boolean | null; thread_id?: string | null; in_reply_to?: string | null; subject?: string | null };

/** Your email is the first one seen in its Gmail thread (sent, not waiting in Scheduled). */
export const opensThread = (ev: Mail, seen: Set<string>) => ev.direction === "out" && !ev.scheduled && !!ev.thread_id && !seen.has(ev.thread_id);

/**
 * …and it really starts a conversation: not a reply to anything (no In-Reply-To, no "Re:"/"Fwd:"). Guards the edge
 * of the 180-day window the sync reads, where a follow-up in an older thread is the first email seen in it.
 */
export const freshThread = (ev: Mail, seen: Set<string>) => opensThread(ev, seen) && !String(ev.in_reply_to || "").trim() && !/^\s*(re|fwd?)\s*:/i.test(String(ev.subject || ""));

/**
 * A new thread after they replied is a new email (owner, Dec 9 2026 — TMT: his team answered in November, the
 * December thread sat "Replied" and Autopilot left it to you): Replied → Contacted. Their answer — in the new thread,
 * or late in the old one — moves it to Replied again (contacted + in). Negotiating, Roster, Signed (and a brand's
 * Interested / Pitched) never move: a new thread there is part of the deal.
 */
export const restartOnNewThread = (status: string, ev: Mail, seen: Set<string>) => (status === "replied" && freshThread(ev, seen) ? "contacted" : "");
