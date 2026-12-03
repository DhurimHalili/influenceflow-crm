// Run: node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/peopleFinder.power.test.ts
import { mergeVet, emailGuesses, foldName, isExec, parsePasted, powerOf, rankPeople, regionOf, shortlist, splitName, worksElsewhere } from "./peopleFinder.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const p = (t: string) => powerOf(t).power;

eq("CMO holds the budget", p("Chief Marketing Officer"), "budget");
eq("Head of Influencer Marketing", p("Head of Influencer Marketing"), "budget");
eq("Director of Brand Partnerships", p("Director, Brand Partnerships"), "budget");
eq("VP Marketing", p("VP Marketing EMEA"), "budget");
eq("Co-founder", p("Co-Founder & CEO"), "budget");
eq("Influencer Marketing Manager decides", p("Influencer Marketing Manager"), "decides");
eq("Partnerships Lead decides", p("Creator Partnerships Lead"), "decides");
eq("Marketing Manager decides", p("Marketing Manager"), "decides");
eq("specialist runs it", p("Influencer Marketing Specialist"), "hands_on");
eq("social media executive runs it", p("Social Media Executive"), "hands_on");
eq("assistant passes you on", p("Executive Assistant to the CMO"), "routes");
eq("marketing coordinator passes you on", p("Marketing Coordinator"), "routes");
eq("intern passes you on", p("Influencer Marketing Intern"), "routes");
eq("associate director is not an assistant", p("Associate Director, Brand Marketing"), "budget");
eq("software engineer is outside", p("Senior Software Engineer"), "other");
eq("HR director is outside", p("Director of Human Resources"), "other");
eq("empty title", p(""), "other");

eq("split simple", splitName("Jane Doe"), { first: "Jane", middle: [], last: "Doe" });
eq("split middle", splitName("Jane Marie Doe"), { first: "Jane", middle: ["Marie"], last: "Doe" });
eq("split particles", splitName("Jan Pieter van der Berg"), { first: "Jan", middle: ["Pieter"], last: "van der Berg" });
eq("split drops titles", splitName("Dr. Anna Schmidt, PhD"), { first: "Anna", middle: [], last: "Schmidt" });
eq("fold accents", foldName("José Müller-Øster"), "jose muller-oster");

const g = emailGuesses({ first: "Jane", middle: ["Marie"], last: "Doe" }, "logitech.com", "{first}.{last}");
eq("pattern first", g[0], "jane.doe@logitech.com");
eq("middle name tried with the pattern", g.includes("jane.mariedoe@logitech.com"), true);
eq("common patterns after", g.includes("jdoe@logitech.com"), true);
const h = emailGuesses({ first: "Jan", last: "van der Berg" }, "example.nl", "{first}.{last}");
eq("particle surname glued", h[0], "jan.vanderberg@example.nl");
eq("particle surname without particles", h.includes("jan.berg@example.nl"), true);
const k = emailGuesses({ first: "Ana", last: "García-López" }, "brand.es", "{f}{last}");
eq("double surname, pattern f+last", k[0], "agarcialopez@brand.es");
eq("double surname hyphen kept", k.includes("agarcia-lopez@brand.es"), true);
eq("no domain → nothing", emailGuesses({ first: "A", last: "B" }, "", ""), []);
eq("max 8", emailGuesses({ first: "Jane", middle: ["Ann", "Lee"], last: "Smith-Jones" }, "x.com", "{first}.{last}").length <= 8, true);

eq("NAM is regional", regionOf("NAM Influencer Marketing Lead"), "North America");
eq("EMEA head is regional", regionOf("Head of Marketing, EMEA"), "EMEA");
eq("DACH", regionOf("Influencer Marketing Manager DACH"), "DACH");
eq("global is not regional", regionOf("Global Head of Influencer Marketing"), "");
eq("plain title not regional", regionOf("Head of Brand Partnerships"), "");
eq("CEO is an exec", isExec("Co-Founder & CEO"), true);
eq("CMO is not the company exec", isExec("Chief Marketing Officer"), false);

const team = rankPeople([
  { title: "CEO" }, { title: "Head of Influencer Marketing" }, { title: "NAM Influencer Marketing Lead" }, { title: "Marketing Coordinator" }, { title: "Influencer Marketing Manager" }, { title: "Software Engineer" },
], ["Influencer marketing", "Marketing", "Founder"]);
const big = shortlist(team, 5000);
eq("big company: marketing head first, CEO after", big.top.map((p) => p.title), ["Head of Influencer Marketing", "Influencer Marketing Manager", "CEO"]);
eq("big company: regional lead is a backup", big.regional.map((p) => p.title), ["NAM Influencer Marketing Lead"]);
const small = shortlist(team, 12);
eq("small company: the CEO first", small.top[0].title, "CEO");
eq("assistants and engineers never shortlisted", [...big.top, ...big.regional].some((p) => /Coordinator|Engineer/.test(p.title)), false);

