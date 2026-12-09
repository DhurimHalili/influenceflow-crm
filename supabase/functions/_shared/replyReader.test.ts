// Run: node --experimental-strip-types supabase/functions/_shared/replyReader.test.ts
import { brandInterest, classifyIncoming, declineLevel, isAck, isReaction, mergeReading, myReplyIntent, notAReply, quotedOwnDate, referralOf, replyTone, stripQuoted } from "./replyReader.ts";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};

// ---- incoming ---------------------------------------------------------------------
check("management auto-decline (real toptechtubers mail)", classifyIncoming({ fromOther: true, subject: "Re: On fire?", text: "Hi there, We're not interested in this opportunity at present. Please note we do not follow up on rejection emails. Thank you," }), "managed_no");
check("same text from the creator's own address = auto no", classifyIncoming({ subject: "Re: On fire?", text: "Hi there, We're not interested in this opportunity at present. Please note we do not follow up on rejection emails." }), "managed_no");
check("out of office header", classifyIncoming({ headers: { "Auto-Submitted": "auto-replied" }, subject: "Re: collab", text: "I'm away until Monday." }), "auto");
check("out of office subject", classifyIncoming({ subject: "Automatic reply: A real clash?", text: "Thanks for your email. I am currently on vacation." }), "auto");
// Out-of-office by its words when no header says so (owner, Dec 8 2026).
check("OOO subject: Out of Office", classifyIncoming({ subject: "Out of Office: Collab", text: "Thanks for your note." }), "auto");
check("OOO subject: OOO for Holiday (real)", classifyIncoming({ subject: "OOO for Holiday Re: got busted?", text: "Hi there, Our team is honoring a holiday break and will be away from the office. We will be checking email sporadically during this time." }), "auto");
check("OOO body: I am currently OOO (real)", classifyIncoming({ subject: "Re: that restoration?", text: "Hi, Thank you for your email. I am currently OOO and will return Monday Thank you for your patience, and I will respond as soon as possible upon my return." }), "auto");
check("OOO body: parental leave", classifyIncoming({ subject: "Re: x", text: "I'm on parental leave and will be back January 2027." }), "auto");
check("OOO body: limited access", classifyIncoming({ subject: "Re: x", text: "I'm travelling with limited access to email." }), "auto");
check("OOO subjects in other languages", ["Automatische Antwort: x", "Respuesta automática: x", "Risposta automatica: x", "Automaattinen vastaus: x", "Autosvar: x", "Automatyczna odpowiedź: x", "Automatická odpověď: x", "Otomatik yanıt: x", "Автоматический ответ: x", "自动回复: x", "자동 회신: x", "Abwesenheitsnotiz: x"].map((subject) => classifyIncoming({ subject, text: "Danke." })), Array(12).fill("auto"));
check("a subject that only mentions an office is not auto", classifyIncoming({ subject: "Re: Office chair review", text: "Sounds good, send details." }), "");
check("a real yes that mentions travelling is a reply", classifyIncoming({ subject: "Re: x", text: "I'm traveling until Monday but yes, I'm interested — send details." }), "");
check("an OOO that declines stays managed_no", classifyIncoming({ subject: "Automatic reply: x", text: "I'm away. We're not interested in this opportunity at present." }), "managed_no");
check("manager says yes", classifyIncoming({ fromOther: true, text: "Hi, I manage Weenie's partnerships — happy to chat, here is the media kit." }), "team");
check("creator yes", classifyIncoming({ text: "Yes, I would be interested. On Thu, Oct 29, 2026 at 4:28 PM Dhurim Halili <dhurimi@mimibridge.com> wrote: Hey Weenie, not interested? no worries" }), "");
check("creator personal no", classifyIncoming({ text: "Thanks for reaching out but I'm not interested right now." }), "no");
check("conditional no is not a no", classifyIncoming({ text: "Sounds cool. If it's not a fit for you no worries, send details!" }), "");
check("question is not a no", classifyIncoming({ text: "Are you not interested in shorts too?" }), "");
check("quoted no ignored", classifyIncoming({ text: "Sure, send the brief. On Mon, Nov 2, 2026 at 3:52 PM Mitchell <m@x.com> wrote: we will pass on this" }), "");

