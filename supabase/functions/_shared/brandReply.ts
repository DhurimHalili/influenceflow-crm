// What a BRAND's reply means (owner's rule, Nov 30 2026). One person at a company is not the company:
//
//   interested  they want more ("send over some options", "what are the rates", "let's set up a call")
//   redirect    they point you elsewhere: "talk to Jane", "I've forwarded this to our marketing team",
//               "I'm not the right person", "I no longer work at Acme" — a reply, never a no
//   away        out of office; `until` = the day they're back, `to` = who to write meanwhile
//   no_brand    the BRAND said no: company-wide words ("we don't work with influencers", "no budget this
//               year", "we work with an agency") or the no came from a shared inbox (partnerships@, info@)
//   no_person   ONE person said no ("not interested, thanks"): that person is closed; the brand only
//               closes when nobody else there is still open (gmail-sync decides that, it knows the people)
//   ""          anything else (a plain answer, an automatic acknowledgement)
//
// Rules only, pure, shared by gmail-sync and the app (web/src/lib/brandReply.ts). The order matters:
// a company-wide no wins over everything, a redirect wins over a personal no and over interest
// ("send your deck to marketing@acme.com" is a redirect, not interest).
import { brandInterest, declineLevel, looksAutomated, outOfOffice, stripQuoted } from "./replyReader.ts";

export type BrandIntent = "" | "interested" | "redirect" | "away" | "no_brand" | "no_person";
export type BrandReading = { intent: BrandIntent; to: string; until: string | null; why: string };

const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);

