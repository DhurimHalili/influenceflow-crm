import { backOn, brandClosedBy, noReason, readBrandReply } from "./brandReply.ts";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { fail++; console.error(`✗ ${name}\n  got  ${g}\n  want ${w}`); } else console.log(`✓ ${name}`); };
const r = (text: string, extra: Record<string, unknown> = {}) => readBrandReply({ text, from: "anna@acme.com", sentAt: "2026-11-28T10:00:00Z", own: ["me@agency.com"], shared: ["partnerships@acme.com"], ...extra });
const intent = (text: string, extra: Record<string, unknown> = {}) => r(text, extra).intent;

// Real replies (Nov 2026)
const polestar = r("I'm on parental leave and will be back January 2027. In the mean time, please contact Riikka Lindström (riikka.lindstrom@polestar.com). Regards, Mette Pasanen", { kind: "auto", from: "mette.pasanen@polestar.com" });
check("Polestar: away until Jan 2027, write Riikka", [polestar.intent, polestar.until, polestar.to], ["away", "2027-01-01", "riikka.lindstrom@polestar.com"]);
check("Rivian: automatic acknowledgement is nothing yet", intent("Thank you for reaching out to Rivian Partnerships! We've received your information and will review your request. If an opportunity arises for us to partner together, we'll reach out.", { kind: "auto", from: "partnerships@rivian.com" }), "");

// Interest
check("asks for options", intent("Hi! This sounds interesting. Could you send over some options for creators in gaming?"), "interested");
check("asks the rates", intent("What are their rates for a 60s integration?"), "interested");
check("wants a call", intent("Happy to explore. Let's set up a call next week."), "interested");
check("which creators", intent("Which creators do you have in Germany?"), "interested");
check("talk to you is not a redirect", intent("We'd love to talk with you about this, when are you free?"), "interested");

// Redirects — a reply, never a no, never interest
check("talk to Jane + address", [intent("Hi, thanks! Please reach out to my colleague Jane at jane@acme.com, she handles creator partnerships."), r("Hi, thanks! Please reach out to my colleague Jane at jane@acme.com, she handles creator partnerships.").to], ["redirect", "jane@acme.com"]);
check("forwarded internally", intent("Thanks — I've forwarded this to our marketing team."), "redirect");
check("not the right person", intent("I'm not the right person for this, sorry."), "redirect");
check("left the company", intent("Unfortunately I no longer work at Acme."), "redirect");
check("no longer with", intent("Hi, I'm no longer with Acme. Best of luck!"), "redirect");
check("handled by our team", intent("Influencer partnerships are handled by our brand team."), "redirect");
check("interest sent elsewhere is a redirect", intent("Sounds interesting! Please send the details to marketing@acme.com"), "redirect");
check("cc a colleague", intent("Looping in my colleague who runs our creator program."), "redirect");
check("not my area", intent("This is outside my area, but our PR team will get back to you."), "redirect");

// The brand says no
check("we don't work with influencers", intent("Thanks for reaching out, but we don't work with influencers."), "no_brand");
check("no budget this year", intent("Appreciate it, but there's no influencer budget this year."), "no_brand");
check("already an agency", intent("We already work with an agency for this, thanks."), "no_brand");
check("in-house", intent("We handle all influencer marketing in-house."), "no_brand");
check("not part of our strategy", intent("Creator partnerships are not part of our strategy right now."), "no_brand");
check("company-wide no beats a redirect", intent("We don't work with influencers. For press, contact press@acme.com."), "no_brand");
check("shared inbox no = brand", intent("Thanks, but we're not interested.", { from: "partnerships@acme.com" }), "no_brand");
check("role inbox no = brand", intent("Not interested, thanks.", { from: "hello@acme.com" }), "no_brand");

// One person says no
check("person: not interested", intent("Not interested, thanks."), "no_person");
check("person: we'll pass", intent("We'll pass on this one."), "no_person");

// Nothing
check("maybe later is not a no and not interest", intent("Maybe later, we're fully booked this quarter."), "");
check("thanks only", intent("Thanks, got it!"), "");
check("empty", intent(""), "");
check("thanks for reaching out is not a redirect", intent("Thanks for reaching out to us! We'll review and come back."), "");

// More real-life wording
check("no worries + media kit = interested", intent("No worries! Please send me your media kit."), "interested");
check("not now but kit = maybe, nothing yet", intent("We're not interested at the moment, but send me your media kit for the future."), "");
check("who is the creator", intent("Who is the creator?"), "interested");
check("how much", intent("How much would a dedicated video be?"), "interested");
check("audience question", intent("What does the audience look like in terms of demographics?"), "interested");
check("check with my team = a plain reply", intent("Interesting! Let me check with my team and get back to you."), "");
check("I'll pass this on", intent("I'll pass this on to the right person."), "redirect");
check("not something we'd do = person no", intent("Hi, this isn't something I'd be able to do."), "no_person");

// Whose no closes the brand
{
  const general = new Set(["partnerships@acme.com"]);
  const reach = new Set(["ben@acme.com", "anna@acme.com", "partnerships@acme.com"]);
  const closed = new Set<string>();
  check("Ben says no: Anna + inbox still open", brandClosedBy("no_person", "ben@acme.com", general, reach, closed), { brand: false, open: 2, everyone: false });
  check("Anna says no: inbox still open", brandClosedBy("no_person", "anna@acme.com", general, reach, closed), { brand: false, open: 1, everyone: false });
  check("the shared inbox says no: brand closed", brandClosedBy("no_person", "partnerships@acme.com", general, reach, closed), { brand: true, open: 0, everyone: false });
  check("company-wide no from one person closes the brand", brandClosedBy("no_brand", "ben@acme.com", general, new Set(["ben@acme.com", "anna@acme.com"]), new Set()), { brand: true, open: 0, everyone: false });
  check("the only person you wrote to says no: brand closed", brandClosedBy("no_person", "ben@acme.com", new Set(), new Set(["ben@acme.com"]), new Set()), { brand: true, open: 0, everyone: true });
  check("a reply that isn't a no closes nothing", brandClosedBy("interested", "ben@acme.com", general, reach, new Set()), { brand: false, open: 3, everyone: false });
}

// Why they said no
check("reason: budget", noReason("Thanks, but there's no influencer budget this year."), "budget");
check("reason: agency", noReason("We already work with an agency for this."), "agency");
check("reason: in-house", noReason("We handle all influencer marketing in-house."), "in_house");
check("reason: no influencers", noReason("We don't work with influencers."), "no_influencers");
check("reason: timing", noReason("Not at the moment, maybe next quarter."), "timing");
check("reason: fit", noReason("It's not the right fit for our audience."), "fit");
check("reason: unknown", noReason("Not interested, thanks."), "");

// Dates
check("back on 12 January", backOn("I'm out of office and back on 12 January.", "2026-12-20T10:00:00Z"), "2027-01-12");
check("returning Monday, December 7th", backOn("Away, returning Monday, December 7th.", "2026-11-30T10:00:00Z"), "2026-12-07");
check("until March 3, 2027", backOn("On vacation until March 3, 2027.", "2026-11-30T10:00:00Z"), "2027-03-03");
check("no date", backOn("I am out of office with limited access to email.", "2026-11-30T10:00:00Z"), null);

console.log(fail ? `${fail} failed` : "all passed");
if (typeof process !== "undefined") process.exit(fail ? 1 : 0);