// ---- clear no vs maybe-no ---------------------------------------------------------------
const han = "Hi, Not at the moment. Thanks, Han On Wed, Nov 4, 2026 at 11:00 PM Dhurim Halili <dhurimi@mimibridge.com> wrote: It seems you missed my email. Are you interested in this brand partnership opportunity?";
check("'Not at the moment.' (real reply) = no", classifyIncoming({ subject: "Re: A standoff?", text: han }), "no");
check("preview cut before 'wrote:' still drops the quote", declineLevel("Sounds great, send the brief! On Wed, Nov 4, 2026 at 11:00 PM Dhurim Halili <dhurimi@mimibr"), "");
check("bare No.", classifyIncoming({ text: "Hi, No. Thanks" }), "no");
check("Nope", classifyIncoming({ text: "Nope" }), "no");
check("Nah, thanks", classifyIncoming({ text: "Hey Dhurim, nah thanks." }), "no");
check("No problem is not a no", classifyIncoming({ text: "No problem, send it over." }), "");
check("No worries is not a no", classifyIncoming({ text: "Hi! No worries at all, what's the budget?" }), "");
check("No way! is not a no", classifyIncoming({ text: "No way! I love TRYX." }), "");
check("curly apostrophe", classifyIncoming({ text: "I\u2019m not interested, thanks." }), "no");
check("not really interested", classifyIncoming({ text: "Not really interested in this one." }), "no");
check("not this time", classifyIncoming({ text: "Thanks, but not this time." }), "no");
check("doesn't fit my channel", classifyIncoming({ text: "Appreciate it but it doesn't fit my channel." }), "no");
check("I'll pass", classifyIncoming({ text: "I'll pass, thanks" }), "no");
check("we don't do sponsored", classifyIncoming({ text: "We don't do sponsored videos." }), "no");
check("no + asks for kit = maybe", classifyIncoming({ text: "Not right now, but send me your media kit for later." }), "maybe_no");
check("probably not = maybe", classifyIncoming({ text: "Probably not, to be honest." }), "maybe_no");
check("I don't think so = maybe", classifyIncoming({ text: "Hi, I don't think so." }), "maybe_no");
check("maybe later = maybe", classifyIncoming({ text: "Maybe later in the year." }), "maybe_no");
check("too busy = maybe", classifyIncoming({ text: "I'm too busy with uploads this month." }), "maybe_no");
check("fully booked = maybe", classifyIncoming({ text: "We're fully booked until January." }), "maybe_no");
check("reach out next year = maybe", classifyIncoming({ text: "Reach out again next year." }), "maybe_no");
check("booked a call is not a maybe", classifyIncoming({ text: "I booked a call slot for Tuesday." }), "");
check("let me get back to you = normal", classifyIncoming({ text: "Let me get back to you next week." }), "");
check("interested = normal", classifyIncoming({ text: "Yes, interested! What's the budget?" }), "");
check("team says not at the moment = managed_no", classifyIncoming({ fromOther: true, text: "Not at the moment, thanks." }), "managed_no");
check("thanks for the kit + no = no", classifyIncoming({ text: "Thanks for the media kit. We're not interested at this time." }), "no");
check("team says maybe later = team", classifyIncoming({ fromOther: true, text: "Maybe later in the year." }), "team");

