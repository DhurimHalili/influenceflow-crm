import { isDeal, proofOf, type BrandLink } from "./match.ts";

// "Who they work with" on a creator's profile (owner, Dec 2026): Sure deals up front — this year's apart from
// the ones over a year old ("pitch them back"); Likely deals behind a "Likely sponsored" section, each with
// exactly where the CRM saw it. Server side: brand-match web_deals + _shared/webDeals.ts.

export type WebSource = { site: string; url: string; title: string; quote: string };
export type WebLikely = { key: string; name: string; domain: string; sources: WebSource[] };
/** One row of creator_web: what "Look deeper" checked and the web's Likely deals (2+ different sites agreeing). */
export type CreatorWeb = {
  creator_id: string; checked_at: string; deep: { done?: boolean; read?: number }; searches: number;
  web: "" | "no_key" | "quota" | "bad_key" | "error"; read: number; found: number; deals: number;
  likely: WebLikely[]; single: number; sites: { site: string; url: string; title: string }[];
};

/** A deal older than this (from its newest video) is a "pitch them back" chance. */
export const PITCH_BACK_DAYS = 365;
const DAY = 86400_000;

/** "3 weeks", "5 months", "1 year 4 months" — how long since. */
export function sinceWords(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY));
  if (days < 14) return days <= 1 ? "this week" : `${days} days`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  const months = Math.round(days / 30.44);
  if (months < 12) return `${months} months`;
  const y = Math.floor(months / 12), m = months % 12;
  return `${y} year${y === 1 ? "" : "s"}${m ? ` ${m} month${m === 1 ? "" : "s"}` : ""}`;
}

/** When the deal last ran (its newest video), else when it was first seen. */
export const lastDealAt = (l: Pick<BrandLink, "last_at" | "first_at" | "updated_at">) => l.last_at || l.first_at || null;

/** Sure = proven by their own words + a second source, or yours; Likely = their words once. */
export const isSure = (l: BrandLink) => l.verdict === "yes" || l.manual || proofOf(l).level === "proven";

/** Brand deals split for the profile: Sure from the last 12 months, Sure from longer ago, and Likely. */
export function splitDeals(links: BrandLink[], now = Date.now()) {
  const deals = links.filter(isDeal);
  const byDate = (a: BrandLink, b: BrandLink) => String(lastDealAt(b) || "").localeCompare(String(lastDealAt(a) || ""));
  const sure = deals.filter(isSure).sort(byDate);
  const old = (l: BrandLink) => { const at = lastDealAt(l); return !!at && now - new Date(at).getTime() > PITCH_BACK_DAYS * DAY; };
  return { recent: sure.filter((l) => !old(l)), old: sure.filter(old), likely: deals.filter((l) => !isSure(l)).sort(byDate) };
}

/** The video a quote came from, on YouTube. */
export const videoUrl = (id: string) => (/^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : "");

const squash = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
/** The web's Likely deals not already shown from their videos (same brand by key, website or name). */
export function webOnly(web: CreatorWeb | null, links: BrandLink[]): WebLikely[] {
  if (!web) return [];
  const keys = new Set<string>();
  for (const l of links.filter(isDeal)) { keys.add(l.brand_key); if (l.domain) keys.add(l.domain); keys.add(`n:${squash(l.brand_name)}`); }
  return (web.likely || []).filter((w) => w && w.sources?.length >= 2 && !keys.has(w.key) && !(w.domain && keys.has(w.domain)) && !keys.has(`n:${squash(w.name)}`));
}

/** Under the "Look deeper" button: what was checked, in a line. */
export function checkedLine(web: CreatorWeb | null, now = Date.now()): string {
  if (!web) return "";
  const when = sinceWords(web.checked_at, now);
  const bits = [
    `Checked ${when === "this week" ? "this week" : `${when} ago`}`,
    web.read ? `${web.read.toLocaleString("en-US")} older video${web.read === 1 ? "" : "s"} read` : web.deep?.done ? "older videos all read" : "",
    web.searches ? `${web.searches} web search${web.searches === 1 ? "" : "es"} · ${web.sites.length} page${web.sites.length === 1 ? "" : "s"} about them` : "",
    web.single ? `${web.single} claim${web.single === 1 ? "" : "s"} on one site only left out` : "",
  ].filter(Boolean);
  return bits.join(" · ");
}

/** Why the web part didn't run, in words that say what to do. */
export const WEB_WHY: Record<Exclude<CreatorWeb["web"], "">, string> = {
  no_key: "Sponsor sites weren't searched: add a free Brave key in Settings → Your API keys.",
  quota: "Sponsor sites weren't searched: this month's free Brave searches are used up. Older videos were still read.",
  bad_key: "Sponsor sites weren't searched: Brave refused the key. Check it in Settings → Your API keys.",
  error: "Brave didn't answer this time. Older videos were still read. Try again later.",
};
