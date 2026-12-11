// An influencer's own email addresses over time (owner, Dec 11 2026 — an influencer asked to be written to at a
// new business address instead of an old free-mail inbox; Gmail linked the new one as "someone on their team").
//
//   • Mail is filed by record, not by address: changing the main email never loses a single past email.
//   • The old main email is kept as an EARLIER email (`creators.past_emails`): still theirs, so a late reply
//     from it still counts, the inbox scan still skips it and an import with it is still a duplicate — but
//     nothing is ever written to it again (Write email, Autopilot and follow-ups use the main email).
//   • A new address Gmail links from their thread is a "team" entry; when it reads as THEIR OWN (their name or
//     channel handle is in it, or they wrote "please use this email from now on"), the profile asks once:
//     make it the main email, or keep it as their team.
// Shared with gmail-sync (`learnTeams` / `linkTeam` / the address book): explicit `.ts` imports, no packages.
import { stripQuoted } from "../../../supabase/functions/_shared/replyReader.ts";

export type PastEmail = { email: string; until: string; why?: string };

/** The fields this file reads; kept narrow so the server can pass its own rows. */
export type OwnerFacts = {
  name?: string | null;
  contact_email?: string | null;
  secondary_email?: string | null;
  secondary_email_label?: string | null;
  past_emails?: unknown;
  team?: unknown;
  socials?: unknown;
  youtube?: unknown;
};

type TeamLike = { email: string; role?: string; source?: string; why?: string; at?: string; removed?: boolean; own?: boolean; checked?: boolean };

export const PAST_MAX = 10;
const VALID = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const key = (email: string | null | undefined) => (email || "").trim().toLowerCase();

/** Earlier addresses, cleaned: valid, lower case, one each, newest first, at most PAST_MAX. */
export function pastEmailsOf(value: unknown): PastEmail[] {
  const seen = new Set<string>();
  const out: PastEmail[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const email = key(typeof r.email === "string" ? r.email : "");
    if (!VALID.test(email) || email.length > 254 || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, until: typeof r.until === "string" ? r.until.slice(0, 40) : "", ...(typeof r.why === "string" && r.why ? { why: r.why.slice(0, 160) } : {}) });
  }
  return out.sort((a, b) => b.until.localeCompare(a.until)).slice(0, PAST_MAX);
}

const teamOf = (value: unknown): TeamLike[] => (Array.isArray(value) ? value : []).filter((t): t is TeamLike => !!t && typeof t === "object" && typeof (t as TeamLike).email === "string");

// ----- does an address look like theirs? -------------------------------------

