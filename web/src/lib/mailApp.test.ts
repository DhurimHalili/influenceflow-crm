// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/mailApp.test.ts
import { appsFor, composeHref, openHref, platformOf, readChoice, replyMode, reSubject } from "./mailApp.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const PIXEL = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
eq("platforms: iPhone, iPad (Mac UA + touch), Android, Mac", [platformOf(IPHONE), platformOf(IPAD, 5), platformOf(PIXEL), platformOf(IPAD, 0)], ["ios", "ios", "android", "desktop"]);
eq("apps per platform: phones write here first", [appsFor("ios")[0], appsFor("android")[0], appsFor("android").includes("spark"), appsFor("desktop")], ["here", "here", false, ["web", "here", "mail"]]);

eq("choice: a phone writes here, a computer keeps Gmail web", [readChoice(null, "ios"), readChoice(null, "desktop")], ["here", "web"]);
// Picked before "here" existed (no v): those apps opened only the inbox — a phone moves to here once; a computer keeps it.
eq("choice: an old phone pick moves to here; ask stays", [readChoice('{"app":"gmail"}', "ios"), readChoice('{"app":"mail","at":"x"}', "android"), readChoice('{"app":"ask"}', "ios"), readChoice('{"app":"mail"}', "desktop")], ["here", "here", "ask", "mail"]);
eq("choice: a pick made now is kept; one this device can't open falls back", [readChoice('{"app":"gmail","v":2}', "android"), readChoice('{"app":"spark","v":2}', "android"), readChoice("junk", "ios"), readChoice('{"app":"ask","v":2}', "desktop")], ["gmail", "here", "here", "ask"]);
eq("reply here = the CRM's sheet", [replyMode("here", "ios"), replyMode("here", "desktop"), openHref("here", "ios", "a@b.co", "t1")], ["here", "here", ""]);

const c = { to: "jane@brand.com", subject: "Creators for Q1 & more", body: "Hi Jane,\nquick #idea", mailbox: "me@agency.com" };
eq("Gmail web: compose in the right mailbox", composeHref("web", "desktop", c), "https://mail.google.com/mail/?view=cm&fs=1&to=jane%40brand.com&su=Creators+for+Q1+%26+more&body=Hi+Jane%2C%0Aquick+%23idea&authuser=me%40agency.com");
eq("Gmail app on iPhone", composeHref("gmail", "ios", c), "googlegmail:///co?to=jane%40brand.com&subject=Creators%20for%20Q1%20%26%20more&body=Hi%20Jane%2C%0Aquick%20%23idea");
eq("Gmail app on Android: a mailto for exactly Gmail ('#' in the body stays inside the link)", composeHref("gmail", "android", c), "intent:jane@brand.com?subject=Creators%20for%20Q1%20%26%20more&body=Hi%20Jane%2C%0Aquick%20%23idea#Intent;scheme=mailto;package=com.google.android.gm;end");
eq("Outlook on Android / iPhone", [composeHref("outlook", "android", { to: "a@b.co" }), composeHref("outlook", "ios", { to: "a@b.co" })], ["intent:a@b.co#Intent;scheme=mailto;package=com.microsoft.office.outlook;end", "ms-outlook://compose?to=a%40b.co"]);
eq("Spark uses recipient", composeHref("spark", "ios", { to: "a@b.co", subject: "Hi" }), "readdle-spark://compose?recipient=a%40b.co&subject=Hi");
eq("Mail = mailto; an odd address is encoded, never dropped", [composeHref("mail", "ios", { to: "a@b.co", cc: "x@y.co" }), composeHref("mail", "android", { to: "a b@c.co" })], ["mailto:a@b.co?cc=x%40y.co", "mailto:a%20b%40c.co"]);
eq("long bodies are cut for the link", composeHref("mail", "ios", { to: "a@b.co", body: "x".repeat(5000) }).length < 1900, true);

eq("reply: Gmail app = draft in the thread; Android Mail = Re: email; computer = web", [replyMode("gmail", "ios"), replyMode("gmail", "android"), replyMode("mail", "ios"), replyMode("mail", "android"), replyMode("outlook", "android"), replyMode("gmail", "desktop")], ["draft", "draft", "draft", "compose", "compose", "web"]);
eq("open the app after the draft", [openHref("gmail", "ios", "me@a.com", "abc"), openHref("gmail", "android", "me@a.com", "abc"), openHref("mail", "ios", "", ""), openHref("mail", "android", "", "")], ["googlegmail://", "https://mail.google.com/mail/?authuser=me%40a.com#all/abc", "message://", ""]);
eq("Re: once", [reSubject("Deal"), reSubject("RE: Deal"), reSubject("")], ["Re: Deal", "RE: Deal", ""]);

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all mailApp tests pass");
