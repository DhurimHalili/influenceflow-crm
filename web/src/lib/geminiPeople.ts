// Find people with Gemini (owner, Dec 3 2026): "I click Copy prompt, give it to Gemini, Gemini finds the top heads and
// answers in the CRM's format, I copy its whole answer, paste it in the CRM and it adds them — budget owners first,
// then the backups". The prompt carries everything the CRM knows (the brand, its size, your ranked titles, who is
// already saved, the same "role over rank" rules the CRM ranks with) and asks for ONE JSON block. The reader takes
// Gemini's whole answer as copied (text around it, a ```json fence, smart quotes, a cut-off end) and returns clean,
// checked people. Gemini's word is untrusted: every field is sanitized, a LinkedIn link must be linkedin.com, an
// email only counts at the brand's own domain with the page it was found on. Pure; no network.

import { countryOfPlace } from "./placeCountry.ts";

export const GEMINI_KIND = "influenceflow-people";
export const GEMINI_URL = "https://gemini.google.com/app";

export type GeminiRole = "lead" | "backup" | "skip";
export type GeminiPerson = {
  order: number; role: GeminiRole; name: string; first: string; last: string; title: string; team: string; covers: string;
  country: string; city: string; linkedin: string; email: string; emailSource: string; atCompany: "yes" | "unsure" | "no";
  confidence: "high" | "medium" | "low"; why: string; source: string;
};
export type GeminiRead = { brand: string; domain: string; people: GeminiPerson[]; notes: string; dropped: string[]; cut: boolean };

export type PromptIn = {
  company: string; domain: string; employees?: number | null; country?: string; industry?: string;
  titles: string[]; saved: { name: string; title: string }[]; pasted?: string;
};

