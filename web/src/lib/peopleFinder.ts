// People finder (owner's rule, Nov 2026): who to reach at a brand, by the job titles YOU rank in Settings
// ("1 Influencer marketing, 2 Partnerships, 3 Marketing…"). The server asks Apollo for everyone at the brand's
// website whose title matches any of them (free — Apollo's people search costs no credits), and the list is
// ranked here: your #1 title first, the most senior first inside each title (C-suite → VP → Head → Director →
// Manager), then people Apollo has an email for. Shared by the app (Settings, the brand panel) and brand-match.
// Explicit `.ts` imports only — the server imports this file directly.

export type SeniorityFilter = "all" | "manager" | "director" | "head";
export type FinderPrefs = { titles: string[]; seniority: SeniorityFilter };

export const DEFAULT_TITLES = ["Influencer marketing", "Partnerships", "Marketing", "Brand", "Social media", "Founder"];
export const MAX_TITLES = 12;
/** Quick picks in Settings — the roles that decide on creator deals at most brands. */
export const TITLE_IDEAS = ["Influencer marketing", "Creator partnerships", "Partnerships", "Affiliate", "Marketing", "Brand", "Social media", "Communications", "PR", "Growth", "E-commerce", "Founder", "CEO", "CMO"];

export const readFinder = (v: unknown): FinderPrefs => {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const titles = (Array.isArray(o.titles) ? o.titles : [])
    .map((t) => String(t ?? "").replace(/\s+/g, " ").replace(/[<>]/g, "").trim().slice(0, 60))
    .filter((t) => t.length >= 2 && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, MAX_TITLES);
  const seniority = (["all", "manager", "director", "head"] as const).find((s) => s === o.seniority) || "all";
  return { titles: titles.length ? titles : [...DEFAULT_TITLES], seniority };
};

// ---- seniority ---------------------------------------------------------------------------------------------
export const LEVELS = ["Team", "Senior", "Manager", "Director", "Head", "VP", "C-suite"] as const;
/** 6 owner / founder / C-suite · 5 VP · 4 Head · 3 Director · 2 Manager / Lead · 1 Senior / Specialist · 0 the rest. */
export function seniorityOf(title: string): number {
  const t = ` ${String(title || "").toLowerCase().replace(/[^a-z0-9&]+/g, " ")} `;
  const own = t.replace(/ (product|process|project|account|category|channel|business|feature|data|content|service) owner /g, " ");
  if (/ (chief|ceo|cmo|coo|cfo|cto|cro|cco|cpo|founder|cofounder|co founder|owner|president|managing director|general manager|partner at) /.test(own) && !/ (assistant|associate|executive assistant|advisor|adviser) to /.test(t)) return 6;
  if (/ (vp|svp|evp|avp|vice president) /.test(t)) return 5;
  if (/ head (of )?/.test(t) || / global lead /.test(t)) return 4;
  if (/ (director|dir) /.test(t)) return 3;
  if (/ (manager|mgr|lead|leader|supervisor) /.test(t)) return 2;
  if (/ (senior|sr|specialist|strategist|principal|executive) /.test(t)) return 1;
  return 0;
}
/** The lowest level each filter keeps. */
export const MIN_LEVEL: Record<SeniorityFilter, number> = { all: 0, manager: 2, director: 3, head: 4 };
/** Apollo's own seniority names for a filter (sent with the search so Apollo returns only those). */
export const APOLLO_SENIORITIES: Record<SeniorityFilter, string[]> = {
  all: [],
  manager: ["owner", "founder", "c_suite", "partner", "vp", "head", "director", "manager"],
  director: ["owner", "founder", "c_suite", "partner", "vp", "head", "director"],
  head: ["owner", "founder", "c_suite", "partner", "vp", "head"],
};

// ---- which of your titles a person's title is --------------------------------------------------------------
const stem = (w: string) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const words = (s: string) => String(s || "").toLowerCase().replace(/e-commerce/g, "ecommerce").replace(/co-founder/g, "cofounder").replace(/[^a-z0-9&]+/g, " ").trim().split(" ").filter(Boolean).map(stem);
/** A head word → the words in a job title that mean the same. */
const SAME: Record<string, string[]> = {
  marketing: ["marketing", "cmo"],
  partnership: ["partnership", "partner", "alliance", "bizdev"],
  influencer: ["influencer", "creator", "ambassador", "talent"],
  creator: ["creator", "influencer", "ambassador", "talent"],
  founder: ["founder", "cofounder", "owner", "ceo"],
  ceo: ["ceo", "founder", "cofounder"],
  cmo: ["cmo"],
  pr: ["pr", "relation"],
  communication: ["communication", "comm", "pr"],
  ecommerce: ["ecommerce", "dtc", "online"],
  social: ["social"],
};
/** Abbreviations spelled out before matching. */
const SPELL: [RegExp, string][] = [[/\bchief marketing officer\b/g, "cmo"], [/\bchief executive officer\b/g, "ceo"], [/\bbusiness development\b/g, "bizdev"], [/\bbiz dev\b/g, "bizdev"], [/\bpublic relations\b/g, "pr"]];
const prep = (title: string) => { let t = String(title || "").toLowerCase(); for (const [re, to] of SPELL) t = t.replace(re, to); return new Set(words(t)); };
const FILLER = new Set(["of", "and", "&", "the", "for", "a", "manager", "head", "director", "lead", "team", "senior", "vp"]);

