// Run: node --experimental-strip-types supabase/functions/_shared/dealWords.test.ts
// The yes / no corpus (owner, Dec 10 2026: "100% accuracy — never Roster or Denied because the system wasn't good
// enough; if the AI fails the CRM must still get it"). Every line is a way people really answer; names are made up.
import { backsOut, dealHold } from "./dealWords.ts";
import { isPlainYes, readAgainstOffer, readMine, readPrices } from "./priceReader.ts";
import { classifyIncoming, guardNo } from "./replyReader.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name.replace(/\n+/g, " ⏎ "), ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const offer = { offers: [{ key: "video" as const, amount: 500 }], asking: { video: 800 } };
/** Anything in this email that the rules would read as a deal (price agreed or a plain yes). */
const deal = (s: string) => readPrices(s).agreed.length > 0 || readAgainstOffer(s, offer).agreed.length > 0 || isPlainYes(s);
const kind = (s: string) => classifyIncoming({ text: s });

// ---- their yes: a deal -------------------------------------------------------------------------------------------
for (const s of [
  "Deal!",
  "Yes, deal.",
  "Ok",
  "Okay, let's do it.",
  "Sounds good! Let's do it.",
  "Sounds great, count me in.",
  "Perfect, let's lock it in!",
  "Yes please, send over the brief.",
  "Deal! When is the deadline?",
  "Sounds good! Please send the contract.",
  "Absolutely, looking forward to it!",
  "Hi Sam,\n\nSounds good to me!\n\nBest,\nAlex",
  "Sounds good to me!\n\nOn Tue, Dec 1, 2026 at 10:00 AM Sam <sam@agency.test>\nwrote:\n> Would you do $500 for the integration?",
  "Sounds good, I'll send the script by Friday.",
  "Sounds good! Let me know if you have any questions.",
  "Fechado! Pode mandar o contrato.",
  "Combinado, pode mandar o briefing.",
  "Sí, perfecto. Trato hecho.",
  "Einverstanden, schick mir das Briefing.",
  "D'accord, ça marche !",
  "Va bene, affare fatto.",
  "Akkoord, stuur maar het contract.",
  "Tamam, anlaştık.",
  "Zgoda, wysyłaj brief.",
  "Sounds good, please send the contract for review.",
  "Yes, that would be fine.",
  "Ok dann schicken Sie mir den Vertrag zu. Danke",
  "No problem at all, I'd be happy to work at that rate for our first collaboration.",
]) eq(`their yes is a deal: ${s.slice(0, 50)}`, deal(s), true);

for (const s of ["$500 works for me.", "$500 is fine by me.", "Ok, $500 works for me. Send the brief over.", "Happy to go ahead at $500!"])
  eq(`yes to your $500: ${s}`, readAgainstOffer(s, offer).agreed.map((h) => h.amount), [500]);