const li = `Jane Doe
Jane Doe
· 2nd
Head of Influencer Marketing at Logitech
Lausanne, Vaud, Switzerland
Connect
Mark Lee
3rd+
NAM Creator Partnerships Lead
San Francisco Bay Area
Message
12 mutual connections
Ann-Marie O'Neil
Marketing Coordinator at Logitech
Follow`;
eq("LinkedIn paste", parsePasted(li, "Logitech"), [
  { name: "Jane Doe", title: "Head of Influencer Marketing", location: "Lausanne, Vaud, Switzerland" },
  { name: "Mark Lee", title: "NAM Creator Partnerships Lead", location: "San Francisco Bay Area" },
  { name: "Ann-Marie O'Neil", title: "Marketing Coordinator", location: "" },
]);
const ap = "Jane Doe\tHead of Influencer Marketing\tLogitech\tLausanne, Switzerland\nKai\tMüller\tVP Marketing\tLogitech\tBerlin, Germany";
eq("Apollo / table paste", parsePasted(ap, "Logitech"), [
  { name: "Jane Doe", title: "Head of Influencer Marketing", location: "Lausanne, Switzerland" },
  { name: "Kai Müller", title: "VP Marketing", location: "Berlin, Germany" },
]);
eq("junk only → nothing", parsePasted("Connect\nMessage\n· 2nd\n500+ connections"), []);

// EaseUS, Dec 1 2026 (owner compared the CRM with a hand-made Gemini list)
eq("CEO of another company is not theirs", powerOf("CEO @WritingHives | SEO Content Writer", "EaseUS").power, "other");
eq("why names the other company", powerOf("CEO [at]WritingHives", "EaseUS").why, "Works at WritingHives, not EaseUS");
eq("their own company is fine", worksElsewhere("Growth & Marketing Manager at EaseUS", "EaseUS Software"), "");
eq("SEO is not a YouTube deal", powerOf("Search Engine Optimization Specialist", "EaseUS").power, "other");
eq("editors are not", powerOf("Senior Editor", "EaseUS").power, "other");
eq("channel sales is not", powerOf("Channel Sales Manager", "EaseUS").power, "other");
eq("marketer runs it, doesn't decide", powerOf("Marketer", "EaseUS").power, "hands_on");
eq("business development manager decides", powerOf("Business Development Manager", "EaseUS").power, "decides");
eq("partnership manager decides", powerOf("Partnership Manager at EaseUS - Global Digital Software", "EaseUS").power, "decides");
eq("affiliate marketing manager decides", powerOf("Affiliate Marketing Manager", "EaseUS").power, "decides");
eq("social media marketing manager decides", powerOf("Social Media Marketing Manager", "EaseUS").power, "decides");
eq("marketing director holds the budget", powerOf("Marketing Director", "EaseUS").power, "budget");
eq("Apollo header row is not a person", parsePasted("Name\tJob title\tCompany\nJulie Zhu\tGrowth & Marketing Manager\tEaseUS\tChengdu, China").map((p) => p.name), ["Julie Zhu"]);

eq("a partnerships desk with no rank decides", powerOf("Global Business Development & Partnerships", "EaseUS").power, "decides");
eq("an influencer specialist runs it day to day", powerOf("Influencer Marketing Specialist", "EaseUS").power, "hands_on");
const apollo = parsePasted(["Dolly W------", "Marketing Director", "EaseUS Software", "Access email", "Click to run", "Excellent", "56", "Los Angeles, California", "88", "Information Technology & Services", "Computer Software", "+37", "Easeus Software", "Affiliate Marketing Manager", "EaseUS Software", "Fair", "37", "China", "Judy Luo", "Global Business Development & Partnerships", "EaseUS Software", "Good", "43", "Chengdu, China", "Jane Doe, MBA", "Head of Brand", "Berlin, Germany"].join("\n"), "EaseUS Software");
eq("a copied Apollo page: people only, with places", apollo.map((p) => `${p.name}|${p.location}`), ["Dolly W------|Los Angeles, California", "Judy Luo|Chengdu, China", "Jane Doe|Berlin, Germany"]);

// UPERFECT, Dec 2 2026: a LinkedIn page with hidden "LinkedIn Member" rows made a fake "Based profile" person
const uper = parsePasted(`Fredrick Olayemi’s profile picture
Fredrick Olayemi
· 2nd
🚀 Digital Marketer | Affiliate Expert | Project Manager
Benjamin is a mutual connection
Connect
Edward Lau’s profile picture
Edward Lau
· 3rd
UPERFECT - Overseas Sales Director
Based on your profile
Message
LinkedIn Member
Sales Manager | UPERFECT | Global Distribution & Business Development
LinkedIn Member
Comedian
LinkedIn Member
Manager at UPERFECT
David R------
Manager
UPERFECT
Access email
Access Mobile
Click to run
Not a fit
20
West Covina, California`, "UPERFECT");
eq("UPERFECT paste: no hidden members, no 'Based profile', titles stay with their owner", uper.map((p) => `${p.name}|${p.title}`), ["Fredrick Olayemi|🚀 Digital Marketer | Affiliate Expert | Project Manager", "Edward Lau|UPERFECT - Overseas Sales Director", "David R------|Manager"]);
eq("sales + business development is not a creator buyer", powerOf("Sales Manager | UPERFECT | Global Distribution & Business Development", "UPERFECT").power, "other");
eq("overseas sales director is not", powerOf("UPERFECT - Overseas Sales Director", "UPERFECT").power, "other");
eq("partnerships in sales still counts", powerOf("Sales & Creator Partnerships Manager", "UPERFECT").power, "decides");

