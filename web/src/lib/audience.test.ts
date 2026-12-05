// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/audience.test.ts
import { ageLabel, applyNextLive, approveKit, askOf, autoApply, cleanAudience, compareAudience, currentAudience, declineKit, emptyAudience, mergePaste, parseAudience, readNumber, removeMine, restoreMine, reviewOf, saveManual, wantTheirs } from "./audience.ts";
import type { AudienceSnapshot, CreatorAudience } from "../types";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};
const yes = (name: string, cond: boolean, info?: unknown) => { if (!cond) fail++; console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : ` ${JSON.stringify(info)}`}`); };

const kit = (id: string, us: number, at = "2026-12-01T10:00:00Z"): AudienceSnapshot => ({ top_countries: [{ country: "United States", pct: us }], age_ranges: [{ range: "18–24", pct: 40 }], gender_female_pct: 30, avg_views: 50000, followers: [], engagement_rate: 4.2, at, file_id: id, filename: "kit.pdf", kind: "media_kit" });
const mine = { ...emptyAudience(), top_countries: [{ country: "Germany", pct: 55 }], avg_views: 12000 };

// ---- clean ----
eq("clean: rows merged, clamped, sorted; empty dropped", cleanAudience({ ...emptyAudience(), top_countries: [{ country: "usa", pct: 20 }, { country: "Germany", pct: 50 }, { country: "United States", pct: 15.555 }, { country: "", pct: 9 }, { country: "France", pct: 0 }], age_ranges: [{ range: "25 - 34", pct: 30 }, { range: "18-24", pct: 140 }] }).top_countries, [{ country: "Germany", pct: 50 }, { country: "United States", pct: 35.56 }]);
eq("clean: ages youngest first, 100 max", cleanAudience({ ...emptyAudience(), age_ranges: [{ range: "25 - 34", pct: 30 }, { range: "18-24", pct: 140 }] }).age_ranges, [{ range: "18–24", pct: 100 }, { range: "25–34", pct: 30 }]);
eq("clean: no markup survives", cleanAudience({ ...emptyAudience(), followers: [{ platform: "<b>YouTube</b>", count: 1000.4 }] }).followers, [{ platform: "bYouTube/b", count: 1000 }]);
eq("clean: male kept only when it isn't 100 − female", [cleanAudience({ ...emptyAudience(), gender_female_pct: 40, gender_male_pct: 60 }).gender_male_pct, cleanAudience({ ...emptyAudience(), gender_female_pct: 40, gender_male_pct: 55 }).gender_male_pct], [undefined, 55]);
eq("age labels", ["18-24", "18 to 24", "65 +", "13–17"].map(ageLabel), ["18–24", "18–24", "65+", "13–17"]);
eq("numbers", [readNumber("1.2", "M"), readNumber("45,300"), readNumber("4,5"), readNumber("12.500"), readNumber("980", "k")], [1200000, 45300, 4.5, 12500, 980000]);

// ---- paste ----
const studio = parseAudience(`Top geographies
United States
42.1%
United Kingdom
12.4%
Germany
6.3%
Age
18-24
35.2%
25-34
40.1%
Gender
Female
22.6%
Male
77.4%
Average view duration 3:45`);
eq("paste: YouTube Studio (label and % on separate lines)", studio.draft.top_countries, [{ country: "United States", pct: 42.1 }, { country: "United Kingdom", pct: 12.4 }, { country: "Germany", pct: 6.3 }]);
eq("paste: ages", studio.draft.age_ranges, [{ range: "18–24", pct: 35.2 }, { range: "25–34", pct: 40.1 }]);
eq("paste: gender, male implied", [studio.draft.gender_female_pct, studio.draft.gender_male_pct], [22.6, undefined]);
eq("paste: view duration isn't avg views", studio.draft.avg_views, 0);
const kitText = parseAudience("Avg views: 85K · Engagement rate 6.1% · 120K subscribers · TikTok followers 1.2M\nUSA 51%, UK 14%, Canada 9%\nWomen 61%  Men 39%");
eq("paste: one-line kit", { c: kitText.draft.top_countries.map((c) => c.country), v: kitText.draft.avg_views, er: kitText.draft.engagement_rate, f: kitText.draft.followers, g: kitText.draft.gender_female_pct }, { c: ["United States", "United Kingdom", "Canada"], v: 85000, er: 6.1, f: [{ platform: "YouTube", count: 120000 }, { platform: "TikTok", count: 1200000 }], g: 61 });
eq("paste: nothing useful", parseAudience("Hi! Thanks for reaching out, rates attached.").found, { countries: 0, ages: 0, gender: false, views: false, engagement: false, followers: 0 });
eq("paste only replaces what it had", mergePaste(mine, parseAudience("Female 70%")).top_countries, mine.top_countries);

// ---- the yes / no flow ----
let a: CreatorAudience = { verified: kit("k1", 40) };
eq("no numbers of yours: the kit is used", currentAudience(a)?.source, "verified");
a = saveManual(a, mine, "verified", "2026-12-02T00:00:00Z");
eq("yours win", [currentAudience(a)?.source, currentAudience(a)?.snap.top_countries[0].country], ["manual", "Germany"]);
eq("the kit you started from never asks", reviewOf(a), null);
a = { ...a, verified: kit("k2", 61, "2026-12-04T00:00:00Z") };
eq("a newer kit asks", askOf(a)?.key, "f:k2");
const no = declineKit(a);
eq("no: not asked again, yours stay", [askOf(no), reviewOf(no)?.declined, currentAudience(no)?.source], [null, true, "manual"]);
const sameKitAgain = { ...no, verified: { ...kit("k2", 61, "2026-12-04T00:00:00Z") } };
eq("the same kit read again still doesn't ask", askOf(sameKitAgain), null);
const okd = approveKit(a, "2026-12-05T00:00:00Z");
eq("yes: their kit is used, yours kept to bring back", [currentAudience(okd)?.source, okd.replaced?.top_countries[0].country, askOf(okd)], ["verified", "Germany", null]);
const back = restoreMine(okd);
eq("bring mine back: yours again, that kit doesn't ask again", [currentAudience(back)?.source, askOf(back), back.replaced], ["manual", null, undefined]);
eq("remove mine is undo-able", currentAudience(restoreMine(removeMine(back)))?.source, "manual");

// ---- Check emails / Add file ----
const asked = wantTheirs(no, "2026-12-05T10:00:00Z");
eq("asked after saying no: that kit comes in without a question", currentAudience(autoApply(asked, Date.parse("2026-12-05T10:01:00Z"))!)?.source, "verified");
eq("while asked, the popup stays quiet", askOf(wantTheirs(a, new Date().toISOString())), null);
yes("asked expires after 14 days", !applyNextLive(asked, Date.parse("2026-12-20T10:00:00Z")));
const fresh = wantTheirs(back, "2026-12-05T10:00:00Z");
eq("asked, nothing new yet: nothing changes", autoApply(fresh, Date.parse("2026-12-05T10:01:00Z")), null);
const arrives = { ...fresh, verified: kit("k3", 70, "2026-12-06T00:00:00Z") };
const applied = autoApply(arrives, Date.parse("2026-12-06T01:00:00Z"))!;
eq("asked, then a new kit: replaces yours, flag cleared", [currentAudience(applied)?.snap.file_id, applied.apply_next, !!applied.replaced], ["k3", undefined, true]);
eq("saving yours clears the ask", saveManual(arrives, mine).apply_next, undefined);

// ---- compare ----
eq("compare shows only what differs", compareAudience(mine, kit("k9", 40)).map((r) => r.label), ["Top country", "Avg views", "Engagement", "Female", "Biggest age group"]);

if (fail) { console.log(`\n${fail} failed`); process.exit(1); }
console.log("\nall passed");
