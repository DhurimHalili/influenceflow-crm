// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/smartImport.test.ts
import { BRAND_HEADERS, CREATOR_HEADERS } from "./exports.ts";
import { acceptValue, AI_FIX, aiQuestion, countryOf, dateOf, isCrmExport, layoutUnsure, mergeTabs, numberOf, planColumns, priorityWord, readable, readSheet, statusValues, statusWord, toCanonical, topRows, unreadValues } from "./smartImport.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

// Values
eq("numbers: k / M / thousands / decimals", ["1.2M", "120k", "1,234,567", "12 345", "2.35", "~50K views", "abc"].map(numberOf).map((n) => (Number.isNaN(n) ? "NaN" : n)), [1200000, 120000, 1234567, 12345, 2.35, 50000, "NaN"]);
eq("dates: ISO, US, day-first, words, Excel serial", [dateOf("2026-10-05"), dateOf("10/5/2026"), dateOf("25/10/2026"), dateOf("05/10/2026", true), dateOf("Oct 5, 2026"), dateOf("5 October 2026"), dateOf("46300"), dateOf("soon")], ["2026-10-05", "2026-10-05", "2026-10-25", "2026-10-05", "2026-10-05", "2026-10-05", "2026-10-05", ""]);
eq("countries: codes, aliases, flags, cities", [countryOf("US"), countryOf("usa"), countryOf("UK"), countryOf("🇩🇪 Germany"), countryOf("Berlin, Germany"), countryOf("Kosovo"), countryOf("Mars")], ["United States", "United States", "United Kingdom", "Germany", "Germany", "Kosovo", ""]);
eq("status words people actually use", ["Reached", "emailed ✉️", "Ghosted", "not interested", "In talks", "Signed!", "Won", "to contact", "Replied", "Waiting for reply", "pending"].map((w) => statusWord(w, "creator")), ["contacted", "contacted", "no_reply", "denied", "negotiating", "roster", "roster", "new", "replied", "contacted", "contacted"]);
eq("a won brand is Signed, not Roster", statusWord("closed won", "brand"), "signed");
eq("brand stages from sheet words", ["Interested", "warm", "Creators sent", "proposal sent", "Not interested", "Lost", "Deal signed", "In talks"].map((w) => statusWord(w, "brand")), ["interested", "interested", "interested", "interested", "denied", "denied", "signed", "negotiating"]);
eq("influencers never get brand stages", statusWord("interested", "creator"), "negotiating");
eq("priorities", ["High", "medium", "low", "🔥", "whatever"].map(priorityWord), ["urgent", "soon", "none", "urgent", ""]);