// onX with Granit, Dec 2 2026: weak titles were stored as decision makers
const onx = (t: string) => powerOf(t, "Onxmaps").power;
eq("advisor to the CEO is not", onx("Advisor to the CEO"), "other");
eq("coach / former COO is not", onx("Executive Coach | Former COO | Trusted Strategic Thought Partner"), "other");
eq("fractional CMO is not", onx("Digital Marketing Executive, Fractional CMO ➔ D2C/B2C/B2B"), "other");
eq("growth engineering is not", onx("Head of Growth Engineering"), "other");
eq("product owner is not a company owner", onx("Pragmatic, self-motivated, and hands-on agile product owner"), "other");
eq("accounting lead with a side 'President'", onx("Technical Accounting Lead @ onX | President, MSCPA Bozeman Chapter"), "other");
eq("recruiter's 'talent' is not creators", onx("Senior Manager, Recruiting at onX | Talent Acquisition Leader"), "other");
eq("a creator who makes videos is not who books them", onx("Off-Road Adventure Creator | onX Offroad Verified Trail Contributor"), "other");
eq("marketing automation runs ops", onx("Marketing Automation Manager"), "hands_on");
eq("Head of Brand, Nike alum still holds the budget", onx("Head of Brand at onX, Nike alum"), "budget");
eq("Program Manager | Community Manager → the community job", onx("Program Manager | Community Manager | Social Media Management"), "decides");
eq("head of influencer still the budget", onx("Head of Influencer Marketing"), "budget");
eq("a stored 'budget' for an advisor gives way", rankPeople([{ title: "Advisor to the CEO", power: "budget" }], ["Marketing"], "Onxmaps")[0].clout, "other");
eq("glued '@Company' and the next name come off a pasted title", parsePasted("Oliver Cheng\nManager of Hunt Marketing@onXmaps, Inc.Angella Lucisano", "Onxmaps")[0]?.title, "Manager of Hunt Marketing");

// The web's word (mergeVet): guarded so the AI can't invent a decision maker
const ev = "Julie Zhu - Head of Growth Marketing - EaseUS Software | LinkedIn · Chengdu";
eq("profile title wins over the stale one", mergeVet({ title: "Growth & Marketing Manager" }, "EaseUS", { title: "Head of Growth Marketing", evidence: ev }).power, "budget");
eq("AI title only when it's in the evidence", mergeVet({ title: "Marketing" }, "EaseUS", { evidence: ev }, { title_now: "Chief Marketing Officer", power: "budget" }).title, "Marketing");
eq("AI title from the evidence is taken", mergeVet({ title: "Marketing" }, "EaseUS", { evidence: ev }, { title_now: "Head of Growth Marketing" }).title, "Head of Growth Marketing");
eq("their profile names another company", mergeVet({ title: "Marketing Manager" }, "EaseUS", { elsewhere: "WritingHives", evidence: "x" }).power, "other");
eq("AI 'elsewhere' needs evidence", mergeVet({ title: "Marketing Manager" }, "EaseUS", { evidence: "" }, { at_company: "no" }).power, "decides");
eq("AI 'elsewhere' with evidence", mergeVet({ title: "Marketing Manager" }, "EaseUS", { evidence: "Jane Doe - Growth at Acme" }, { at_company: "no", why: "Now at Acme" }).power, "other");
eq("marketer can't jump to decides", mergeVet({ title: "Marketer" }, "EaseUS", {}, { power: "decides" }).power, "hands_on");
eq("assistant never moves up", mergeVet({ title: "Marketing Assistant" }, "EaseUS", {}, { power: "hands_on" }).power, "routes");
eq("SEO never moves up", mergeVet({ title: "SEO Specialist" }, "EaseUS", {}, { power: "hands_on" }).power, "other");
eq("VP keeps the budget", mergeVet({ title: "VP Marketing" }, "EaseUS", {}, { power: "decides" }).power, "budget");
eq("manager may move down one step", mergeVet({ title: "Marketing Manager" }, "EaseUS", {}, { power: "hands_on", why: "Runs SEO campaigns per the web" }).power, "hands_on");
eq("never two steps", mergeVet({ title: "Head of Brand" }, "EaseUS", {}, { power: "hands_on" }).power, "budget");
eq("manager may move up to budget? no", mergeVet({ title: "Partnership Manager" }, "EaseUS", {}, { power: "budget" }).power, "decides");

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all people-power tests pass");
