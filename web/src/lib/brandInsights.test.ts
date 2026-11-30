import { brandInsights, roleOf } from "./brandInsights.ts";
import type { Activity, Brand, BrandContact, Campaign, EmailEvent } from "../types/index.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { fail++; console.error(`✗ ${name}\n  got  ${g}\n  want ${w}`); } else console.log(`✓ ${name}`); };

const brand = (id: string, name: string, status: string, extra: Partial<Brand> = {}) => ({ id, name, pipeline_status: status, status_updated_at: "2026-11-20T10:00:00Z", created_at: "2026-11-01T10:00:00Z", date_contacted: "2026-11-02", contact_email: `hello@${id}.com`, secondary_email: "", archived_at: null, lost_at: null, lost_reason: "", brief: { budget_max: 0, budget_min: 0 }, ...extra }) as unknown as Brand;
let n = 0;
const ev = (dir: "in" | "out", at: string, brandId: string, who: string, extra: Partial<EmailEvent> = {}) => ({ id: `e${++n}`, gmail_id: `g${n}`, thread_id: `t-${brandId}`, direction: dir, entity_type: "brand", entity_id: brandId, counterpart: who, subject: "", snippet: "", at, ...extra }) as EmailEvent;
const act = (id: string, text: string, at: string) => ({ id: `a${++n}`, user_id: "u", text, at, entity_type: "brand", entity_id: id }) as Activity;

const brands = [
  brand("won", "Wonder", "signed"),
  brand("neg", "Nego", "negotiating", { brief: { budget_max: 8000, budget_min: 0 } as never }),
  brand("int", "Intro", "interested"),
  brand("lost", "Lostco", "denied", { lost_reason: "pricing" }),
  brand("no", "Nope", "denied", { lost_reason: "Said no by email" }),
  brand("cold", "Cold", "contacted"),
];
const contacts = [{ id: "c1", brand_id: "won", first_name: "Ana", email: "ana@won.com", title: "Head of Partnerships" }, { id: "c2", brand_id: "no", first_name: "Ben", email: "ben@no.com", title: "CEO & Founder" }] as unknown as BrandContact[];
const events = [
  ev("out", "2026-11-02T09:00:00Z", "won", "ana@won.com"), ev("out", "2026-11-04T09:00:00Z", "won", "ana@won.com"), ev("in", "2026-11-05T09:00:00Z", "won", "ana@won.com", { intent: "interested" }),
  ev("out", "2026-11-02T09:00:00Z", "neg", "hello@neg.com"), ev("in", "2026-11-03T09:00:00Z", "neg", "hello@neg.com"),
  ev("out", "2026-11-02T09:00:00Z", "int", "hello@int.com"), ev("in", "2026-11-06T09:00:00Z", "int", "hello@int.com", { intent: "redirect", intent_to: "x@int.com" }),
  ev("out", "2026-11-02T09:00:00Z", "no", "ben@no.com"), ev("in", "2026-11-03T09:00:00Z", "no", "ben@no.com", { intent: "no_brand", reply_kind: "no", snippet: "We don't work with influencers, thanks." }),
  ev("out", "2026-11-02T09:00:00Z", "cold", "hello@cold.com"), ev("in", "2026-11-02T10:00:00Z", "cold", "hello@cold.com", { reply_kind: "auto", intent: "away", intent_until: "2026-12-01" }),
  ev("out", "2026-11-02T09:00:00Z", "lost", "hello@lost.com"),
];
const activities = [
  act("won", "Wonder updated to interested", "2026-11-05T10:00:00Z"), act("won", "Wonder updated to negotiating", "2026-11-08T10:00:00Z"), act("won", "Wonder updated to signed", "2026-11-12T10:00:00Z"),
  act("neg", "Nego updated to interested", "2026-11-04T10:00:00Z"), act("neg", "Nego updated to negotiating", "2026-11-10T10:00:00Z"),
  act("int", "Intro updated to interested", "2026-11-07T10:00:00Z"),
  act("lost", "Lostco updated to interested", "2026-11-06T10:00:00Z"), act("lost", "Lostco updated to negotiating", "2026-11-09T10:00:00Z"), act("lost", "Lostco updated to denied", "2026-11-15T10:00:00Z"),
  act("no", "Gmail: Nope moved to Denied — they said no", "2026-11-03T10:00:00Z"),
];
const campaigns = [{ id: "k1", brand_id: "won", status: "active", agreed_payment: 12000, archived_at: null }] as unknown as Campaign[];
const r = brandInsights({ brands, contacts, events, activities, campaigns, from: new Date("2026-11-01").getTime(), to: new Date("2026-12-01").getTime(), now: new Date("2026-11-30T10:00:00Z").getTime() });

eq("funnel", r.funnel, { reached: 6, replied: 5, interested: 4, negotiating: 3, signed: 1 });
eq("now", [r.now.interested, r.now.negotiating, r.now.signed], [1, 1, 1]);
eq("deal value: budget of the interested/negotiating brands", [r.now.dealValue, r.now.dealValued], [8000, 1]);
eq("stalled: Nego 20 days in negotiating, Intro 23 days interested", r.now.stalled.map((s) => [s.name, s.days]), [["Intro", 23], ["Nego", 20]]);
eq("period moves", [r.period.interested.length, r.period.signed.map((x) => x.name), r.period.lost.map((x) => x.name), r.period.notInterested.map((x) => x.name)], [4, ["Wonder"], ["Lostco"], ["Nope"]]);
eq("why lost: your pick", r.lostWhy.map((l) => [l.label, l.count]), [["Pricing didn't work", 1]]);
eq("why not interested: their own words", r.notInterestedWhy.map((l) => [l.label, l.count]), [["Doesn't do influencer marketing", 1]]);
eq("dropped after negotiating", r.droppedAfter, [{ stage: "negotiating", count: 1 }]);
eq("win: days, people, nudges, value, who answered", r.wins.map((w) => [w.name, w.days, w.people, w.nudges, w.value, w.firstFrom]), [["Wonder", 10, 1, 1, 12000, "Ana · Head of Partnerships"]]);
eq("speed medians", r.speed, { toReply: 2, toInterest: 1, toNegotiate: 3, toSign: 4 });
eq("answers by kind", r.answers, { interested: 1, redirect: 1, away: 1, noBrand: 1, noPerson: 0, plain: 1 });
eq("who answers", r.whoAnswers.map((w) => [w.role, w.replies, w.interested, w.said_no]), [["Shared inbox", 2, 0, 0], ["Founder / CEO", 1, 0, 1], ["Partnerships & influencer", 1, 1, 0]]);
eq("roles", [roleOf("Influencer Marketing Manager", false), roleOf("CMO", false), roleOf("Co-founder", false), roleOf("", true), roleOf("Engineer", false)], ["Partnerships & influencer", "Marketing & brand", "Founder / CEO", "Shared inbox", "Other roles"]);

if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("all brand insight tests pass");