// A messy sheet: a title row, own column names, a section row, extras.
const raw = [
  ["My YouTubers 2026 — Q4 list", "", "", "", "", "", "", ""],
  ["", "", "", "", "", "", "", ""],
  ["Creator", "YT", "E-mail Address", "Subs", "Avg. Views (last 10)", "ER", "Stage", "Shoe size"],
  ["CONTACTED", "", "", "", "", "", "", ""],
  ["Maya Chen", "https://youtube.com/@maya", "Maya <maya@example.com>", "1.2M", "120k", "0.045", "", "42"],
  ["", "@theotech", "theo@example.com; mgmt@theo.co", "85k", "40,000", "0.031", "Reached", ""],
  ["Nora James", "https://www.instagram.com/nora", "nora@example.com", "12k", "9k", "0.02", "ghosted", ""],
  ["", "", "", "", "", "", "", ""],
];
const sheet = readSheet(raw, "creator");
eq("title rows skipped, header found", [sheet.headerRow, sheet.skippedTop], [2, 2]);
eq("empty and section rows aren't records", sheet.rows.length, 3);
eq("the section row labels the rows under it", sheet.sectionOf, ["CONTACTED", "CONTACTED", "CONTACTED"]);
const plan = planColumns(sheet, "creator");
eq("columns understood", plan.map((p) => p.field), ["name", "social:YouTube", "email", "followers", "avg_views", "engagement_rate", "status", "extra"]);
eq("a column with no field is kept in notes", plan[7].confidence, "none");
const statuses = statusValues(sheet, plan, "creator");
eq("status words: section + cells", statuses.map((s) => [s.raw, s.status]), [["CONTACTED", "contacted"], ["Reached", "contacted"], ["ghosted", "no_reply"]]);
const out = toCanonical(sheet, plan, "creator", {});
const col = (name: string) => out.header.indexOf(name);
const row = (i: number, name: string) => out.rows[i][col(name)];
eq("email pulled out of 'Name <email>'", row(0, "Email"), "maya@example.com");
eq("two emails in a cell → Email + Email 2", [row(1, "Email"), row(1, "Email 2")], ["theo@example.com", "mgmt@theo.co"]);
eq("views cleaned", [row(0, "Avg views"), row(1, "Avg views")], ["120000", "40000"]);
eq("engagement written as a fraction → percent", [row(0, "Engagement %"), row(1, "Engagement %")], ["4.5", "3.1"]);
eq("a bare YouTube @handle becomes a channel link", row(1, "Channel"), "https://www.youtube.com/@theotech");
eq("an Instagram link in the YouTube column goes to Instagram", [row(2, "Channel"), row(2, "Instagram")], ["", "https://www.instagram.com/nora"]);
eq("statuses from the cell, else the section", [row(0, "Status"), row(1, "Status"), row(2, "Status")], ["contacted", "contacted", "no_reply"]);
eq("missing name taken from the handle", [row(1, "Name"), out.guessedNames], ["theotech", 1]);
eq("subscribers and extras land in notes", row(0, "Notes"), "Subs: 1,200,000\nShoe size: 42");
eq("a status you pick wins", toCanonical(sheet, plan, "creator", { ghosted: "denied" }).rows[2][col("Status")], "denied");

// No header row at all: content alone.
const bare = readSheet([["Maya Chen", "maya@example.com", "https://youtube.com/@maya", "US"], ["Theo", "theo@example.com", "https://youtube.com/@theo", "Germany"]], "creator");
eq("headerless sheet read by contents", planColumns(bare, "creator").map((p) => p.field), ["name", "email", "social:YouTube", "country"]);

// Brands
const brands = readSheet([["Brand", "Website", "Contact", "POC", "Industry", "Status"], ["Nord Audio", "https://www.nordaudio.com/", "hello@nordaudio.com", "Jane Doe", "Audio", "pitched"], ["", "keychron.com", "sales@keychron.com", "", "Peripherals", "won"]], "brand");
const bp = planColumns(brands, "brand");
eq("brand columns", bp.map((p) => p.field), ["name", "domain", "email", "contact_name", "brand_type", "status"]);
const bo = toCanonical(brands, bp, "brand", {});
eq("brand domain cleaned, name from domain, won = signed", [bo.rows[0][bo.header.indexOf("Domain")], bo.rows[1][bo.header.indexOf("Company")], bo.rows[1][bo.header.indexOf("Status")]], ["nordaudio.com", "Keychron", "signed"]);

// The CRM's own export / weekly backup goes straight to the importer (every column by name).
eq("own export (influencers) is recognised", isCrmExport({ header: Object.values(CREATOR_HEADERS) }, "creator"), true);
eq("own export (brands) is recognised", isCrmExport({ header: Object.values(BRAND_HEADERS) }, "brand"), true);
eq("a random sheet is not", isCrmExport({ header: ["Name", "Email", "Subscribers", "Notes"] }, "creator"), false);
eq("a brand export is not an influencer one", isCrmExport({ header: Object.values(BRAND_HEADERS) }, "creator"), false);


