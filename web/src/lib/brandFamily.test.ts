// Run: node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/brandFamily.test.ts
import { familyPairs, labelOf } from "./brandFamily.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const b = (id: string, name: string, domain: string, archived_at: string | null = null) => ({ id, name, domain, archived_at });
const pick = (list: ReturnType<typeof familyPairs>) => list.map((p) => [p.parent, p.child, p.why.join("+"), p.sure]);

eq("label", labelOf("https://shop.logitech.co.uk/x"), "logitech");
eq("Logitech G is part of Logitech (name + domain)", pick(familyPairs([b("1", "Logitech", "logitech.com"), b("2", "Logitech G", "logitechg.com/en-us")])), [["1", "2", "name+domain", true]]);
eq("Logitech Phone on a product page", pick(familyPairs([b("1", "Logitech", "logitech.com"), b("2", "Logitech Phone", "logitech.com/products/phone")])), [["1", "2", "name", true]]);
eq("subdomain", pick(familyPairs([b("1", "Razer", "razer.com"), b("2", "Razer Gold", "gold.razer.com")])), [["1", "2", "name+subdomain", true]]);
eq("LG Display: flagged, not sure (Gemini decides)", pick(familyPairs([b("1", "LG", "lg.com"), b("2", "LG Display", "lgdisplay.com")])), [["1", "2", "name+domain", false]]);
eq("short name + similar site: flagged, not sure", pick(familyPairs([b("1", "LG", "lg.com"), b("2", "LG Coffee Roasters", "lgcoffee.net")])), [["1", "2", "name+domain", false]]);
eq("short name with no site behind it: nothing", pick(familyPairs([b("1", "LG", "lg.com"), b("2", "LG Coffee Roasters", "roasters.net")])), []);
eq("Apple vs Applebee's (domain only, other name)", pick(familyPairs([b("1", "Apple", "apple.com"), b("2", "Applebee's", "applebees.com")])), []);
eq("unrelated", pick(familyPairs([b("1", "Corsair", "corsair.com"), b("2", "NZXT", "nzxt.com")])), []);
eq("name only, not a line word → not sure", pick(familyPairs([b("1", "Secret", "secretlab.co"), b("2", "Secret Escapes", "secretescapes.com")])), [["1", "2", "name", false]]);
eq("dismissed pair stays quiet", familyPairs([b("1", "Logitech", "logitech.com"), b("2", "Logitech G", "logitechg.com")], ["brand:1|2"]), []);
eq("archived ignored", familyPairs([b("1", "Logitech", "logitech.com"), b("2", "Logitech G", "logitechg.com", "2026-01-01")]), []);

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all brand-family tests pass");
