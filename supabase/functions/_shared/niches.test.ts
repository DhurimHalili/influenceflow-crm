// node --experimental-strip-types supabase/functions/_shared/niches.test.ts
import { classifyVideo, NICHES, readNiche } from "./niches.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fail++; console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } else console.log(`ok   ${name}`);
};
const v = (...titles: string[]) => titles.map((title) => ({ title }));
const label = (r: ReturnType<typeof readNiche>) => [r.niche, r.subNiche, r.avoid].filter(Boolean).join(" · ");

// ---- one focus → the sub-niche ----
eq("handheld channel = Tech · Handhelds", label(readNiche({ videos: v(
  "Steam Deck OLED: 1 year later", "ROG Ally X vs Legion Go S", "Cyberpunk 2077 on Steam Deck – 40fps settings", "MSI Claw 8 AI+ review",
  "The BEST handheld of 2026", "Elden Ring on ROG Ally X", "AYANEO 3 hands-on", "Legion Go 2 is here", "GTA 6 on Steam Deck?", "My handheld collection",
  "Switch 2 vs Steam Deck", "Retroid Pocket 5 review") })), "Tech · Handhelds");
eq("gaming PCs + gaming laptops = Tech · Gaming hardware", label(readNiche({ videos: v(
  "$800 gaming PC build 2026", "RTX 5070 Ti benchmarks", "ROG Zephyrus G16 review", "Building a white ITX build", "Best gaming laptop under $1500",
  "Legion Pro 7i vs Alienware 16", "Ryzen 7 9800X3D vs Core Ultra 9", "Upgrading my dream PC", "Razer Blade 16 2026", "Prebuilt vs custom pc") })), "Tech · Gaming hardware");
eq("laptops + mini PCs = Tech · Computers (group)", label(readNiche({ videos: v(
  "ThinkPad X1 Carbon review", "Beelink SER9 mini PC", "Best laptops for students", "Minisforum MS-A2 home server", "Zenbook S14 vs XPS 13",
  "Mac mini M4 as a desktop", "Chromebook Plus review", "GMKtec K11 mini pc") })), "Tech · Computers");
eq("everything tech = Tech, broad", label(readNiche({ videos: v(
  "iPhone 17 Pro review", "Best mechanical keyboard 2026", "Sony WH-1000XM6 headphones", "ThinkPad review", "Steam Deck tips", "Smart home tour",
  "Galaxy S26 Ultra camera test", "RTX 5090 benchmark", "ChatGPT tips", "Best monitor for coding") })), "Tech");

// ---- outdoors ----
eq("camping & bushcraft = Outdoors & survival · Camping & bushcraft", label(readNiche({ videos: v(
  "Solo camping in heavy rain", "Building a debris shelter with only a knife", "Winter camping in a hot tent", "3 days bushcraft camp", "Ferro rod fire starting tips",
  "Hammock camping in the forest", "Survive 72 hours in the wilderness", "Car camping in a snow storm", "Primitive skills: fire by friction") })), "Outdoors & survival · Camping & bushcraft");
eq("fishing channel = Outdoors & survival · Fishing", label(readNiche({ videos: v(
  "Bass fishing with topwater lures", "Catch and release carp session", "Fly fishing for trout", "Ice fishing for pike", "Best baitcaster under $100", "Kayak fishing for redfish") })), "Outdoors & survival · Fishing");

// ---- halal filter ----
eq("a music channel gets no niche, only a note", label(readNiche({ videos: v("Official Music Video", "Song cover (acoustic)", "My new album is out", "Piano cover of a hit", "Lyric video", "Remix", "Q&A") })), "Music");
eq("a gym channel gets no niche, only a note", label(readNiche({ videos: v("Leg day workout", "Push pull legs split", "Bulking diet", "Bench press form", "Gym vlog", "Calisthenics routine") })), "Gym & bodybuilding");
eq("a Lenovo Yoga laptop is not gym", classifyVideo("Lenovo Yoga Slim 7x review").map((h) => h.sub), ["laptops"]);

// ---- halal niches ----
eq("Islam & faith · Quran", label(readNiche({ videos: v("Surah Al-Kahf beautiful recitation", "Learn tajweed lesson 4", "Tafsir of Surah Yasin", "Quran recitation for sleep", "Hifz journey day 30") })), "Islam & faith · Quran & recitation");
eq("halal food channel", label(readNiche({ videos: v("Best halal burgers in London", "Halal street food tour Istanbul", "Halal steak spots NYC", "Trying halal fried chicken", "Zabiha meat explained") })), "Food & cooking · Halal food");
eq("'halal or haram' is a question, not food", classifyVideo("Is music halal or haram?").map((h) => h.sub), ["fiqh"]);

// ---- games: hardware beats game names, games spread = Gaming ----
eq("a game on a handheld is a handheld video", classifyVideo("Elden Ring on Steam Deck OLED").map((h) => h.sub), ["handhelds"]);
eq("Minecraft channel", label(readNiche({ videos: v("Minecraft hardcore day 100", "Hypixel bedwars", "Minecraft but…", "Redstone tutorial", "Minecraft skyblock ep 5") })), "Gaming · Minecraft");
eq("many games = Gaming", label(readNiche({ videos: v("Elden Ring boss guide", "Minecraft survival", "Fortnite new season", "GTA 6 trailer reaction", "Valorant ranked", "Stardew Valley farm tour", "Hollow Knight 112%") })), "Gaming");

// ---- other deep niches ----
eq("cars: detailing", label(readNiche({ videos: v("Detailing the dirtiest car", "Ceramic coating a Tesla", "Paint correction on black paint", "Interior cleaning hacks", "Deep clean of a hoarder car") })), "Cars · Detailing & car care");
eq("woodworking", label(readNiche({ videos: v("Building a walnut desk", "Woodworking joinery basics", "Epoxy river table", "Lathe bowl turning", "Carpentry tips") })), "DIY & home · Woodworking");
eq("mix is kept for the screen", readNiche({ videos: v("Steam Deck review", "ROG Ally review", "Steam Deck tips", "Legion Go review", "ThinkPad review") }).mix[0].label, "Handhelds");

// ---- the list itself ----
const keys = NICHES.flatMap((n) => n.subs.map((s) => `${n.key}.${s.key}`));
eq("no duplicate sub keys", keys.length, new Set(keys).size);
eq("no music or gym niche", NICHES.some((n) => /music|gym|fitness/i.test(n.label)), false);
console.log(`${NICHES.length} niches · ${keys.length} sub-niches`);

if (fail) { console.log(`\n${fail} failing`); (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1); }
else console.log("\nall niche tests pass");