// ---- looks like a yes, isn't one: never Roster ---------------------------------------------------------------------
for (const s of [
  // negated
  "$500 doesn't work for me.",
  "$500 for the integration doesn't work for me.",
  "I'm not sure $500 works for me.",
  "$500 is not fine by me.",
  "Not sure that works for us.",
  "No deal.",
  "That's not a deal for us.",
  "That doesn't sound good to me.",
  // conditional
  "$500 works for me if you also cover shipping.",
  "$500 would work for me only if it's a 30 second mention.",
  "Happy to do $500 if it's a 60 second integration.",
  "I'd be happy to move forward at $500 once I see the brief.",
  "We accept $500 for the integration, pending brand approval.",
  "Sounds good as long as the deadline is after the 20th.",
  "Ok, provided you pay upfront.",
  // postponed
  "Sounds good! I'll discuss the $500 offer with him and get back to you.",
  "Sounds good, let me check with my manager.",
  "Sounds good, I'll think about it.",
  "Sounds good but I need to check my schedule first.",
  "Great, I'll confirm tomorrow.",
  "Thanks! I'll get back to you.",
  "Yes I received the $500 offer, I'll get back to you.",
  "Let me run it by my team and I'll let you know.",
  "Looks good, waiting on my manager's approval.",
  "Vou pensar e te falo.",
  "Ich überlege es mir.",
  // a counter, a question, an acknowledgement
  "Let's do $650 instead.",
  "Agreed, but we need $700.",
  "I agree $500 is low, we'd need $700.",
  "Sounds good, is that per video?",
  "Sounds good?",
  "Ok, thanks.",
  "Ok got it, thanks!",
  "Noted.",
  "Thanks for the offer!",
  // refused
  "I can't do $500.",
  "I can't accept $500.",
  "We will pass at $500 but could do $700.",
  "Not interested at that price.",
  "Never mind, we'll pass.",
  "$500 is too low for me.",
  "Não dá, o mínimo é 800.",
  "Das geht leider nicht.",
  // hedged, handed on, or past tense
  "Sounds good in principle.",
  "Sounds good for now.",
  "Probably works for me.",
  "$500 should work.",
  "I would've accepted $500 last month.",
  "Yeah no.",
  "Sounds good, sending it to my manager now.",
  "Let me get back to you on that.",
  "Sounds good! Talk tomorrow to finalize.",
  "I'm in! Just need to confirm with my agency.",
  "Deal. Actually wait, let me think.",
  "Is $500 your final offer? If so, deal.",
  "Deal, pending contract review.",
  "Deal, subject to contract.",
  "My friend said $500 works for him.",
  // interest or an answer to another question, not a deal
  "Yes, I'm interested! Send over the details whenever you have them.",
  "Yes, please send me every offer with the brand and the price.",
  "Yes, I have a YouTube channel with 6000 subscribers.",
  "Yeah, let me know more details.",
]) eq(`not a deal: ${s.slice(0, 60)}`, deal(s), false);

// ---- their own price is not a deal ---------------------------------------------------------------------------------
eq("a refused number is never their price", readPrices("I can't do $1400 for a Standard Integration. My rate for a standard integration is $2000.").agreed.length, 0);
eq("a refusal holds the whole email", !!dealHold("I can't do $1400 for a Standard Integration. My rate for a standard integration is $2000, which works for me.", "them"), true);
eq("pending holds the whole email", !!dealHold("Sounds good! I'll discuss the $850 offer with the team and get back to you.", "them"), true);
eq("a plain yes holds nothing", dealHold("Sounds good, let's do it! I'll send the script once I have the brief.", "them"), "");

// ---- your yes ------------------------------------------------------------------------------------------------------
const theirs = { video: 1100 };
eq("you: plain yes after their price", isPlainYes("Sounds good. We'll get back to you once we have the full details.", "me"), true);
eq("you: plain yes, sign-off", isPlainYes("Sounds good, looking forward to working together!\n\nBest,\nSam", "me"), true);
eq("you: deciding later is not a yes", isPlainYes("Sounds good, I'll check with the brand and get back to you.", "me"), false);
eq("you: confirm later is not a yes", isPlainYes("Thanks! I'll confirm shortly.", "me"), false);
eq("you: accept their price", readMine("We can accept $1,100 for the integration.", theirs).accepted?.amount, 1100);
eq("you: accept with a condition is not a yes", readMine("We can accept $1,100 for the integration if the video goes live in January.", theirs).accepted, null);
eq("you: accept pending the brand is not a yes", readMine("We can accept $1,100 for the integration, pending the brand's approval.", theirs).accepted, null);
eq("you: can't accept is not a yes", readMine("We can't accept $1,100 for the integration.", theirs).accepted, null);

