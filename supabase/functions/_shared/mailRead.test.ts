// Run: node --experimental-strip-types supabase/functions/_shared/mailRead.test.ts
import { htmlRead, readThread } from "./mailRead.ts";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fail++; console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } else console.log(`ok   ${name}`);
};
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const latin = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_");
const hdr = (o: Record<string, string>) => Object.entries(o).map(([name, value]) => ({ name, value }));

const long = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of a long brief.`).join("\n");
const msgs = [
  { id: "m2", internalDate: "2000", labelIds: ["INBOX"], payload: { mimeType: "multipart/mixed", headers: hdr({ From: "\"Anna Berg\" <anna@brand.com>", To: "me@agency.com", Subject: "Re: Collab", Date: "x" }), parts: [
    { mimeType: "multipart/alternative", parts: [
      { mimeType: "text/plain", headers: hdr({ "Content-Type": "text/plain; charset=UTF-8" }), body: { data: b64(`${long}\n\nOn Mon, Dec 8, 2026 at 10:00 AM Me <me@agency.com> wrote:\n> Hi Anna`) } },
      { mimeType: "text/html", body: { data: b64("<p>ignored</p>") } },
    ] },
    { mimeType: "application/pdf", filename: "Brief Q1.pdf", headers: hdr({ "Content-Disposition": "attachment; filename=\"Brief Q1.pdf\"" }), body: { size: 820000 } },
  ] } },
  { id: "m1", internalDate: "1000", labelIds: ["SENT"], payload: { mimeType: "text/html", headers: hdr({ From: "Me <me@agency.com>", To: "anna@brand.com", Cc: "Ben <ben@brand.com>", Subject: "Collab" }), body: { data: b64("<div>Hi Anna,</div><div><br></div><div>See <a href=\"https://agency.com/kit?x=1\">our kit</a> &amp; rates.</div><ul><li>One</li><li>Two</li></ul>") } } },
  { id: "d1", internalDate: "3000", labelIds: ["DRAFT"], payload: { mimeType: "text/plain", headers: hdr({ From: "me@agency.com" }), body: { data: b64("draft") } } },
  { id: "m3", internalDate: "4000", labelIds: ["INBOX"], payload: { mimeType: "text/plain", headers: hdr({ From: "Zoë <z@x.de>", "Content-Type": "text/plain; charset=ISO-8859-1", Subject: "Abwesenheitsnotiz" }), body: { data: latin("Ich bin bis 7. Januar nicht im B\xfcro.") } } },
] as never[];

const t = readThread(msgs, new Set(["me@agency.com"]));
check("drafts dropped, oldest first", t.map((m) => m.id), ["m1", "m2", "m3"]);
check("html becomes text with link", t[0].text, "Hi Anna,\n\nSee our kit (https://agency.com/kit?x=1) & rates.\n\n• One\n• Two");
check("mine by SENT", [t[0].mine, t[1].mine], [true, false]);
check("cc kept", t[0].cc, ["ben@brand.com"]);
check("whole long text kept", t[1].text.split("\n").length, 80);
check("quote split", t[1].quoted.startsWith("On Mon, Dec 8"), true);
check("from name", t[1].from, { name: "Anna Berg", email: "anna@brand.com" });
check("attachment listed", t[1].attachments, [{ name: "Brief Q1.pdf", size: 820000, mime: "application/pdf" }]);
check("latin-1 decoded", t[2].text, "Ich bin bis 7. Januar nicht im Büro.");
check("auto reply marked", t[2].auto, true);
check("no script in html text", htmlRead("<p>Hi</p><script>alert(1)</script><style>p{}</style>"), "Hi");
check("entities", htmlRead("<p>Caf&eacute;? &euro;500 &#8212; ok&hellip;</p>"), "Café? €500 — ok…");
if (fail) throw new Error(`${fail} failed`);
console.log("all mailRead server tests pass");
