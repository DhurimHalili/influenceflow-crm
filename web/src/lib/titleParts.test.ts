// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/titleParts.test.ts
import { scopeOf, splitTitle } from "./titleParts.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };
const pick = (s: string) => { const p = splitTitle(s); return [p.title, p.country, p.scope, p.notes, p.changed]; };

// The owner's real titles (Dec 2 2026).
eq("Diana: place → Based in, (Global / US) → Covers", pick("Manager of Influencer Marketing | Shenzhen, China (Global / US)"), ["Manager of Influencer Marketing", "China", "Global / US", [], true]);
eq("long scope list", pick("Head of Global Marketing | Shenzhen, China (Global — US, UK, EU, CA, AU)"), ["Head of Global Marketing", "China", "Global — US, UK, EU, CA, AU", [], true]);
eq("regional scope", pick("Head of EU Marketing | Shenzhen, China (Europe)"), ["Head of EU Marketing", "China", "Europe", [], true]);
eq("German place", pick("Marketing Manager | Düsseldorf, Germany (Germany / EU)"), ["Marketing Manager", "Germany", "Germany / EU", [], true]);
eq("Logitech list-maker notes go to Notes", pick("Director of Digital Marketing (Social, Creator & Community), Logitech G | Global | Top digital and creator decision-maker for Logitech G"), ["Director of Digital Marketing (Social, Creator & Community), Logitech G", "", "Global", ["Top digital and creator decision-maker for Logitech G"], true]);
eq("Emma", pick("Global Digital Marketing Lead | Global | Global digital lead with broad consumer campaign scope"), ["Global Digital Marketing Lead", "", "Global", ["Global digital lead with broad consumer campaign scope"], true]);
// Real LinkedIn headlines stay exactly as they are.
for (const t of ["Influencer Marketing | Affiliate Marketing | Link Building", "Head of Marketing  |  VP of Marketing  |  CMO", "Partnerships Manager | Influencer Marketing | Tech & Privacy", "Lead Brand Manager @ Anker | Brand Strategy | Product Marketing | E-commerce & Growth Marketing | Consumer Tech", "Global Head of Community & Influencers at Logitech"]) eq(`untouched: ${t.slice(0, 40)}`, splitTitle(t).changed, false);

eq("chips", [scopeOf("Global / US", "").label, scopeOf("Global — US, UK, EU, CA, AU", "").label, scopeOf("Europe", "").label, scopeOf("Germany / EU", "").label, scopeOf("Global", "").label], ["Global · US focus", "Global · US, UK +3", "Regional · Europe", "Regional · Germany / EU", "Global"]);
eq("from the title when nothing stored", [scopeOf("", "Senior Global Marketing Manager").label, scopeOf("", "Head of EU Marketing").label, scopeOf("", "NAM Influencer Lead").label, scopeOf("", "Marketing Manager").label], ["Global", "Regional · Europe", "Regional · North America", ""]);

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all titleParts tests pass");
