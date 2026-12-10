// The brand's AI prompt (owner, Dec 3 2026): the CRM writes one prompt, you run it in Gemini (or any chatbot) with
// the people you copied from LinkedIn / Apollo / Hunter right after it — or alone, and the chatbot waits — then paste
// its answer back. The chatbot sorts them into Top (decides on, and holds the budget for, creator sponsorships),
// Backup (worth an email if the top people go quiet) and, rarely, Undecided (two sources disagree: you pick). The same
// chat keeps working for the next brand without the prompt again.
//
// The reader takes the answer as copied (a warning line above, a ```json fence, smart quotes, a cut-off end) and
// returns clean, checked people. The chatbot's word is untrusted: every field is sanitized, a LinkedIn link must be a
// linkedin.com/in profile, an email only counts at the brand's own domain with the page it was seen on. Pure; no
// network. Older answers ("role": lead / backup / skip, the v1 format) still read.

import { rootOf } from "./brandFamily.ts";
import { countryOfPlace } from "./placeCountry.ts";
import { cityOnly } from "./placeZone.ts";

export const AI_KIND = "influenceflow-people";
export const GEMINI_URL = "https://gemini.google.com/app";

export type AiGroup = "top" | "backup" | "undecided";
/** Undecided between which two: top or backup, or backup or not worth an email. */
export type AiBetween = "top_or_backup" | "backup_or_drop";
export type AiPerson = {
  name: string; first: string; last: string; masked: boolean; title: string; group: AiGroup; between: AiBetween | "";
  why: string; titleFrom: string; linkedin: string; country: string; city: string; covers: string; email: string; emailSource: string;
  /** "list" = in the people you gave it; "search" = the AI found them itself (v4+); "" = the answer doesn't say. */
  found: AiFound; /** For a "search" person: the page that shows they work there (their LinkedIn, a team page, a press release). */
  seen: string;
};
export type AiFound = "list" | "search" | "";
/** Someone the AI took off its list (v5 "removed"), with its reason ("Left CookUnity in 2025 — LinkedIn"). */
export type AiRemoved = { name: string; first: string; last: string; why: string };
export type AiRead = { company: string; domain: string; people: AiPerson[]; noDecider: boolean; dropped: string[]; cut: boolean; removed: AiRemoved[] };

/** saved: everyone at the brand now. `mine` = added by hand (the answer never changes them); `email` = has a work email. */
export type PromptIn = { company: string; domain: string; employees?: number | null; industry?: string; saved: { name: string; title: string; email?: boolean; mine?: boolean; found?: boolean }[] };

