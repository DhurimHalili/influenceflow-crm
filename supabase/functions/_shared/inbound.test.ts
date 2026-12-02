// Run: node --experimental-strip-types supabase/functions/_shared/inbound.test.ts
import { mergeInbound, readInbound, worthAsking } from "./inbound.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const mail = (from: string, subject: string, body: string, extra: Record<string, unknown> = {}) => ({ from, subject, snippet: body.slice(0, 160), body, labels: ["INBOX"], headers: {}, own: ["granit@agency.com"], ...extra });

// Granit's real one (Dec 1 2026): a website-form brief from a brand.
const ds18 = mail("Daniel Rosenstein <DRosenstein@ds18.com>", "New project", `Hi Grannset,

Name: Daniel Rose
Company: DS18
I am a: Brand or manufacturer
Category: Performance & aftermarket
Objective: Build awareness

About the project:
We are looking to Recruit three working car audio installers for a DS18 pilot. Each creator should install a DS18 product in a real vehicle, explain fitment and installation trade-offs, and publish an honest, disclosed YouTube review with a tracked link to DS18.com. Quote one long-form video and two vertical clips per creator. Itemize agency fees, creator fees, install labor, shipping, and usage rights for DS18 product pages and paid ads. Include the proposed creator handles and timeline to publish.`);
const d = readInbound(ds18);
eq("DS18 is a brand that wants creators", [d?.category, d?.kind, d?.name, d?.company], ["brand_needs_creators", "brand", "Daniel Rose", "DS18"]);
eq("…strong (form + company email + platform + quote)", (d?.score || 0) >= 9, true);
eq("…what they want, in their words", d?.summary.startsWith("We are looking to Recruit three working car audio installers"), true);

eq("a brand writing plainly", readInbound(mail("Mia <mia@glowskin.com>", "Influencer campaign", "Hi! I'm the influencer marketing manager at Glow Skin. We're looking for 5 beauty creators on YouTube for our spring launch — could you share rates for a sponsored video?"))?.category, "brand_needs_creators");
eq("a creator who wants management", readInbound(mail("Sam <samplays@gmail.com>", "Management", "Hey, I'm a gaming YouTuber with 180k subscribers (youtube.com/@samplays). I'm looking for management to help me land brand deals — would you represent me?"))?.category, "creator_management");
eq("an agency proposing to work together", readInbound(mail("Leo <leo@starlink-talent.com>", "Partnership", "Hi, I run a talent management agency in Berlin. We'd love to partner — we can bring our brands to your creators and share our roster with you."))?.category, "agency_partnership");

// Never
eq("cleaning service", readInbound(mail("Clean Co <hello@sparkleclean.com>", "Office cleaning", "We offer janitorial and office cleaning services for creators' studios. Our brand is trusted by 200 companies. Looking for new clients — book a call.")), null);
eq("web design pitch dressed as creators", readInbound(mail("Ali <ali@webstudio.io>", "Grow your agency", "We help agencies grow — we build websites for influencer agencies and creators. Book a call this week?")), null);
eq("video editor for hire", readInbound(mail("Ed <ed@gmail.com>", "Editing", "Hi! I can edit your creators' YouTube videos — I'm an editor for hire, 5 years of experience.")), null);
eq("newsletter", readInbound(mail("Brand News <news@brand.com>", "Our new launch", "Our brand is launching a creator program on YouTube! View this email in your browser. Unsubscribe")), null);
eq("a lead's old thread reply is weak", readInbound(mail("Mia <mia@glowskin.com>", "Re: rates", "We're looking for creators on YouTube for our launch.", { headers: { "in-reply-to": "<x>" } })), null);

// Website forms (security pass Dec 2026): a real form service earns the bonus; a sender that only SAYS it's a form
// (its own domain, a Reply-To pointing at someone else) is never trusted on its own.
const formBody = "Name: Anna Berg\nCompany: Northstar\nEmail: anna@northstar.com\nMessage: We're looking for 3 tech YouTube creators for a sponsored video campaign next month.";
const viaWix = readInbound(mail("Wix Forms <no-reply@wix.com>", "New form submission", formBody, { replyTo: "Anna Berg <anna@northstar.com>" }));
eq("form service → lead under the visitor's address, with the bonus", [viaWix?.email, viaWix?.unverified, viaWix?.reasons[0]], ["anna@northstar.com", false, "Came through your website contact form"]);
const faked = readInbound(mail("Site <noreply@cheap-sender.biz>", "New form submission", formBody, { replyTo: "Anna Berg <anna@northstar.com>" }));
eq("claimed form → flagged, unverified", [faked?.unverified, /isn't a form service/.test(faked?.reasons[0] || "")], [true, true]);
eq("…never 'new' on rules alone, even with the AI's yes", [mergeInbound(faked, null)?.status, mergeInbound(faked, { verdict: "yes", kind: "brand", why: "", confidence: 0.95, wants: "" })?.status], ["unsure", "unsure"]);
eq("…never told it came through your form", (faked?.reasons || []).includes("Came through your website contact form"), false);

// Worth asking the AI?
eq("ask the AI on a close call", worthAsking(mail("Nora <nora@acme.com>", "Collab", "Hi, we'd love to collab with one of your YouTube creators on a review.")), true);
eq("never on a pitch", worthAsking(mail("Ali <ali@webstudio.io>", "Collab", "We build websites. Book a call to collab?")), false);

// Rules + AI
eq("both agree → new", mergeInbound(d, { verdict: "yes", kind: "brand", why: "", confidence: 0.9, wants: "" }), { status: "new", by: "both" });
eq("rules yes, AI no → you decide", mergeInbound(d, { verdict: "no", kind: "other", why: "", confidence: 0.8, wants: "" }), { status: "unsure", by: "rules" });
eq("only the AI → you decide", mergeInbound(null, { verdict: "yes", kind: "brand", why: "", confidence: 0.85, wants: "" }), { status: "unsure", by: "ai" });
eq("the AI alone, not sure enough → drop", mergeInbound(null, { verdict: "yes", kind: "brand", why: "", confidence: 0.6, wants: "" }), null);
eq("strong rules, no AI → new", mergeInbound(d, null), { status: "new", by: "rules" });

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all inbound tests pass");
