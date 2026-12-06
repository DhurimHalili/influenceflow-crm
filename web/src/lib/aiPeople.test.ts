// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/aiPeople.test.ts
import { factsOnly, provenCovers, aiPrompt, linkedinFor, looksAi, readAiPeople, sameBrand, trimWords } from "./aiPeople.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };
const brand = { name: "Logitech", domain: "logitech.com" };

// ---- the prompt
const prompt = aiPrompt({ company: "Logitech", domain: "logitech.com", employees: 7000, saved: [{ name: "Mary Peppi", title: "Global Head of Community & Influencers", email: false }, { name: "Ken Ito", title: "Brand Manager", email: true }, { name: "Sam Hand", title: "Partner", mine: true }] });
eq("prompt: company, size, saved", [/- Name: Logitech\n- Website: logitech\.com/.test(prompt), /big, about 7,000 people/.test(prompt), /Mary Peppi — Global Head of Community & Influencers \(no work email found yet\)/.test(prompt), /Ken Ito — Brand Manager \(has a work email\)/.test(prompt)], [true, true, true, true]);
eq("prompt: every answer is the whole list; hand-added people kept out", [/Each answer replaces your last one/.test(prompt), /Anyone you leave out is removed/.test(prompt), /Added by me, not part of your list — don't list them:\n  - Sam Hand — Partner\n/.test(prompt)], [true, true, true]);
eq("prompt: reusable in the chat, waits when empty", [/for this whole chat/.test(prompt), /reply only with: Ready/.test(prompt)], [true, true]);
eq("prompt: Apollo over LinkedIn, masked names, undecided rare, output only", [/Apollo's title wins over LinkedIn's/.test(prompt), /Mario L-----/.test(prompt), /RARE/.test(prompt), /ONLY this code block/.test(prompt), /"kind": "influenceflow-people"/.test(prompt)], [true, true, true, true, true]);
eq("prompt: single-platform titles and assistants left out", [/single platform/.test(prompt), /assistants/.test(prompt), /No decision maker found/.test(prompt)], [true, true, true]);
eq("prompt: judges evidence, not a title ladder (Whatnot, Dec 4 2026)", [/not from a title list/.test(prompt), /Influencer or Creator Marketing Managers ARE the owners/.test(prompt), /Head of Social \/ Social Media usually runs the brand's own accounts/.test(prompt), /One door per chain/.test(prompt), /which market a person runs/.test(prompt), /"Current:" line is their current job/.test(prompt), /job posts/.test(prompt)], [true, true, true, true, true, true, true]);
eq("prompt: no rigid ladder putting Head of Social above influencer managers", [/Head of Social or Head of Digital Marketing, Head of Marketing/.test(prompt), /Social Media Manager, Partnerships Manager, Influencer Marketing Manager\)/.test(prompt), /Whatnot/.test(prompt)], [false, false, false]);
eq("prompt: data goes right after it", prompt.trimEnd().endsWith("People data for Logitech (if any) starts below this line:"), true);
eq("prompt: no empty optional lines", [/\n\n\n/.test(prompt), /Industry/.test(prompt)], [false, false]);
const bare = aiPrompt({ company: "Acme", domain: "", saved: [] });
eq("prompt without website / people", [/Website/.test(bare), /in my CRM now/.test(bare), /size|Size: unknown/.test(bare)], [false, false, true]);

// ---- reading an answer: a code block as copied, smart quotes, a trailing comma
const answer = `\`\`\`json
{ "kind": "influenceflow-people", "v": 2, "company": "Logitech", "domain": "logitech.com", "no_decision_maker": false,
  "people": [
    { "name": "Magdalena Kubacka", "title": "Global Head of Social & Digital Marketing at Logitech", "group": "backup", "why": "Senior social head next to Mary", "title_from": "apollo", "linkedin": "https://ch.linkedin.com/in/magdalena-k/", "country": "Switzerland", "city": "Lausanne", "covers": "Global", "email": "", "email_source": "" },
    { "name": "Mary Peppi", "title": "Global Head of Community & Influencers", "group": "top", "why": "Runs community and influencer budget", "title_from": "both", "linkedin": "https://www.linkedin.com/in/marypeppi", "country": "", "city": "Lausanne", "email": "mpeppi@logitech.com", "email_source": "https://news.logitech.com/speakers" },
    { "name": "Amanda Sanyal", "title": "Director of Digital Marketing, Logitech G", "group": "top", "linkedin": "http://evil.example/in/x", "email": "amanda@gmail.com", "email_source": "https://x.com", "city": "San Francisco" },
    { "name": "Mario L-----", "title": "Head of Brand Partnerships", "group": "undecided", "between": "top_or_backup", "why": "Apollo: Head; LinkedIn: Manager" },
    { "name": "Rita Moss", "title": "Marketing Coordinator", "group": "undecided", "between": "backup_or_drop" },
    { "name": "LinkedIn Member", "title": "Marketing Coordinator", "group": "backup" },
    { "name": "Mary Peppi", "title": "dup", "group": "backup" },
  ],
}
\`\`\``;
const r = readAiPeople(answer.replace(/"why": "Senior/, "“why”: “Senior").replace(/next to Mary"/, "next to Mary”"), brand)!;
eq("looks like an answer", [looksAi(answer), looksAi("Jane Doe\nHead of Influencer Marketing at Logitech\nConnect")], [true, false]);
eq("Top, then Backup, then Undecided", r.people.map((p) => `${p.group}:${p.name}`), ["top:Mary Peppi", "top:Amanda Sanyal", "backup:Magdalena Kubacka", "undecided:Mario L.", "undecided:Rita Moss"]);
eq("undecided keeps which two", r.people.filter((p) => p.group === "undecided").map((p) => p.between), ["top_or_backup", "backup_or_drop"]);
eq("a hidden last name stays an initial", [r.people[3].first, r.people[3].last, r.people[3].masked], ["Mario", "L.", true]);
eq("title loses ' at Logitech', keeps a division", [r.people[2].title, r.people[1].title], ["Global Head of Social & Digital Marketing", "Director of Digital Marketing, Logitech G"]);
eq("country from the country, else the city", [r.people[2].country, r.people[0].country, r.people[1].country], ["Switzerland", "Switzerland", "United States"]);
eq("LinkedIn: normalized; a non-LinkedIn link dropped", [r.people[2].linkedin, r.people[1].linkedin], ["https://www.linkedin.com/in/magdalena-k", ""]);
eq("email only at their domain, with a page", [r.people[0].email, r.people[1].email], ["mpeppi@logitech.com", ""]);
eq("title source kept", [r.people[0].titleFrom, r.people[2].titleFrom, r.people[1].titleFrom], ["both", "apollo", ""]);
eq("what was dropped is said", r.dropped, ["Amanda Sanyal's email left out — not at logitech.com", "LinkedIn Member — no name", "Mary Peppi — listed twice"]);
eq("company + flags", [r.company, r.noDecider, r.cut], ["Logitech", false, false]);

// No decision maker: the warning line above the block (or the flag) makes everyone a Backup.
const none = readAiPeople(`No decision maker found at Acme — only support or assistant roles.\n\`\`\`json\n{"kind":"influenceflow-people","company":"Acme","people":[{"name":"Sam Hill","title":"Customer Support Lead","group":"top"},{"name":"Ana Ruiz","title":"Executive Assistant","group":"undecided","between":"top_or_backup"},{"name":"Bo Chan","title":"Office Manager","group":"undecided","between":"backup_or_drop"}]}\n\`\`\``, { name: "Acme", domain: "acme.com" })!;
eq("no decision maker: all Backup (backup-or-drop stays undecided)", [none.noDecider, none.people.map((p) => p.group)], [true, ["backup", "backup", "undecided"]]);
const flag = readAiPeople(`{"kind":"influenceflow-people","no_decision_maker":true,"people":[{"name":"Sam Hill","title":"Support","group":"top"}]}`, brand)!;
eq("no decision maker from the flag alone", [flag.noDecider, flag.people[0].group], [true, "backup"]);

// A market is never taken from where someone lives (owner, Dec 6 2026 — Gemini: Sydney "Digital Marketing Manager" → "ANZ").
eq("prompt: location is not the market; covers needs a proof", [/Where someone lives or works is NOT the market they run/.test(prompt), /"covers_from"/.test(prompt), /Regional Marketing Manager/.test(prompt), /"Digital Marketing Manager" in Australia covers ""/.test(prompt), /reports to <name>" only when a source says it/.test(prompt), /No "likely", "probably"/.test(prompt), /"v": 3/.test(prompt)], [true, true, true, true, true, true, true]);
eq("prompt example: Global only with Global in the title", [/"title": "Global Head of Influencer Marketing"[^}]*"covers": "Global",\s*"covers_from": "title"/.test(prompt)], [true]);
{
  const v3 = readAiPeople(JSON.stringify({ kind: "influenceflow-people", v: 3, company: "Belkin", domain: "belkin.com", people: [
    { name: "Aniela Patterson", title: "Head of Marketing, ANZ", group: "top", covers: "ANZ", covers_from: "title" },
    { name: "Lana Williams", title: "Digital Marketing Manager", group: "backup", covers: "ANZ", covers_from: "", country: "Australia", why: "Manages digital marketing in Australia; regional ANZ backup who likely reports to Aniela Patterson." },
    { name: "Jen Wei", title: "VP of Communications and Global Marketing", group: "backup", covers: "Global", covers_from: "title" },
    { name: "Adam Stark", title: "Director, Growth & Revenue Marketing", group: "backup", covers: "Global", covers_from: "title" },
    { name: "Cassie Pineda", title: "Senior Manager, Global Communications", group: "top", covers: "Americas, EMEA, ANZ, APAC", covers_from: "profile" },
    { name: "Tom Berg", title: "Regional Marketing Manager", group: "backup", covers: "Germany", covers_from: "regional" },
    { name: "Ana Ruiz", title: "Marketing Manager", group: "backup", covers: "Spain", covers_from: "regional" },
    { name: "Rick Sloof", title: "Influencer Marketing Manager DACH", group: "backup", covers: "Germany, Austria, Switzerland", covers_from: "title" },
    { name: "Cem Teker", title: "Influencer Marketing Manager", group: "backup", covers: "Germany", covers_from: "title", city: "Berlin" },
  ] }), { name: "Belkin", domain: "belkin.com" })!;
  eq("v3: covers kept only with a proof the title can carry", v3.people.map((p) => `${p.name}:${p.covers}`), ["Aniela Patterson:ANZ", "Cassie Pineda:Americas, EMEA, ANZ, APAC", "Lana Williams:", "Jen Wei:Global", "Adam Stark:", "Tom Berg:Germany", "Ana Ruiz:", "Rick Sloof:Germany, Austria, Switzerland", "Cem Teker:"]);
  eq("why: the guess is cut, the fact stays", v3.people.find((p) => p.name === "Lana Williams")!.why, "Manages digital marketing in Australia");
}
eq("older answers keep their covers (no covers_from then)", provenCovers("US", "", "Influencer Marketing Manager", 2), "US");
eq("factsOnly: hedges anywhere go, plain facts stay", [factsOnly("Runs creator deals for Logitech G. Probably owns the EU budget"), factsOnly("Heads ANZ marketing — seems to own creators"), factsOnly("Runs paid creator programme")], ["Runs creator deals for Logitech G.", "Heads ANZ marketing", "Runs paid creator programme"]);

// v1 answers (the old Gemini format) still read: lead = Top, skip = left out.
const v1 = readAiPeople(`{"kind":"influenceflow-people","v":1,"brand":"Logitech","people":[{"role":"lead","name":"Jane Doe","title":"CMO"},{"role":"skip","name":"Tom Ray","title":"Intern"},{"role":"backup","name":"Ken Ito","title":"Brand Manager"}]}`, brand)!;
eq("v1 format", [v1.company, v1.people.map((p) => `${p.group}:${p.name}`), v1.dropped], ["Logitech", ["top:Jane Doe", "backup:Ken Ito"], ["Tom Ray — left out"]]);

// Cut off mid-answer: the complete people still come through, with the company it was for.
const cut = readAiPeople('```json\n{"kind":"influenceflow-people","company":"Razer","domain":"razer.com","people":[{"name":"Jane Doe","title":"Head of Influencer Marketing","group":"top"},{"name":"Mark Lee","title":"Dir', brand)!;
eq("cut-off answer: salvaged, for another brand", [cut.people.map((p) => p.name), cut.cut, cut.company, sameBrand(cut, brand)], [["Jane Doe"], true, "Razer", false]);
eq("a bare array works too", readAiPeople(`[{"name":"Jane Doe","title":"CMO","group":"top"}]`, brand)?.people[0].group, "top");
eq("not an answer → null", [readAiPeople("Jane Doe\nHead of Brand", brand), readAiPeople("", brand), readAiPeople("Ready — send the people or the company.", brand)], [null, null, null]);
eq("same brand", [sameBrand({ company: "Logitech G", domain: "" }, brand), sameBrand({ company: "Razer", domain: "razer.com" }, brand), sameBrand({ company: "", domain: "" }, brand), sameBrand({ company: "Logi", domain: "logitech.de" }, brand)], [true, false, true, true]);

// LinkedIn never breaks: the profile, or a search by name and company (a hidden last name left out).
eq("linkedin: exact", linkedinFor({ first: "Jane", last: "Doe", linkedin: "https://de.linkedin.com/in/jane-d/" }, "Logitech"), { href: "https://www.linkedin.com/in/jane-d", exact: true });
eq("linkedin: search", linkedinFor({ first: "Jane", last: "Doe" }, "Logitech").href, "https://www.linkedin.com/search/results/people/?keywords=Jane%20Doe%20Logitech");
eq("linkedin: masked search", linkedinFor({ first: "Mario", last: "L." }, "Logitech").href, "https://www.linkedin.com/search/results/people/?keywords=Mario%20Logitech");
eq("linkedin: a search link stored before is not 'exact'", linkedinFor({ first: "Jo", last: "Li", linkedin: "https://www.linkedin.com/search/results/people/?keywords=Jo" }, "X").exact, false);

eq("linkedin: a saved link without https still counts", linkedinFor({ first: "Jo", last: "Li", linkedin: "linkedin.com/in/jo-li" }, "X"), { href: "https://www.linkedin.com/in/jo-li", exact: true });

eq("a long reason is cut at a word", trimWords("Runs the creator and community programme for Logitech G and has spoken about YouTube integrations at two events", 60), "Runs the creator and community programme for Logitech G…");
if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all aiPeople tests pass");
