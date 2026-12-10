// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/regions.test.ts
import { COUNTRIES } from "./countries.ts";
import { REGIONS, isRegion, regionCounts, regionLabel, regionOf } from "./regions.ts";
let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };

eq("Germany", regionOf("Germany"), "europe");
eq("code", regionOf("de"), "europe");
eq("UK alias", regionOf("UK"), "europe");
eq("in Portuguese", regionOf("Alemanha"), "europe");
eq("US", regionOf("United States"), "north-america");
eq("USA alias", regionOf("usa"), "north-america");
eq("Mexico is Latin America", regionOf("Mexico"), "latin-america");
eq("Brazil", regionOf("Brazil"), "latin-america");
eq("UAE", regionOf("UAE"), "middle-east");
eq("Egypt is Africa", regionOf("Egypt"), "africa");
eq("Japan", regionOf("Japan"), "asia");
eq("Australia", regionOf("Australia"), "oceania");
eq("Turkey with Europe", regionOf("Türkiye"), "europe");
eq("Kosovo", regionOf("Kosovo"), "europe");
eq("unknown", regionOf("Atlantis"), "");
eq("empty", regionOf(""), "");
eq("label", regionLabel("north-america"), "North America");
eq("isRegion", [isRegion("asia"), isRegion("mars")], [true, false]);

// Every listed country has exactly one region.
const seen = new Map<string, string[]>();
for (const r of REGIONS) for (const c of r.codes.split(" ")) seen.set(c, [...(seen.get(c) || []), r.key]);
eq("no country in two regions", [...seen].filter(([, v]) => v.length > 1), []);
eq("every country has a region", COUNTRIES.filter((c) => !seen.has(c.code)).map((c) => c.code), []);

eq("counts, biggest first", regionCounts([["Germany", 2], ["France", 1], ["United States", 1], ["", 4], ["Atlantis", 2], ["Japan", 1]]), [{ key: "europe", label: "Europe", count: 3 }, { key: "asia", label: "Asia", count: 1 }, { key: "north-america", label: "North America", count: 1 }]);
if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all region tests pass");
