// node --experimental-strip-types supabase/functions/_shared/webDeals.test.ts
// Owner, Dec 2026: deals found on the web — Likely only when it's backed up; never a lone or AI-only claim.
import { aboutCreator, claimsFrom, judgeClaims, queriesFor, siteOf, videoIdsIn, type WebClaim } from "./webDeals.ts";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};

const known = [{ key: "lian-li.com", name: "Lian Li", domain: "lian-li.com" }, { key: "gigabyte.com", name: "Gigabyte", domain: "gigabyte.com" }, { key: "ebuyer.com", name: "Ebuyer", domain: "ebuyer.com" }];
const names = ["GeekaWhat", "geekawhat"];

eq("video ids from links (watch, youtu.be, shorts, &amp;)", videoIdsIn('<a href="https://www.youtube.com/watch?feature=share&amp;v=abcDEF12345">x</a> https://youtu.be/ZZZZZZZZZZZ https://youtube.com/shorts/aaaaaaaaaaa'), ["abcDEF12345", "ZZZZZZZZZZZ", "aaaaaaaaaaa"]);
eq("site of a page", [siteOf("https://www.sponsorradar.com/c/geekawhat"), siteOf("not a url")], ["sponsorradar.com", ""]);
eq("a page must be about them", [aboutCreator({ url: "", title: "GeekaWhat sponsors", text: "" }, names), aboutCreator({ url: "", title: "Top PC channels", text: "Linus, JayzTwoCents" }, names)], [true, false]);

const tracker = { url: "https://www.sponsorradar.com/c/geekawhat", title: "GeekaWhat Sponsors & Brand Deals", text: "GeekaWhat was sponsored by Lian Li on Sep 30, 2026 for the Vision M build. Sponsored by Ebuyer in 2022." };
const c1 = claimsFrom(tracker, names, known);
eq("a tracker page: brands next to sponsor words", c1.map((c) => [c.name, c.source.site]), [["Lian Li", "sponsorradar.com"], ["Ebuyer", "sponsorradar.com"]]);
eq("…with the exact sentence as the quote", c1[0].source.quote, "GeekaWhat was sponsored by Lian Li on Sep 30, 2026 for the Vision M build.");
eq("a brand named without sponsor words isn't a claim", claimsFrom({ url: "https://pcnews.com/a", title: "GeekaWhat review", text: "GeekaWhat built a PC in a Lian Li case." }, names, known), []);
eq("'not sponsored' is never a claim", claimsFrom({ url: "https://pcnews.com/b", title: "GeekaWhat", text: "This GeekaWhat video is not sponsored by Gigabyte." }, names, known), []);
eq("unknown names never count (only real brands)", claimsFrom({ url: "https://x.com.au/a", title: "GeekaWhat", text: "GeekaWhat sponsored by Blorptastic" }, names, known), []);
eq("YouTube and social pages aren't sources (videos are checked, not believed)", claimsFrom({ url: "https://www.youtube.com/watch?v=abcDEF12345", title: "GeekaWhat build", text: "Sponsored by Lian Li" }, names, known), []);
eq("a page about someone else doesn't count", claimsFrom({ url: "https://sponsorradar.com/c/other", title: "OtherChannel sponsors", text: "Sponsored by Lian Li" }, names, known), []);

const second = claimsFrom({ url: "https://meetsponsors.com/creator/geekawhat", title: "GeekaWhat — sponsors", text: "Lian Li sponsorship: Special thanks to Lian Li for sponsoring today's video!" }, names, known);
const aiOnly = claimsFrom({ url: "https://sponsorgap.com/geekawhat", title: "GeekaWhat", text: "AI Detected Sponsorship: Gigabyte. Sponsored by Gigabyte." }, names, known);
const aiAgain = claimsFrom({ url: "https://othergap.io/geekawhat", title: "GeekaWhat", text: "Sponsored by Gigabyte (AI detected)." }, names, known);
const all: WebClaim[] = [...c1, ...second, ...aiOnly, ...aiAgain];
const j = judgeClaims(all);
eq("2 different sites agree → Likely, with both sources", j.likely.map((l) => [l.name, l.sources.map((s) => s.site)]), [["Lian Li", ["sponsorradar.com", "meetsponsors.com"]]]);
eq("one site only, or AI-detected pages only → left out (counted)", j.single, 2);
eq("a brand already on file from their videos isn't repeated", judgeClaims(all, new Set(["lian-li.com"])).likely, []);
eq("the same site twice is still one source", judgeClaims([...c1, ...claimsFrom({ ...tracker, url: "https://sponsorradar.com/c/geekawhat?page=2" }, names, known)]).likely, []);

eq("two searches per creator", queriesFor('Geeka"What').length, 2);
eq("…none without a name", queriesFor(" "), []);

// Linear on hostile pages.
const t0 = Date.now();
claimsFrom({ url: "https://a.com/x", title: "GeekaWhat", text: ("sponsored by ".repeat(2000) + "a".repeat(5000)) }, names, known);
videoIdsIn("https://youtube.com/watch?" + "a=b&".repeat(50000));
eq("hostile pages read fast", Date.now() - t0 < 1500, true);

if (failed) { console.log(`${failed} failed`); throw new Error("webDeals tests failed"); }
console.log("all webDeals tests passed");