/**
 * How well a person's title fits one of your titles: the main (first meaningful) word must be there — or a word
 * that means the same ("CMO" is Marketing, "Co-founder" is Founder, "Creator" is Influencer) — and each further
 * word adds a little. 0 = not this title.
 */
export function titleFit(personTitle: string, wanted: string): number {
  const have = prep(personTitle);
  const want = words(wanted).filter((w) => !FILLER.has(w));
  if (!want.length || !have.size) return 0;
  const [head, ...rest] = want;
  if (!(SAME[head] || [head]).some((w) => have.has(w))) return 0;
  return 1 + rest.filter((w) => (SAME[w] || [w]).some((x) => have.has(x))).length / Math.max(1, rest.length);
}

/** Your titles in order → which one this person is (index; titles.length = "other match"), and how well. */
export function rankOf(personTitle: string, titles: string[]): { rank: number; fit: number } {
  for (let i = 0; i < titles.length; i++) { const fit = titleFit(personTitle, titles[i]); if (fit > 0) return { rank: i, fit }; }
  return { rank: titles.length, fit: 0 };
}

export type Ranked<T> = T & { rank: number; fit: number; level: number; clout: Power; cloutWhy?: string };
// The stored verdict wins, except where today's rules know better: someone at another company, SEO / editors,
// sales (those were "decides" before the Dec 1 2026 rules).
const cloutOf = (p: { title: string; power?: string }, company = ""): { clout: Power; cloutWhy?: string } => {
  const rule = powerOf(p.title, company);
  // Dec 2 2026 (onX with Granit): advisors, makers, product / engineering desks and marketing ops were stored as deciders.
  if (/^(Works at |Blog and search|Sales —|Advisor, coach|Makes content|Product, engineering)/.test(rule.why) || (rule.power === "hands_on" && /^Marketing operations/.test(rule.why) && (p.power === "budget" || p.power === "decides"))) return { clout: rule.power, cloutWhy: rule.why };
  return (POWER_ORDER as string[]).includes(p.power || "") ? { clout: p.power as Power } : { clout: rule.power, cloutWhy: rule.why };
};
/** Your #1 title first; inside it who holds the budget, then the most senior, the closest title, those with an email. */
export function rankPeople<T extends { title: string; has_email?: boolean; seniority?: number; power?: string }>(list: T[], titles: string[], company = ""): Ranked<T>[] {
  return list
    .map((p) => ({ ...p, ...rankOf(p.title, titles), level: typeof p.seniority === "number" && p.seniority > 0 ? p.seniority : seniorityOf(p.title), ...cloutOf(p, company) }))
    .sort((a, b) => a.rank - b.rank || POWER_ORDER.indexOf(a.clout) - POWER_ORDER.indexOf(b.clout) || b.level - a.level || b.fit - a.fit || Number(!!b.has_email) - Number(!!a.has_email) || a.title.localeCompare(b.title));
}
/**
 * The one person to reach first: whoever holds the budget (else decides) within your top 3 titles, the
 * earliest title first; else the top of your #1 title.
 */
export function bestFirst<T extends { rank: number; clout: Power; level: number }>(ranked: T[], titles: string[]): T | undefined {
  const top = ranked.filter((p) => p.rank < Math.min(3, titles.length));
  for (const want of ["budget", "decides"] as Power[]) { const hit = top.filter((p) => p.clout === want).sort((a, b) => a.rank - b.rank || b.level - a.level)[0]; if (hit) return hit; }
  return ranked[0];
}

/** One lane per title you ranked (in your order, empty ones left out) + "Other matches" last. */
export function groupPeople<T extends { title: string; has_email?: boolean; seniority?: number; power?: string }>(list: T[], titles: string[], company = "") {
  const ranked = rankPeople(list, titles, company);
  const lanes: { rank: number; label: string; people: Ranked<T>[] }[] = [];
  for (const p of ranked) {
    let lane = lanes.find((l) => l.rank === p.rank);
    if (!lane) { lane = { rank: p.rank, label: p.rank < titles.length ? titles[p.rank] : "Other matches", people: [] }; lanes.push(lane); }
    lane.people.push(p);
  }
  return lanes;
}

