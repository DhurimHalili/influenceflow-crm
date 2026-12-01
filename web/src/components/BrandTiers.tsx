import { useMemo } from "react";
import { useMatch } from "../contexts/MatchContext";
import { sponsorshipOf, tierOf, TIER_LABEL, TIER_ORDER, type Size, type Sponsorship, type Tier } from "../lib/brandTier";
import type { CompanyView } from "../lib/companyFacts";
import { LINKEDIN_SIZES } from "../lib/companyFacts";
import type { Brand } from "../types";

// Big / Medium / Small brands: company size + their sponsorship record with your creators (lib/brandTier.ts).
// Everything comes from data already in memory (company facts, Match's verified deal links) — no extra download.

export type BrandTier = ReturnType<typeof tierOf> & { sp: Sponsorship; size: Size };

const sizeOf = (v: CompanyView | undefined): Size => {
  const band = v?.linkedin ? LINKEDIN_SIZES.find((s) => s.key === v.linkedin?.key)?.n : undefined;
  const revenue = v?.revenue?.v;
  return { employees: v?.employees?.v ?? band ?? v?.estimate?.v ?? null, revenueUsd: Number.isFinite(revenue) ? revenue : null };
};

export function useBrandTiers(brands: Brand[], companies: Map<string, CompanyView>): Map<string, BrandTier> {
  const m = useMatch();
  return useMemo(() => {
    const byBrand = new Map<string, typeof m.links>();
    for (const l of m.links) if (l.brand_id) { const list = byBrand.get(l.brand_id); if (list) list.push(l); else byBrand.set(l.brand_id, [l]); }
    const now = Date.now();
    const out = new Map<string, BrandTier>();
    for (const b of brands) {
      const sp = sponsorshipOf(byBrand.get(b.id) || [], now);
      const size = sizeOf(companies.get(b.id));
      out.set(b.id, { ...tierOf(size, sp), sp, size });
    }
    return out;
  }, [brands, companies, m.links]);
}

const HINT: Record<Tier, string> = {
  big: "1,000+ people, $100M+ revenue, or 10+ creators sponsored a year",
  medium: "50+ people, $10M+ revenue, or 3+ creators a year",
  small: "Under that — or 1–2 creators a year",
  unknown: "No size or sponsorship found yet",
};

/** Three steps (+ unknown): tap one to filter the list; tap again to clear. */
export function TierBar({ tiers, ids, pick, onPick }: { tiers: Map<string, BrandTier>; ids: string[]; pick: string; onPick: (t: string) => void }) {
  const counts = useMemo(() => {
    const c: Record<Tier, number> = { big: 0, medium: 0, small: 0, unknown: 0 };
    let sponsors = 0;
    for (const id of ids) { const t = tiers.get(id); if (!t) continue; c[t.tier]++; if (t.sp.creators) sponsors++; }
    return { c, sponsors };
  }, [tiers, ids]);
  if (!ids.length) return null;
  return <div className="tier-wrap"><div className="tier-bar" role="group" aria-label="Brand size and sponsorship">
    {TIER_ORDER.map((t) => <button key={t} type="button" className={`tier-step t-${t}${pick === t ? " on" : ""}`} aria-pressed={pick === t} onClick={() => onPick(pick === t ? "all" : t)} title={HINT[t]}>
      <TierGlyph tier={t} />
      <span className="tier-step-text"><b>{TIER_LABEL[t]}</b><small>{HINT[t]}</small></span>
      <em>{counts.c[t].toLocaleString("en-US")}</em>
    </button>)}
    <button type="button" className={`tier-step t-sponsors${pick === "sponsors" ? " on" : ""}`} aria-pressed={pick === "sponsors"} onClick={() => onPick(pick === "sponsors" ? "all" : "sponsors")} title="Brands that paid or sent product to a creator in your CRM in the last 12 months">
      <span className="tier-glyph spark" aria-hidden="true">★</span>
      <span className="tier-step-text"><b>Sponsor already</b><small>Paid or seeded your creators this year</small></span>
      <em>{counts.sponsors.toLocaleString("en-US")}</em>
    </button>
  </div></div>;
}

export function TierGlyph({ tier }: { tier: Tier }) {
  const on = tier === "big" ? 3 : tier === "medium" ? 2 : tier === "small" ? 1 : 0;
  return <span className={`tier-glyph g-${tier}`} aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= on ? "on" : ""} />)}</span>;
}

/** "Big" pill + the sponsorship record, for rows and cards. */
export function TierTag({ t, compact = false }: { t: BrandTier | undefined; compact?: boolean }) {
  if (!t) return null;
  const title = [t.company, t.record].filter(Boolean).join(" · ");
  return <span className="tier-tag-wrap">
    <span className={`tier-tag t-${t.tier}`} title={title}><TierGlyph tier={t.tier} />{TIER_LABEL[t.tier]}</span>
    {!compact && <span className={`tier-record${t.sp.creators ? "" : " none"}`}>{t.sp.creators ? `${t.sp.creators} creator${t.sp.creators === 1 ? "" : "s"} · ${t.sp.videos} video${t.sp.videos === 1 ? "" : "s"}` : "No sponsorship data"}</span>}
  </span>;
}

const ago = (iso: string | null) => { if (!iso) return ""; const d = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 86_400_000)); return d === 0 ? "today" : d === 1 ? "yesterday" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`; };

/** Brand profile: where this brand sits (Big / Medium / Small) and its sponsorship record with your creators. */
export function TierPanel({ brand, view }: { brand: Brand; view: CompanyView }) {
  const list = useMemo(() => [brand], [brand]);
  const views = useMemo(() => new Map([[brand.id, view]]), [brand.id, view]);
  const t = useBrandTiers(list, views).get(brand.id);
  if (!t) return null;
  return <div className={`tier-panel t-${t.tier}`}>
    <span className={`tier-tag t-${t.tier} big`}><TierGlyph tier={t.tier} />{TIER_LABEL[t.tier]}</span>
    <div className="tier-panel-text">
      <b>{t.sp.creators ? t.record : "No sponsorship data found"}</b>
      <small>{t.sp.creators ? [t.sp.paid ? `${t.sp.paid} paid` : "", t.sp.seeded ? `${t.sp.seeded} sent product` : "", t.sp.last ? `latest ${ago(t.sp.last)}` : ""].filter(Boolean).join(" · ") : "Match hasn't seen them sponsor any of your creators in the last 12 months — that doesn't mean they don't."}{t.company ? ` · ${t.company}` : ""}</small>
    </div>
  </div>;
}
