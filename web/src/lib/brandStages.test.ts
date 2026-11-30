import { journeyOf, journeys, brandRank, stalled, closedLabel } from "./brandStages.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { fail++; console.error(`✗ ${name}\n  got  ${g}\n  want ${w}`); } else console.log(`✓ ${name}`); };
const b = (status: string, extra: Record<string, unknown> = {}) => ({ id: "b1", pipeline_status: status as never, status_updated_at: "2026-11-20T10:00:00.000Z", created_at: "2026-11-01T10:00:00.000Z", date_contacted: "2026-11-02", ...extra });
const a = (text: string, at: string, entity_id = "b1") => ({ text, at, entity_id });

eq("ranks", ["new", "contacted", "replied", "interested", "negotiating", "signed", "denied"].map(brandRank), [0, 1, 2, 3, 4, 5, -1]);

const won = journeyOf(b("signed"), [a("Acme updated to contacted", "2026-11-02T09:00:00Z"), a("Gmail: Acme moved to Replied — they emailed", "2026-11-04T09:00:00Z"), a("Gmail: Acme moved to Interested — they emailed", "2026-11-05T09:00:00Z"), a("Acme updated to pitched", "2026-11-06T09:00:00Z"), a("Acme updated to negotiating", "2026-11-09T09:00:00Z"), a("Acme updated to signed", "2026-11-20T10:00:00Z")]);
eq("full road (an old Creators sent folds into Interested)", won.steps.map((s) => s.status), ["contacted", "replied", "interested", "negotiating", "signed"]);
eq("gmail steps marked", won.steps.map((s) => s.by), ["you", "gmail", "gmail", "you", "you"]);
eq("furthest", won.furthest, "signed");
eq("not closed", won.closed, null);

const early = journeyOf(b("denied"), [a("Acme updated to contacted", "2026-11-02T09:00:00Z"), a("Gmail: Acme moved to Replied — x", "2026-11-04T09:00:00Z"), a("Gmail: Acme moved to Denied — they said no", "2026-11-04T09:00:00Z")]);
eq("no before interest = not interested", early.closed, { kind: "not_interested", after: "replied" });
eq("label not interested", closedLabel(early), "Not interested");

const late = journeyOf(b("denied"), [a("Acme updated to interested", "2026-11-03T09:00:00Z"), a("Acme updated to pitched", "2026-11-05T09:00:00Z"), a("Acme updated to denied", "2026-11-10T09:00:00Z")]);
eq("no after interest = lost", late.closed, { kind: "lost", after: "interested" });
eq("label lost", closedLabel(late), "Lost");

const fresh = journeyOf(b("interested"), []);
eq("no history: the record decides", fresh.steps.map((s) => s.status), ["interested"]);
eq("contact date counts as reached", fresh.reached.has("contacted"), true);

const roster = journeyOf(b("roster"), [a("Acme updated to roster", "2026-11-03T09:00:00Z")]);
eq("old roster reads as signed", roster.furthest, "signed");

const many = journeys([b("replied"), { ...b("new"), id: "b2" }], [a("Acme updated to replied", "2026-11-03T09:00:00Z"), a("Other updated to replied", "2026-11-03T09:00:00Z", "b2")]);
eq("grouped per brand", [many.get("b1")?.furthest, many.get("b2")?.steps.map((s) => s.status)], ["replied", ["replied", "new"]]);

const now = new Date("2026-11-30T10:00:00Z").getTime();
eq("stalled", [stalled("interested", "2026-11-10T10:00:00Z", now), stalled("negotiating", "2026-11-25T10:00:00Z", now), stalled("contacted", "2026-11-01T10:00:00Z", now)], [true, false, false]);

if (fail) { console.error(`${fail} failed`); process.exit(1); }
