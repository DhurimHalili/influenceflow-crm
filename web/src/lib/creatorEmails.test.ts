// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/creatorEmails.test.ts
import { allOwnEmails, forgetPast, toCurrent, looksLikeTheirs, theirKeyIn, ownAddressHint, ownerKeys, pastEmailsOf, saysOwnAddress, selfReferralOf, switchMain } from "./creatorEmails.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

// Example (made up): old inbox nova.k2004@bk.ru, now writes from business@novaorbit.com.
const nova = {
  name: "Nova",
  contact_email: "nova.k2004@bk.ru",
  secondary_email: "",
  youtube: { handle: "novaorbit", title: "Nova" },
  socials: [{ platform: "youtube", handle: "novaorbit", url: "https://youtube.com/@novaorbit" }],
  team: [{ email: "business@novaorbit.com", role: "team", source: "gmail", why: "answered in your thread “Re: Quick idea for your channel”", at: "2026-12-11T04:49:39.136Z" }],
  past_emails: [],
};

// --- whose address is it?
eq("keys: name + handle", ownerKeys(nova), ["nova", "novaorbit"]);
eq("Nova: their channel's own domain", looksLikeTheirs("business@novaorbit.com", nova), true);
eq("the longest match is named", theirKeyIn("business@novaorbit.com", nova), "novaorbit");
eq("Nova: handle at a free inbox", looksLikeTheirs("novaorbit@gmail.com", nova), true);
eq("Nova: name starts the local part", looksLikeTheirs("nova.collabs@outlook.com", nova), true);
eq("a short name is never found mid-word", looksLikeTheirs("deals@casanovagency.com", nova), false);
eq("a free inbox's domain says nothing", looksLikeTheirs("deals@bk.ru", { name: "Bk Studio" }), false);
eq("a manager at their own domain is team", looksLikeTheirs("manager@novaorbit.com", nova), false);
eq("talent@ is a role, not them", looksLikeTheirs("talent@novaorbit.com", nova), false);
eq("an agency with another name", looksLikeTheirs("jane@viralnation.com", nova), false);
eq("accents and spaces ignored", looksLikeTheirs("hello@renelopez.tv", { name: "René López" }), true);
eq("long handle found inside a part", looksLikeTheirs("contact@teammorereaxtion.com", { name: "x", youtube: { handle: "@MoreReaxtion" } }), true);
eq("no names → never theirs", looksLikeTheirs("business@novaorbit.com", { name: "" }), false);
eq("garbage address", looksLikeTheirs("not an email", nova), false);

// --- "write to me here"
eq("contact me at my business email", selfReferralOf("Hi Dhurim, please contact me at my business email business@novaorbit.com. Thanks", ["nova.k2004@bk.ru"]), "business@novaorbit.com");
eq("reach me at … from now on", selfReferralOf("Reach me at nova@new.io from now on.", []), "nova@new.io");
eq("my manager's address is not theirs", selfReferralOf("Please contact my manager at jane@agency.com", []), "");
eq("she handles it = not theirs", selfReferralOf("Email jane@agency.com, she handles my deals", []), "");
eq("quoted earlier mail is ignored", selfReferralOf("Sounds good.\n\nOn Mon, Dec 1, 2026 at 9:00 AM Dhurim wrote:\n> contact me at dhurim@agency.com", []), "");
eq("own address excluded", selfReferralOf("Contact me at nova.k2004@bk.ru", ["nova.k2004@bk.ru"]), "");
eq("a no-reply is never theirs", selfReferralOf("Email me via noreply@site.com", []), "");
eq("this is my new email", saysOwnAddress("Hi Dhurim, this is my new email — please use it from now on."), true);
eq("I've switched to my business address", saysOwnAddress("Quick note: I've switched to my business address."), true);
eq("someone else's new email (third person) is not theirs", saysOwnAddress("This is my assistant — please use her new email."), false);
eq("an ordinary reply says nothing", saysOwnAddress("Yes, I'm interested. Please pitch me at my listed rates."), false);