/** What goes to Apollo: your titles + the common ways people write them (fewer than 100, Apollo's limit). */
export function searchTitles(titles: string[]): string[] {
  const out = new Set<string>();
  for (const t of titles) {
    out.add(t);
    const head = words(t).filter((w) => !FILLER.has(w))[0];
    if (head === "marketing") out.add("CMO");
    if (head === "founder") { out.add("Co-Founder"); out.add("CEO"); }
    if (head === "influencer") { out.add("Creator Partnerships"); out.add("Influencer"); }
    if (head === "partnership") out.add("Partnerships");
    if (head === "pr") out.add("Public Relations");
  }
  return [...out].slice(0, 90);
}

/** "Sarah K." before an unlock, "Sarah Kowalski" after. */
export const shownName = (p: { first_name: string; last_name: string; last_hint?: string }) =>
  `${p.first_name} ${p.last_name || (p.last_hint ? `${p.last_hint.charAt(0).toUpperCase()}.` : "")}`.trim();

/** A LinkedIn people search for someone you can't see the full name of yet — to check them before you spend a credit. */
export const linkedinSearch = (p: { first_name: string; last_name: string; title: string }, company: string) =>
  `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent([p.first_name, p.last_name, company].filter(Boolean).join(" "))}${p.last_name ? "" : `&titleFreeText=${encodeURIComponent(p.title.slice(0, 60))}`}`;

