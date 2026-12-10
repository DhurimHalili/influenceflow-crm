import { Globe2, MapPin } from "lucide-react";
import type { RegionKey } from "../lib/regions";

// Region, then country, as quick chips (owner, Dec 10 2026): "Europe 34" first; picking it narrows the country chips
// to Europe's. Used by Influencers (their country) and Brands (where the company is based).

export function RegionChips({ regions, region, onPick }: { regions: { key: RegionKey; label: string; count: number }[]; region: string; onPick: (key: string) => void }) {
  return <span className="qchip-group" role="group" aria-label="Region">
    {regions.map((r) => <button type="button" key={r.key} className={`qchip qchip-region${region === r.key ? " on" : ""}`} onClick={() => onPick(r.key)} aria-pressed={region === r.key} title={region === r.key ? `Showing ${r.label} only — tap to show every region` : `Only ${r.label}`}><Globe2 size={12} aria-hidden="true" /> {r.label} <b>{r.count}</b></button>)}
  </span>;
}

/** The biggest countries (the one you picked always stays in view, even past the first few). */
export function CountryChips({ countries, country, onPick, more = 5, label = (name: string) => name }: { countries: [string, number][]; country: string; onPick: (value: string) => void; more?: number; label?: (value: string) => string }) {
  const top = countries.slice(0, more);
  const picked = countries.find(([name]) => name === country);
  const shown = picked && !top.includes(picked) ? [...top, picked] : top;
  return <span className="qchip-group" role="group" aria-label="Country">
    {shown.map(([name, count]) => <button type="button" key={name} className={`qchip qchip-country${country === name ? " on" : ""}`} onClick={() => onPick(country === name ? "all" : name)} aria-pressed={country === name}><MapPin size={12} aria-hidden="true" /> {label(name)} <b>{count}</b></button>)}
  </span>;
}