// Free inboxes: the domain says nothing about whose address it is.
const WEBMAIL = new Set(["gmail", "googlemail", "outlook", "hotmail", "live", "msn", "yahoo", "ymail", "icloud", "me", "mac", "aol", "proton", "protonmail", "pm", "gmx", "web", "mail", "bk", "inbox", "list", "yandex", "ya", "rambler", "qq", "163", "126", "naver", "daum", "zoho", "tutanota", "hey", "fastmail", "seznam", "wp", "o2", "interia", "orange", "free", "laposte", "libero", "virgilio", "t-online", "btinternet", "comcast", "verizon", "att", "rediffmail", "uol", "bol", "terra"]);
// A role in the address itself: someone who works FOR them, not them.
const ROLE_LOCAL = /(manager|mgmt|management|agent|agency|talent|assistant|^pa$|booker|representation)/;
const squash = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Their names as matchable keys: the whole name, each word of 4+ letters, every handle, the YouTube title. */
export function ownerKeys(c: OwnerFacts): string[] {
  const out = new Set<string>();
  const add = (s: unknown) => {
    if (typeof s !== "string" || !s.trim()) return;
    const clean = s.replace(/^@/, "").replace(/^https?:\/\/[^/]+\/(?:@|c\/|user\/)?/i, "").split(/[/?#]/)[0];
    const whole = squash(clean);
    if (whole.length >= 4) out.add(whole);
    for (const word of clean.split(/[\s._-]+/)) if (squash(word).length >= 4) out.add(squash(word));
  };
  add(c.name);
  const yt = (c.youtube && typeof c.youtube === "object" ? c.youtube : {}) as Record<string, unknown>;
  add(yt.handle);
  add(yt.title);
  for (const s of Array.isArray(c.socials) ? c.socials : []) if (s && typeof s === "object") add((s as Record<string, unknown>).handle);
  return [...out];
}

/** The parts of an address that can carry a name: the local part, and the domain unless it's a free inbox. */
function addressParts(email: string): string[] {
  const [local, domain = ""] = key(email).split("@");
  const labels = domain.split(".");
  const named = labels.slice(0, -1).filter((l) => !["co", "com", "org", "net", "www", "mail"].includes(l));
  const free = labels.some((l) => WEBMAIL.has(l));
  return [squash(local), ...(free ? [] : named.map(squash))].filter((p) => p.length >= 3);
}

/**
 * Their name or one of their handles is in the address: business@novaorbit.com for @novaorbit,
 * novaorbit@gmail.com, nova.yt@… for "Nova". Short keys (4–6 letters) must START a part, so "nova" is
 * not found in "germanagency". An address with a role in it (manager@, talent@) is never theirs.
 */
export function looksLikeTheirs(email: string, c: OwnerFacts): boolean {
  return !!theirKeyIn(email, c);
}

/** Which of their names / handles is in the address ("novaorbit"), or "" — the profile shows it as the reason. */
export function theirKeyIn(email: string, c: OwnerFacts): string {
  const e = key(email);
  if (!VALID.test(e) || ROLE_LOCAL.test(squash(e.split("@")[0]))) return "";
  const keys = ownerKeys(c).sort((a, b) => b.length - a.length);
  for (const part of addressParts(e)) for (const k of keys) if ((k.length >= 7 ? part.includes(k) : part.startsWith(k)) || (part.length >= 5 && k.startsWith(part))) return k;
  return "";
}

// ----- did they say "write to me here"? ---------------------------------------

const SELF_POINT = /\b(?:my (?:new |other |business |work |main |personal |direct |preferred |updated |current |own )?(?:e-?mail|address|inbox)|(?:contact|reach|email|e-mail|write to|message|ping) me\b|(?:use|try) (?:this|my|the following|that) (?:e-?mail|address)|from now on|going forward|moving forward|in the future)/i;
const THIRD = /\b(?:my|our) (?:manager|management|agent|agency|team|assistant|rep|representative|partner|colleague|network|editor|brother|sister|wife|husband)\b|\b(?:he|she|him|her|his)\b/i;
const OWN_FROM = /\b(?:this is|here'?s|i(?:'m| am) (?:now )?(?:writing|emailing|replying|answering) (?:you )?from|(?:i'?ve |i have )?(?:switched|moved|changed) (?:over )?to|(?:i'?m |i am )?now using|please use|kindly use) (?:my |this |the )?(?:new |other |business |work |main |personal |updated |official )?(?:e-?mail|address|inbox|account)\b/i;

/**
 * An address the writer gives as their OWN, in their own words (quotes cut off): "please contact me at my
 * business email x@…", "reach me at x@… from now on". Never when the words around it point to someone else
 * ("my manager", "she"). Returns that address, or "".
 */
export function selfReferralOf(text: string, exclude: string[] = []): string {
  const body = stripQuoted(text || "").slice(0, 3000);
  const skip = new Set(exclude.map(key));
  for (const m of body.matchAll(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
    const email = m[0].toLowerCase().replace(/\.$/, "");
    if (skip.has(email) || /^(no-?reply|noreply|notifications?|mailer-daemon)@/.test(email)) continue;
    const at = m.index || 0;
    const near = body.slice(Math.max(0, at - 120), at + email.length + 60);
    if (SELF_POINT.test(near) && !THIRD.test(near)) return email;
  }
  return "";
}

/** The sender says the address they're writing from is their own new one: "this is my new email", "please use this address". */
export function saysOwnAddress(text: string): boolean {
  const body = stripQuoted(text || "").slice(0, 3000);
  const m = OWN_FROM.exec(body);
  if (!m) return false;
  return !THIRD.test(body.slice(Math.max(0, m.index - 60), m.index + m[0].length + 80));
}

// ----- switching the main email ------------------------------------------------

export type MainSwitch<T = TeamLike> = {
  contact_email: string;
  past_emails: PastEmail[];
  team?: T[];
  secondary_email?: string;
  secondary_email_label?: string;
};

/**
 * Make `next` their main email. The old main one becomes an earlier email (unless `keepOld` is false — a typo,
 * or an address that bounced), `next` leaves the team list / second email / earlier list it was on, and every
 * other address stays exactly where it was. Returns only the fields that change.
 */
export function switchMain<T extends { email: string } = TeamLike>(c: Omit<OwnerFacts, "team"> & { team?: T[] | null }, next: string, opts: { keepOld?: boolean; why?: string; now?: string } = {}): MainSwitch<T> {
  const to = key(next);
  const old = key(c.contact_email);
  const now = opts.now || new Date().toISOString();
  let past = pastEmailsOf(c.past_emails).filter((p) => p.email !== to);
  if (opts.keepOld !== false && old && old !== to && VALID.test(old) && !past.some((p) => p.email === old)) {
    past = [{ email: old, until: now, ...(opts.why ? { why: opts.why.slice(0, 160) } : {}) }, ...past];
  }
  const out: MainSwitch<T> = { contact_email: to, past_emails: past.slice(0, PAST_MAX) };
  const team = (Array.isArray(c.team) ? c.team : []).filter((t): t is T => !!t && typeof t === "object" && typeof t.email === "string");
  if (team.some((t) => key(t.email) === to)) out.team = team.filter((t) => key(t.email) !== to);
  if (key(c.secondary_email) === to) { out.secondary_email = ""; out.secondary_email_label = ""; }
  return out;
}

/** Drop an earlier address for good (its past mail stays in the history; new mail from it no longer counts). */
export const forgetPast = (c: OwnerFacts, email: string): PastEmail[] => pastEmailsOf(c.past_emails).filter((p) => p.email !== key(email));

/**
 * Recipients of a reply in an old thread: an earlier address of theirs is swapped for the main one (Gmail's own
 * Reply would answer the address the thread started with). Anyone else on it stays; no address twice.
 */
export function toCurrent(to: string[], c: OwnerFacts): string[] {
  const main = key(c.contact_email);
  const past = new Set(pastEmailsOf(c.past_emails).map((p) => p.email));
  if (!VALID.test(main) || !past.size) return to;
  const out: string[] = [];
  for (const raw of to) {
    const e = past.has(key(raw)) ? main : raw;
    if (!out.some((x) => key(x) === key(e))) out.push(e);
  }
  return out;
}

/** Every address that is (or was) theirs — what duplicate checks, search and the inbox scan should know. */
export const allOwnEmails = (c: OwnerFacts): string[] => [...new Set([key(c.contact_email), key(c.secondary_email), ...pastEmailsOf(c.past_emails).map((p) => p.email)].filter(Boolean))];

/**
 * The team entry that looks like their own new address and hasn't been answered yet: Gmail linked it from
 * their thread, you never said "it's their team", and Gmail flagged it as theirs or their name is in it.
 */
export function ownAddressHint(c: OwnerFacts): TeamLike | null {
  const main = key(c.contact_email);
  for (const t of teamOf(c.team)) {
    if (t.removed || t.checked || t.source !== "gmail" || key(t.email) === main) continue;
    if (t.own || looksLikeTheirs(t.email, c)) return t;
  }
  return null;
}