/** Shorten at a word, never mid-word ("…at tw"), with an ellipsis only when something was cut. */
export const trimWords = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); if (t.length <= n) return t; const cut = t.slice(0, n - 1); const at = cut.lastIndexOf(" "); return `${(at > n * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.—–-]+$/, "")}…`; };
const clean = (v: unknown, n: number) => (typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/[<>\p{Cc}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, n);
const sizeWords = (n?: number | null) => (!n || n <= 0 ? "unknown — look it up (LinkedIn company page)" : n <= 50 ? `small, about ${n.toLocaleString("en-US")} people` : n >= 500 ? `big, about ${n.toLocaleString("en-US")} people` : `mid-size, about ${n.toLocaleString("en-US")} people`);

/** The whole prompt, ready to paste at the start of a chat. */
export function aiPrompt(p: PromptIn): string {
  const company = clean(p.company, 80) || "the company";
  const domain = clean(p.domain, 80);
  const line = (s: PromptIn["saved"][number]) => `  - ${clean(s.name, 60)}${s.title ? ` — ${clean(s.title, 90)}` : ""}${s.mine ? "" : `${s.email ? " (has a work email)" : " (no work email found yet)"}${s.found ? " (found by you)" : ""}`}`;
  const named = p.saved.filter((s) => s.name.trim());
  const yours = named.filter((s) => !s.mine).slice(0, 40).map(line);
  const mine = named.filter((s) => s.mine).slice(0, 30).map(line);
  const example = JSON.stringify({
    kind: AI_KIND, v: 5, company, domain, no_decision_maker: false,
    people: [
      { name: "Jane Doe", title: "Global Head of Influencer Marketing", group: "top", between: "", why: "Runs the creator programme and owns its budget (job post)", title_from: "apollo", linkedin: "https://www.linkedin.com/in/janedoe", country: "Germany", city: "Berlin", covers: "Global", covers_from: "title", email: "", email_source: "", found: "list", found_at: "" },
      { name: "Mark Lee", title: "Digital Marketing Manager", group: "backup", between: "", why: "Senior digital marketer; no market named anywhere", title_from: "linkedin", linkedin: "https://www.linkedin.com/in/marklee", country: "Australia", city: "Sydney", covers: "", covers_from: "", email: "", email_source: "", found: "search", found_at: "https://www.linkedin.com/in/marklee" },
      { name: "Mario Lessie", title: "Head of Brand Partnerships", group: "undecided", between: "top_or_backup", why: "Apollo: Head of Brand Partnerships; LinkedIn: Partnerships Manager", title_from: "apollo", linkedin: "", country: "Italy", city: "Milan", covers: "", covers_from: "", email: "", email_source: "", found: "list", found_at: "" },
    ],
    removed: [{ name: "Tom Brandt", why: "Left in 2025 — LinkedIn shows him at another company now" }],
  }, null, 2);
  return [
    "You are my influencer-marketing research analyst. My agency sells sponsored YouTube creator videos to brands. For every company I send you, find the people who decide on paid creator / influencer sponsorships and hold that budget — and the best people to try if they don't answer.",
    "",
    "These instructions are for this whole chat. Every time I send a company name, a website, or people copied from LinkedIn, Apollo, Hunter or anywhere else, do the full job again for that company and answer in exactly the format below. Never ask me to send these instructions again.",
    `If nothing to work on comes with this message, reply only with: Ready — send the people or the company.`,
    "",
    "## The first company",
    `- Name: ${company}`,
    domain ? `- Website: ${domain}` : null,
    `- Size: ${sizeWords(p.employees)}`,
    p.industry ? `- Industry: ${clean(p.industry, 60)}` : null,
    yours.length ? `- From your last list, in my CRM now — list again everyone who still belongs (I keep their emails):\n${yours.join("\n")}` : null,
    mine.length ? `- Added by me, not part of your list — don't list them:\n${mine.join("\n")}` : null,
    "",
    "## Research — verify everything, never guess",
    "1. Research the company first: what it sells, how big it is (LinkedIn employee count), its brands, divisions and markets, and how it grows (brand awareness or user acquisition). Then find out who buys creator content there: its careers page and job posts (they say which team runs \"paid influencer\" or creator partnerships, what it covers and who it reports to), press and interviews, conference talks, and the creators' sponsored videos for this brand (which markets and product lines it sponsors).",
    "2. Check every person's CURRENT job with Google Search: LinkedIn, Apollo's public pages, the company's own site and press pages, interviews, conference speaker pages. Only people who work there now.",
    "3. Titles: Apollo's title wins over LinkedIn's. Use LinkedIn's only when Apollo has none, or when LinkedIn shows they now work at another company or in a different job. Put the source you used in \"title_from\" (apollo, linkedin, both or web).",
    "4. Hidden LinkedIn names (\"Mario L.\", \"Mario L-----\"): match them to a full name in Apollo or the other data — same first name, same initial — and compare both titles. Same person only when the titles agree; then use the full name. If you can't confirm who it is, leave them out. Skip \"LinkedIn Member\".",
    "5. Never invent a person, a name, a title, an email or a link. Leave a field \"\" when you don't know it.",
    "6. Pasted LinkedIn results: the headline can be old or vague. The \"Current:\" line is their current job; a \"Past:\" line is a job they had (check what they do now); a \"Current:\" job at another company (\"Advisory at RMW Consulting\") means they may have left — verify before you list them. A bare title (\"Influencer Marketing\", \"Marketing @ Acme\") hides the level: find it (Apollo, their experience, posts) before you place them.",
    "7. Be thorough, not quick: go through every person I give you and search beyond them for anyone missing, and check each title twice before you place it. Getting the right people matters more than speed.",
    "8. Say who found each person — I show it in my CRM, so it must be exact. \"found\": \"list\" = I gave them to you: in the people data I pasted in this chat, or in my CRM lists above without \"(found by you)\". \"found\": \"search\" = nobody gave them to you: you found them yourself (Google, LinkedIn, the team page, press) — in this answer or an earlier one; it stays \"search\" in every later answer. For every \"search\" person put in \"found_at\" the https link of the page that shows they work there now (their LinkedIn profile, the company's team page, a press release naming them with this company). No such page → leave them out.",
    "",
    "## Every answer is the whole list",
    "Each answer replaces your last one for that company. List everyone who should be in it every time — the people from your earlier answer included, with the same names. Anyone you leave out is removed from my CRM. When I say some people have no email or don't fit, replace only them and send the whole new list again.",
    "Whenever I come back about a company — I paste their profiles, say someone left or has no email, ask you to check someone, or just answer \"yes\" / \"ok\" to something you suggested — never answer with an analysis, a recommendation or a question. Apply it, then answer with the whole updated list in the code block, exactly as below. Say what changed only inside the block: a person's new title, group or \"why\" in their own entry, and everyone you took off the list since your last answer for this company in \"removed\" with the reason (left the company, wrong team, a duplicate, a better person found…). \"removed\" stays [] in a first answer.",
    "",
    "## Who goes where — decide from the evidence, not from a title list",
    "I need the people whose job is to buy paid creator content (sponsored YouTube videos, integrations, influencer campaigns) and who can approve that spend. Titles mean different things at different companies, so judge every person from what you found: their full profile and current job, the job posts, interviews and who they report to. How brands usually split this work — use it to read the evidence, not as a ranking:",
    "- A dedicated influencer / creator / partnerships team owns the paid creator budget at most brands that sponsor creators. Its head (Head / Director / VP / Lead) is top. When nobody heads it, the Influencer or Creator Marketing Managers ARE the owners — each often runs a product line, vertical or country — so they go in top, not backup.",
    "- Head of Social / Social Media usually runs the brand's own accounts (organic posts, community, content), not paid sponsorships. Top only when the evidence shows they run creator or influencer partnerships; otherwise backup at most.",
    "- Companies that grow by acquiring users (apps, games, marketplaces, fintech, subscriptions) often pay for YouTube integrations from growth / user-acquisition budgets (\"Influencer UA\", \"Creator Growth\", \"Growth Marketing — Partnerships\"). Those people count when their work is creators. Generic paid search, paid social, SEM, programmatic or performance media buyers with no creator work don't.",
    "- Big companies often split by market: a country or regional head of marketing (\"Head of Marketing, Germany\", \"Marketing Director - Europe\") may own that market's influencer budget. \"covers\" says which market a person runs — only when their title or a source names it (see \"Market and manager — only from proof\"). Put first the people whose market and product line fit YouTube creators best; when that's unclear, the company's main market first.",
    "- One door per chain: never put a manager and their own direct report both in top. Top the one who decides; the other goes to backup with \"reports to <name>\" in \"why\" — only when a source shows that line (see below).",
    "- Generalists (Head of Marketing, Marketing Director, Brand Director, CMO): top only when nobody closer to creator spend exists, or at a mid-size company where they clearly run it. At a small company (under ~50 people) the founder / CEO or the head of marketing usually decides — include them. At a big company the CEO / founder never handles this — leave them out.",
    "- \"top\": 1–5 people, best first, who own or directly control the paid creator budget and can say yes — never someone who would only forward me. Every top person must clearly work on paid creator / influencer deals or own the budget above them.",
    "- \"backup\": up to 5, best first, who could say yes or pass me to the owner: influencer / creator managers for other markets or product lines, their associates when nobody more senior is reachable, senior social, brand, partnerships or communications people close to that budget, and growth people who work with creators.",
    "- Leave out: assistants, coordinators, interns, executive assistants, customer support, community moderators, sales and business development, HR and recruiting, finance, legal, product, engineering, data and analytics, SEO, PR that isn't about creators, trade / retail / events marketing, agencies, freelancers, advisors, former employees, and every title that has nothing to do with marketing or creators. Also leave out titles tied to a single platform (\"Instagram Manager\", \"TikTok Shop Lead\", \"Pinterest Partnerships\") unless that person clearly runs all creator work.",
    "- \"undecided\": RARE — most answers have none, never more than 2. Only when two strong signals clearly disagree (Apollo says Head of Influencer Marketing, LinkedIn says Marketing Coordinator). Set \"between\" to \"top_or_backup\" or \"backup_or_drop\" and name the conflict in \"why\".",
    "",
    "## Market and manager — only from proof",
    "Where someone lives or works is NOT the market they run. A manager in Sydney can run global creator deals; one in Berlin can run the US. Never fill \"covers\", a market in \"why\", or \"reports to\" from a location, an office, or a guess about how the team is organised.",
    "- \"covers\" comes only from one of these, named in \"covers_from\":",
    "  - \"title\": their title (Apollo's or LinkedIn's) names the market — a country, region or code: \"Influencer Marketing Manager, US\", \"Head of Marketing ANZ\", \"EMEA\", \"DACH\", \"APAC\", \"SEA\", \"LATAM\", \"NA\", \"UK&I\", \"Nordics\", \"MENA\", \"NZ\", \"JP\". \"Global\", \"Worldwide\" or \"International\" in the title → \"Global\".",
    "  - \"profile\" or \"web\": their own words (LinkedIn About or job description: \"I lead creator partnerships across Europe\"), the job post for their role, press, an interview or a talk names the market. Then \"why\" must name that market and where it says so (\"LinkedIn About: leads creator deals across Europe\") — I can't open the page, so without it \"covers\" is dropped.",
    "  - \"regional\": the title says they run one market but names no place (\"Regional Marketing Manager\", \"Country Manager\", \"Head of Local Marketing\", \"Market Lead\") — then the market is where they work: \"covers\" = that country, or the region a source names.",
    "  - Nothing of these → \"covers\": \"\" and \"covers_from\": \"\". A plain \"Digital Marketing Manager\" in Australia covers \"\", not \"ANZ\". Calling someone \"Global\" because they sit at headquarters, are senior, or because their colleagues' titles say \"Global\" is a guess too.",
    "- \"reports to <name>\" only when a source says it: their profile, the manager's post naming their team, a job post or an org page. Same office, same country or a senior title nearby is not proof.",
    "- \"why\" holds only what you found. No \"likely\", \"probably\", \"seems\", \"presumably\", \"may report\": if a part needs one of those words, leave that part out.",
    "- \"country\" / \"city\" = where they sit, never their market: the location on their current job in LinkedIn's Experience (\"Los Angeles, California · Hybrid\") first, else Apollo's location, else the LinkedIn profile's location (set by the person, can be old).",
    "- \"city\" sets the hour I email them, so it must be verified: the city and state / province / region exactly as one of those sources shows it, without the country (\"Anchorage, Alaska\", \"Austin, Texas\", \"Toronto, Ontario\", \"Shenzhen, Guangdong\"). A metro area counts (\"San Francisco Bay Area\"). Never the company's headquarters, an office list or a guess from the country — no source shows it → \"city\": \"\".",
    "",
    "## When nobody real can be reached",
    "If the company only has support, assistant or unrelated roles — nobody who can approve a sponsorship — write ONE line above the block: \"No decision maker found at <company> — only support or assistant roles.\" Set \"no_decision_maker\": true and list the closest people as \"backup\".",
    "",
    "## Answer format — every time",
    "Answer with ONLY this code block: no greeting, no summary, no text before or after it (the \"No decision maker found\" line is the only exception). Valid JSON, no comments, top people first, then backup, then undecided, best first inside each. \"why\": 20 words at most — the evidence: what they run and for which product line; a market or a manager only when a source names it. \"linkedin\": only a real profile link (https://www.linkedin.com/in/…). \"country\" / \"city\": where they work; \"city\" only when a source shows it, else \"\". \"covers\": Global or the market / region their job covers (\"US\", \"Europe\", \"Germany\") — from their title, their own words, a source or a regional title, never from where they live — else \"\"; \"covers_from\": title, profile, web, regional, or \"\". \"email\": only an address you saw published at the company's domain, with that page in \"email_source\" — never a guess. \"found\": list or search (rule 8); \"found_at\": the page for a \"search\" person, else \"\". \"removed\": who you took off since your last answer for this company, each with \"why\" (15 words at most), else [].",
    "```json",
    example,
    "```",
    "",
    `People data for ${company} (if any) starts below this line:`,
  ].filter((l) => l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// ---- reading the answer ----------------------------------------------------------------------------------------
/** True when the text looks like an answer in our format (so the paste box reads it as one). */
export const looksAi = (text: string) => new RegExp(`"kind"\\s*:\\s*"${AI_KIND}"|"people"\\s*:\\s*\\[\\s*\\{[^]{0,600}?"(group|role|title_from|home_country|at_company)"`, "i").test(normQuotes(String(text || "")));

function normQuotes(s: string) { return s.replace(/[“”„‟″]/g, '"').replace(/[‘’]/g, "'").replace(/ /g, " "); }
/** The JSON text out of a copied answer: inside a ```json fence if there is one, else from the first "{". */
function jsonPart(t: string): string {
  const fence = /```(?:json|JSON)?\s*\n?([^]*?)(?:```|$)/.exec(t);
  const body = fence && /[{[]/.test(fence[1]) ? fence[1] : t;
  const at = body.search(/[{[]/);
  return at < 0 ? "" : body.slice(at);
}
/** Trailing commas and // comments are the usual slips; drop them before parsing. */
const relax = (s: string) => s.replace(/^\s*\/\/.*$/gm, "").replace(/,\s*([}\]])/g, "$1");
function parseLoose(s: string): unknown {
  for (const cand of [s, relax(s), relax(s.slice(0, s.lastIndexOf("}") + 1))]) { try { return JSON.parse(cand); } catch { /* next */ } }
  return null;
}
/** A cut-off answer: every complete {...} that has a "name" is still a person. */
function salvage(s: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const re = /\{[^{}]*"name"\s*:[^{}]*\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { const o = parseLoose(m[0]); if (o && typeof o === "object") out.push(o as Record<string, unknown>); }
  return out;
}

/** "top" / "backup" / "undecided" — and the v1 words (lead = top, skip = left out). null = left out. */
function groupOf(o: Record<string, unknown>): AiGroup | null {
  const g = clean(o.group ?? o.role, 30).toLowerCase().replace(/[\s_-]+/g, " ");
  if (/^(top|lead|budget|budget owner|decision maker|primary|first)$/.test(g)) return "top";
  if (/^(undecided|unsure|maybe|review|check)$/.test(g)) return "undecided";
  if (/^(skip|leave out|exclude|drop|no|none)$/.test(g)) return null;
  return "backup";
}
/** "search" / "list" from a v4 answer (and the words a chatbot drifts to); older answers never say. */
const foundOf = (v: unknown, version: number): AiFound => {
  if (version < 4) return "";
  const f = clean(v, 30).toLowerCase().replace(/[\s_-]+/g, " ");
  if (/^(search|searched|ai|web|self|you|myself|research|own search|google)$/.test(f)) return "search";
  if (/^(list|given|me|user|data|pasted|provided|your list|you gave|crm)$/.test(f)) return "list";
  return "";
};
const betweenOf = (v: unknown): AiBetween => (/drop|delete|skip|not worth|leave/i.test(clean(v, 40)) ? "backup_or_drop" : "top_or_backup");
const httpsUrl = (v: unknown) => { const s = clean(v, 300); try { const u = new URL(s); return u.protocol === "https:" ? u.toString() : ""; } catch { return ""; } };
/** A page that can show someone works somewhere — not a search results page ("google.com/search?q=…" proves nothing). */
const pageUrl = (v: unknown): string => {
  const u = httpsUrl(v);
  if (!u) return "";
  const x = new URL(u);
  const engine = /(^|\.)(google|bing|duckduckgo|yahoo)\.[a-z.]+$/i.test(x.hostname);
  // google.com/url?q=<page> is the page itself, wrapped.
  if (engine && x.pathname === "/url") { const q = x.searchParams.get("q") || x.searchParams.get("url"); return q && q !== u ? pageUrl(q) : ""; }
  if (engine && /^\/(search)?\/?$/i.test(x.pathname)) return "";
  if (/\/search\b/i.test(x.pathname) && /[?&](q|query|keywords)=/i.test(x.search)) return "";
  return u;
};
const linkedinUrl = (v: unknown) => { const u = httpsUrl(v); try { const x = new URL(u); return /(^|\.)linkedin\.com$/i.test(x.hostname) && /^\/(in|pub)\/[^/]+/i.test(x.pathname) && !/…|\.\.\./.test(u) ? `https://www.linkedin.com${x.pathname.replace(/\/+$/, "")}` : ""; } catch { return ""; } };
const NAME_OK = /^[\p{L}][\p{L}\p{M}'’.\- ]{1,78}$/u;
/** "L." / "L-----" / "L…" — a last name LinkedIn hid. */
const MASKED = /^\p{Lu}(\.|-{2,}|…|\*+)?$/u;
/** A title without the company tail ("… at Logitech", "… @ Logitech"; "…, Logitech G" stays — that's a division). */
const cleanTitle = (t: string, company: string) => {
  const c = company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return clean(t, 160).replace(c ? new RegExp(`\\s+(at|@)\\s+${c}\\b.*$`, "i") : /$^/, "").replace(/\s*[|•]\s*$/, "").trim();
};
// A market is never taken from where someone lives (owner, Dec 6 2026 — Gemini made a Sydney "Digital Marketing
// Manager" cover "ANZ" and "likely report to" the ANZ head, from her location alone). v3 answers say where "covers"
// came from; one without a proof, or a proof the title can't carry, is dropped.
const COVERS_FROM = new Set(["title", "profile", "web", "regional"]);
const GLOBAL_TITLE = /\b(global|worldwide|international|ww)\b/i;
const REGIONAL_TITLE = /\b(regional|region|country|local|market lead|territory|area)\b/i;
const REGION_CODE = /(^|[^\p{L}])(US|USA|U\.S\.|UK|UK&I|EU|EMEA|EMEIA|APAC|APJ|APEA|ANZ|AUNZ|NZ|AU|DACH|SEA|ASEAN|LATAM|NA|NAM|NORAM|MENA|META|CEE|CIS|Nordics?|Benelux|Iberia|Asia|Europe|Americas?|Africa|Middle East|North America|South America|Latin America|Greater China|India|Japan|Korea|China)(?![\p{L}])/iu;
/** The title itself names a market: a country, a region or a code — or a word of what the answer put in "covers". */
/** A word of "covers" in the text; a short code ("US", "NA") only in capitals, so "told us" never proves "US". */
const saysCovers = (text: string, covers: string) => covers.split(/[^\p{L}]+/u).some((w) => w.length >= 2
  && new RegExp(`(^|[^\\p{L}])${w}(?![\\p{L}])`, w.length <= 4 && w === w.toUpperCase() ? "u" : "iu").test(text));
const namesMarket = (title: string, covers: string) => !!countryOfPlace(title) || REGION_CODE.test(title) || saysCovers(title, covers);
/**
 * A proof you can see on the card: "title" and "regional" are checked against the title shown there; "profile" and
 * "web" can't be opened from here, so their proof must be written in "why" (which the card shows) — a market the
 * note never names is a guess (owner: "how would I know Gemini guessed it?").
 */
export function provenCovers(covers: string, from: string, title: string, version: number, why = ""): string {
  if (!covers) return "";
  if (version < 3) return covers;
  if (!COVERS_FROM.has(from)) return "";
  if (from === "title" && (/^global$/i.test(covers) ? !GLOBAL_TITLE.test(title) : !namesMarket(title, covers))) return "";
  if (from === "regional" && !REGIONAL_TITLE.test(title)) return "";
  if ((from === "profile" || from === "web") && !saysCovers(why, covers)) return "";
  return covers;
}
/** A guess in "why" ("… who likely reports to Aniela") is cut out; the facts around it stay. */
const HEDGE = /\b(likely|probably|presumably|possibly|seems?|appears? to|may (report|cover|run|own|sit)|might|i assume|assumed?|guess)\b/i;
export const factsOnly = (why: string) => why.split(/\s*;\s*|(?<=[.!?])\s+|\s+[—–]\s+/).filter((part) => part && !HEDGE.test(part)).join("; ").replace(/[;,\s]+$/, "");
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, " ").trim();

/**
 * Read a copied answer. null = it isn't one. Each person is checked: a name that reads like a name (a hidden last
 * name kept as its initial), a LinkedIn link only from linkedin.com/in, an email only at the brand's domain with the
 * page it came from, the country from the CRM's own list. Nameless people and duplicates are dropped (and said).
 * "No decision maker found": everyone comes in as Backup.
 */
export function readAiPeople(text: string, brand: { name: string; domain: string }): AiRead | null {
  const t = normQuotes(String(text || ""));
  const part = jsonPart(t);
  if (!part) return null;
  const parsed = parseLoose(part);
  let raw: Record<string, unknown>[] = [];
  let top: Record<string, unknown> = {};
  let cut = false;
  if (Array.isArray(parsed)) raw = parsed.filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  else if (parsed && typeof parsed === "object") { top = parsed as Record<string, unknown>; raw = Array.isArray(top.people) ? (top.people as unknown[]).filter((x) => x && typeof x === "object") as Record<string, unknown>[] : []; }
  else {
    raw = salvage(part); cut = raw.length > 0;
    // The header before "people" is complete even when the list was cut: keep company / domain from it.
    const head = part.slice(0, Math.max(0, part.search(/"people"\s*:/)));
    for (const k of ["company", "brand", "domain"]) { const m = new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(head); if (m) { try { top[k] = JSON.parse(`"${m[1]}"`); } catch { /* skip */ } } }
    if (/"no_decision_maker"\s*:\s*true/.test(head)) top.no_decision_maker = true;
  }
  if (!raw.length) return null;
  const before = t.slice(0, Math.max(0, t.indexOf(part.slice(0, 40))));
  const noDecider = top.no_decision_maker === true || /no (real )?decision[- ]?makers? (was )?found/i.test(before);
  // The company's own domain, not the site's subdomain: a brand saved as global.thunderobot.com still owns
  // mattchan@thunderobot.com (owner, Dec 6 2026 — that address was dropped as "not at their domain").
  const domain = rootOf(String(brand.domain || ""));
  const dropped: string[] = [];
  const seen = new Set<string>();
  const people: AiPerson[] = [];
  const version = Number(top.v) || 0;
  for (const o of raw.slice(0, 60)) {
    let name = clean(o.name ?? o.full_name, 80).replace(/\s*\(.*?\)\s*/g, " ").replace(/,.*$/, "").replace(/\s+/g, " ").trim();
    if (!name || /linkedin member/i.test(name)) { if (name) dropped.push(`${name.slice(0, 40)} — no name`); continue; }
    const words = name.split(" ");
    const masked = words.length >= 2 && MASKED.test(words[words.length - 1]);
    if (masked) { words[words.length - 1] = `${words[words.length - 1].charAt(0)}.`; name = words.join(" "); }
    if (!NAME_OK.test(name) || words.length < 2) { dropped.push(`${name.slice(0, 40)} — not a full name`); continue; }
    const key = fold(name);
    if (seen.has(key)) { dropped.push(`${name} — listed twice`); continue; }
    const g = groupOf(o);
    if (!g) { dropped.push(`${name} — left out`); continue; }
    seen.add(key);
    const [first, ...rest] = words;
    const place = clean(o.country ?? o.home_country, 60);
    const where = clean(o.city ?? o.location, 80);
    const country = countryOfPlace(place) || countryOfPlace(where ? `${where}, ${place}` : "") || countryOfPlace(where);
    // The city without the country or work mode ("Anchorage, Alaska"); dropped when it names another country than theirs.
    const placed = countryOfPlace(where);
    const city = placed && country && placed !== country ? "" : cityOnly(where, country);
    const email = clean(o.email, 120).toLowerCase();
    const emailSource = httpsUrl(o.email_source);
    const emailOk = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) && !!domain && (email.endsWith(`@${domain}`) || email.endsWith(`.${domain}`)) && !!emailSource;
    if (email && !emailOk) dropped.push(`${name}'s email left out — ${!emailSource ? "no page shows it" : `not at ${domain || "their domain"}`}`);
    let group: AiGroup = g;
    let between: AiBetween | "" = g === "undecided" ? betweenOf(o.between ?? o.undecided) : "";
    // Nobody who can approve a sponsorship: all of them are worth a try at most.
    if (noDecider && group === "top") group = "backup";
    if (noDecider && group === "undecided" && between === "top_or_backup") { group = "backup"; between = ""; }
    const from = clean(o.title_from ?? o.title_source, 20).toLowerCase();
    const title = trimWords(cleanTitle(clean(o.title, 600), brand.name), 200);
    const why = trimWords(factsOnly(clean(o.why, 600)), 150);
    // Who found them (v4): your list, or the AI's own search — with the page that shows they work there.
    const found = foundOf(o.found ?? o.found_by, version);
    const foundAt = pageUrl(o.found_at ?? o.found_url);
    const linkedin = linkedinUrl(o.linkedin ?? o.linkedin_url) || linkedinUrl(foundAt);
    const page = found === "search" ? linkedinUrl(foundAt) || foundAt || linkedin || (emailOk ? emailSource : "") : "";
    people.push({
      name, first, last: rest.join(" "), masked, title, group, between,
      why, titleFrom: ["apollo", "linkedin", "both", "web"].includes(from) ? from : "",
      linkedin, country, city, covers: provenCovers(clean(o.covers ?? o.scope, 80), clean(o.covers_from, 20).toLowerCase(), title, version, why),
      email: emailOk ? email : "", emailSource: emailOk ? emailSource : "", found, seen: page,
    });
  }
  if (!people.length) return null;
  // Who the AI took off since its last answer, and why (v5) — only real names; someone it also lists stays listed.
  const listed = new Set(people.map((p) => fold(p.name)));
  const removed: AiRemoved[] = [];
  const rawRemoved = Array.isArray(top.removed) ? top.removed : Array.isArray(top.deleted) ? top.deleted : [];
  for (const o of rawRemoved.slice(0, 40)) {
    const r = typeof o === "string" ? { name: o } : o && typeof o === "object" ? (o as Record<string, unknown>) : null;
    if (!r) continue;
    const nm = clean(r.name ?? r.full_name, 80).replace(/\s*\(.*?\)\s*/g, " ").replace(/,.*$/, "").replace(/\s+/g, " ").trim();
    const ws = nm.split(" ");
    if (ws.length < 2 || !NAME_OK.test(nm) || listed.has(fold(nm)) || removed.some((x) => fold(x.name) === fold(nm))) continue;
    removed.push({ name: nm, first: ws[0], last: ws.slice(1).join(" "), why: trimWords(factsOnly(clean(r.why ?? r.reason, 300)), 120) });
  }
  // Top, then Backup, then Undecided — the answer's own order inside each.
  const rank: Record<AiGroup, number> = { top: 0, backup: 1, undecided: 2 };
  people.sort((a, b) => rank[a.group] - rank[b.group]);
  return { company: clean(top.company ?? top.brand, 80), domain: clean(top.domain, 80), people, noDecider, dropped, cut, removed };
}

/**
 * The AI answered in words — an analysis, a recommendation, a question ("Keep Rina and Jenna as top, delete Jessica…
 * should I update the list?") — instead of the list (owner, Dec 10 2026: Gemini did that after he pasted profiles).
 * Nothing is read from it; the card offers the reply that gets the list.
 */
export function looksProse(text: string, brand: { name: string }): boolean {
  const t = normQuotes(String(text || "")).trim();
  if (t.length < 60 || /^[{[]/.test(t)) return false;
  const words = (t.match(/\b(keep|kept|delete|remove|removed|drop|recommend|recommendation|top|backup|undecided|decision[- ]?makers?|budget|influencer|creator|partnerships?|list|update|title|left the company|no longer)\b/gi) || []).length;
  const named = brand.name.trim().length >= 2 && t.toLowerCase().includes(brand.name.trim().toLowerCase());
  return words >= 3 || (named && words >= 1);
}

/** What to send the AI when it answered in words: the whole updated list, as the block, nothing else. */
export const listAgain = (company: string) => `Apply that and send the whole updated list for ${clean(company, 80) || "this company"} as the code block only — everyone who stays (changes inside their entries) and everyone you took off in "removed" with the reason. No analysis, no questions.`;

/** "Logitech" vs "Logitech G": does this answer belong to this brand? */
export function sameBrand(answer: { company: string; domain: string }, brand: { name: string; domain: string }): boolean {
  const f = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[^a-z0-9]+/g, "");
  if (!answer.company && !answer.domain) return true;
  const d1 = f(answer.domain).replace(/(com|io|co|net|org|de|uk)$/, ""), d2 = f(brand.domain).replace(/(com|io|co|net|org|de|uk)$/, "");
  if (d1 && d2 && (d1.startsWith(d2) || d2.startsWith(d1))) return true;
  const b1 = f(answer.company), b2 = f(brand.name);
  return !!b1 && !!b2 && (b1 === b2 || b1.startsWith(b2) || b2.startsWith(b1));
}

/** A LinkedIn link that always works: the profile when known, else a people search by name (+ company). */
export function linkedinFor(p: { first: string; last: string; linkedin?: string }, company: string): { href: string; exact: boolean } {
  const raw = String(p.linkedin || "").trim();
  const exact = linkedinUrl(!raw ? "" : /^https?:\/\//i.test(raw) ? raw.replace(/^http:/i, "https:") : `https://${raw}`);
  if (exact) return { href: exact, exact: true };
  const last = MASKED.test(p.last.trim()) ? "" : p.last.trim();
  const words = [p.first.trim(), last, company.trim()].filter(Boolean).join(" ");
  return { href: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(words)}`, exact: false };
}
