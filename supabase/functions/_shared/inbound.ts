// Inbound v2 (owner, Dec 1 2026): someone NOT in the CRM writes because they want to work with the agency —
//   • brand_needs_creators — a brand / manufacturer wants creators for a campaign, a pilot, a review, a sponsorship
//                            (incl. website-form emails: "I am a: Brand or manufacturer · Objective: … · About the project: …");
//   • creator_management    — a creator wants management, to join the roster, or help landing brand deals;
//   • agency_partnership    — another influencer / talent agency proposes working together.
// Never: cleaning, web / SEO / editing / app services, software and growth pitches, lists, warm-up traffic, robots.
//
// Rules decide first and say why (both halves in the sender's own words: who they are AND what they want). The AI
// (`classifyInbound` in ai.ts) is a second opinion for close calls. Where they disagree — or only one of them is
// sure — the lead is kept as "unsure" for you to confirm or reject; nothing enters your lists until you add it.
// Pure TypeScript; the server and the tests use it.

import { addressList } from "./addresses.ts";
import {
  AGENCY_ASK, AGENCY_ASSETS, AGENCY_SELF, BRAND_ASK, BRAND_SELF, BUDGET, CREATOR_ASK, CREATOR_SELF, FREE_MAIL, LINK, PITCH,
  WARMUP_PHONE, WARMUP_TAG, WARMUP_WORDS, addressesIn, companyFrom, decodeEntities, displayName, domainOf, ownWords, precheck, ROBOT, type ScanInput,
} from "./leadScanner.ts";

export type InboundCategory = "brand_needs_creators" | "creator_management" | "agency_partnership";
export type InboundKind = "brand" | "creator" | "agency";
export type InboundRead = {
  email: string; name: string; company: string; kind: InboundKind; category: InboundCategory;
  score: number; reasons: string[]; viaForm: boolean; summary: string; budget: boolean;
  /** Claimed to be a website form by a sender that isn't one: never "new" on the rules alone — you confirm it. */
  unverified?: boolean;
};

