// A brand person's exact time zone from the city / state they work in (owner, Dec 10 2026: "the city gives me more
// information on what its actual timezone is so I send it at a proper time… even on Autopilot"). A country alone
// says little for the US, Canada, Australia, Mexico, Brazil, Russia or Indonesia: "United States" spans New York to
// Honolulu, so Autopilot has to fit inside every zone at once (8:00 in Los Angeles to 22:00 in New York). A city or
// state pins it down: "Anchorage, Alaska" → America/Anchorage. One-zone countries keep their zone whatever the city.
// Pure, no network — the server uses it too.

import { countryOfPlace } from "./placeCountry.ts";
import { countryCode, zonesOf } from "./zones.ts";

// "name|name:Zone" groups per country — states, provinces, regions and their big cities, lower case, accents kept
// as people type them (both spellings where common). A word is matched whole, last part of the place first.
const PLACES: Record<string, string> = {
  US: [
    "alaska|ak|anchorage|fairbanks|juneau:America/Anchorage",
    "hawaii|hi|honolulu|maui|oahu:Pacific/Honolulu",
    "arizona|az|phoenix|tucson|scottsdale|tempe|mesa|chandler:America/Phoenix",
    "california|ca|los angeles|san francisco|bay area|silicon valley|san diego|san jose|sacramento|oakland|palo alto|santa monica|irvine|mountain view|menlo park|cupertino|sunnyvale|pasadena|burbank|culver city|venice|long beach|fresno|nevada|nv|las vegas|reno|henderson|oregon|or|portland|eugene|washington state|seattle|bellevue|redmond|tacoma|spokane|kirkland:America/Los_Angeles",
    "colorado|co|denver|boulder|colorado springs|utah|ut|salt lake city|provo|lehi|new mexico|nm|albuquerque|santa fe|montana|mt|wyoming|wy|idaho|id|boise|el paso:America/Denver",
    "texas|tx|austin|dallas|houston|san antonio|fort worth|plano|illinois|il|chicago|minnesota|mn|minneapolis|st paul|wisconsin|wi|milwaukee|madison|missouri|mo|st louis|kansas city|iowa|ia|des moines|kansas|ks|wichita|nebraska|ne|omaha|oklahoma|ok|oklahoma city|tulsa|arkansas|ar|little rock|louisiana|new orleans|baton rouge|mississippi|ms|alabama|al|birmingham|huntsville|tennessee|tn|nashville|memphis|north dakota|nd|south dakota|sd|pensacola:America/Chicago",
    "michigan|mi|detroit|ann arbor|grand rapids:America/Detroit",
    "indiana|in|indianapolis:America/Indiana/Indianapolis",
    "new york|ny|nyc|brooklyn|manhattan|queens|new jersey|nj|newark|jersey city|hoboken|pennsylvania|pa|philadelphia|pittsburgh|massachusetts|ma|boston|cambridge|connecticut|ct|stamford|rhode island|ri|providence|vermont|vt|new hampshire|nh|maine|me|delaware|de|wilmington|maryland|md|baltimore|district of columbia|dc|d.c.|washington dc|washington d.c.|virginia|va|arlington|richmond|west virginia|wv|north carolina|nc|charlotte|raleigh|durham|south carolina|sc|charleston|georgia|ga|atlanta|savannah|florida|fl|miami|orlando|tampa|jacksonville|fort lauderdale|ohio|oh|columbus|cleveland|cincinnati|kentucky|ky|louisville|knoxville|chattanooga:America/New_York",
  ].join("|"),
  CA: [
    "british columbia|bc|vancouver|victoria|surrey|burnaby|kelowna:America/Vancouver",
    "alberta|ab|calgary|edmonton|northwest territories|yellowknife:America/Edmonton",
    "saskatchewan|sk|regina|saskatoon:America/Regina",
    "manitoba|mb|winnipeg:America/Winnipeg",
    "ontario|on|toronto|ottawa|mississauga|waterloo|hamilton|london ontario|quebec|québec|qc|montreal|montréal|quebec city|laval|gatineau:America/Toronto",
    "nova scotia|ns|halifax|new brunswick|nb|moncton|fredericton|prince edward island|pei|charlottetown:America/Halifax",
    "newfoundland|newfoundland and labrador|nl|st. john's|st johns:America/St_Johns",
    "yukon|yt|whitehorse:America/Whitehorse",
  ].join("|"),
  AU: [
    "new south wales|nsw|sydney|newcastle|wollongong|australian capital territory|act|canberra:Australia/Sydney",
    "victoria|vic|melbourne|geelong:Australia/Melbourne",
    "queensland|qld|brisbane|gold coast|sunshine coast|cairns:Australia/Brisbane",
    "south australia|sa|adelaide:Australia/Adelaide",
    "western australia|wa|perth:Australia/Perth",
    "tasmania|tas|hobart:Australia/Hobart",
    "northern territory|nt|darwin:Australia/Darwin",
  ].join("|"),
  MX: [
    "baja california|tijuana|mexicali|ensenada:America/Tijuana",
    "quintana roo|cancun|cancún|playa del carmen|tulum:America/Cancun",
    "sonora|hermosillo:America/Hermosillo",
    "chihuahua|ciudad juarez|ciudad juárez:America/Chihuahua",
  ].join("|"),
  BR: ["amazonas|manaus:America/Manaus", "mato grosso|cuiaba|cuiabá:America/Cuiaba"].join("|"),
  RU: [
    "kaliningrad:Europe/Kaliningrad",
    "yekaterinburg|ekaterinburg|chelyabinsk|perm|tyumen:Asia/Yekaterinburg",
    "novosibirsk:Asia/Novosibirsk",
    "krasnoyarsk:Asia/Krasnoyarsk",
    "irkutsk:Asia/Irkutsk",
    "vladivostok|khabarovsk:Asia/Vladivostok",
  ].join("|"),
  ID: ["bali|denpasar|makassar|sulawesi|lombok:Asia/Makassar", "papua|jayapura:Asia/Jayapura"].join("|"),
  ES: "canary islands|canarias|tenerife|gran canaria|las palmas:Atlantic/Canary",
  PT: "azores|açores|ponta delgada:Atlantic/Azores",
};