// ---- stop-emailing-me, team voice -------------------------------------------------------
const shevon = "Hey Dhurim, Thanks for reaching out and being interested in working with us but we are not interested. If you could remove us from your mailing list we'd appreciate it. All the best, Enobong Etteh Partnerships Manager";
check("partnerships inbox says no = managed_no (Shevon)", classifyIncoming({ from: "partnerships@s7onstudios.com", text: shevon }), "managed_no");
check("Partnerships Manager signature says no = managed_no", classifyIncoming({ from: "shevon@gmail.com", text: shevon }), "managed_no");
check("'remove us from your mailing list' as an if = still a no", declineLevel("If you could remove us from your mailing list we'd appreciate it."), "no");
const rehab = "I didn't miss anything. I have already worked with Corsair and TRYX. If they want to work with me then they can email me direction. Please loose my email Thank you Sent from Yahoo Mail for iPhone";
check("'Please loose my email' (PC Rehab) = no", classifyIncoming({ from: "krmoses@yahoo.com", text: rehab }), "no");
check("stop emailing me = no", classifyIncoming({ text: "Stop emailing me." }), "no");
check("don't contact me again = no", classifyIncoming({ text: "Please don't contact me again." }), "no");
check("creator's own business inbox is the creator", classifyIncoming({ from: "owensvaultbusiness@gmail.com", text: "Not interested, thanks." }), "no");
check("partnerships inbox says yes = team", classifyIncoming({ from: "partnerships@studio.com", text: "Sure, send the brief over." }), "team");
check("my manager handles it (creator speaking) is not team voice", classifyIncoming({ from: "sam@gmail.com", text: "Sounds good! My manager handles deals." }), "");
check("email me the details is not a stop", classifyIncoming({ text: "Email me the details please." }), "");

// ---- AI second opinion ---------------------------------------------------------------------
const ai = (answer: "declined" | "interested" | "neutral", writer: "creator" | "team" | "automatic", confidence = 0.9) => ({ answer, writer, confidence });
check("AI: manager signed the no → managed_no", mergeReading("no", ai("declined", "team")), "managed_no");
check("AI: autoresponder no → managed_no", mergeReading("", ai("declined", "automatic")), "managed_no");
check("AI: creator no the rules missed → no", mergeReading("", ai("declined", "creator")), "no");
check("AI: unsure no → only maybe", mergeReading("", ai("declined", "creator", 0.65)), "maybe_no");
check("AI: rules said no, AI says interested → maybe (you decide)", mergeReading("no", ai("interested", "creator")), "maybe_no");
check("AI: maybe confirmed interested → normal", mergeReading("maybe_no", ai("interested", "creator")), "");
check("AI: low confidence changes nothing", mergeReading("no", ai("interested", "creator", 0.4)), "no");
check("AI: team yes stays team", mergeReading("team", ai("interested", "creator")), "team");
check("AI: never touches header auto", mergeReading("auto", ai("interested", "creator")), "auto");

// ---- your reply to an inbound lead ----------------------------------------------------
check("asks for media kit", myReplyIntent("Thanks for getting back to me. Could you send over your media kit and rate card? On Mon, Nov 2, 2026 at 15:52 mitchell fane <a@b.com> wrote: Yes, I would be interested."), "yes");
check("sure", myReplyIntent("Sure, sounds good!"), "yes");
check("let's talk", myReplyIntent("Hi Anna, let's set up a call this week."), "yes");
check("not a fit", myReplyIntent("Hi Mark, thanks — it's not a fit for our roster right now."), "no");
check("we'll pass", myReplyIntent("Appreciate it, but we'll pass on this one."), "no");
check("unfortunately we can't", myReplyIntent("Unfortunately we can't take on new creators at the moment."), "no");
check("unfortunately + yes", myReplyIntent("Unfortunately I missed this earlier! Yes, we're interested — send your rates."), "yes");
check("unclear", myReplyIntent("Thanks, got it."), "");
check("no beats yes", myReplyIntent("Thanks for the media kit. We're not interested at this time."), "no");