// ---- their no: Denied only for a clear no ---------------------------------------------------------------------------
for (const s of [
  "Not interested, thanks.",
  "No, thank you.",
  "No, sorry.",
  "Thanks but no thanks.",
  "I'm going to decline this one.",
  "I'll sit this one out.",
  "Hard pass.",
  "Not for me, but thanks!",
  "This isn't something I'd do.",
  "Please take me off your list.",
  "Never mind, we'll pass.",
  "Não tenho interesse, obrigado.",
  "No me interesa, gracias.",
  "Kein Interesse, danke.",
  "Pas intéressé, merci.",
  "Non sono interessato, grazie.",
  "Geen interesse, bedankt.",
  "İlgilenmiyorum, teşekkürler.",
  "Nie jestem zainteresowany, dziękuję.",
  "Nej tack, inte intresserad.",
  "No.",
  "No, thanks.\n\nBest,\nSam",
  "Yeah no.",
  "Not interested in your offer.",
  "Unfortunately, we'll have to pass.",
]) eq(`clear no: ${s}`, kind(s), "no");

for (const s of [
  // a counter about money
  "$500 doesn't work for me.",
  "I can't accept $500.",
  "Not interested at that price.",
  "We will pass at $500 but could do $700.",
  "I'm not interested in the $500 offer, my rate is $800.",
  // a door left open
  "Not right now, but send me your media kit.",
  "Not interested right now but feel free to reach out next year.",
  // a yes with a timing problem
  "Sounds great! Unfortunately I'm fully booked until March.",
  "Unfortunately I don't have time this month.",
  // polite, unclear
  "We're good, thanks.",
  "I'm all set, thanks.",
  // something else is on the table
  "Not interested in a dedicated video, but an integration works.",
  "I'm not interested in doing a short, happy to do the integration though.",
  "We're not taking new sponsors until Q2, but would love to talk then.",
]) eq(`only maybe: ${s}`, kind(s), "maybe_no");

for (const s of [
  "No problem, send the brief!",
  "No worries at all, happy to help.",
  "No. The video goes live Friday.",
  "Yeah no worries!",
  "Can't wait to work together!",
  "If you're not interested, no worries.",
  "Sounds good, we're good with $500.",
  "Sounds great, send over the details.",
  "Hi,\nThanks for reaching out.\n\nThis email and any attachments are confidential. If you are not the intended recipient, please delete this email and notify the sender.",
  "Sounds good!\n\nEm qua., 9 de dez. de 2026 às 10:00, Sam <sam@agency.test> escreveu:\n> Not interested? Remove you from the list?",
  "Perfeito!\n\nEl mié, 9 dic 2026 a las 10:00, Sam escribió:\n> No interest? We'll stop emailing.",
]) eq(`not a no: ${s.slice(0, 50)}`, kind(s), "");

// ---- the AI's no is guarded the same way -----------------------------------------------------------------------------
eq("AI no on a counter → maybe", guardNo("no", "I can't do $500, my minimum is $800."), "maybe_no");
eq("AI no with a yes in it → maybe", guardNo("no", "Sounds great! Unfortunately not this month."), "maybe_no");
eq("AI no with an open door → maybe", guardNo("no", "Not right now, but send me your media kit."), "maybe_no");
eq("AI no on a clear no stays", guardNo("no", "Not interested, please remove me from your list."), "no");
eq("AI no on a plain no stays", guardNo("no", "Not interested, thanks."), "no");
eq("other kinds pass through", guardNo("team", "$500"), "team");

// ---- a deal taken back -----------------------------------------------------------------------------------------------
eq("backs out: pass on the price", !!backsOut("Hi, after talking to the team we will have to pass on $1,500."), true);
eq("backs out: not at that price", !!backsOut("Sorry, we can't do it at that price after all."), true);
eq("backs out: deal off", !!backsOut("We need to back out of the deal, sorry."), true);
eq("not backing out: a date", backsOut("I can't do the 15th, could we do the 18th?"), "");
eq("not backing out: a thank-you", backsOut("Thanks! Excited to get started."), "");
eq("not backing out: a floor", backsOut("We can't go below $1,500 for future videos."), "");

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all deal-word tests pass");