// ---- who holds the budget (owner, Nov 30 2026: "the decision makers who hold the budget — not assistants who
// redirect me to someone higher") -------------------------------------------------------------------------------
export type Power = "budget" | "decides" | "hands_on" | "routes" | "other";
export const POWER_ORDER: Power[] = ["budget", "decides", "hands_on", "routes", "other"];
export const POWER_LABEL: Record<Power, string> = { budget: "Holds the budget", decides: "Decides on creators", hands_on: "Runs it day to day", routes: "Passes you on", other: "Not their area" };
const AREA = /\b(marketing|marketer|brand|brands|partnership|partnerships|partner|influencer|influencers|creator|creators|affiliate|affiliates|social|community|growth|pr|communication|communications|comms|content|ecommerce|digital|media|sponsorship|sponsorships|ambassador|campaign|campaigns|cmo|advertising|demand gen)\b/;
const DEAL_AREA = /\b(influencer|influencers|creator|creators|partnership|partnerships|affiliate|affiliates|sponsorship|sponsorships|ambassador|talent|business development|bizdev|bd|kol)\b/;
// Blog / search traffic work — not YouTube creator deals (owner's EaseUS list, Dec 1 2026: SEO, backlinks, editors).
const NOT_YOUTUBE = /\b(seo|search engine|backlinks?|link build(er|ing)?|link-building|guest post|outreach specialist|content editor|editor|writer|columnist|copywriter|translator|adwords|ppc|sem|paid search|search marketing)\b/;
const SALES = /\b(sales|channel sales|reseller|account executive|account manager|software trade|distribution|distributor|wholesale|export|procurement)\b/;
// Creator deals for real — "Business Development" alone next to Sales is selling the product (owner's UPERFECT
// paste, Dec 2 2026: "Sales Manager | Global Distribution & Business Development" is not who buys creators).
const CREATOR_DEAL = /\b(influencer|influencers|creator|creators|partnership|partnerships|affiliate|affiliates|sponsorship|sponsorships|ambassador|talent|kol)\b/;
/** "CEO @WritingHives", "SEO Outreach at Animus Webs" — the title names ANOTHER company: not someone at this brand. */
export function worksElsewhere(title: string, company: string): string {
  const m = /(?:\s(?:at|@|\[at\])\s*|@)([A-Za-z0-9][\w&.' -]{1,40})/.exec(String(title || ""));
  if (!m || !company) return "";
  const fold = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const there = fold(m[1].split(/\s*[|,·]\s*/)[0]);
  const here = fold(company);
  if (!there || !here) return "";
  return there.includes(here) || here.includes(there) || there.startsWith(here.slice(0, 5)) ? "" : m[1].split(/\s*[|,·]\s*/)[0].trim().slice(0, 40);
}
const ROUTES = /\b(assistant|coordinator|intern|internship|trainee|apprentice|junior|jr|student|receptionist|administrator|admin|representative|rep|support|office manager|working student|werkstudent)\b/;
const OTHER = /\b(engineer|engineering|developer|software|accountant|accounting|finance|financial|controller|payroll|hr|human resources|people partner|recruiter|recruiting|talent acquisition|legal|counsel|lawyer|it|devops|security|data scientist|logistics|supply chain|warehouse|procurement|purchasing|customer service|customer success|qa|quality|production|manufacturing|research and development|r&d|hardware|firmware|technician)\b/;
// Not on the team that buys: advisors, coaches, consultants, fractional / former / ex- roles, board members, investors
// (owner's onX check with Granit, Dec 2 2026: "Advisor to the CEO", "Executive Coach | Former COO", "Fractional CMO").
const OUTSIDER = /\b(advisor|adviser|advisory|coach|consultant|fractional|freelance|freelancer|board member|board director|investor|mentor|volunteer)\b|^ (former|ex|retired) /;
// The real marketing words — "growth", "content", "digital", "community" alone also live in engineering and product.
const STRONG = /\b(marketing|marketer|brand|brands|partnership|partnerships|influencer|influencers|affiliate|affiliates|sponsorship|sponsorships|ambassador|pr|communications|comms|social media|cmo|creator partnerships?|kol)\b/;
// Product, engineering and recruiting desks (a recruiter's "talent" is not creators).
const DESK_OTHER = /\b(product|engineering|engineer|developer|software|devops|data|platform|analytics engineer|recruiting|recruiter|talent acquisition|people operations|technical|technology|it|accounting|finance|legal)\b/;
// Someone who makes the videos themselves ("Off-Road Adventure Creator", "computer music creator") — not who books creators.
const MAKER = /\b(content|video|ugc|adventure|music|youtube|trail|travel|lifestyle|gaming|outdoor|digital) creator\b|\b(youtuber|vlogger|streamer|photographer|videographer|filmmaker)\b/;
// Marketing operations / automation / paid: inside marketing, but they don't pick creators.
const OPS = /\b(operations|ops|automation|analytics|insights|crm|lifecycle|email marketing|performance marketing|paid media|paid social|media buying|seo|sem|ppc)\b/;
/** "Technical Accounting Lead @ onX | President, MSCPA Bozeman Chapter" → the main job: the first marketing part with a rank, else the first part with a rank. */
const mainJob = (title: string) => {
  const parts = String(title || "").split(/\s*[|•]\s*|\s+➔\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return String(title || "");
  const f = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9&]+/g, " ")} `;
  // The first part that is a marketing job wins ("Program Manager | Community Manager"), else the first with a rank.
  return parts.find((x) => AREA.test(f(x)) && seniorityOf(x) > 0) || parts.find((x) => seniorityOf(x) > 0) || parts[0];
};
const COMPANY_TOP = /\b(ceo|founder|cofounder|co founder|owner|president|managing director|general manager|country manager|chief executive)\b/;

/**
 * Who this person is for a creator deal, from the title alone (rules; the AI may refine it on the server):
 * budget = heads / directors / VPs / C-suite of marketing, brand or partnerships, and the founder / CEO;
 * decides = managers and leads of influencer, creator, partnership or brand work; hands_on = specialists and
 * executives who run the programme day to day; routes = assistants, coordinators, interns (they pass you on);
 * other = a role outside marketing.
 */
export function powerOf(fullTitle: string, company = ""): { power: Power; why: string } {
  if (!String(fullTitle || "").trim()) return { power: "other", why: "No title on file" };
  const away = worksElsewhere(fullTitle, company);
  if (away) return { power: "other", why: `Works at ${away}, not ${company}` };
  const title = mainJob(fullTitle);
  const t = ` ${String(title || "").toLowerCase().replace(/co-founder/g, "cofounder").replace(/[^a-z0-9&]+/g, " ").trim()} `;
  if (OUTSIDER.test(t)) return { power: "other", why: "Advisor, coach, freelance or a former role — not on the team that buys" };
  const level = seniorityOf(title);
  if (MAKER.test(t) && !/\b(partnership|partnerships|marketing manager|program|programme|relations|lead|head|manager|director)\b/.test(t)) return { power: "other", why: "Makes content themselves — not who books creators" };
  if (DESK_OTHER.test(t) && !STRONG.test(t)) return { power: "other", why: "Product, engineering or another desk outside marketing" };
  const deals = DEAL_AREA.test(t.replace(/ talent acquisition | talent management /g, " "));
  const area = AREA.test(t) || deals;
  if (NOT_YOUTUBE.test(t) && !deals) return { power: "other", why: "Blog and search work (SEO, links, writing) — not YouTube deals" };
  if (SALES.test(t) && !CREATOR_DEAL.test(t) && !/\bmarketing\b/.test(t)) return { power: "other", why: "Sales — sells their product, doesn't buy creators" };
  // "Assistant to the CMO", "Marketing Coordinator", "Influencer Marketing Intern": they forward you.
  if (ROUTES.test(t) && !/\b(associate (director|vp|vice president)|assistant (director|vp|vice president|general manager))\b/.test(t)) return { power: "routes", why: "Assistants, coordinators and interns usually pass you on" };
  if (/\bcmo\b|chief marketing|chief brand|chief growth|chief commercial/.test(t)) return { power: "budget", why: "Owns the marketing budget" };
  if (COMPANY_TOP.test(t) && level >= 6) return { power: "budget", why: "Runs the company — signs off on spend" };
  if (OTHER.test(t) && !area) return { power: "other", why: "A role outside marketing" };
  if (OPS.test(t) && !DEAL_AREA.test(t) && level <= 3) return { power: "hands_on", why: "Marketing operations, data or paid media — not who picks creators" };
  if (level >= 3 && area) return { power: "budget", why: `${LEVELS[level]} of ${deals ? "creator / partnership" : "marketing"} work — sets the budget` };
  if (level === 2 && area) return { power: "decides", why: deals ? "Runs creator or partnership deals" : "Manages marketing — often picks creators" };
  if (level >= 3) return { power: "other", why: "Senior, but outside marketing" };
  // "Partnerships", "Global Business Development & Partnerships": the desk itself, no rank word — the right
  // person for a deal (owner's EaseUS check, Dec 1 2026). A specialist / executive there still runs it day to day.
  if (deals && !/\b(specialist|executive|associate|analyst|assistant|coordinator|intern|trainee|junior|jr)\b/.test(t)) return { power: "decides", why: "Runs partnerships / creator deals — the right desk for a deal" };
  if (area) return { power: "hands_on", why: deals ? "Works on creator deals day to day" : "Works in marketing day to day" };
  return { power: "other", why: "A role outside marketing" };
}

// ---- the web's word on a person (owner, Dec 1 2026: "the real title, the real decision maker") ------------------
export type VetRead = { power?: string; title_now?: string; at_company?: "yes" | "no" | "unclear"; why?: string };
const foldWords = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9&]+/g, " ").trim();
/**
 * Merge what the web says (a current title read by rules from their own profile, and/or an AI read of the search
 * lines) into the rule verdict. Guarded so the AI can never invent a decision maker:
 *  - a title is only replaced by one that is literally in the evidence;
 *  - "works elsewhere" needs evidence; the rules' own "works at X" is never undone;
 *  - assistants never move up; a VP / C-suite with the budget never moves down;
 *  - the AI moves a verdict one step at most, never up out of "other", to "decides" only from a manager up,
 *    to "budget" only from a head / director up.
 */
export function mergeVet(person: { title: string }, company: string, web: { title?: string; elsewhere?: string; evidence?: string }, ai?: VetRead | null): { title: string; power: Power; why: string; elsewhere: boolean } {
  const ev = foldWords(web.evidence || "");
  let title = person.title;
  const inEvidence = (t: string) => { const f = foldWords(t); return f.length >= 3 && !!ev && ev.includes(f); };
  if (web.title && web.title.trim() && foldWords(web.title) !== foldWords(title)) title = web.title.trim();
  else if (ai?.title_now && inEvidence(ai.title_now) && foldWords(ai.title_now) !== foldWords(title)) title = ai.title_now.trim().slice(0, 160);
  const rule = powerOf(title, company);
  if (rule.why.startsWith("Works at ")) return { title, ...rule, elsewhere: true };
  if (web.elsewhere) return { title, power: "other", why: `Their profile says ${web.elsewhere}, not ${company}`.slice(0, 160), elsewhere: true };
  if (ai?.at_company === "no" && ev) return { title, power: "other", why: (ai.why ? `Web: ${ai.why}` : `The web shows them elsewhere, not at ${company}`).slice(0, 160), elsewhere: true };
  const want = ai?.power as Power | undefined;
  if (!want || !POWER_ORDER.includes(want) || want === rule.power) return { title, ...rule, elsewhere: false };
  const level = seniorityOf(title);
  const from = POWER_ORDER.indexOf(rule.power), to = POWER_ORDER.indexOf(want);
  const up = to < from;
  const blocked = rule.power === "routes" || rule.power === "other" && up || (rule.power === "budget" && level >= 5) || Math.abs(to - from) > 1
    || (up && want === "decides" && level < 2) || (up && want === "budget" && level < 3) || want === "routes" && level >= 2;
  if (blocked) return { title, ...rule, elsewhere: false };
  return { title, power: want, why: (ai?.why || rule.why).slice(0, 160), elsewhere: false };
}

// ---- names and email guesses --------------------------------------------------------------------------------
const PARTICLES = new Set(["van", "von", "de", "der", "den", "da", "di", "du", "del", "della", "le", "la", "dos", "das", "ter", "ten", "mac", "st", "bin", "ibn", "al", "el"]);
/** "Jan Pieter van der Berg" → first Jan, middle [Pieter], last "van der Berg". Titles / suffixes are dropped. */
export function splitName(full: string): { first: string; middle: string[]; last: string } {
  const parts = String(full || "").replace(/\(.*?\)|,.*$/g, " ").replace(/\b(dr|mr|mrs|ms|prof|jr|sr|ii|iii|iv|mba|phd|cpa)\b\.?/gi, " ").replace(/(^|\s)\.(?=\s|$)/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!parts.length) return { first: "", middle: [], last: "" };
  if (parts.length === 1) return { first: parts[0], middle: [], last: "" };
  let at = parts.length - 1;
  while (at > 1 && PARTICLES.has(parts[at - 1].toLowerCase())) at--;
  return { first: parts[0], middle: parts.slice(1, at), last: parts.slice(at).join(" ") };
}
/** "José", "Müller", "Øster" → "jose", "muller", "oster" (email addresses are plain a–z). */
export const foldName = (s: string) => String(s || "").toLowerCase().replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z\s-]/g, "").trim();

/**
 * The addresses worth checking for one person, best first: the brand's own pattern (from Hunter, e.g.
 * "{first}.{last}") with every spelling of the name — middle names, double and particle surnames
 * ("van der Berg" → vanderberg / berg), hyphens kept or dropped — then the common company patterns.
 */
export function emailGuesses(name: { first: string; middle?: string[]; last: string }, domain: string, pattern = "", max = 8): string[] {
  const d = String(domain || "").toLowerCase().replace(/^www\./, "");
  const first = foldName(name.first).split(/\s+/)[0] || "";
  const lastRaw = foldName(name.last);
  if (!first || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return [];
  const glue = (s: string) => s.replace(/[\s-]+/g, "");
  const lasts = Array.from(new Set([glue(lastRaw), lastRaw.replace(/\s+/g, "-"), lastRaw.split(/[\s-]+/).filter((w) => !PARTICLES.has(w)).pop() || "", lastRaw.split(/[\s-]+/)[0] || "", ...(name.middle || []).map((m) => `${glue(foldName(m))}${glue(lastRaw)}`)].filter((x) => x.length >= 2)));
  const firsts = Array.from(new Set([first.replace(/-/g, ""), first].filter(Boolean)));
  const fill = (p: string, f: string, l: string) => p.replace(/\{first\}/g, f).replace(/\{last\}/g, l).replace(/\{f\}/g, f.charAt(0)).replace(/\{l\}/g, l.charAt(0));
  const common = ["{first}.{last}", "{first}", "{f}{last}", "{first}{last}", "{f}.{last}", "{first}_{last}", "{first}{l}", "{first}-{last}", "{last}.{first}", "{last}"];
  const patterns = /\{(first|last|f|l)\}/.test(pattern) ? [pattern, ...common.filter((c) => c !== pattern)] : common;
  const out: string[] = [];
  const add = (local: string) => { if (/^[a-z0-9][a-z0-9._-]{0,62}[a-z0-9]$/.test(local) && !/[._-]{2}/.test(local)) { const e = `${local}@${d}`; if (!out.includes(e)) out.push(e); } };
  // The known pattern with every spelling first; then each common pattern with the main spelling.
  if (/\{(first|last|f|l)\}/.test(pattern)) for (const l of lasts) for (const f of firsts) add(fill(pattern, f, l));
  for (const p of patterns) { if (!/\{(last|l)\}/.test(p) || lasts[0]) add(fill(p, firsts[0], lasts[0] || "")); }
  return out.slice(0, max);
}

// ---- regional leads and company size (owner, Nov 30 2026: "a regional title like NAM influencer marketing goes in
// a second list below the top heads, as backups — and a small company needs the CEO, a big one the right titles") --
const REGIONS: [RegExp, string][] = [
  [/\b(nam|north america|northern america|na)\b/, "North America"], [/\b(latam|latin america|south america)\b/, "Latin America"],
  [/\b(emea)\b/, "EMEA"], [/\b(apac|asia pacific|asia-pacific)\b/, "APAC"], [/\b(anz|australia new zealand)\b/, "ANZ"],
  [/\b(dach)\b/, "DACH"], [/\b(benelux)\b/, "Benelux"], [/\b(nordics?|scandinavia)\b/, "Nordics"], [/\b(uk ?& ?i|uki|uk and ireland)\b/, "UK & Ireland"],
  [/\b(americas)\b/, "Americas"], [/\b(europe|european|eu)\b/, "Europe"], [/\b(asia|sea|southeast asia|mena|middle east|africa|india|china|japan|korea|greater china)\b/, "Asia / other"],
  [/\b(us|usa|united states|uk|united kingdom|germany|france|italy|spain|canada|brazil|mexico|poland|netherlands|sweden|australia)\b/, "Country"],
];
/** "NAM Influencer Marketing Lead" → "North America"; "Head of Marketing, DACH" → "DACH"; "" for a global role. */
export function regionOf(title: string): string {
  const t = ` ${String(title || "").toLowerCase().replace(/[^a-z&-]+/g, " ")} `;
  if (/\b(global|worldwide|international|group)\b/.test(t)) return "";
  for (const [re, label] of REGIONS) if (re.test(t)) {
    if (label === "Country") { const m = /\b(us|usa|united states|uk|united kingdom|germany|france|italy|spain|canada|brazil|mexico|poland|netherlands|sweden|australia)\b/.exec(t); return m ? m[1].toUpperCase().replace("UNITED STATES", "US").replace("UNITED KINGDOM", "UK").replace(/^(\w)(\w+)$/, (_, a: string, b: string) => (a + b).length <= 3 ? (a + b) : a + b.toLowerCase()) : ""; }
    return label;
  }
  return "";
}
/** Company size class from an employee count: small ≤ 50 (the founder / CEO decides), big ≥ 500 (they have the right titles). */
export const sizeClass = (employees?: number | null): "small" | "mid" | "big" | "" => (!employees || employees <= 0 ? "" : employees <= 50 ? "small" : employees >= 500 ? "big" : "mid");
const EXEC = /\b(ceo|founder|cofounder|co founder|owner|president|managing director|chief executive)\b/;
/** The founder / CEO / owner — the right person at a small company, too high up at a big one. */
export const isExec = (title: string) => EXEC.test(` ${String(title || "").toLowerCase().replace(/co-founder/g, "cofounder").replace(/[^a-z0-9&]+/g, " ")} `) && !/\bcmo\b|chief marketing/.test(String(title || "").toLowerCase());

/**
 * The people to email, best first, in two lists: `top` = global decision makers (who holds the budget, then who
 * decides), with the founder / CEO first at a small company and after the marketing heads at a big one;
 * `regional` = the same kind of people with a regional title (NAM, EMEA, DACH…) — backups.
 */
export function shortlist<T extends { title: string; rank: number; clout: Power; level: number }>(ranked: T[], employees?: number | null, max = 6) {
  const size = sizeClass(employees);
  const deciders = ranked.filter((p) => p.clout === "budget" || p.clout === "decides");
  const score = (p: T) => {
    const exec = isExec(p.title);
    // Small company: the founder / CEO first. Big company: the founder / CEO after every marketing head.
    const execAdj = exec ? (size === "small" ? -10 : size === "big" ? 6 : 1) : 0;
    return (p.clout === "budget" ? 0 : 3) + Math.min(p.rank, 4) * 0.5 - p.level * 0.1 + execAdj;
  };
  const sorted = [...deciders].sort((a, b) => score(a) - score(b));
  return { top: sorted.filter((p) => !regionOf(p.title)).slice(0, max), regional: sorted.filter((p) => !!regionOf(p.title)).slice(0, max), size };
}

// ---- people pasted from LinkedIn / Apollo (works with no keys at all) -----------------------------------------
export type Pasted = { name: string; title: string; location: string };
const JUNK = /^(\+?\d+%?|[-–—•·|]+|job title|name|company|emails?|phone numbers?|actions|links|location|people auto-score|qualify contact|add column|default view|show filters|search people|results updated|research with ai|save as new view|view options|access email|access mobile|click to run|excellent|good|fair|not a fit|connect|message|follow|following|pending|view profile|send inmail|save|more|see all|show more|linkedin member|·|•|\d+(st|nd|rd|th)\+?|1st|2nd|3rd\+?|degree connection|\d+ mutual connections?|.*mutual connection.*|.*followers?$|status is .*|open to work|hiring|premium|access email|save contact|add to sequence|request phone( number)?|.*connections?$|[·•]\s*(1st|2nd|3rd\+?)|based on your profile|people you may know|people also viewed|.*profile (picture|photo)$|.*is a mutual connection$)$/i;
// LinkedIn hides people 3+ connections away as "LinkedIn Member" — no name, so nothing to add. The lines under one
// belong to that hidden person, never to the name above it (owner's UPERFECT paste, Dec 2 2026).
const LOCKED = /^linkedin member$/i;
// Industry / page words that come with a copied Apollo or LinkedIn page and are never a person's name.
const NOT_A_NAME = /\d|@|https?:|\b(at|of|and|the|for|&|manager|director|head|marketing|lead|ceo|vp|inc|ltd|llc|gmbh|corp|co|area|region|metropolitan|greater|county|city|software|services?|technolog(y|ies)|solutions?|information|computer|internet|products?|consulting|media|entertainment|electronics|retail|games?|gaming|industr(y|ies)|systems?|networks?|security|recovery|editing|backup|data|digital|global|group|holdings?|company|apps?|cloud|online|e-?commerce|profile|picture|photo|your|member|linkedin|mutual|connection|based|viewed|insights?|resources?)\b/i;
// "Jane Doe, MBA" is a name; "Los Angeles, California" is a place.
const CREDENTIAL = /^(mba|phd|cpa|pmp|cfa|msc|bsc|ma|ba|md|jd|cmo|ceo|cmp|shrm-cp|she\/her|he\/him|they\/them)$/i;
const looksName = (s: string) => {
  const [head, ...rest] = s.split(/,\s*/);
  if (rest.length && !rest.every((r) => CREDENTIAL.test(r.trim()))) return false;
  const w = head.split(/\s+/);
  return w.length >= 2 && w.length <= 5 && /^[\p{Lu}][\p{L}'’.-]*(\s+[\p{L}'’.()-]+){1,4}$/u.test(head) && !NOT_A_NAME.test(head);
};
const looksTitle = (s: string) => /\b(manager|director|head|lead|chief|officer|vp|vice president|president|founder|owner|ceo|cmo|coo|specialist|executive|coordinator|assistant|intern|strategist|partner|marketing|brand|social|influencer|creator|partnership|communications?|pr\b|growth|sales|engineer|designer|developer|analyst|consultant|associate|producer|editor|content|community|e-?commerce|account|business)\b/i.test(s);
const looksPlace = (s: string) => s.split(/,\s*/).some((p) => !!p && /^[\p{L} .'-]{2,40}$/u.test(p)) && /,|\b(area|region|metropolitan|greater)\b/i.test(s) && !looksTitle(s);

/**
 * People copied from LinkedIn (company → People, or a people search) or from Apollo's results, as plain text:
 * names, their titles ("Head of Brand at Logitech" → "Head of Brand"), places. Tab-separated rows (Apollo /
 * a sheet) are read as columns. Buttons, degrees and "mutual connections" lines are skipped.
 */
export function parsePasted(text: string, company = ""): Pasted[] {
  const out: Pasted[] = [];
  const seen = new Set<string>();
  const firmKey = company.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 4);
  const glued = (t: string) => t.replace(/\s*@\s*([^@]{2,80})$/, (all, rest: string) => (firmKey.length >= 3 && rest.toLowerCase().replace(/[^a-z0-9]+/g, "").startsWith(firmKey) ? "" : all));
  const strip = (t: string) => glued(t).replace(new RegExp(`\\s+(at|@)\\s+${company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*$`, "i"), "").replace(/\s+(at|@)\s+[^,]{2,60}$/i, "").replace(/\s*[|·•]\s*$/, "").trim();
  const push = (name: string, title: string, location: string) => {
    const n = name.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").replace(/,.*$/, "").trim();
    if (!looksName(n)) return;
    const key = n.toLowerCase();
    if (seen.has(key)) { const had = out.find((p) => p.name.toLowerCase() === key); if (had && !had.title && title) had.title = strip(title).slice(0, 160); return; }
    seen.add(key);
    out.push({ name: n.slice(0, 80), title: strip(title).slice(0, 160), location: location.slice(0, 120) });
  };
  const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.replace(/ /g, " ").trim()).filter(Boolean).slice(0, 6000);
  // Table rows (Apollo, a spreadsheet): name in the first cell(s), a title cell, a place cell.
  if (lines.filter((l) => l.includes("\t")).length >= Math.max(2, lines.length * 0.5)) {
    for (const l of lines) {
      const cells = l.split("\t").map((c) => c.trim()).filter(Boolean);
      // A header row ("Name · Job title · Company") or a row of UI words is not a person.
      if (!cells.length || cells.filter((c) => JUNK.test(c)).length >= Math.min(2, cells.length)) continue;
      let name = cells[0];
      let i = 1;
      if (!looksName(name) && cells[1] && looksName(`${cells[0]} ${cells[1]}`)) { name = `${cells[0]} ${cells[1]}`; i = 2; }
      const title = cells.slice(i).find((c) => looksTitle(c)) || "";
      const place = cells.slice(i).find((c) => c !== title && looksPlace(c)) || "";
      push(name, title, place);
    }
    return out.slice(0, 400);
  }
  // The company's own name (and its "EaseUS Software" spelling) is never a person — Apollo repeats it on every row.
  const firm = company.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const isFirm = (l: string) => { const f = l.toLowerCase().replace(/[^a-z0-9]+/g, ""); return !!firm && f.length >= 3 && (f === firm || ((f.startsWith(firm) || firm.startsWith(f)) && !looksTitle(l.replace(new RegExp(company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "")))); };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^(view|see)\s+/i, "").replace(/['’]s profile( picture| photo)?$/i, "");
    if (JUNK.test(line) || isFirm(line) || !looksName(line) || looksTitle(line)) continue;
    // The next real lines: a title, then maybe a place (LinkedIn repeats the name once — skip the repeat; Apollo puts
    // the company, buttons and scores between the title and the place).
    let title = "", place = "";
    for (let j = i + 1; j < Math.min(lines.length, i + 14); j++) {
      const l = lines[j];
      if (LOCKED.test(l)) break;
      if (JUNK.test(l) || isFirm(l) || l.toLowerCase() === line.toLowerCase()) continue;
      if (!place && looksPlace(l)) { place = l; if (title) break; continue; }
      if (looksName(l) && !looksTitle(l)) break;
      if (!title && looksTitle(l)) { title = l; continue; }
      if (title) break;
    }
    push(line, title, place);
  }
  return out.slice(0, 400);
}
