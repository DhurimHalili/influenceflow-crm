// How a creator's niche reads on screen: "Tech · Handhelds". The sub-niche is YouTube's reading, so it is shown
// only while the niche is still the one YouTube read (a niche you typed yourself stands alone).
import type { Creator } from "../types";

export const subNicheOf = (c: Pick<Creator, "niche" | "youtube">): string => {
  const y = c.youtube;
  if (!y?.sub_niche || !c.niche || !y.niche) return "";
  return c.niche.trim().toLowerCase() === y.niche.trim().toLowerCase() ? y.sub_niche : "";
};
export const nicheText = (c: Pick<Creator, "niche" | "youtube">): string => [c.niche, subNicheOf(c)].filter(Boolean).join(" · ");

/** Filter options from the creators you have: each niche, then its sub-niches, with counts. */
export function nicheOptions(creators: Pick<Creator, "niche" | "youtube">[]): { value: string; label: string; count: number; sub: boolean }[] {
  const by = new Map<string, { count: number; subs: Map<string, number> }>();
  for (const c of creators) {
    const n = (c.niche || "").trim();
    if (!n) continue;
    const e = by.get(n) || { count: 0, subs: new Map() };
    e.count++;
    const s = subNicheOf(c);
    if (s) e.subs.set(s, (e.subs.get(s) || 0) + 1);
    by.set(n, e);
  }
  const out: { value: string; label: string; count: number; sub: boolean }[] = [];
  for (const [n, e] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push({ value: n, label: n, count: e.count, sub: false });
    for (const [s, k] of [...e.subs.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) out.push({ value: `${n} · ${s}`, label: s, count: k, sub: true });
  }
  return out;
}
/** Does this creator fit the niche filter ("all", "Tech", or "Tech · Handhelds")? */
export const fitsNiche = (c: Pick<Creator, "niche" | "youtube">, filter: string): boolean =>
  filter === "all" || (filter.includes(" · ") ? nicheText(c) === filter : (c.niche || "") === filter);