// ---- The AI helper: header rows the rules miss, cells they can't read, one tab per stage ----
// A Spanish sheet: no synonym matches, so the rules see no header row.
const es = [
  ["Lista de creadores", "", "", ""],
  ["Nombre", "Correo", "Seguidores", "Ubicación"],
  ["Ana Ruiz", "ana@example.com", "1,2 mil", "Madrid"],
  ["Leo Paz", "leo@example.com", "45000", "CDMX"],
];
const esSheet = readSheet(es, "creator");
const esPlan = planColumns(esSheet, "creator");
eq("no header found → layout unsure", [esSheet.headerRow, layoutUnsure(esSheet, esPlan)], [-1, true]);
const q = aiQuestion(esSheet, esPlan, statusValues(esSheet, esPlan, "creator"), es);
eq("layout unsure → the first rows go along, emails masked", [q.top.length, q.top[2][1], q.topAt], [4, "<email>", [0, 1, 2, 3]]);
eq("layout unsure → every filled column is asked about", q.columns.length, 4);
const fixed = readSheet(es, "creator", { headerRow: 1 });
eq("the AI's header row is used", [fixed.headerRow, fixed.header, fixed.rows.length, fixed.skippedTop], [1, ["Nombre", "Correo", "Seguidores", "Ubicación"], 2, 1]);
eq("a header row out of range is ignored", readSheet(es, "creator", { headerRow: 40 }).headerRow, -1);
eq("topRows skips empty rows and keeps their row numbers", topRows([["a"], [], ["", ""], ["b"]]).at, [0, 3]);

// A one-cell title that holds a field word ("Creator-…") is never the header of a six-column sheet.
const de = [["Creator-Liste Q4 (intern)"], ["Wer", "Kontakt", "Kanal", "Abos", "Ort", "Phase"], ["Jonas", "jonas@example.com", "https://youtube.com/@j", "12 Tsd.", "München", "angeschrieben"], ["Mia", "mia@example.com", "https://youtube.com/@m", "80000", "Wien", "geantwortet"]];
const deSheet = readSheet(de, "creator");
eq("a title row is not the header", deSheet.headerRow, -1);
eq("…so the layout is unsure and the AI sees the first rows", [layoutUnsure(deSheet, planColumns(deSheet, "creator")), aiQuestion(deSheet, planColumns(deSheet, "creator"), [], de).top.length], [true, 4]);
eq("a plain English sheet is sure (no rows sent)", (() => { const sh = readSheet([["Name", "Email", "Channel", "Subscribers"], ["A", "a@example.com", "https://youtube.com/@a", "1000"]], "creator"); const pl = planColumns(sh, "creator"); return [layoutUnsure(sh, pl), aiQuestion(sh, pl, [], [["Name"]]).top.length]; })(), [false, 0]);
eq("a header that names one column of six is unsure", (() => { const sh = readSheet(de, "creator", { headerRow: 0 }); return layoutUnsure(sh, planColumns(sh, "creator")); })(), true);

// Cells the rules can't read are asked about — never ones with an email or phone in them.
const messy = readSheet([
  ["Name", "Email", "Followers", "Country", "Last contact", "Rate"],
  ["Maya", "maya@example.com", "1.2 mil", "Bay Area", "early Oct", "five hundred"],
  ["Bo", "bo@example.com", "1.2 mil", "USA", "2026-10-05", "$500"],
  ["Cy", "cy@example.com", "call +1 415 555 0100", "Germany", "Oct 5, 2026", "$900"],
], "creator");
const messyPlan = planColumns(messy, "creator");
eq("readable: what the rules can read", [readable("followers", "1.2M"), readable("followers", "1.2 mil"), readable("country", "Bay Area"), readable("country", "US"), readable("rate:video", "$500"), readable("rate:video", "five hundred"), readable("engagement_rate", "4,5 %"), readable("engagement_rate", "high")], [true, false, false, true, true, false, true, false]);
const unread = unreadValues(messy, messyPlan);
eq("unread cells: distinct, most rows first, no phone numbers", unread.map((u) => `${u.field}:${u.raw}×${u.count}`), ["followers:1.2 mil×2", "country:Bay Area×1", "date_contacted:early Oct×1", "rate:video:five hundred×1"]);
eq("acceptValue keeps only the CRM's own formats", [
  acceptValue("followers", "1200000"), acceptValue("followers", "1.2M"), acceptValue("country", "united states"), acceptValue("country", "Atlantis"),
  acceptValue("date_contacted", "2026-10-01"), acceptValue("date_contacted", "2026-02-30"), acceptValue("engagement_rate", "4.5"), acceptValue("engagement_rate", "450"),
  acceptValue("priority", "Urgent"), acceptValue("platform", "tiktok"), acceptValue("platform", "podcast"), acceptValue("rate:video", "500"), acceptValue("rate:video", "-5"), acceptValue("stars", "7"), acceptValue("notes", "x"),
], ["1200000", "", "United States", "", "2026-10-01", "", "4.5%", "", "urgent", "TikTok", "", "500", "", "", ""]);
const aiOut = toCanonical(messy, messyPlan, "creator", {}, { followers: { "1.2 mil": "1200000" }, country: { "Bay Area": "United States" }, "rate:video": { "five hundred": "500" } });
const aiCol = (h: string) => aiOut.header.indexOf(h);
eq("AI-read cells land in the right columns", [aiOut.rows[0][aiCol("Country")], aiOut.rows[0][aiCol("Rate: integrated")], aiOut.rows[0][aiCol("Notes")].includes("Followers: 1,200,000")], ["United States", "500", true]);
eq("…and are counted in the report", aiOut.fixes[AI_FIX], 4);
eq("without an AI answer the cell stays in notes, word for word", toCanonical(messy, messyPlan, "creator", {}).rows[0][aiCol("Notes")].includes("Rate: five hundred"), true);

