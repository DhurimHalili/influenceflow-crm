// Run: node --experimental-strip-types supabase/functions/_shared/webPeople.test.ts
import { atCompany, parseResult, profileUrl, slugFits } from "./webPeople.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

eq("profile url normalised", profileUrl("https://ch.linkedin.com/in/jane-doe-1a2b3c?trk=public"), "https://www.linkedin.com/in/jane-doe-1a2b3c");
eq("company page is not a profile", profileUrl("https://www.linkedin.com/company/logitech"), "");
eq("slug carries the name", slugFits("https://www.linkedin.com/in/jane-doe-1a2b3c", "Jane Doe"), true);
eq("slug of someone else", slugFits("https://www.linkedin.com/in/mark-smith", "Jane Doe"), false);
eq("accents in the name", slugFits("https://www.linkedin.com/in/jose-garcia-88", "José García"), true);

const r1 = parseResult({ title: "Jane Doe - Head of Influencer Marketing - Logitech | LinkedIn", url: "https://www.linkedin.com/in/jane-doe-1a2b3c", description: "Head of Influencer Marketing at Logitech · Experience: Logitech · Location: Lausanne, Vaud, Switzerland · 500+ connections" }, "Logitech", "logitech.com");
eq("three-part title", r1 && { name: r1.name, title: r1.title, location: r1.location }, { name: "Jane Doe", title: "Head of Influencer Marketing", location: "Lausanne, Vaud, Switzerland" });
const r2 = parseResult({ title: "Mark Lee – Logitech | LinkedIn", url: "https://uk.linkedin.com/in/marklee", description: "Senior Partnerships Manager at Logitech · Experience: Logitech · Location: London" }, "Logitech", "logitech.com");
eq("two-part title: role from the description", r2 && r2.title, "Senior Partnerships Manager");
eq("someone at another company is dropped", parseResult({ title: "Ann Roe - Brand Manager - Razer | LinkedIn", url: "https://www.linkedin.com/in/ann-roe", description: "Brand Manager at Razer · Experience: Razer" }, "Logitech", "logitech.com"), null);
eq("a company page result is dropped", parseResult({ title: "Logitech | LinkedIn", url: "https://www.linkedin.com/company/logitech", description: "" }, "Logitech", "logitech.com"), null);
eq("former employee is dropped", atCompany("Former Logitech marketing lead, now at Razer · Experience: Razer", "Logitech", "logitech.com"), false);
eq("present employee kept", atCompany("Brand Manager at Logitech", "Logitech", "logitech.com"), true);
eq("domain label counts", atCompany("Growth Lead · Experience: Logi", "Logi Tech Inc", "logi.com"), true);

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all web-people tests pass");
