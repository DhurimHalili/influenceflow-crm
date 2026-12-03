// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/geminiPeople.test.ts
import { geminiPrompt, looksGemini, readGemini, sameBrand, trimWords } from "./geminiPeople.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };
const brand = { name: "Logitech", domain: "logitech.com" };

const prompt = geminiPrompt({ company: "Logitech", domain: "logitech.com", employees: 7000, titles: ["Influencer marketing", "Partnerships"], saved: [{ name: "Mary Peppi", title: "Global Head of Community & Influencers" }], pasted: "Jane Doe\nHead of Brand\nBerlin" });
eq("prompt: brand, size, saved, pasted list, format", [/Logitech \(logitech\.com\)/.test(prompt), /big, about 7,000 people/.test(prompt), /Mary Peppi — Global Head/.test(prompt), /Jane Doe\nHead of Brand\nBerlin/.test(prompt), /"kind": "influenceflow-people"/.test(prompt), /CEO only at a small company/.test(prompt)], [true, true, true, true, true, true]);
eq("prompt: no empty sections", /\n\n\n/.test(prompt), false);

// A whole copied Gemini answer: a sentence, the fence, smart quotes from a word processor, a trailing comma.
const answer = `Here are the people I found at Logitech.
\`\`\`json
{ "kind": "influenceflow-people", "v": 1, "brand": "Logitech", "domain": "logitech.com", "notes": "LinkedIn checked Dec 2026.",
  "people": [
    { "order": 3, "role": "backup", "name": "Magdalena Kubacka", "title": "Global Head of Social & Digital Marketing at Logitech", "covers": "Global", "home_country": "Switzerland", "city": "Lausanne", "linkedin": "https://ch.linkedin.com/in/magdalena-k/", "email": "", "email_source": "", "at_company": "yes", "confidence": "high", "why": "Senior social head next to Mary", "source": "https://ch.linkedin.com/in/magdalena-k" },
    { "order": 1, "role": "Budget owner", "name": "Mary Peppi", "title": "Global Head of Community & Influencers", "covers": "Global", "home_country": "Switzerland", "city": "", "linkedin": "https://www.linkedin.com/in/marypeppi", "email": "mpeppi@logitech.com", "email_source": "https://news.logitech.com/speakers", "at_company": "yes", "confidence": "high", "why": "Runs community and influencer budget", "source": "" },
    { "order": 2, "role": "lead", "name": "Amanda Sanyal", "title": "Director of Digital Marketing (Social, Creator & Community), Logitech G", "team": "Logitech G", "covers": "Global", "home_country": "", "city": "San Francisco", "linkedin": "http://evil.example/in/x", "email": "amanda@gmail.com", "email_source": "https://x.com", "at_company": "unsure", "confidence": "medium", "why": "Creator lead for Logitech G", "source": "" },
    { "order": 4, "role": "skip", "name": "LinkedIn Member", "title": "Marketing Coordinator" },
    { "order": 5, "role": "skip", "name": "Mary Peppi", "title": "dup" },
  ],
}
\`\`\``;
const r = readGemini(answer.replace(/"why": "Senior/, "“why”: “Senior").replace(/next to Mary"/, "next to Mary”"), brand)!;
eq("looks like Gemini", looksGemini(answer), true);
eq("read: leads first in Gemini's order, then backups", r.people.map((p) => `${p.order}:${p.role}:${p.name}`), ["1:lead:Mary Peppi", "2:lead:Amanda Sanyal", "3:backup:Magdalena Kubacka"]);
eq("title loses ' at Logitech', keeps a division", [r.people[2].title, r.people[1].title], ["Global Head of Social & Digital Marketing", "Director of Digital Marketing (Social, Creator & Community), Logitech G"]);
eq("country from home_country, else the city", [r.people[0].country, r.people[1].country], ["Switzerland", "United States"]);
eq("LinkedIn: normalized; a non-LinkedIn link dropped", [r.people[2].linkedin, r.people[1].linkedin], ["https://www.linkedin.com/in/magdalena-k", ""]);
eq("email only at their domain, with a page", [r.people[0].email, r.people[1].email], ["mpeppi@logitech.com", ""]);
eq("what was dropped is said", r.dropped, ["Amanda Sanyal's email left out — not at logitech.com", "LinkedIn Member — not a full name", "Mary Peppi — listed twice"]);
eq("notes + brand", [r.brand, r.notes, r.cut], ["Logitech", "LinkedIn checked Dec 2026.", false]);

// Cut off mid-answer (Gemini stopped): the complete people still come through.
const cut = readGemini(`\`\`\`json\n{"kind":"influenceflow-people","people":[{"order":1,"role":"lead","name":"Jane Doe","title":"Head of Influencer Marketing"},{"order":2,"role":"backup","name":"Mark Lee","title":"Director of So`, brand)!;
eq("cut-off answer: salvaged", [cut.people.map((p) => p.name), cut.cut], [["Jane Doe"], true]);
const cut2 = readGemini('```json\n{"kind":"influenceflow-people","brand":"Razer","domain":"razer.com","people":[{"order":1,"role":"lead","name":"Jane Doe","title":"Head of Influencer Marketing"},{"order":2,"name":"Mark Lee","title":"Dir', brand)!;
eq("cut-off answer keeps the brand it was written for", [cut2.brand, cut2.domain, sameBrand(cut2, brand)], ["Razer", "razer.com", false]);
eq("a bare array works too", readGemini(`[{"name":"Jane Doe","title":"CMO","role":"lead"}]`, brand)?.people[0].title, "CMO");
eq("not an answer → null", [readGemini("Jane Doe\nHead of Brand", brand), readGemini("", brand)], [null, null]);
eq("plain LinkedIn paste isn't mistaken for Gemini", looksGemini("Jane Doe\nHead of Influencer Marketing at Logitech\nConnect"), false);
eq("same brand", [sameBrand({ brand: "Logitech G", domain: "" }, brand), sameBrand({ brand: "Razer", domain: "razer.com" }, brand), sameBrand({ brand: "", domain: "" }, brand)], [true, false, true]);

eq("a long reason is cut at a word", trimWords("Runs the creator and community programme for Logitech G and has spoken about YouTube integrations at two events", 60), "Runs the creator and community programme for Logitech G…");
if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all geminiPeople tests pass");
