// "Same company?" (owner, Nov 30 2026: "logitech.com, and the CRM gave me a 'Logitech Phone' brand — a link to one
// product of the same company. The CRM should know it's the same company and tell me to keep only Logitech").
//
// Exact duplicates (same email / website) live in duplicates.ts. This finds the softer case: one brand that is a
// product line, sub-brand or regional shop of another brand you have — "Logitech G" (logitechg.com) next to
// "Logitech" (logitech.com). Rules only point; YOU decide (merge into the parent, or "they're different", kept in
// preferences.not_duplicates with the same pair key). The server's Gemini check (brand-match `brand_family`) can
// confirm with a Google search before you merge — "LG Display" is its own company, "Logitech G" is not.

import { dupPairKey, nameKey } from "./duplicates.ts";

export type FamilyBrand = { id: string; name: string; domain: string; archived_at?: string | null };
export type FamilyWhy = "name" | "domain" | "subdomain";
export type FamilyPair = { key: string; parent: string; child: string; why: FamilyWhy[]; sure: boolean; extra: string };

const host = (d: string) => String(d || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#:].*$/, "");
/** "logitechg.com" → "logitechg"; "shop.logitech.co.uk" → "logitech". */
export function labelOf(domain: string): string {
  const parts = host(domain).split(".").filter(Boolean);
  if (parts.length < 2) return "";
  const twoLevel = parts.length >= 3 && /^(co|com|org|net|ac|gov)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2;
  return parts[parts.length - (twoLevel ? 3 : 2)] || "";
}
/** "global.thunderobot.com" → "thunderobot.com"; "shop.logitech.co.uk" → "logitech.co.uk". */
export const rootOf = (domain: string) => { const h = host(domain); const l = labelOf(h); return l ? h.slice(h.lastIndexOf(l)) : h; };
// Words that make a product / line / shop of the same company ("Logitech G", "Samsung Mobile", "Razer Store").
const LINE = /^(g|x|pro|plus|max|mini|one|go|gaming|games?|mobile|phone|phones|audio|tv|home|labs?|store|shop|official|europe|eu|us|usa|uk|global|international|direct|creators?|studios?|music|tech|pc|kids|sport|sports|outdoor|beauty|health|pets?|eats?|apparel|wear|by|the|line)$/;

/**
 * Pairs where one brand looks like part of another:
 * • name — the child's name is the parent's whole name plus a few words ("Logitech G", "Logitech Phone");
 * • domain — the child's website label starts with the parent's ("logitechg" ← "logitech");
 * • subdomain — the child's site is on the parent's own domain (gaming.logitech.com, logitech.com/phone).
 * `sure` = two signals agree, or a line word / subdomain backs the name. Parent = the shorter, plainer one.
 */
export function familyPairs(brands: FamilyBrand[], dismissed: Iterable<string> = []): FamilyPair[] {
  const skip = new Set(dismissed);
  const live = brands.filter((b) => !b.archived_at && b.name.trim());
  const out: FamilyPair[] = [];
  const byName = live.map((b) => ({ b, n: nameKey(b.name), label: labelOf(b.domain), root: rootOf(b.domain), host: host(b.domain) }));
  for (const p of byName) {
    if (p.n.length < 2) continue;
    for (const c of byName) {
      if (c.b.id === p.b.id || c.n === p.n) continue;
      const why: FamilyWhy[] = [];
      const extra = c.n.startsWith(`${p.n} `) ? c.n.slice(p.n.length + 1) : "";
      const extraWords = extra.split(" ").filter(Boolean);
      if (extra && extraWords.length <= 3) why.push("name");
      // Same registrable domain (a subdomain or a page of the parent's site).
      if (p.root && c.root && p.root === c.root && c.host !== p.host) why.push("subdomain");
      else if (p.label.length >= 2 && c.label.length > p.label.length && c.label.startsWith(p.label) && c.label.length - p.label.length <= 8) why.push("domain");
      // A website that merely starts with the label ("applebees" ← "apple") never counts on its own.
      if (!why.includes("name") && !why.includes("subdomain")) continue;
      // A short parent name ("LG") only counts with its website behind it.
      if (p.n.replace(/\s/g, "").length < 4 && why.length === 1 && why[0] === "name") continue;
      const key = dupPairKey("brand", p.b.id, c.b.id);
      if (skip.has(key) || out.some((x) => x.key === key)) continue;
      const lineWord = extraWords.length > 0 && extraWords.every((w) => LINE.test(w));
      // A very short parent ("LG") is a common prefix: only a subdomain or a line word ("LG Gaming") makes it sure.
      const short = p.n.replace(/\s/g, "").length < 4;
      const sure = why.includes("subdomain") || lineWord || (!short && why.length >= 2);
      out.push({ key, parent: p.b.id, child: c.b.id, why, sure, extra });
    }
  }
  return out.sort((a, b) => Number(b.sure) - Number(a.sure) || b.why.length - a.why.length);
}

export const FAMILY_WHY: Record<FamilyWhy, string> = { name: "Its name is the other's plus a word", domain: "Its website starts with the other's", subdomain: "Its website is on the other's domain" };