// The brand as a whole turning it down.
const COMPANY_NO = [
  /\b(?:we|our (?:company|brand|team|business|organi[sz]ation))\b[^.!?]{0,40}\b(?:don't|do not|doesn't|does not|never|no longer|won't|will not|aren't able to|are not able to|can't|cannot)\b[^.!?]{0,25}\b(?:work|partner|collaborate|engage|do (?:any )?(?:influencer|creator|paid|sponsored))\b[^.!?]{0,30}\b(?:influencers?|creators?|agenc(?:y|ies)|youtubers?|third[- ]part(?:y|ies)|external partners?|paid (?:partnerships?|promotions?)|sponsorships?|outside)/i,
  /\b(?:not|isn't|is not|aren't|are not) (?:part of|in|within|a part of) (?:our|the) (?:current |marketing |\d{4} )?(?:strategy|plans?|budget|roadmap|focus|priorities)\b/i,
  /\b(?:no|don't have (?:a|any|the)|do not have (?:a|any|the)|haven't got (?:a|any)|without (?:a|any)) (?:marketing |influencer |creator |partnership |sponsorship |allocated |available )?budget\b/i,
  /\bbudget (?:is|has been) (?:fully )?(?:allocated|spent|used|frozen|cut|closed)\b/i,
  /\bwe (?:already )?(?:have|work with|use|are working with|partner with) (?:an?|our own|a dedicated|an existing|our current|another) (?:agency|partner|in-house team|influencer agency|network)\b/i,
  /\b(?:handle|manage|do|run|keep) (?:all |our |any )?(?:influencer|creator|talent|partnership)[^.!?]{0,25}\bin[- ]house\b/i,
  /\bin[- ]house\b[^.!?]{0,30}\b(?:influencer|creator|team|marketing)\b/i,
  /\b(?:company|brand|corporate|internal) polic(?:y|ies)\b/i,
  /\bwe(?:'re| are) not (?:currently )?(?:doing|running|investing in|working on|planning|pursuing|exploring|looking (?:for|at|into)) (?:any )?(?:influencer|creator|paid|sponsor|partnership|collaboration|campaign)/i,
  /\bwe(?:'ve| have) (?:decided|chosen) not to\b/i,
  /\bnot (?:currently )?(?:accepting|taking|considering|open to) (?:any )?(?:new |external |unsolicited )?(?:partnership|sponsorship|collaboration|influencer|creator|agency|proposal|pitch)/i,
  /\b(?:paused|stopped|halted|frozen|suspended|ended) (?:all |our |any )?(?:influencer|creator|marketing|partnership|sponsorship)/i,
  /\bunsolicited (?:proposals?|pitches|offers|requests|emails?)\b/i,
  /\b(?:influencer|creator) (?:marketing|partnerships?|collaborations?) (?:is|are) not (?:something|a channel|part|for)\b/i,
];

// Pointed elsewhere: another person, another team, or "not me".
const REDIRECT = [
  /\b(?:please |kindly |you (?:can|could|may|should|might want to) |best to |feel free to |i'd suggest you |i suggest you |i recommend you )?(?:reach out|get in touch|contact|email|e-mail|write|speak|talk|connect|send (?:it|this|your [a-z ]{1,20}))(?: directly)? (?:to|with)\b(?! (?:you|us|me|ya|y'all)\b)/i,
  /\b(?:i'?ve|i have|i'll|i will|i've just|we'?ve|we have|we'll|we will|i am|i'm|we are|we're) (?:just )?(?:forward(?:ed|ing)?|pass(?:ed|ing)? (?:(?:this|it|your [a-z]+) )?(?:on|along) to|pass(?:ed|ing)? (?:this|it|your [a-z]+) (?:on|along)|shar(?:ed|ing)|sen(?:t|ding) (?:this|it|your [a-z]+) (?:on|over|to))\b/i,
  /\b(?:looping|loop|looped|cc'?ing|cc'?d|cc'?ed|copying|copied|adding|added|introducing) (?:in )?(?:my |our )?(?:colleague|team ?mate|teammate|manager|boss|head|team|[A-Z][a-z]+(?: [A-Z][a-z]+)? (?:who|from|here|on|in))/,
  /\b(?:looping|loop|looped|cc'?ing|cc'?d|copying|copied|adding|added) (?:in )?(?:my |our )?(?:colleague|team ?mate|teammate|manager|boss|head of|team)\b/i,
  /\b(?:i'?m|i am|i'm probably|i may not be|i might not be)? ?not (?:the (?:right|best|correct|appropriate|relevant)|in charge|responsible) (?:person|contact|point of contact|one|team|for this|of this)\b/i,
  /\b(?:i|we) (?:don't|do not|no longer) (?:handle|manage|work on|look after|oversee|deal with|run|cover|own)\b/i,
  /\b(?:not|isn't|is not|outside) (?:my|our) (?:area|department|team|responsibility|remit|scope|wheelhouse)\b/i,
  /\b(?:no longer|not) (?:with|at|work(?:ing)? (?:at|for|with|on)|employed (?:at|by)|part of) (?:the company|the team|this team|[A-Z][\w&.-]+)/,
  /\b(?:i'?ve|i have) (?:left|moved on from|moved to)\b/i,
  /\bthe (?:best|right|correct|appropriate|relevant) (?:person|contact|people|team|address|email|point of contact)\b[^.!?]{0,30}\b(?:is|are|would be|will be|to (?:contact|reach|email))\b/i,
  /\b(?:handled|managed|looked after|taken care of|covered|owned|run) by (?:our|my|the|a)\b/i,
  /\b(?:our|the) (?:marketing|partnerships?|influencer|creator|pr|brand|social|growth|collab(?:oration)?s?|sponsorship) (?:team|department|lead|manager|colleagues?) (?:handles?|manages?|looks after|takes care of|will (?:be|get|reach|take))\b/i,
];

// A shared inbox speaks for the brand (partnerships@, info@, hello@…).
const SHARED_INBOX = /^(?:partnerships?|partner|marketing|info|hello|hi|contact|support|press|pr|media|collabs?|collaborations?|sponsorships?|sponsors?|influencers?|creators?|affiliates?|team|office|general|enquiries|inquiries|business|brand|social|growth|admin|mail)(?:[._+-]|$)/i;

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const monthOf = (m: string) => MONTHS.findIndex((x) => x.startsWith(m.toLowerCase().replace(".", "").slice(0, 3)));
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** "back on 12 January", "until January 2027", "returning Monday 5th Jan" → the day they're back (yyyy-mm-dd), or null. */
export function backOn(text: string, sentAt: string): string | null {
  const body = String(text || "").replace(/\s+/g, " ");
  const cue = /\b(?:back|return(?:ing|s)?|in the office|available|reachable|away|out|off|leave|vacation|holiday)\b[^.!?]{0,70}/gi;
  const sent = new Date(sentAt);
  const sentY = Number.isNaN(sent.getTime()) ? new Date().getUTCFullYear() : sent.getUTCFullYear();
  for (const m of body.matchAll(cue)) {
    const part = m[0];
    const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MON},?(?: (\\d{4}))?`, "i").exec(part);
    const md = new RegExp(`\\b${MON} (\\d{1,2})(?:st|nd|rd|th)?\\b,?(?: (\\d{4}))?`, "i").exec(part);
    const my = new RegExp(`\\b${MON},? (\\d{4})\\b`, "i").exec(part);
    let y = 0, mo = -1, d = 1;
    if (dm) { d = Number(dm[1]); mo = monthOf(dm[2]); y = Number(dm[3] || 0); }
    else if (md && Number(md[2]) <= 31) { mo = monthOf(md[1]); d = Number(md[2]); y = Number(md[3] || 0); }
    else if (my) { mo = monthOf(my[1]); y = Number(my[2]); d = 1; }
    if (mo < 0 || d < 1 || d > 31) continue;
    if (!y) {
      y = sentY;
      // "back 5 January" written in December is next year.
      if (!Number.isNaN(sent.getTime()) && new Date(Date.UTC(y, mo, d)).getTime() < sent.getTime() - 7 * 86400000) y += 1;
    }
    if (y < 2000 || y > 2100) continue;
    return iso(y, mo, d);
  }
  return null;
}

/** The first address in their own words that isn't the sender's or yours: who they point you to. */
function pointedTo(body: string, from: string, own: string[]) {
  const skip = new Set([from, ...own].map((e) => String(e || "").toLowerCase()).filter(Boolean));
  for (const m of body.matchAll(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
    const email = m[0].toLowerCase().replace(/\.$/, "");
    if (skip.has(email) || /^(?:no-?reply|noreply|notifications?|mailer-daemon|postmaster)@/.test(email)) continue;
    return email.slice(0, 320);
  }
  return "";
}

/**
 * Read one reply from someone at a brand.
 * `kind` = the stored reply_kind ("auto" for an out-of-office), `from` = their address, `shared` = the brand's
 * general inbox / second email (a no from there is the brand's), `own` = your mailboxes (never "pointed to").
 */
export function readBrandReply(input: { text: string; subject?: string; kind?: string; from?: string; sentAt?: string; shared?: string[]; own?: string[] }): BrandReading {
  const from = String(input.from || "").toLowerCase();
  const body = stripQuoted(input.text || "");
  const none: BrandReading = { intent: "", to: "", until: null, why: "" };
  if (!body) return none;
  const auto = input.kind === "auto" || looksAutomated({ subject: input.subject || "", text: body });
  const parts = sentences(body);
  const has = (list: RegExp[]) => parts.some((s) => list.some((re) => re.test(s)));
  const to = pointedTo(body, from, input.own || []);
  if (auto) {
    // An out-of-office: when they're back, and who to write meanwhile. Any other machine answer ("we've received your
    // request and will review it") is nothing — the brand hasn't answered yet.
    const ooo = /\b(?:out of (?:the )?office|on (?:parental |maternity |paternity |sick |annual |medical )?(?:leave|vacation|holiday|holidays|pto)|away from (?:the office|my desk|email)|(?:i am|i'm|i will be) (?:currently )?(?:away|out|off)|limited access to (?:my )?email|back (?:in the office|on|at work))\b/i.test(body);
    if (!ooo && !outOfOffice({ subject: input.subject || "", text: body })) return none;
    const until = backOn(body, input.sentAt || "");
    return { intent: "away", to, until, why: until ? `away until ${until}` : "out of office" };
  }
  const level = declineLevel(body);
  if (has(COMPANY_NO)) return { intent: "no_brand", to: "", until: null, why: "the brand said no" };
  if (has(REDIRECT) || (to && /\b(?:contact|reach|email|e-mail|write|forward|loop|cc|send|talk|speak|connect|get in touch)\b/i.test(body))) return { intent: "redirect", to, until: null, why: to ? `pointed you to ${to}` : "pointed you to someone else" };
  if (level === "no") {
    const shared = (input.shared || []).map((e) => e.toLowerCase());
    const sharedInbox = shared.includes(from) || SHARED_INBOX.test(from.split("@")[0] || "");
    return sharedInbox ? { intent: "no_brand", to: "", until: null, why: "their shared inbox said no" } : { intent: "no_person", to: "", until: null, why: "said no for themselves" };
  }
  if (level === "" && brandInterest(body)) return { intent: "interested", to: "", until: null, why: "asked for more" };
  return none;
}

/** The intents that close a person / a brand. */
export const isNo = (intent: string) => intent === "no_brand" || intent === "no_person";

/**
 * Does this reply close the whole brand? `general` = the brand's shared inboxes, `reach` = everyone there you can
 * still write to (saved people with an email + addresses you emailed), `closed` = who already said no (updated here).
 * The brand closes when the BRAND said no, the no came from its shared inbox, or nobody you can reach is left open.
 */
export function brandClosedBy(intent: string, from: string, general: Set<string>, reach: Set<string>, closed: Set<string>): { brand: boolean; open: number; everyone: boolean } {
  const who = from.toLowerCase();
  if (intent !== "no_brand" && intent !== "no_person") return { brand: false, open: [...reach].filter((a) => !closed.has(a)).length, everyone: false };
  closed.add(who);
  if (intent === "no_brand" || general.has(who)) return { brand: true, open: 0, everyone: false };
  const open = [...reach].filter((a) => !closed.has(a)).length;
  return { brand: open === 0, open, everyone: open === 0 };
}

/** Why a brand said no, in their own words → one of a few reasons (for reports). "" = they didn't say why. */
export type NoReason = "budget" | "agency" | "in_house" | "no_influencers" | "timing" | "fit" | "policy" | "";
const NO_REASONS: [NoReason, RegExp][] = [
  ["budget", /\bbudget|\bno (?:spend|funds|money)\b|\bcan'?t afford|\btoo (?:expensive|pricey|costly)\b|\bcost(?:s)? (?:is|are) too\b|\bspend(?:ing)? (?:is|has been) (?:frozen|cut|paused)/i],
  ["agency", /\b(?:an?|our|another|existing|current) (?:agency|agencies|partner|network)\b|\bagency (?:we|that) (?:work|handle)/i],
  ["in_house", /\bin[- ]house\b|\bour own (?:team|creators|ambassadors|program)\b/i],
  ["no_influencers", /\b(?:don't|do not|doesn't|does not|never|no longer|not) (?:work|partner|collaborate|do|run|use|invest in|doing|running|using)\b[^.!?]{0,30}\b(?:influencers?|creators?|youtubers?|sponsorships?|paid (?:partnerships?|promotions?))|\b(?:influencer|creator) (?:marketing|partnerships?) (?:is|are) not\b|\bnot (?:doing|running|investing in) (?:any )?(?:influencer|creator)/i],
  ["policy", /\bpolic(?:y|ies)\b|\bunsolicited\b|\bcompliance\b|\blegal\b/i],
  ["timing", /\b(?:right now|at the moment|this (?:year|quarter|month|season)|next (?:year|quarter)|currently|for now|at this time|timing|later|q[1-4])\b/i],
  ["fit", /\b(?:fit|align|relevant|right match|our audience|our target|our market|our brand|our product)\b/i],
];
export function noReason(text: string): NoReason {
  const body = stripQuoted(text || "");
  for (const [reason, re] of NO_REASONS) if (re.test(body)) return reason;
  return "";
}
export const NO_REASON_LABEL: Record<Exclude<NoReason, "">, string> = {
  budget: "No budget",
  agency: "Already has an agency",
  in_house: "Does it in-house",
  no_influencers: "Doesn't do influencer marketing",
  policy: "Company policy",
  timing: "Bad timing",
  fit: "Not a fit",
};
