// Big / Medium / Small brands (owner, Dec 1 2026: "target high-paying brands that are not new to sponsorships").
// Two things decide it, whichever says bigger:
//   • the company — people on staff and revenue (verified facts, your LinkedIn check, else a lookup's estimate);
//   • the sponsorship record — creators in your CRM they paid or sent product to in the last 12 months, and how many
//     videos (only deals Match could verify: Sure / Likely — never a plain mention or an affiliate link).
// No dollar figure is ever invented: what a brand pays a creator is never public, so "how much they spend" is shown
// as how many creators and videos they bought. A brand with no record isn't dropped — it reads "No sponsorship data found".

import type { BrandLink } from "./match.ts";

export type Tier = "big" | "medium" | "small" | "unknown";
export const TIER_ORDER: Tier[] = ["big", "medium", "small", "unknown"];
export const TIER_LABEL: Record<Tier, string> = { big: "Big", medium: "Medium", small: "Small", unknown: "Size unknown" };

export type Sponsorship = { creators: number; videos: number; last: string | null; paid: number; seeded: number };
export const NO_SPONSORSHIP: Sponsorship = { creators: 0, videos: 0, last: null, paid: 0, seeded: 0 };
const YEAR = 365 * 86_400_000;

/** A brand's deals with creators in your CRM over the last 12 months (deal links only). */
export function sponsorshipOf(links: Pick<BrandLink, "creator_id" | "kind" | "videos" | "last_at" | "store" | "verdict" | "verdict_kind">[], now = Date.now()): Sponsorship {
  const creators = new Set<string>(), paid = new Set<string>(), seeded = new Set<string>();
  let videos = 0, last: string | null = null;
  for (const l of links) {
    const kind = l.verdict === "yes" && l.verdict_kind ? l.verdict_kind : l.kind;
    if (l.store || l.verdict === "no" || (kind !== "sponsored" && kind !== "seeded")) continue;
    if (l.last_at && now - Date.parse(l.last_at) > YEAR) continue;
    creators.add(l.creator_id);
    (kind === "sponsored" ? paid : seeded).add(l.creator_id);
    videos += Math.max(1, l.videos || 0);
    if (l.last_at && (!last || l.last_at > last)) last = l.last_at;
  }
  return { creators: creators.size, videos, last, paid: paid.size, seeded: seeded.size };
}

export type Size = { employees?: number | null; revenueUsd?: number | null };
const sizeTier = (s: Size): Tier => {
  const e = Number(s.employees) || 0, r = Number(s.revenueUsd) || 0;
  if (!e && !r) return "unknown";
  if (e >= 1000 || r >= 100_000_000) return "big";
  if (e >= 50 || r >= 10_000_000) return "medium";
  return "small";
};
// Breadth, not repetition (owner, Dec 3 2026 — Retro Game Repair read "Big" from ONE creator whose coupon code sat in
// 50 video descriptions): a brand's record is how many creators it pays. Videos only add weight when several creators
// carry them, so one long-running partner (or one affiliate code in every description) is never a big budget.
const spendTier = (sp: Sponsorship): Tier => sp.creators >= 10 || (sp.creators >= 5 && sp.videos >= 20) ? "big" : sp.creators >= 3 || (sp.creators >= 2 && sp.videos >= 5) ? "medium" : sp.creators >= 1 ? "small" : "unknown";
const rank = (t: Tier) => (t === "unknown" ? 9 : TIER_ORDER.indexOf(t));

const n = (x: number) => x.toLocaleString("en-US");
const money = (usd: number) => usd >= 1e9 ? `$${(usd / 1e9).toFixed(usd >= 1e10 ? 0 : 1)}B` : usd >= 1e6 ? `$${Math.round(usd / 1e6)}M` : `$${Math.round(usd / 1e3)}K`;

/** The tier and the words behind it ("1,200 people · sponsored 14 creators (31 videos) in 12 months"). */
export function tierOf(size: Size, sp: Sponsorship): { tier: Tier; by: "company" | "sponsorship" | "both" | "none"; company: string; record: string } {
  const a = sizeTier(size), b = spendTier(sp);
  const tier = rank(a) <= rank(b) ? a : b;
  const by = tier === "unknown" ? "none" : a === b ? "both" : tier === a ? "company" : "sponsorship";
  const company = [size.employees ? `${n(size.employees)} people` : "", size.revenueUsd ? `${money(size.revenueUsd)} revenue` : ""].filter(Boolean).join(" · ");
  const record = sp.creators ? `Sponsored ${sp.creators === 1 ? "1 creator" : `${n(sp.creators)} creators`} (${sp.videos === 1 ? "1 video" : `${n(sp.videos)} videos`}) in 12 months` : "No sponsorship data found";
  return { tier, by, company, record };
}

/** For sorting: tier first, then creators sponsored, then company size. */
export const tierScore = (t: { tier: Tier }, sp: Sponsorship, size: Size) => (3 - Math.min(3, rank(t.tier))) * 1e12 + sp.creators * 1e8 + sp.videos * 1e5 + Math.min(99_999, Number(size.employees) || 0);
