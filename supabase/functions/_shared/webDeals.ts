// Brand deals found on the open web (owner, Dec 2026: "search across sources like a chatbot would — but no flags
// that aren't good or trusted"). Pure rules + one Brave call; brand-match does the fetching and saving.
//
// What counts, from most to least trusted:
//   1. THEIR OWN VIDEOS. A web page that links one of their videos is only a pointer: the CRM fetches that video
//      from YouTube, checks it is on THEIR channel, and reads its description with the same rules as every other
//      video (sponsors.ts). What it finds is a normal deal — Sure or Likely by the usual proof rules — with the
//      video, its date and the exact line as proof. Older videos (over a year) are read the same way.
//   2. SPONSOR TRACKERS AND ARTICLES that name the brand next to sponsor words ("sponsored by", "sponsorship",
//      "paid partnership") on a page about this creator. One site saying so is not enough — it's left out. Two
//      or more DIFFERENT sites that agree = "Likely", shown with every source. A page that says its finds are
//      "AI detected" never counts as a source on its own. Only real brands count (your CRM, brands found in
//      videos, the verified directory) — never a word that merely looks like a name.
// Never: a single site's claim, a guess, a brand nobody can verify, the creator's own name, a store.

import { DIRECTORY, knownIndex, namesIn, type Known } from "./sponsors.ts";

export type WebResult = { url: string; title: string; text: string };
export type WebSource = { site: string; url: string; title: string; quote: string };
export type WebClaim = { key: string; name: string; domain: string; source: WebSource; ai: boolean };
export type WebLikely = { key: string; name: string; domain: string; sources: WebSource[] };

const VIDEO_ID = /(?:youtube\.com\/(?:watch\?(?:[^#\s"'<>]*?&(?:amp;)?)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/g;
/** YouTube video ids linked in a page / URL (once each, in order). */
export function videoIdsIn(text: string, max = 200): string[] {
  const out: string[] = [];
  for (const m of String(text || "").slice(0, 2_000_000).matchAll(VIDEO_ID)) { if (!out.includes(m[1])) out.push(m[1]); if (out.length >= max) break; }
  return out;
}

/** "https://www.sponsorradar.com/c/x" → "sponsorradar.com". */
export const siteOf = (url: string) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\.|^m\./, ""); } catch { return ""; } };

// Where a page can't stand as a separate source: the video site itself (videos are verified, not believed),
// social networks (anyone posts anything), search / AI answer pages.
const NOT_A_SOURCE = /(^|\.)(youtube\.com|youtu\.be|google\.[a-z.]+|bing\.com|duckduckgo\.com|reddit\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|threads\.net|linkedin\.com|pinterest\.com|quora\.com|chatgpt\.com|perplexity\.ai|wikipedia\.org)$/i;

/** Can this page stand as its own source? (Not YouTube itself, a social network, a search or AI answer page.) */
export const countsAsSource = (url: string) => { const site = siteOf(url); return !!site && !NOT_A_SOURCE.test(site); };
/** Worth opening the page itself (its linked videos, its full list): about them and about sponsors. */
export const worthReading = (r: WebResult, names: string[]) => countsAsSource(r.url) && aboutCreator(r, names) && CUE.test(`${r.title} ${r.text}`);

const CUE = /\b(sponsor(?:ed|s|ship|ships)?|paid (?:partnership|promotion|placement)|brand deals?|partner(?:ed|ship)? with|in partnership with|ad (?:read|spot|segment)|promo(?:ted|tion) (?:for|of|by))\b/i;
const NOT_SPONSORED = /\b(not sponsored|no sponsors?|unsponsored|isn'?t sponsored|without (?:a )?sponsor)\b/i;
const AI_FLAG = /\b(ai[- ]detected|detected by (?:our )?ai|ai[- ]generated|automatically detected|auto[- ]detected|machine[- ]detected|ai[- ]powered detection)\b/i;

// Same folding as sponsors.ts's name index ("Lian Li" = "lianli", "&" = "and").
const squash = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);

/** Is this page about this creator? Its title or text must name them (channel name or @handle). */
export function aboutCreator(r: WebResult, names: string[]): boolean {
  const hay = squash(`${r.title} ${r.text.slice(0, 20_000)}`);
  return names.map(squash).filter((n) => n.length >= 3).some((n) => hay.includes(n));
}

/** Plain text of a Brave snippet / page part: tags out, entities read, spaces squeezed. */
export function plain(html: string): string {
  return clip(String(html || "").replace(/<[^<>]{0,500}>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">"), 60_000);
}

/** Every brand a page names next to sponsor words, on a page about this creator. One claim per brand per page. */
export function claimsFrom(r: WebResult, creatorNames: string[], known: Known[]): WebClaim[] {
  const site = siteOf(r.url);
  if (!site || NOT_A_SOURCE.test(site) || !aboutCreator(r, creatorNames)) return [];
  const idx = knownIndex([...known, ...DIRECTORY]);
  const own = new Set(creatorNames.map(squash).filter(Boolean));
  const ai = AI_FLAG.test(`${r.title} ${r.text}`);
  const out = new Map<string, WebClaim>();
  const sentences = `${r.title}. ${r.text}`.slice(0, 40_000).split(/(?<=[.!?•·|])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length >= 8 && s.length <= 500);
  for (const s of sentences) {
    if (!CUE.test(s) || NOT_SPONSORED.test(s)) continue;
    // Free-text spotting skips short / everyday brand words ("Intel", "Nvidia"); as the direct object of
    // "sponsored by" / "partnered with" the exact name is safe.
    const direct = [...s.matchAll(/\b(?:sponsored by|partnered with|in partnership with|thanks to)\s+([A-Z0-9][\w&.'+-]{1,30}(?:\s+[A-Z0-9][\w&.'+-]{1,30}){0,2})/g)]
      .map((m) => idx.byName.get(squash(m[1])) || idx.byName.get(squash(m[1].split(/\s+/)[0]))).filter((k): k is Known => !!k);
    for (const k of [...direct, ...namesIn(s, idx)]) {
      if (own.has(squash(k.name)) || out.has(k.key)) continue;
      out.set(k.key, { key: k.key, name: k.name, domain: k.domain, ai, source: { site, url: r.url, title: clip(r.title, 140), quote: clip(s, 220) } });
    }
  }
  return [...out.values()];
}

