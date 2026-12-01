// Which country a person works in, from the place line LinkedIn / Apollo / a search shows ("Los Angeles, California",
// "San Francisco Bay Area", "Greater London", "Chengdu, China"). Used for brand people's working hours (Autopilot
// only emails them inside their own working day). Pure; the server uses it too.

import { COUNTRIES, findCountry } from "./countries.ts";

const US_STATES = "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia|washington dc|washington d\\.c\\.";
const US_ABBR = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "));
const CA_PROV = "ontario|quebec|québec|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland and labrador|prince edward island";
const AU_STATES = "new south wales|victoria|queensland|western australia|south australia|tasmania|australian capital territory";
const UK_PARTS = "england|scotland|wales|northern ireland|greater london|greater manchester";
// Big business cities, metros and regions LinkedIn writes without a country.
const CITIES: Record<string, string> = {
  "new york": "US", "nyc": "US", "los angeles": "US", "san francisco": "US", "bay area": "US", "silicon valley": "US", "seattle": "US", "chicago": "US", "austin": "US", "boston": "US", "miami": "US", "dallas": "US", "houston": "US", "atlanta": "US", "denver": "US", "san diego": "US", "san jose": "US", "phoenix": "US", "philadelphia": "US", "portland": "US", "nashville": "US", "las vegas": "US", "salt lake city": "US", "minneapolis": "US", "detroit": "US", "orlando": "US", "tampa": "US", "brooklyn": "US", "irvine": "US", "palo alto": "US", "santa monica": "US",
  "toronto": "CA", "vancouver": "CA", "montreal": "CA", "montréal": "CA", "calgary": "CA", "ottawa": "CA",
  "london": "GB", "manchester": "GB", "birmingham": "GB", "edinburgh": "GB", "glasgow": "GB", "bristol": "GB", "leeds": "GB", "liverpool": "GB",
  "berlin": "DE", "munich": "DE", "münchen": "DE", "hamburg": "DE", "frankfurt": "DE", "cologne": "DE", "köln": "DE", "düsseldorf": "DE", "stuttgart": "DE", "bavaria": "DE", "bayern": "DE",
  "paris": "FR", "lyon": "FR", "marseille": "FR", "amsterdam": "NL", "rotterdam": "NL", "utrecht": "NL", "brussels": "BE", "antwerp": "BE", "vienna": "AT", "wien": "AT", "zurich": "CH", "zürich": "CH", "geneva": "CH", "lausanne": "CH",
  "madrid": "ES", "barcelona": "ES", "milan": "IT", "milano": "IT", "rome": "IT", "lisbon": "PT", "porto": "PT", "stockholm": "SE", "copenhagen": "DK", "oslo": "NO", "helsinki": "FI", "dublin": "IE", "warsaw": "PL", "prague": "CZ", "budapest": "HU",
  "dubai": "AE", "abu dhabi": "AE", "singapore": "SG", "tokyo": "JP", "osaka": "JP", "seoul": "KR", "sydney": "AU", "melbourne": "AU", "brisbane": "AU", "perth": "AU", "auckland": "NZ",
  "shenzhen": "CN", "shanghai": "CN", "beijing": "CN", "guangzhou": "CN", "chengdu": "CN", "hangzhou": "CN", "hong kong": "HK", "taipei": "TW", "bangalore": "IN", "bengaluru": "IN", "mumbai": "IN", "delhi": "IN", "new delhi": "IN", "são paulo": "BR", "sao paulo": "BR", "mexico city": "MX", "tel aviv": "IL", "istanbul": "TR",
};
const RE_US = new RegExp(`\\b(${US_STATES})\\b`, "i");
const RE_CA = new RegExp(`\\b(${CA_PROV})\\b`, "i");
const RE_AU = new RegExp(`\\b(${AU_STATES})\\b`, "i");
const RE_UK = new RegExp(`\\b(${UK_PARTS})\\b`, "i");

/** "Los Angeles, California" → "United States"; "" when the place doesn't say. Returns the country's NAME. */
export function countryOfPlace(place: string | null | undefined): string {
  const raw = String(place || "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const parts = raw.split(/,|·|\||\//).map((x) => x.replace(/\b(metropolitan|metro|greater|area|region)\b/gi, "").trim()).filter(Boolean);
  // "Atlanta, Georgia" is the US state, not the country.
  if (/\b(atlanta|savannah|augusta|athens)\b/i.test(raw) && /\bgeorgia\b/i.test(raw) && !/tbilisi|batumi|kutaisi/i.test(raw)) return COUNTRIES.find((c) => c.code === "US")?.name || "";
  // A country named outright wins (last part first: "Paris, Texas, United States").
  for (let i = parts.length - 1; i >= 0; i--) { const c = findCountry(parts[i]); if (c && parts[i].length > 2) return c.name; }
  const name = (code: string) => COUNTRIES.find((c) => c.code === code)?.name || "";
  for (let i = parts.length - 1; i >= 0; i--) if (US_ABBR.has(parts[i].toUpperCase()) && parts[i].length === 2 && parts[i] === parts[i].toUpperCase()) return name("US");
  const low = raw.toLowerCase();
  if (RE_UK.test(low)) return name("GB");
  if (RE_CA.test(low)) return name("CA");
  if (RE_AU.test(low)) return name("AU");
  if (RE_US.test(low)) return name("US");
  for (const p of [...parts].reverse()) { const code = CITIES[p.toLowerCase()]; if (code) return name(code); }
  for (const [city, code] of Object.entries(CITIES)) if (new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(low)) return name(code);
  return "";
}
