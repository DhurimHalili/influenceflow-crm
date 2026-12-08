// Run (from web/): node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/mailRead.test.ts
import { linkPieces, parseAddress, shortLink, sizeWords, splitQuote, threadsOf } from "./mailRead";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fail++; console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); } else console.log(`ok   ${name}`);
};

check("gmail attribution", splitQuote("Sounds good!\n\nOn Mon, Dec 8, 2026 at 10:00 AM Anna <anna@x.com> wrote:\n> Hi there\n> line"), { text: "Sounds good!", quoted: "On Mon, Dec 8, 2026 at 10:00 AM Anna <anna@x.com> wrote:\n> Hi there\n> line" });
check("wrapped attribution", splitQuote("Yes please\r\n\r\nOn Mon, Dec 8, 2026 at 10:00 AM Anna Berg <\r\nanna@x.com> wrote:\r\n> Hi").text, "Yes please");
check("german", splitQuote("Gerne!\n\nAm Mo., 8. Dez. 2026 um 10:00 Uhr schrieb Anna <a@x.de>:\n> Hallo").text, "Gerne!");
check("french", splitQuote("Avec plaisir\n\nLe lun. 8 déc. 2026 à 10:00, Anna <a@x.fr> a écrit :\n> Bonjour").text, "Avec plaisir");
check("outlook", splitQuote("Thanks, attached.\n\n________________________________\nFrom: Dhurim <d@x.com>\nSent: Monday, December 8, 2026 10:00\nTo: Anna\nSubject: Collab").quoted.split("\n")[0], "________________________________");
check("outlook body kept", splitQuote("Thanks, attached.\n\nFrom: Dhurim <d@x.com>\nSent: Monday\nTo: Anna").text, "Thanks, attached.");
check("trailing > block", splitQuote("Great\n\n> earlier\n>\n> more").text, "Great");
check("a > inside the text stays", splitQuote("Price > 500 is fine\nthanks").text, "Price > 500 is fine\nthanks");
check("only a quote keeps all", splitQuote("On Mon, Anna wrote:\n> hi").text, "On Mon, Anna wrote:\n> hi");
check("a line that only mentions 'wrote' stays", splitQuote("She wrote: we love it\nCheers").quoted, "");
check("original message", splitQuote("See below\n\n-----Original Message-----\nFrom: x").text, "See below");
check("forward stays in the body", splitQuote("FYI\n\n---------- Forwarded message ---------\nFrom: x").quoted, "");
check("blank runs tidied", splitQuote("a\n\n\n\n\nb").text, "a\n\nb");

check("links", linkPieces("see https://brand.com/brief. or mail anna@x.com"), [{ t: "see " }, { t: "https://brand.com/brief", href: "https://brand.com/brief" }, { t: ". or mail " }, { t: "anna@x.com", href: "mailto:anna@x.com" }]);
check("no javascript links", linkPieces("javascript:alert(1)").every((p) => !p.href), true);
check("short link", shortLink("https://www.brand.com/campaigns/2026/winter/creator-brief?utm_source=email&id=99"), "brand.com/campaigns/2026/winter/creat…");
check("short link keeps short ones", shortLink("https://brand.com/a"), "https://brand.com/a");

const ev = (thread: string, at: string, who = "a@x.com", entity = "c1") => ({ entity_id: entity, thread_id: thread, counterpart: who, at });
check("threads newest first", threadsOf([ev("t1", "2026-11-01"), ev("t2", "2026-12-01"), ev("t1", "2026-11-05"), ev("t3", "2026-12-02", "b@x.com"), ev("t4", "2026-12-03", "a@x.com", "c2")], "c1"), ["t3", "t2", "t1"]);
check("one person's threads", threadsOf([ev("t1", "2026-11-01"), ev("t3", "2026-12-02", "B@x.com")], "c1", "b@x.com"), ["t3"]);

check("address with name", parseAddress("\"Anna Berg\" <Anna@X.com>"), { name: "Anna Berg", email: "anna@x.com" });
check("bare address", parseAddress("anna@x.com"), { name: "", email: "anna@x.com" });
check("sizes", [sizeWords(820_000), sizeWords(2_400_000), sizeWords(300)], ["820 KB", "2.4 MB", "1 KB"]);

if (fail) throw new Error(`${fail} failed`);
console.log("all mailRead tests pass");