/**
 * The web's verdict per brand: "Likely" only when 2+ DIFFERENT sites say so (an "AI detected" page never counts
 * as one). `single` = brands only one site (or only AI pages) named — left out, counted so you know.
 * `skip` = brands already on file from their videos (shown there, with their own proof).
 */
export function judgeClaims(claims: WebClaim[], skip: Set<string> = new Set()): { likely: WebLikely[]; single: number } {
  const byKey = new Map<string, WebClaim[]>();
  for (const c of claims) if (!skip.has(c.key)) (byKey.get(c.key) || byKey.set(c.key, []).get(c.key)!).push(c);
  const likely: WebLikely[] = [];
  let single = 0;
  for (const list of byKey.values()) {
    const trusted = list.filter((c) => !c.ai);
    const sites = new Set(trusted.map((c) => c.source.site));
    if (sites.size >= 2) {
      const seen = new Set<string>();
      const sources = trusted.filter((c) => !seen.has(c.source.site) && seen.add(c.source.site)).map((c) => c.source).slice(0, 6);
      likely.push({ key: list[0].key, name: list[0].name, domain: list[0].domain, sources });
    } else single++;
  }
  return { likely: likely.sort((a, b) => b.sources.length - a.sources.length || a.name.localeCompare(b.name)), single };
}

/** The searches for one creator: sponsor trackers / articles, and their own videos that say "sponsored by". */
export function queriesFor(name: string): string[] {
  const n = name.replace(/["\\]/g, "").trim().slice(0, 80);
  return n.length >= 2 ? [`"${n}" sponsors OR sponsorships OR "sponsored by"`, `"${n}" "sponsored by" site:youtube.com`] : [];
}

export type BraveAnswer = { ok: true; results: WebResult[] } | { ok: false; why: "no_key" | "quota" | "bad_key" | "error" };

/** One Brave web search (20 results, with extra snippets when the plan has them). The caller counts it. */
export async function braveWeb(q: string, key: string): Promise<BraveAnswer> {
  if (!key) return { ok: false, why: "no_key" };
  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=20&safesearch=moderate&extra_snippets=true`, { headers: { Accept: "application/json", "X-Subscription-Token": key }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res) return { ok: false, why: "error" };
  if (res.status === 401 || res.status === 403) return { ok: false, why: "bad_key" };
  if (res.status === 429 || res.status === 402) return { ok: false, why: "quota" };
  if (!res.ok) return { ok: false, why: "error" };
  const body = await res.json().catch(() => null) as { web?: { results?: { title?: string; url?: string; description?: string; extra_snippets?: string[] }[] } } | null;
  return { ok: true, results: (body?.web?.results || []).filter((r) => typeof r.url === "string" && /^https:\/\//.test(r.url)).map((r) => ({ url: r.url!, title: plain(r.title || ""), text: plain([r.description || "", ...(r.extra_snippets || [])].join(" · ")) })) };
}