// ---- what an agency's inbound looks like, beyond the classic phrasing ----------------------------------------
// Website / marketplace forms: "I am a: Brand or manufacturer", "Company: DS18", "Objective: Build awareness".
const FORM_ROLE = /\b(i am an?|i'?m an?|you are an?|type|role|who are you)\s*[:\-–]\s*(an? )?(brand|manufacturer|company|business|retailer|startup|agency|marketing agency|creator|influencer|youtuber|streamer|content creator)\b/i;
const FORM_FIELDS = /^\s*(name|company|company name|brand|website|objective|goal|budget|category|industry|platforms?|timeline|deliverables|about (the|your) project|project (details|brief|description)|message)\s*:/gim;
const BRAND_FORM = /\b(i am an?|i'?m an?|type|role)\s*[:\-–]\s*(an? )?(brand|manufacturer|company|business|retailer|startup)\b/i;
const CREATOR_FORM = /\b(i am an?|i'?m an?|type|role)\s*[:\-–]\s*(an? )?(creator|influencer|youtuber|streamer|content creator)\b/i;
const AGENCY_FORM = /\b(i am an?|i'?m an?|type|role)\s*[:\-–]\s*(an? )?(agency|marketing agency|talent agency|influencer agency)\b/i;
// A brand asking for creators in plain words: recruit / hire / need N creators, per-creator quotes, publish a review.
const WANTS_CREATORS = new RegExp([
  "\\b(recruit|hire|book|source|find|need|want|looking for|searching for|select|shortlist)\\b[^.\\n]{0,70}\\b(creators?|influencers?|youtubers?|tiktokers?|streamers?|installers?|reviewers?|ambassadors?|talent)\\b",
  "\\b(each|every|per|one|two|three|four|five|\\d+) (creators?|influencers?|youtubers?)\\b",
  "\\b(creator|influencer|talent) (fees?|handles?|rates?|shortlist|recommendations?|options?)\\b",
  "\\b(publish|post|upload|create|produce|film)\\b[^.\\n]{0,90}\\b(youtube|tiktok|instagram|twitch|reels?|shorts?|long-?form|video|videos|review|integration|unboxing|tutorial)\\b",
  "\\b(sponsor(ed|ship)?|paid|dedicated|integrated) (video|integration|post|segment|review|campaign)s?\\b",
  "\\b(quote|proposal|pricing|rate card|media kits?)\\b[^.\\n]{0,60}\\b(creators?|influencers?|videos?|clips?|campaign)\\b",
  "\\b(work|partner|collaborat\\w*) with (one of )?(your|some of your) (creators|talent|influencers|roster|clients)\\b",
].join("|"), "i");
const BRAND_WORDS = /\b(our (brand|company|products?|app|game|startup|store|shop|launch|line)|for (a|our) [\w&.-]{2,30} (pilot|campaign|launch|program)|we (sell|make|manufacture|produce|develop|are launching)|(marketing|brand|partnerships?|influencer|growth|social) (manager|lead|director|head|coordinator|team))\b/i;
// A creator who wants the agency to work for them.
const CREATOR_WANTS = /\b(help me|could you help|can you help|looking for help|need help)\b[^.\n]{0,50}\b(brand deals?|sponsors?|sponsorships?|partnerships?|management|grow)\b|\b(work with|join|be part of|sign with|partner with) (your|ur) (agency|team|network|roster|company)\b|\b(looking for|seeking|want|need) (an? )?(agency|manager|management|representation)\b|\b(represent|manage) (me|my (channel|brand|account))\b/i;
// Services and things that are never a partnership lead.
const SERVICE_PITCH = /\b(cleaning|janitorial|pest control|plumbing|roofing|landscaping|moving (company|services?)|freight|logistics (services?|partner)|printing services?|translation services?|thumbnails? (design|designer|service)|video editing (service|services|team)|(i|we) (can|will|would love to) edit (your|ur)|editor for hire|bookkeeping|accounting services?|tax (services?|filing)|recruit(ment|ing) services?|staffing|outreach services?|email (list|database)|data ?base of|lead list|ghost ?writ\w*|voice ?over services?|animation services?|motion graphics services?|website (template|builder)|domain (name )?for sale|we (build|design|develop) (websites|apps|stores))\b/i;
const NEWSLETTERISH = /\b(view (this|in) (email )?in (your )?browser|unsubscribe|manage (your )?preferences|you('re| are) receiving this|this email was sent to)\b/i;

const firstSentence = (s: string) => (s.replace(/\s+/g, " ").trim().match(/^(.{20,240}?[.!?])(\s|$)/)?.[1] || s.replace(/\s+/g, " ").trim().slice(0, 200)).trim();
/** The project in their own words: a form's "About the project:" block, else their first real sentence. */
export function summaryOf(words: string): string {
  const block = /(about (the|your) project|project (details|brief|description)|message|details)\s*:\s*\n?([\s\S]{20,600})/i.exec(words)?.[4] || "";
  const field = new RegExp(FORM_FIELDS.source, "i");
  const body = block || words.split("\n").filter((l) => l.trim() && !/^\s*(hi|hello|hey|dear)\b/i.test(l) && !field.test(l)).join(" ");
  return firstSentence(body).slice(0, 240);
}
const fieldOf = (words: string, name: string) => { const m = new RegExp(`^\\s*(?:${name})\\s*:\\s*(.{2,80})$`, "im").exec(words); return (m ? m[m.length - 1] : "").trim(); };

/**
 * Read one inbound email. Null = not a lead (or a guard said never). Otherwise the category, a score (6 = enough,
 * 9+ = strong), the reasons in plain words and what they want in one line.
 */
export function readInbound(input: ScanInput): InboundRead | null {
  const pre = precheck(input);
  if (!pre.ok) return null;
  const own = new Set(input.own.map((e) => e.toLowerCase()));
  const subject = decodeEntities(input.subject || "").slice(0, 300);
  const fullBody = decodeEntities(input.body || "");
  const snippet = decodeEntities(input.snippet || "");
  const words = ownWords(fullBody) || snippet;
  const text = `${subject}\n${words}`;
  if (WARMUP_PHONE.test(fullBody) || WARMUP_PHONE.test(snippet) || WARMUP_WORDS.test(`${subject}\n${fullBody}\n${snippet}`) || WARMUP_TAG.test(subject)) return null;
  if (SERVICE_PITCH.test(text) || NEWSLETTERISH.test(text)) return null;
  const pitch = PITCH.test(text);

  let email = pre.sender;
  let name = displayName(input.from);
  if (pre.viaForm) {
    const candidate = [...addressList(input.replyTo), ...addressesIn(words)].find((e) => !own.has(e) && e !== pre.sender && !ROBOT.test(e.split("@")[0]));
    if (!candidate) return null;
    email = candidate;
    name = input.replyTo ? displayName(input.replyTo) : "";
  }
  const formName = fieldOf(words, "name");
  if (formName && formName.split(" ").length <= 5) name = formName;
  const formCompany = fieldOf(words, "company(?: name)?") || fieldOf(words, "brand");
  const fields = (words.match(FORM_FIELDS) || []).length;
  const isForm = pre.formTrust === "service" || fields >= 3;

  const reasons: string[] = [];
  let category: InboundCategory | null = null;
  const brandSelf = BRAND_FORM.test(words) || BRAND_SELF.test(text) || BRAND_WORDS.test(text) || (!!formCompany && !FREE_MAIL.has(domainOf(email)));
  const brandAsk = BRAND_ASK.test(text) || WANTS_CREATORS.test(text);
  const creatorSelf = CREATOR_FORM.test(words) || CREATOR_SELF.test(text);
  const creatorAsk = CREATOR_ASK.test(text) || CREATOR_WANTS.test(text);
  if ((AGENCY_FORM.test(words) || AGENCY_SELF.test(text)) && AGENCY_ASK.test(text) && AGENCY_ASSETS.test(text)) {
    category = "agency_partnership";
    reasons.push("Says they run an influencer / talent agency", "Proposes working together on brands and talent");
  } else if (brandSelf && brandAsk && !CREATOR_FORM.test(words)) {
    category = "brand_needs_creators";
    reasons.push(BRAND_FORM.test(words) ? "Filled in as a brand / manufacturer" : "Writes for a brand", "Wants creators — a campaign, review or sponsored video");
  } else if (creatorSelf && creatorAsk) {
    category = "creator_management";
    reasons.push("Introduces themselves as a creator", "Wants management, your roster or help with brand deals");
  }
  if (!category) return null;
  // A sales pitch that borrows the words ("we help brands find creators — book a call") is never a lead.
  if (pitch && category !== "creator_management" && !isForm) return null;

  let score = 6;
  if (isForm) { score += 2; reasons.unshift(pre.formTrust === "service" ? "Came through your website contact form" : "A filled-in enquiry (name, company, objective)"); }
  // A form email from a sender that isn't a form service: the address in Reply-To / the body is unproven.
  if (pre.formTrust === "claimed") reasons.unshift(`Says it's from a website form, but ${domainOf(pre.sender)} isn't a form service — check the address before you reply`);
  if (input.labels.includes("SPAM")) reasons.push("Found in your spam folder — reply from Gmail so it lands in their inbox");
  const company = formCompany || (!FREE_MAIL.has(domainOf(email)) ? companyFrom(domainOf(email)) : "");
  if (!FREE_MAIL.has(domainOf(email)) && category !== "creator_management") { score += 1; reasons.push(`Company email · ${domainOf(email)}`); }
  if (formCompany && domainOf(email).replace(/[^a-z0-9]/g, "").includes(formCompany.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12))) { score += 1; reasons.push(`Their email matches the company (${formCompany})`); }
  if (category === "creator_management" && LINK.test(text)) { score += 1; reasons.push("Links their channel"); }
  const budget = BUDGET.test(text) || /\b(fees?|quote|itemi[sz]e|rate card|pricing)\b/i.test(text);
  if (category === "brand_needs_creators" && budget) { score += 1; reasons.push("Asks for a quote / mentions budget"); }
  if (category === "brand_needs_creators" && /\b(youtube|tiktok|instagram|twitch)\b/i.test(text)) { score += 1; reasons.push("Names the platform (YouTube, TikTok…)"); }
  if (input.labels.includes("IMPORTANT")) score += 1;
  if ((input.headers["list-unsubscribe"] || "") && !isForm) { score -= 3; reasons.push("− Sent with a mass-mail tool"); }
  if (/^re:/i.test(subject) && (input.headers["in-reply-to"] || input.headers["references"])) { score -= 4; reasons.push("− Reply in an older thread"); }
  if (score < 6) return null;
  const kind: InboundKind = category === "creator_management" ? "creator" : category === "agency_partnership" ? "agency" : "brand";
  return { email, name: name.slice(0, 120), company: company.slice(0, 80), kind, category, score, reasons: reasons.slice(0, 6), viaForm: pre.viaForm, unverified: pre.formTrust === "claimed", summary: summaryOf(words), budget };
}

/** Is it worth asking the AI at all? (a close call: passed the cheap filters, talks business, not a pitch / list). */
export function worthAsking(input: ScanInput): boolean {
  const pre = precheck(input);
  if (!pre.ok) return false;
  const text = `${decodeEntities(input.subject || "")}\n${ownWords(decodeEntities(input.body || "")) || decodeEntities(input.snippet || "")}`;
  if (SERVICE_PITCH.test(text) || NEWSLETTERISH.test(text) || PITCH.test(text) || WARMUP_WORDS.test(text) || WARMUP_PHONE.test(text)) return false;
  return /\b(creators?|influencers?|sponsor\w*|collab\w*|partner\w*|campaign|roster|management|brand deals?|youtube|tiktok|instagram|twitch|review|ambassador)\b/i.test(text);
}

export type AiInbound = { verdict: "yes" | "no" | "unsure"; kind: InboundKind | "other"; why: string; confidence: number; wants: string };
/**
 * Rules + AI → what to keep. "new" = both agree (or the rules are strong and no AI answered); "unsure" = only one of
 * them thinks so, or the AI is unsure → you confirm or reject. Null = drop.
 */
export function mergeInbound(rules: InboundRead | null, ai: AiInbound | null): { status: "new" | "unsure"; by: "both" | "rules" | "ai" } | null {
  if (rules?.unverified) return { status: "unsure", by: ai?.verdict === "yes" ? "both" : "rules" };
  if (rules && ai?.verdict === "yes") return { status: "new", by: "both" };
  if (rules && !ai) return { status: rules.score >= 8 ? "new" : "unsure", by: "rules" };
  if (rules) return { status: "unsure", by: "rules" }; // the AI said no / unsure: you decide
  if (ai && ai.verdict === "yes" && ai.confidence >= 0.75 && ai.kind !== "other") return { status: "unsure", by: "ai" };
  return null;
}

export const INBOUND_LABEL: Record<InboundCategory, string> = {
  brand_needs_creators: "Brand wants creators",
  creator_management: "Creator wants to work with you",
  agency_partnership: "Agency partnership",
};