// ---- quoted own email -------------------------------------------------------------------
const own = ["dhurimi@mimibridge.com", "dhurim@mimibridge.com"];
const bump = "Hi Weenie, You might have missed my email, would you be interested in this chance to collaborate with brands? On Thu, Oct 29, 2026 at 9:28 PM Dhurim Halili <dhurimi@mimibridge.com> wrote: Hey";
const d = quotedOwnDate(bump, own);
check("bump quotes own email", d ? [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()] : null, [2026, 9, 29, 21, 28]);
check("quote of them is not own", quotedOwnDate("Thanks! On Mon, Nov 2, 2026 at 3:52 PM mitchell fane <aussietechbuilds@gmail.com> wrote: Yes", own), null);
check("strip quoted", stripQuoted("Great. On Mon, Nov 2, 2026 at 3:52 PM X <x@y.com> wrote: old"), "Great.");

check("tone: interested", replyTone("Yes, I would be interested. On Thu, Oct 29, 2026 at 4:28 PM X <x@y.com> wrote: hey"), "yes");
check("tone: rates sent", replyTone("Yes I have attached my metrics. My rate is currently $500 for a 2-3 minute integration."), "yes");
check("tone: declined", replyTone("Thanks but we're not interested right now."), "no");
check("tone: neutral", replyTone("Got it, thanks."), "");

// ---- pointed to someone else ------------------------------------------------------
const me = ["dhurim@mimibridge.com", "nick@gmail.com"];
check("manager by email", referralOf("Hey! Please reach out to my manager Jane at jane@topagency.com for anything business related.", me), { email: "jane@topagency.com", role: "manager" });
check("loop in team", referralOf("Thanks for this. Can you loop in my team on team@nickmedia.co? They handle all collabs.", me), { email: "team@nickmedia.co", role: "team" });
check("agent handles deals", referralOf("My agent handles all deals: sam@talentco.com", me), { email: "sam@talentco.com", role: "agent" });
check("address only in the quote is ignored", referralOf("Sounds good!\n\nOn Thu, Oct 29, 2026 at 9:28 PM X <x@y.com> wrote: contact my manager jane@topagency.com", me), null);
check("their own address in signature is not a referral", referralOf("Love it, let's talk.\nNick\nnick@gmail.com", me), null);
check("an address without a role word is ignored", referralOf("Please email bob@random.com", me), null);
check("your own company address is never their team", referralOf("Contact my manager at dhurimi@mimibridge.com", me), null);

