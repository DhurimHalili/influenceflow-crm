// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/ownAddress.test.ts
import { ownKind, ownWhy } from "./ownAddress.ts";
import { arrange, planPeople } from "./reachPlan.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

const own = { boxes: ["Granit@Agency.com", "outreach@agency.com"], me: "granit.demaj@gmail.com" };
eq("your mailbox (any case) = you", ownKind(" granit@agency.com ", own, "rivian.com"), "you");
eq("the address you sign in with = you", ownKind("granit.demaj@gmail.com", own, "rivian.com"), "you");
eq("a colleague at your domain = team", ownKind("dhurim@agency.com", own, "rivian.com"), "team");
eq("someone at the brand = not you", ownKind("jenny@rivian.com", own, "rivian.com"), "");
eq("another gmail user is not your team", ownKind("someone@gmail.com", own, "rivian.com"), "");
eq("a brand at your own domain: its people are its people", ownKind("ceo@agency.com", own, "https://www.agency.com/"), "");
eq("empty / not an address", [ownKind("", own), ownKind("granit", own)], ["", ""]);
eq("why", ownWhy("you", "Rivian"), "That's your own address — not someone at Rivian");

// Rivian (owner, Dec 4 2026): Granit saved himself as "Partnerships manager" — never Top, never first to email.
const people = [
  { id: "g", name: "Granit Demaj", title: "Partnerships manager", email: "granit@agency.com" },
  { id: "j", name: "Jennylewis", title: "", email: "jennylewis@rivian.com" },
  { id: "p", name: "Partnerships", title: "Shared inbox", email: "partnerships@rivian.com" },
];
const plan = planPeople(people, "Rivian", { employees: 15000, own, domain: "rivian.com" });
eq("your own address is left out, with the reason", [plan.find((r) => r.id === "g")?.role, plan.find((r) => r.id === "g")?.why, plan.find((r) => r.id === "g")?.own], ["skip", "That's your own address — not someone at Rivian", true]);
const placed = arrange([{ ...people[0], plan: { role: "lead" as const, by: "you" as const, why: "", team: "", order: 0, at: "", title: "Partnerships manager", ai: false, locked: true } }, people[1], people[2]], "Rivian", { own, domain: "rivian.com" });
eq("…even when a place was stored for them", placed.find((a) => a.id === "g")?.role, "skip");
eq("without your addresses (old callers) nothing changes", planPeople(people, "Rivian", { employees: 15000 }).find((r) => r.id === "g")?.role, "lead");

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all ownAddress tests pass");