// Cities in a different zone from most of their state.
const SPLIT = new Set(["el paso", "pensacola", "knoxville", "chattanooga"]);

// Two-letter state / province codes only count written in capitals ("Austin, TX") — "in", "me", "or" are words.
const ABBR = /^[a-z]{2,3}$/;

const TABLE = new Map<string, Map<string, string>>(Object.entries(PLACES).map(([code, raw]) => {
  const m = new Map<string, string>();
  // Each "a|b|c:Zone" chunk: the names before the colon, the zone after it.
  for (const chunk of raw.match(/[^:]+:[A-Za-z_/-]+/g) || []) {
    const [names, zone] = chunk.replace(/^\|/, "").split(":");
    for (const n of names.split("|")) if (n) m.set(n, zone);
  }
  return [code, m];
}));

const fold = (s: string) => s.toLowerCase().normalize("NFC").replace(/\s+/g, " ").trim();

/**
 * Where they work, without the country or the work mode: "Anchorage, Alaska, United States · Hybrid" → "Anchorage,
 * Alaska". Max 80 characters; "" for "Remote" / a country alone.
 */
export function cityOnly(place: string | null | undefined, country?: string | null): string {
  const raw = String(place || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const code = countryCode(country);
  const parts = raw.split(/\s*[·|]\s*/)[0].split(/\s*,\s*/).map((p) => p.trim()).filter(Boolean)
    .filter((p) => !/^(remote|hybrid|on-?site|in office|worldwide|global|anywhere)$/i.test(p))
    .filter((p) => { const c = countryCode(p); return !(c && p.length > 2 && (!code || c === code)); });
  return parts.join(", ").slice(0, 80);
}

/**
 * The one zone a city / state pins down inside its country, "" when it doesn't say. A one-zone country answers its
 * zone for any place. The place must agree with the country: "Paris" with United States finds nothing.
 */
export function zoneOfPlace(city: string | null | undefined, country: string | null | undefined): string {
  const place = String(city || "").trim();
  const code = countryCode(country) || countryCode(countryOfPlace(place));
  if (!code) return "";
  const all = zonesOf(code);
  const one = all.length === 1 ? all[0] : "";
  const table = TABLE.get(code);
  if (!place || !table) return one;
  const parts = place.split(/\s*[,·|/]\s*/).map((p) => p.replace(/\b(metropolitan|metro|greater|area|region|county|city)\b/gi, "").trim()).filter(Boolean);
  // A place that names another country outright is not here (a stale city after the country changed).
  if (parts.some((p) => p.length > 2 && !table.has(fold(p)) && countryCode(p) && countryCode(p) !== code)) return one;
  // A city on the other side of its state's zone line wins ("El Paso, Texas" is Mountain time).
  for (const p of parts) { const key = fold(p); if (SPLIT.has(key) && table.has(key)) return table.get(key)!; }
  // State / region first (the last part), then the city; abbreviations only when written in capitals.
  for (const p of [...parts].reverse()) {
    const key = fold(p);
    if (ABBR.test(key) && p !== p.toUpperCase()) continue;
    const hit = table.get(key);
    if (hit) return hit;
  }
  // Inside a longer phrase ("San Francisco Bay Area", "Greater Seattle Area"): whole names only, longest first.
  const low = fold(place);
  let best = "", bestLen = 0;
  for (const [name, zone] of table) {
    if (name.length <= 3 || name.length <= bestLen) continue;
    if (new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "u").test(low)) { best = zone; bestLen = name.length; }
  }
  return best || one;
}

/** The zones to plan a person's day in: their city's zone when it pins one, else every zone of their country. */
export const personZones = (city: string | null | undefined, country: string | null | undefined): string[] => {
  const one = zoneOfPlace(city, country);
  return one ? [one] : zonesOf(country);
};

const ZONE_NAME: Record<string, string> = {
  "America/Anchorage": "Alaska", "Pacific/Honolulu": "Hawaii", "America/Phoenix": "Arizona", "America/Los_Angeles": "Pacific", "America/Vancouver": "Pacific",
  "America/Denver": "Mountain", "America/Edmonton": "Mountain", "America/Chicago": "Central", "America/Winnipeg": "Central", "America/Regina": "Saskatchewan",
  "America/New_York": "Eastern", "America/Detroit": "Eastern", "America/Indiana/Indianapolis": "Eastern", "America/Toronto": "Eastern",
  "America/Halifax": "Atlantic", "America/St_Johns": "Newfoundland", "America/Whitehorse": "Yukon",
};
/** How people say a zone: "Alaska time", "Pacific time", else the zone's city ("Berlin time"). */
export const zoneName = (zone: string) => `${ZONE_NAME[zone] || (zone.split("/").pop() || zone).replace(/_/g, " ")} time`;
