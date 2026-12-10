// Run: deno run --no-check -A supabase/functions/gmail-sync/intel.test.ts
import { imageSize, looksLikeScreenshot } from "./intel.ts";
import { storedReading } from "../_shared/ai.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};
const png = (w: number, h: number) => { const b = new Uint8Array(40); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b; };
const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0), 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const webpX = (w: number, h: number) => { const b = new Uint8Array(32); b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58]); b[24] = (w - 1) & 255; b[25] = ((w - 1) >> 8) & 255; b[26] = ((w - 1) >> 16) & 255; b[27] = (h - 1) & 255; b[28] = ((h - 1) >> 8) & 255; b[29] = ((h - 1) >> 16) & 255; return b; };

eq("png size", imageSize(png(2000, 981)), { w: 2000, h: 981 });
eq("jpeg size (after an APP0 block)", imageSize(jpeg(1600, 900)), { w: 1600, h: 900 });
eq("webp size", imageSize(webpX(2000, 984)), { w: 2000, h: 984 });
eq("not an image", imageSize(new TextEncoder().encode("%PDF-1.7 hello")), null);
// Ancient Gameplays pasted four YouTube Studio screenshots (≈2000 × 980) into the email body.
eq("a pasted Studio screenshot is kept", looksLikeScreenshot({ w: 2000, h: 981 }), true);
eq("a signature logo is not", looksLikeScreenshot({ w: 200, h: 80 }), false);
eq("a thin signature banner is not", looksLikeScreenshot({ w: 600, h: 90 }), false);
eq("a very wide strip is not", looksLikeScreenshot({ w: 2400, h: 300 }), false);
eq("unknown size is not", looksLikeScreenshot(null), false);

// A reading saved earlier, applied again by "It's theirs" / the owner re-check (no AI): same checks as a fresh one.
const saved = { rates: [], audience: { topCountries: [{ country: "United States", pct: 52 }, { country: "United Kingdom", pct: 10 }], ageRanges: [], genderFemalePct: 0, genderMalePct: 0, avgViews: 0, followers: [], engagementRate: 0 }, name_seen: "More Reaxtion", summary: "YouTube Studio age distribution." };
const back = storedReading("stats_screenshot", saved, "Belongs to someone else (More Reaxtion)");
eq("saved reading: countries back", back?.audience.topCountries, [{ country: "United States", pct: 52 }, { country: "United Kingdom", pct: 10 }]);
eq("saved reading: the AI's old 'no' comes from the verdict", back?.belongs, "no");
eq("saved reading: name kept", back?.nameSeen, "More Reaxtion");
eq("saved reading: shares over 100 % still dropped", storedReading("stats_screenshot", { audience: { topCountries: [{ country: "US", pct: 80 }, { country: "UK", pct: 40 }] } })?.audience.topCountries, []);
eq("saved reading: instructions aimed at software stay unused", storedReading("media_kit", saved, "Not used: the file contained instructions aimed at software")?.suspicious, true);
eq("not a kit → nothing to apply", storedReading("other", saved), null);
eq("never read → nothing to apply", storedReading("stats_screenshot", null), null);

if (fail) { console.log(`${fail} failed`); Deno.exit(1); } else console.log("all intel tests pass");