// One tab per stage.
const tab = (rows: string[][]) => rows;
const merged = mergeTabs([
  { name: "Contacted", rows: tab([["Name", "Email", "Channel"], ["Ann", "ann@example.com", "https://youtube.com/@ann"]]) },
  { name: "Replied ✅", rows: tab([["Email", "Name", "Channel", "Notes"], ["bob@example.com", "Bob", "https://youtube.com/@bob", "likes us"], ["cat@example.com", "Cat", "https://youtube.com/@cat", ""]]) },
  { name: "Ideas", rows: tab([["Random"], ["stuff"]]) },
], "creator");
eq("status tabs merge: header union, names, count", [merged?.rows[0], merged?.names, merged?.count], [["Name", "Email", "Channel", "Notes"], ["Contacted", "Replied ✅"], 3]);
const ms = readSheet(merged!.rows, "creator");
const mp = planColumns(ms, "creator");
eq("merged rows keep their own tab's row numbers", merged?.rowAt, [0, 0, 2, 0, 2, 3]);
eq("each tab's rows take the tab's status, columns matched by name", [ms.rows.length, ms.sections, statusValues(ms, mp, "creator").map((s) => `${s.raw}=${s.status}×${s.count}`), ms.rows[1][0]], [3, 2, ["Replied ✅=replied×2", "Contacted=contacted×1"], "Bob"]);
eq("a status in the row beats the tab's", (() => { const m = mergeTabs([{ name: "Contacted", rows: [["Name", "Email", "Status"], ["Ann", "a@example.com", "Signed"]] }, { name: "Replied", rows: [["Name", "Email", "Status"], ["Bo", "b@example.com", ""]] }], "creator")!; const sh = readSheet(m.rows, "creator"); const pl = planColumns(sh, "creator"); return statusValues(sh, pl, "creator").map((s) => s.raw).sort(); })(), ["Replied", "Signed"]);
eq("one status tab is not a merge", mergeTabs([{ name: "Contacted", rows: [["Name", "Email", "Channel"], ["A", "a@example.com", "x"]] }, { name: "Sheet2", rows: [["Name"], ["B"]] }], "creator"), null);
eq("a single tab named like a status gives its rows that status", (() => { const sh = readSheet([["Name", "Email", "Channel"], ["Ann", "a@example.com", "https://youtube.com/@a"]], "creator", { tab: "Ghosted" }); return [sh.tabStatus, statusValues(sh, planColumns(sh, "creator"), "creator")[0]?.status]; })(), ["Ghosted", "no_reply"]);
eq("a tab not named like a status changes nothing", readSheet([["Name", "Email"], ["A", "a@example.com"]], "creator", { tab: "Sheet1" }).tabStatus, null);

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all smart import tests pass");
