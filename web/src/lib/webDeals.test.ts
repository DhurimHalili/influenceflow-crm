// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/webDeals.test.ts
import { checkedLine, isSure, sinceWords, splitDeals, videoUrl, webOnly, type CreatorWeb } from "./webDeals.ts";
import type { BrandLink } from "./match.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };

const now = new Date("2026-12-02T12:00:00Z").getTime();
const D = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const ev = (signals: string[], quote: string, kind = "sponsored") => ({ video: "abcDEF12345", title: "Build", at: iso(now - 30 * D), kind, confidence: 0.9, signals, quote });
const link = (over: Partial<BrandLink>): BrandLink => ({ id: Math.random().toString(36).slice(2), creator_id: "c", brand_key: "x.com", brand_name: "X", domain: "x.com", brand_id: null, kind: "sponsored", confidence: 0.9, store: false, videos: 1, first_at: iso(now - 30 * D), last_at: iso(now - 30 * D), evidence: [ev(["paid_label", "description"], "Thanks to X for sponsoring this video")] as never, by_ai: false, manual: false, verdict: "", verdict_kind: null, verdict_at: null, updated_at: iso(now), ...over });

eq("since: days / weeks / months / years", [sinceWords(iso(now - 3 * D), now), sinceWords(iso(now - 21 * D), now), sinceWords(iso(now - 150 * D), now), sinceWords(iso(now - 480 * D), now), sinceWords(iso(now - 730 * D), now)], ["3 days", "3 weeks", "5 months", "1 year 4 months", "2 years"]);

const proven = link({ brand_key: "a.com", brand_name: "A" });
const oldProven = link({ brand_key: "b.com", brand_name: "B", first_at: iso(now - 900 * D), last_at: iso(now - 800 * D) });
const statedOnce = link({ brand_key: "c.com", brand_name: "C", evidence: [ev(["description"], "Thanks to C for sponsoring")] as never });
const affiliate = link({ brand_key: "d.com", brand_name: "D", kind: "affiliate", evidence: [ev(["description"], "Use my code", "affiliate")] as never });
const yours = link({ brand_key: "e.com", brand_name: "E", manual: true, evidence: [], first_at: null, last_at: null });
eq("sure = proven or yours; likely = said once", [isSure(proven), isSure(statedOnce), isSure(yours)], [true, false, true]);
const s = splitDeals([proven, oldProven, statedOnce, affiliate, yours], now);
eq("this year apart from over a year ago (pitch back); affiliates never deals", [s.recent.map((l) => l.brand_name), s.old.map((l) => l.brand_name), s.likely.map((l) => l.brand_name)], [["A", "E"], ["B"], ["C"]]);

const web: CreatorWeb = { creator_id: "c", checked_at: iso(now - 2 * D), deep: { done: true, read: 300 }, searches: 2, web: "", read: 300, found: 2, deals: 1, single: 3, sites: [{ site: "a.com", url: "https://a.com/x", title: "" }, { site: "b.com", url: "https://b.com/y", title: "" }],
  likely: [
    { key: "lian-li.com", name: "Lian Li", domain: "lian-li.com", sources: [{ site: "sponsorradar.com", url: "https://sponsorradar.com/x", title: "", quote: "" }, { site: "meetsponsors.com", url: "https://meetsponsors.com/x", title: "", quote: "" }] },
    { key: "a.com", name: "A", domain: "a.com", sources: [{ site: "s1.com", url: "https://s1.com", title: "", quote: "" }, { site: "s2.com", url: "https://s2.com", title: "", quote: "" }] },
    { key: "solo.com", name: "Solo", domain: "solo.com", sources: [{ site: "s1.com", url: "https://s1.com", title: "", quote: "" }] },
  ] };
eq("web likely: only what their videos don't already show, and only with 2+ sites", webOnly(web, [proven]).map((w) => w.name), ["Lian Li"]);
eq("nothing checked yet → nothing", webOnly(null, []), []);
eq("checked line", checkedLine(web, now), "Checked 2 days ago · 300 older videos read · 2 web searches · 2 pages about them · 3 claims on one site only left out");
eq("video links only for real ids", [videoUrl("abcDEF12345"), videoUrl("javascript:x")], ["https://www.youtube.com/watch?v=abcDEF12345", ""]);

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all webDeals tests pass");
