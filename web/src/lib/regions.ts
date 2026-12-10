// The part of the world a country is in — a quick filter above the countries (owner, Dec 10 2026: "regional then
// country like Europe… in case someone wants to see regional without going to read every country"). Marketing
// regions, not the UN's: Turkey and Russia sit with Europe, Mexico and the Caribbean with Latin America, the Gulf
// and the Levant are the Middle East, North Africa is Africa. Pure; every listed country has exactly one region.

import { findCountry } from "./countries.ts";

export type RegionKey = "europe" | "north-america" | "latin-america" | "asia" | "middle-east" | "africa" | "oceania";

export const REGIONS: { key: RegionKey; label: string; codes: string }[] = [
  { key: "europe", label: "Europe", codes: "AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK" },
  { key: "north-america", label: "North America", codes: "US CA" },
  { key: "latin-america", label: "Latin America", codes: "MX BZ GT HN SV NI CR PA CU DO HT JM BS BB TT AG DM GD KN LC VC PR AR BO BR CL CO EC GY PY PE SR UY VE" },
  { key: "asia", label: "Asia", codes: "AF AM AZ BD BN BT CN GE HK ID IN JP KG KH KP KR KZ LA LK MM MN MO MV MY NP PH PK SG TH TJ TL TM TW UZ VN" },
  { key: "middle-east", label: "Middle East", codes: "AE BH IL IQ IR JO KW LB OM PS QA SA SY YE" },
  { key: "africa", label: "Africa", codes: "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG ZA ZM ZW" },
  { key: "oceania", label: "Oceania", codes: "AU NZ FJ PG SB VU WS TO KI TV NR MH FM PW" },
];

const BY_CODE = new Map<string, RegionKey>(REGIONS.flatMap((r) => r.codes.split(" ").map((c) => [c, r.key] as const)));
const LABEL = new Map<string, string>(REGIONS.map((r) => [r.key, r.label]));

/** "Germany" / "DE" / "Alemanha" → "europe"; "" when unknown. */
export function regionOf(country: string | null | undefined): RegionKey | "" {
  const s = String(country || "").trim();
  if (!s) return "";
  const code = /^[A-Za-z]{2}$/.test(s) ? (s.toUpperCase() === "UK" ? "GB" : s.toUpperCase()) : findCountry(s)?.code || "";
  return BY_CODE.get(code) || "";
}

/** "europe" → "Europe". */
export const regionLabel = (key: string) => LABEL.get(key) || key;

/** Is this a region key (a saved filter from before can hold anything)? */
export const isRegion = (key: string): key is RegionKey => LABEL.has(key);

/** Country tallies ([country, how many]) summed by region, biggest first — only regions that have someone. */
export function regionCounts(tally: [string, number][]): { key: RegionKey; label: string; count: number }[] {
  const n = new Map<RegionKey, number>();
  for (const [country, count] of tally) { const r = regionOf(country); if (r) n.set(r, (n.get(r) || 0) + count); }
  return REGIONS.filter((r) => n.has(r.key)).map((r) => ({ key: r.key, label: r.label, count: n.get(r.key)! })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
