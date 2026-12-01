// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/brandTier.test.ts
import { sponsorshipOf, tierOf } from "./brandTier.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const now = Date.parse("2026-12-01T12:00:00Z");
const day = (d: number) => new Date(now - d * 86_400_000).toISOString();
const link = (creator: string, kind: string, videos: number, lastDays: number, extra = {}) => ({ creator_id: creator, kind: kind as "sponsored", videos, last_at: day(lastDays), store: false, verdict: "" as const, verdict_kind: null, ...extra });

const sp = sponsorshipOf([link("a", "sponsored", 3, 10), link("b", "seeded", 1, 40), link("c", "affiliate", 9, 5), link("d", "sponsored", 2, 400), link("e", "sponsored", 1, 3, { verdict: "no" })], now);
eq("deals in 12 months only (no affiliate, old or rejected)", [sp.creators, sp.videos, sp.paid, sp.seeded], [2, 4, 1, 1]);
eq("last deal date", sp.last, day(10));

eq("big company", tierOf({ employees: 3000 }, sponsorshipOf([], now)).tier, "big");
eq("big revenue", tierOf({ revenueUsd: 250_000_000 }, sponsorshipOf([], now)).tier, "big");
eq("small company that sponsors a lot = big", tierOf({ employees: 20 }, { creators: 12, videos: 30, last: null, paid: 12, seeded: 0 }).tier, "big");
eq("…and says why", tierOf({ employees: 20 }, { creators: 12, videos: 30, last: null, paid: 12, seeded: 0 }).by, "sponsorship");
eq("medium by size", tierOf({ employees: 120 }, { creators: 0, videos: 0, last: null, paid: 0, seeded: 0 }).tier, "medium");
eq("small by size, no record", tierOf({ employees: 8 }, { creators: 0, videos: 0, last: null, paid: 0, seeded: 0 }), { tier: "small", by: "company", company: "8 people", record: "No sponsorship data found" });
eq("nothing known", tierOf({}, { creators: 0, videos: 0, last: null, paid: 0, seeded: 0 }).tier, "unknown");
eq("one creator only = small", tierOf({}, { creators: 1, videos: 1, last: null, paid: 1, seeded: 0 }).record, "Sponsored 1 creator (1 video) in 12 months");

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all brand-tier tests pass");
