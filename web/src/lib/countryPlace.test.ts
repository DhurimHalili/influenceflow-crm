// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/countryPlace.test.ts
import { clockSpread, countryPlace, theirTime } from "./countryPlace.ts";
let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };

eq("listed", countryPlace("Germany"), { code: "DE", name: "Germany", region: "Europe" });
eq("alias → listed name", countryPlace("usa"), { code: "US", name: "United States", region: "North America" });
eq("another language", countryPlace("Alemanha"), { code: "DE", name: "Germany", region: "Europe" });
eq("YouTube code", countryPlace("DE"), { code: "DE", name: "Germany", region: "Europe" });
eq("UK code", countryPlace("uk"), { code: "GB", name: "United Kingdom", region: "Europe" });
eq("spaces", countryPlace("  France "), { code: "FR", name: "France", region: "Europe" });
eq("long name", countryPlace("Saint Vincent and the Grenadines"), { code: "VC", name: "Saint Vincent and the Grenadines", region: "Latin America" });
eq("unlisted keeps its words", countryPlace("Kurdistan"), { code: "", name: "Kurdistan", region: "" });
eq("empty", countryPlace(""), null);
eq("blank", countryPlace("   "), null);
eq("null", countryPlace(null), null);

eq("same half", clockSpread("1:12 PM", "4:12 PM"), "1:12–4:12 PM");
eq("across noon", clockSpread("9:05 AM", "12:05 PM"), "9:05 AM – 12:05 PM");
eq("across midnight", clockSpread("10:30 PM", "1:30 AM"), "10:30 PM – 1:30 AM");
eq("narrow space", clockSpread("1:12\u202fPM", "4:12\u202fPM"), "1:12–4:12\u202fPM");
eq("one time", clockSpread("4:00 PM", "4:00 PM"), "4:00 PM");

// 2026-12-10 15:00 UTC: Berlin 4:00 PM (awake); US 7:00 AM Los Angeles → 10:00 AM New York (LA still asleep).
const at = Date.parse("2026-12-10T15:00:00Z");
eq("one zone", theirTime(countryPlace("Germany")!, at), { clock: "4:00 PM", awake: true, detail: "Berlin 4:00 PM" });
eq("west to east", theirTime(countryPlace("United States")!, at), { clock: "7:00–10:00 AM", awake: false, detail: "Los Angeles 7:00 AM · New York 10:00 AM" });
eq("US afternoon", theirTime(countryPlace("United States")!, Date.parse("2026-12-10T21:00:00Z"))?.clock, "1:00–4:00 PM");
eq("US across midnight", theirTime(countryPlace("United States")!, Date.parse("2026-12-11T07:30:00Z"))?.clock, "11:30 PM – 2:30 AM");
eq("Berlin night", theirTime(countryPlace("Germany")!, Date.parse("2026-12-10T23:30:00Z"))?.awake, false);
eq("unknown zones", theirTime(countryPlace("Kurdistan")!, at), null);

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all passed");