// ---- reactions and acknowledgements -------------------------------------------------
check("real: Gmail emoji reaction", classifyIncoming({ subject: "Re: A Big Letdown...", text: "👌 Deniel reacted via Gmail On Thu, Nov 12, 2026 at 2:27 PM Dhurim Halili <dhurim@mimibridge.com> wrote: Great to have you on board." }), "reaction");
check("reaction from a team address is still a reaction", classifyIncoming({ fromOther: true, text: "👍 Jane reacted via Gmail" }), "reaction");
check("Outlook-style reaction", isReaction("Sam reacted to your message"), true);
check("Gmail reaction in Portuguese (Ancient Gameplays)", isReaction("🙏 Ancient Gameplays reagiu através do Gmail Dhurim Halili <dhurimi@mimibridge.com> escreveu (quarta, 9/12/2026 à(s) 10:35): We can work with €790 since this would also be our first collaboration."), true);
check("Gmail reaction in Spanish", isReaction("👍 Lucía reaccionó a través de Gmail"), true);
check("Gmail reaction in French", isReaction("❤️ Jean a réagi via Gmail"), true);
check("Gmail reaction in German", isReaction("😂 Max hat über Gmail reagiert"), true);
check("Gmail reaction in Italian", isReaction("👏 Giulia ha reagito tramite Gmail"), true);
check("a reaction classifies as a reaction, not a reply", classifyIncoming({ text: "🙏 Ancient Gameplays reagiu através do Gmail" }), "reaction");
check("a real reply that starts with an emoji is a reply", isReaction("🙏 Thanks Dhurim! I'll send the script via Gmail tomorrow, our audience reacted well last time."), false);
check("an emoji reply with no Gmail line is a reply", isReaction("👍 Sounds good, reach out when the brief is ready"), false);
check("talking about a reaction is not one", isReaction("Hi! My audience reacted really well to the last sponsor, happy to share numbers. They reacted via Gmail comments too."), false);
check("a reaction is not a reply", [notAReply("reaction"), notAReply("auto"), notAReply(""), notAReply("no")], [true, true, false, false]);
check("AI never overrides a reaction", mergeReading("reaction", { answer: "interested", writer: "creator", confidence: 0.95 }), "reaction");
check("ack: thanks", isAck("Thanks!"), true);
check("ack: got it, talk soon + name", isAck("Hi Dhurim, got it, talk soon! Deniel"), true);
check("ack: thanks for the update", isAck("Perfect, thank you so much for the update."), true);
check("ack with quoted history", isAck("Sounds good, thanks! On Thu, Nov 12, 2026 at 2:27 PM Dhurim <d@x.com> wrote: Could you confirm?"), true);
check("not an ack: a question", isAck("Thanks! When do you need the draft?"), false);
check("not an ack: news", isAck("Thanks, I'll send the draft on Friday."), false);
check("not an ack: real: agreement with a question", isAck("Hi Dhurim, I think $3500 is a reasonable offer for our first collaboration, so I'm open to moving forward at that rate. Could you let me know which brand this campaign is for"), false);
check("not an ack: no ack words", isAck("Deniel"), false);
check("not an ack: empty", isAck(""), false);
// It's Joel, Dec 2 2026: on the roster, his last word was a warm sign-off — nothing owed, at most a 👍
check("ack: look forward + Outlook signature", isAck("Sounds good, look forward to working with you. Speak soon, Joel Sent from Outlook for iOS From: Granit Demaj <g@x.com> Sent: Tuesday, 24 November 2026 18:19:36 To: Joel"), true);
check("ack: looking forward to the collab", isAck("Amazing, looking forward to the collab! Sam"), true);
check("not an ack: agreeing to a rate", isAck("No problem at all, I'd be happy to work at that rate for our first collaboration, Thanks, Joel Sent from Outlook for iOS"), false);
check("not an ack: looking forward + a question", isAck("Looking forward to it — when is the deadline?"), false);

// Brands (owner, Nov 30 2026): their partnerships@ inbox and colleagues ARE the brand.
check("brand partnerships@ no = a real no", classifyIncoming({ brand: true, from: "partnerships@acme.com", text: "Thanks for reaching out, but we're not interested at this time." }), "no");
check("brand colleague in thread = a normal reply", classifyIncoming({ brand: true, fromOther: true, from: "anna@acme.com", text: "Hi, looping in, happy to chat." }), "");
check("same partnerships@ no for a creator stays managed", classifyIncoming({ from: "partnerships@creator.com", text: "Thanks for reaching out, but we're not interested at this time." }), "managed_no");
check("interest: send options", brandInterest("Hi! This sounds interesting. Could you send over some options for creators in gaming?"), true);
check("interest: which creators?", brandInterest("Which creators do you have in the DACH region?"), true);
check("interest: rates", brandInterest("What are their rates for a 60s integration?"), true);
check("interest: call", brandInterest("Happy to hop on. Let's set up a call next week."), true);
check("interest: we'd be interested", brandInterest("We'd be interested in a test campaign in Q1."), true);
check("not interest: no", brandInterest("We're not interested, thanks."), false);
check("not interest: maybe later", brandInterest("Maybe later, we're fully booked this quarter."), false);
check("not interest: on file", brandInterest("Thanks, we'll keep you on file and reach out if something comes up."), false);
check("not interest: thanks only", brandInterest("Thanks, got it!"), false);
check("not interest: if we", brandInterest("If we are interested we will let you know."), false);

console.log(fail ? `${fail} failed` : "all passed");
if (typeof process !== "undefined") process.exit(fail ? 1 : 0);
