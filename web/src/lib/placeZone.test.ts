// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/placeZone.test.ts
import { cityOnly, personZones, zoneName, zoneOfPlace } from "./placeZone.ts";
import { validZone } from "./zones.ts";
let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };

// The owner's example: United States + Alaska.
eq("Alaska, US", zoneOfPlace("Alaska", "United States"), "America/Anchorage");
eq("Anchorage, AK", zoneOfPlace("Anchorage, AK", "US"), "America/Anchorage");
eq("Honolulu", zoneOfPlace("Honolulu, Hawaii", "United States"), "Pacific/Honolulu");
eq("Phoenix has no DST", zoneOfPlace("Phoenix, Arizona", "United States"), "America/Phoenix");
eq("LA", zoneOfPlace("Los Angeles, California", "United States"), "America/Los_Angeles");
eq("Bay Area phrase", zoneOfPlace("San Francisco Bay Area", "United States"), "America/Los_Angeles");
eq("Greater Seattle Area", zoneOfPlace("Greater Seattle Area", "United States"), "America/Los_Angeles");
eq("Austin, TX", zoneOfPlace("Austin, TX", "United States"), "America/Chicago");
eq("Denver", zoneOfPlace("Denver, Colorado", "United States"), "America/Denver");
eq("El Paso is Mountain", zoneOfPlace("El Paso, Texas", "United States"), "America/Denver");
eq("Portland, Maine is Eastern", zoneOfPlace("Portland, Maine", "United States"), "America/New_York");
eq("Portland, Oregon is Pacific", zoneOfPlace("Portland, Oregon", "United States"), "America/Los_Angeles");
eq("Knoxville, Tennessee", zoneOfPlace("Knoxville, Tennessee", "United States"), "America/New_York");
eq("Atlanta, Georgia stays US", zoneOfPlace("Atlanta, Georgia", "United States"), "America/New_York");
eq("NYC", zoneOfPlace("New York, NY", "USA"), "America/New_York");
eq("Washington DC", zoneOfPlace("Washington, D.C.", "United States"), "America/New_York");
eq("Seattle, Washington", zoneOfPlace("Seattle, Washington", "United States"), "America/Los_Angeles");
eq("lower-case 'in' is not Indiana", zoneOfPlace("based in", "United States"), "");
eq("Indianapolis, IN", zoneOfPlace("Indianapolis, IN", "United States"), "America/Indiana/Indianapolis");
eq("no city, US = unknown single zone", zoneOfPlace("", "United States"), "");
eq("Paris with US = nothing", zoneOfPlace("Paris, France", "United States"), "");
eq("Victoria, BC", zoneOfPlace("Victoria, BC", "Canada"), "America/Vancouver");
eq("Melbourne, Victoria", zoneOfPlace("Melbourne, Victoria", "Australia"), "Australia/Melbourne");
eq("Calgary", zoneOfPlace("Calgary, Alberta", "Canada"), "America/Edmonton");
eq("Montréal", zoneOfPlace("Montréal, Québec", "Canada"), "America/Toronto");
eq("Perth", zoneOfPlace("Perth, Western Australia", "Australia"), "Australia/Perth");
eq("Cancún", zoneOfPlace("Cancún", "Mexico"), "America/Cancun");
eq("Mexico City falls back", zoneOfPlace("Mexico City", "Mexico"), "America/Mexico_City");
eq("Bali", zoneOfPlace("Denpasar, Bali", "Indonesia"), "Asia/Makassar");
eq("Tenerife", zoneOfPlace("Santa Cruz de Tenerife", "Spain"), "Atlantic/Canary");
eq("Madrid", zoneOfPlace("Madrid", "Spain"), "Europe/Madrid");
eq("one-zone country, any city", zoneOfPlace("Shenzhen", "China"), "Asia/Shanghai");
eq("no country, city says", zoneOfPlace("Anchorage, Alaska", ""), "America/Anchorage");
eq("nothing", zoneOfPlace("", ""), "");
eq("personZones pins", personZones("Juneau", "United States"), ["America/Anchorage"]);
eq("personZones falls back to the country", personZones("", "United States"), ["America/New_York", "America/Los_Angeles"]);

// The city line keeps the place, not the country or work mode.
eq("cityOnly strips country", cityOnly("Anchorage, Alaska, United States · Hybrid", "United States"), "Anchorage, Alaska");
eq("cityOnly keeps a Georgia state", cityOnly("Atlanta, Georgia", "United States"), "Atlanta, Georgia");
eq("cityOnly remote", cityOnly("Remote", "Germany"), "");
eq("cityOnly country alone", cityOnly("Germany", "Germany"), "");
eq("cityOnly no html", cityOnly("<b>Berlin</b>", "Germany"), "bBerlin/b");
eq("cityOnly cap", cityOnly("x".repeat(200), "").length, 80);

eq("zoneName Alaska", zoneName("America/Anchorage"), "Alaska time");
eq("zoneName city", zoneName("Europe/Berlin"), "Berlin time");
// Every zone in the table is a real one.
const zones = new Set<string>();
for (const place of ["Alaska", "Hawaii", "Arizona", "California", "Colorado", "Texas", "Michigan", "Indiana", "New York"]) zones.add(zoneOfPlace(place, "US"));
for (const place of ["BC", "Alberta", "Saskatchewan", "Manitoba", "Ontario", "Nova Scotia", "Newfoundland", "Yukon"]) zones.add(zoneOfPlace(place, "CA"));
for (const place of ["NSW", "Victoria", "Queensland", "South Australia", "Western Australia", "Tasmania", "Northern Territory"]) zones.add(zoneOfPlace(place, "AU"));
for (const [p, c] of [["Tijuana", "MX"], ["Hermosillo", "MX"], ["Chihuahua", "MX"], ["Manaus", "BR"], ["Cuiabá", "BR"], ["Kaliningrad", "RU"], ["Novosibirsk", "RU"], ["Krasnoyarsk", "RU"], ["Irkutsk", "RU"], ["Vladivostok", "RU"], ["Yekaterinburg", "RU"], ["Jayapura", "ID"], ["Azores", "PT"]]) zones.add(zoneOfPlace(p, c));
eq("all zones found", [...zones].filter((z) => !z).length, 0);
eq("all zones valid", [...zones].filter((z) => !validZone(z)), []);
if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all place-zone tests pass");