/** Shorten at a word, never mid-word ("…at tw"), with an ellipsis only when something was cut. */
export const trimWords = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); if (t.length <= n) return t; const cut = t.slice(0, n - 1); const at = cut.lastIndexOf(" "); return `${(at > n * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.—–-]+$/, "")}…`; };
const clean = (v: unknown, n: number) => (typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const sizeWords = (n?: number | null) => (!n || n <= 0 ? "size unknown — find it (LinkedIn company page)" : n <= 50 ? `small, about ${n.toLocaleString("en-US")} people` : n >= 500 ? `big, about ${n.toLocaleString("en-US")} people` : `mid-size, about ${n.toLocaleString("en-US")} people`);

/** The whole prompt, ready to paste into Gemini. */
export function geminiPrompt(p: PromptIn): string {
  const company = clean(p.company, 80) || "the company";
  const domain = clean(p.domain, 80);
  const titles = p.titles.map((t) => clean(t, 60)).filter(Boolean).slice(0, 12);
  const saved = p.saved.filter((s) => s.name.trim()).slice(0, 40).map((s) => `- ${clean(s.name, 60)}${s.title ? ` — ${clean(s.title, 90)}` : ""}`);
  const pasted = clean(p.pasted?.replace(/\n/g, " ⏎ "), 12000).replace(/ ⏎ /g, "\n");
  const example = JSON.stringify({ kind: GEMINI_KIND, v: 1, brand: company, domain, notes: "One line: how sure you are, what you could not find.", people: [
    { order: 1, role: "lead", name: "Jane Doe", title: "Head of Influencer Marketing", team: "", covers: "Global", home_country: "Switzerland", city: "Lausanne", linkedin: "https://www.linkedin.com/in/janedoe", email: "", email_source: "", at_company: "yes", confidence: "high", why: "Runs the creator programme — owns the influencer budget", source: "https://www.linkedin.com/in/janedoe" },
    { order: 2, role: "backup", name: "Mark Lee", title: "Director of Social Media", team: "", covers: "North America", home_country: "United States", city: "San Francisco", linkedin: "", email: "", email_source: "", at_company: "yes", confidence: "medium", why: "Next to the creator team — can hand us to the right person", source: "https://…" },
  ] }, null, 2);
  return [
    `You are my research assistant at an influencer-marketing agency. We sell paid YouTube creator videos (sponsored integrations) to brands. Find the people at ${company}${domain ? ` (${domain})` : ""} who decide on — and hold the budget for — creator / influencer deals, and rank them in the order I should email them.`,
    "",
    "## The company",
    `- Name: ${company}${domain ? `\n- Website: ${domain}` : ""}`,
    `- Size: ${sizeWords(p.employees)}`,
    p.country ? `- Based in: ${clean(p.country, 40)}` : "",
    p.industry ? `- Industry: ${clean(p.industry, 60)}` : "",
    "",
    "## How to search",
    "Use Google Search. Look at LinkedIn (the company's People page and people searches like \"" + company + " influencer marketing\", \"" + company + " creator partnerships\", \"" + company + " head of social\"), the company's own site and press pages, conference speaker pages and recent interviews. Only list people who work at " + company + " NOW — check their current job, not an old one. Never invent a person, a name or a title; if you are not sure someone still works there, say at_company \"unsure\".",
    "",
    "## Who counts (the same rules my CRM ranks with — role beats rank)",
    `- role "lead" = Budget owner: holds or directly runs the creator / influencer budget. Best first: head / director / VP of influencer, creator, creator-partnerships or community-and-influencer marketing. If nobody does creator work: the head of social, digital or growth marketing, then the head / director of marketing or brand. The CMO only when none of those exist. The founder / CEO only at a small company (under ~50 people) — at a bigger one they never handle creator deals. Usually 1–3 people, at most 5. Product divisions (a gaming sub-brand) may have their own 1–2.`,
    `- role "backup" = Plan B: senior marketing / brand / social / partnerships people above or next to a lead who could say yes or pass us on. At most 3 per division; regional heads (EMEA, North America…) are backups to the global team.`,
    `- role "skip" = would only forward the email: assistants, coordinators, interns, specialists under a lead, marketing operations / automation / analytics / performance / paid media, SEO and content writers, sales and distribution ("business development" in sales), product, engineering, data, recruiting ("talent acquisition" is hiring, not creators), advisors, coaches, consultants, fractional / former / ex- roles, board members, investors, and people who make videos themselves. Include a skip only when they look relevant at first sight (so I know why they are not on the list).`,
    titles.length ? `- My preferred titles, best first: ${titles.join(", ")}.` : "",
    "",
    saved.length ? `## Already in my CRM (don't list them again unless their title changed — then list them with the new title)\n${saved.join("\n")}\n` : "",
    "## Fields for each person",
    "- order: 1 = email first, 2 = next… over the whole list (all leads first, then backups, then skips).",
    "- name: full name as on LinkedIn. title: their CURRENT job title only — no company name, no place, no \"| …\" extras.",
    "- team: the product division the title names (e.g. a gaming sub-brand like \"Logitech G\"), else \"\".",
    "- covers: what their job covers — \"Global\" or a region / country (\"EMEA\", \"North America\", \"Germany\"). \"\" if not said. Never guess it from where they live.",
    "- home_country: the country they live / work in (from their LinkedIn location). city: the city if shown.",
    "- linkedin: their profile URL (https://www.linkedin.com/in/…) if you found it, else \"\".",
    `- email: only a work email you SAW published (press page, speaker page, their own post) at @${domain || "the company's domain"}, with that page in email_source. Never guess an address — leave both "".`,
    "- at_company: \"yes\" (current job checked), \"unsure\". confidence: \"high\" | \"medium\" | \"low\" that the role is right.",
    "- why: max 14 words, plain — what they own and why they are placed there. source: the page that shows their current job.",
    "",
    pasted ? `## People I copied from LinkedIn / Apollo — rank these too (check each one's current job; add anyone better you find)\n${pasted}\n` : "",
    "## Answer format — important",
    `Answer with ONE \`\`\`json code block and nothing else inside it: a single JSON object exactly like this example (same keys, "kind": "${GEMINI_KIND}"). Before the block you may write one short sentence; after it, nothing. No comments inside the JSON, no trailing commas, use "" for anything unknown. Up to 25 people.`,
    "```json",
    example,
    "```",
  ].filter((l) => l !== "").join("\n").replace(/\n## /g, "\n\n## ").replace(/\n{3,}/g, "\n\n");
}

// ---- reading Gemini's answer ---------------------------------------------------------------------------------
/** True when the text looks like a Gemini answer in our format (so the paste box switches to "From Gemini"). */
export const looksGemini = (text: string) => new RegExp(`"kind"\\s*:\\s*"${GEMINI_KIND}"|"people"\\s*:\\s*\\[\\s*\\{[^]{0,400}?"(role|home_country|at_company)"`, "i").test(String(text || ""));

const normQuotes = (s: string) => s.replace(/[“”„‟″]/g, '"').replace(/[‘’]/g, "'").replace(/ /g, " ");
/** The JSON text out of a copied answer: inside a ```json fence if there is one, else from the first "{". */
function jsonPart(text: string): string {
  const t = normQuotes(String(text || ""));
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

const ROLE_WORDS: [RegExp, GeminiRole][] = [[/^(lead|budget|budget owner|owner|primary|first)$/i, "lead"], [/^(backup|back-up|plan b|secondary|second)$/i, "backup"], [/^(skip|leave out|exclude|no|none)$/i, "skip"]];
const roleOf = (v: unknown): GeminiRole => { const s = clean(v, 20); for (const [re, r] of ROLE_WORDS) if (re.test(s)) return r; return "backup"; };
const httpsUrl = (v: unknown) => { const s = clean(v, 300); try { const u = new URL(s); return u.protocol === "https:" ? u.toString() : ""; } catch { return ""; } };
const linkedinUrl = (v: unknown) => { const u = httpsUrl(v); try { const x = new URL(u); return /(^|\.)linkedin\.com$/i.test(x.hostname) && /^\/(in|pub)\//i.test(x.pathname) && !/…|\.\.\./.test(u) ? `https://www.linkedin.com${x.pathname.replace(/\/+$/, "")}` : ""; } catch { return ""; } };
const NAME_OK = /^[\p{L}][\p{L}\p{M}'’.\- ]{1,78}$/u;
/** A title without the company tail ("… at Logitech", "… @ Logitech", "…, Logitech" stays — that's a division). */
const cleanTitle = (t: string, company: string) => {
  const c = company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return clean(t, 160).replace(new RegExp(`\\s+(at|@)\\s+${c}\\b.*$`, "i"), "").replace(/\s*[|•]\s*$/, "").trim();
};

/**
 * Read a copied Gemini answer. null = it isn't one. Each person is checked: a name that reads like a name, a
 * LinkedIn link only from linkedin.com/in, an email only at the brand's domain with the page it came from,
 * the country from the CRM's own list. People without a name, and duplicates, are dropped (and counted).
 */
export function readGemini(text: string, brand: { name: string; domain: string }): GeminiRead | null {
  const part = jsonPart(text);
  if (!part) return null;
  const parsed = parseLoose(part);
  let raw: Record<string, unknown>[] = [];
  let top: Record<string, unknown> = {};
  let cut = false;
  if (Array.isArray(parsed)) raw = parsed.filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  else if (parsed && typeof parsed === "object") { top = parsed as Record<string, unknown>; raw = Array.isArray(top.people) ? (top.people as unknown[]).filter((x) => x && typeof x === "object") as Record<string, unknown>[] : []; }
  else {
    raw = salvage(part); cut = raw.length > 0;
    // The header before "people" is complete even when the list was cut: keep brand / domain / notes from it.
    const head = part.slice(0, Math.max(0, part.search(/"people"\s*:/)));
    for (const k of ["brand", "domain", "notes"]) { const m = new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(head); if (m) { try { top[k] = JSON.parse(`"${m[1]}"`); } catch { /* skip */ } } }
  }
  if (!raw.length) return null;
  const domain = String(brand.domain || "").toLowerCase().replace(/^www\./, "").split("/")[0];
  const dropped: string[] = [];
  const seen = new Set<string>();
  const people: GeminiPerson[] = [];
  raw.slice(0, 60).forEach((o, i) => {
    const name = clean(o.name ?? o.full_name, 80).replace(/\s*\(.*?\)\s*/g, " ").replace(/,.*$/, "").trim();
    if (!NAME_OK.test(name) || name.split(" ").length < 2 || /linkedin member/i.test(name)) { if (name) dropped.push(`${name.slice(0, 40)} — not a full name`); return; }
    const key = name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    if (seen.has(key)) { dropped.push(`${name} — listed twice`); return; }
    seen.add(key);
    const [first, ...rest] = name.split(" ");
    const place = clean(o.home_country ?? o.country, 60);
    const city = clean(o.city ?? o.location, 60);
    const country = countryOfPlace(place) || countryOfPlace(city ? `${city}, ${place}` : "") || countryOfPlace(city);
    const email = clean(o.email, 120).toLowerCase();
    const emailSource = httpsUrl(o.email_source);
    const emailOk = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) && !!domain && (email.endsWith(`@${domain}`) || email.endsWith(`.${domain}`)) && !!emailSource;
    if (email && !emailOk) dropped.push(`${name}'s email left out — ${!emailSource ? "no page shows it" : "not at " + (domain || "their domain")}`);
    const at = clean(o.at_company, 10).toLowerCase();
    const conf = clean(o.confidence, 10).toLowerCase();
    const order = Number(o.order);
    people.push({
      order: Number.isFinite(order) && order > 0 ? Math.min(999, Math.round(order)) : i + 1,
      role: roleOf(o.role), name, first, last: rest.join(" "), title: cleanTitle(clean(o.title, 200), brand.name), team: clean(o.team, 60), covers: clean(o.covers ?? o.scope, 80),
      country, city, linkedin: linkedinUrl(o.linkedin ?? o.linkedin_url), email: emailOk ? email : "", emailSource: emailOk ? emailSource : "",
      atCompany: at === "yes" || at === "true" ? "yes" : at === "no" || at === "false" ? "no" : "unsure",
      confidence: conf === "high" || conf === "low" ? conf : "medium", why: trimWords(clean(o.why, 600), 150), source: httpsUrl(o.source),
    });
  });
  if (!people.length) return null;
  // Leads, then backups, then skips; Gemini's order inside each.
  const rank = { lead: 0, backup: 1, skip: 2 };
  people.sort((a, b) => rank[a.role] - rank[b.role] || a.order - b.order);
  return { brand: clean(top.brand, 80), domain: clean(top.domain, 80), people, notes: clean(top.notes, 300), dropped, cut };
}

/** "Logitech" vs "Logitech G": does this answer belong to this brand? */
export function sameBrand(answer: { brand: string; domain: string }, brand: { name: string; domain: string }): boolean {
  const f = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[^a-z0-9]+/g, "");
  if (!answer.brand && !answer.domain) return true;
  const d1 = f(answer.domain).replace(/com$|io$|co$/, ""), d2 = f(brand.domain).replace(/com$|io$|co$/, "");
  if (d1 && d2 && (d1.startsWith(d2) || d2.startsWith(d1))) return true;
  const b1 = f(answer.brand), b2 = f(brand.name);
  return !!b1 && !!b2 && (b1 === b2 || b1.startsWith(b2) || b2.startsWith(b1));
}