// --- the hint on the profile
eq("Nova: the linked address is their own", ownAddressHint(nova)?.email, "business@novaorbit.com");
eq("answered 'it's their team' → never asked again", ownAddressHint({ ...nova, team: [{ ...nova.team[0], checked: true }] }), null);
eq("a removed one is never suggested", ownAddressHint({ ...nova, team: [{ ...nova.team[0], removed: true }] }), null);
eq("one you added yourself is never suggested", ownAddressHint({ ...nova, team: [{ ...nova.team[0], source: "manual" }] }), null);
eq("Gmail flagged it as theirs (their words)", ownAddressHint({ name: "Zed", team: [{ email: "x@y.com", role: "team", source: "gmail", own: true }] })?.email, "x@y.com");
eq("a real manager stays a manager", ownAddressHint({ ...nova, team: [{ email: "jane@viralnation.com", role: "manager", source: "gmail" }] }), null);

// --- switching the main email
const now = "2026-12-11T10:00:00.000Z";
const moved = switchMain(nova, "Business@NovaOrbit.com ", { now, why: "They asked to be written to at the new address" });
eq("new main email, lower case", moved.contact_email, "business@novaorbit.com");
eq("old main kept as an earlier email", moved.past_emails, [{ email: "nova.k2004@bk.ru", until: now, why: "They asked to be written to at the new address" }]);
eq("leaves the team list", moved.team, []);
eq("second email untouched when it isn't the new one", "secondary_email" in moved, false);
const back = switchMain({ ...nova, ...moved }, "nova.k2004@bk.ru", { now: "2026-12-12T10:00:00.000Z" });
eq("switch back: old one is main again, new one becomes earlier", [back.contact_email, back.past_emails.map((p) => p.email)], ["nova.k2004@bk.ru", ["business@novaorbit.com"]]);
eq("keepOld false (a typo / bounced) drops it", switchMain(nova, "a@b.co", { keepOld: false, now }).past_emails, []);
eq("from the second email: it's cleared", switchMain({ ...nova, secondary_email: "a@b.co", secondary_email_label: "Business" }, "a@b.co", { now }).secondary_email, "");
eq("no old main → nothing to keep", switchMain({ ...nova, contact_email: "" }, "a@b.co", { now }).past_emails, []);
eq("same address → no earlier entry", switchMain(nova, "NOVA.K2004@bk.ru", { now }).past_emails, []);

// --- the earlier list
eq("cleaned: bad / duplicate rows out, newest first", pastEmailsOf([{ email: "A@x.com", until: "2026-01-01" }, { email: "a@x.com", until: "2026-06-01" }, { email: "nope" }, null, "x", { email: "b@x.com", until: "2026-03-01" }]), [{ email: "b@x.com", until: "2026-03-01" }, { email: "a@x.com", until: "2026-01-01" }]);
eq("at most 10 kept", pastEmailsOf(Array.from({ length: 14 }, (_, i) => ({ email: `p${i}@x.com`, until: `2026-01-${String(i + 1).padStart(2, "0")}` }))).length, 10);
eq("not an array → empty", pastEmailsOf({ email: "a@x.com" }), []);
eq("forget one", forgetPast({ past_emails: [{ email: "a@x.com", until: "1" }, { email: "b@x.com", until: "2" }] }, "A@x.com").map((p) => p.email), ["b@x.com"]);
eq("all own addresses", allOwnEmails({ ...nova, ...moved }), ["business@novaorbit.com", "nova.k2004@bk.ru"]);

// --- replies in an old thread go to the main email
const after = { ...nova, ...moved };
eq("Autopilot reply to the old address → the main one", toCurrent(["nova.k2004@bk.ru"], after), ["business@novaorbit.com"]);
eq("old + new both on it → once", toCurrent(["Nova.K2004@bk.ru", "business@novaorbit.com"], after), ["business@novaorbit.com"]);
eq("someone else stays", toCurrent(["nova.k2004@bk.ru", "jane@agency.com"], after), ["business@novaorbit.com", "jane@agency.com"]);
eq("no earlier emails → unchanged", toCurrent(["x@y.com"], nova), ["x@y.com"]);
eq("no main email → unchanged", toCurrent(["nova.k2004@bk.ru"], { ...after, contact_email: "" }), ["nova.k2004@bk.ru"]);

if (fail) { console.log(`\n${fail} failed`); process.exit(1); }
console.log("\nall passed");
