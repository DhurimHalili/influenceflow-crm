// Where an influencer is based, as every view shows it (owner, Dec 10 2026): the listed name and ISO code for what
// was stored, its region, and "their time now" for the profile. Pure — CountryTag.tsx draws it.

import { COUNTRIES, findCountry } from "./countries.ts";
import { regionLabel, regionOf } from "./regions.ts";
import { awakeAt } from "./smartTime.ts";
import { offsetMin, placeOf, timeIn, zonesOf } from "./zones.ts";

export type Place = { code: string; name: string; region: string };

/** "usa" / "Alemanha" / "Germany" / "DE" → its listed name, code and region; text the list doesn't know keeps its own
 *  words with no code ("Kurdistan"); null when nothing is set. */
export function countryPlace(value: string | null | undefined): Place | null {
  const raw = String(value || "").trim();
  if (!raw) return null;
  // A bare code ("DE" — what YouTube stores, or a spreadsheet's "UK") is read as that country.
  const code = /^[A-Za-z]{2}$/.test(raw) ? (raw.toUpperCase() === "UK" ? "GB" : raw.toUpperCase()) : "";
  const found = (code && COUNTRIES.find((c) => c.code === code)) || findCountry(raw);
  const region = regionOf(raw);
  return { code: found?.code || "", name: found?.name || raw, region: region ? regionLabel(region) : "" };
}

/** West and east ends of a country: "1:12 PM" + "4:12 PM" → "1:12–4:12 PM"; across noon or midnight each keeps its AM / PM. */
export function clockSpread(west: string, east: string): string {
  if (west === east) return west;
  // Intl may put a narrow no-break space before AM / PM: \s takes any space.
  const a = west.match(/^(.*)\s(AM|PM)$/), b = east.match(/^(.*)\s(AM|PM)$/);
  return a && b && a[2] === b[2] ? `${a[1]}–${east}` : `${west} – ${east}`;
}

export type TheirTime = { clock: string; awake: boolean; detail: string };

/** Their time now: one zone shows its time, a country that spans several shows the spread from west to east (so it
 *  reads earliest → latest even across midnight). Awake = 8:00–22:00 in every zone, the day Autopilot writes in.
 *  null when the country's zones are unknown. */
export function theirTime(place: Place, now: number): TheirTime | null {
  const zones = zonesOf(place.code || place.name);
  if (!zones.length) return null;
  const times = zones.map((zone) => ({ zone, time: timeIn(zone, now), off: offsetMin(zone, now) })).sort((a, b) => a.off - b.off);
  return {
    clock: clockSpread(times[0].time, times[times.length - 1].time),
    awake: awakeAt(zones, now),
    detail: times.map((t) => `${placeOf(t.zone)} ${t.time}`).join(" · "),
  };
}
