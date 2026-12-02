// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/ghosts.test.ts
// Owner, Dec 2026: "I reached 100, 20 replied = 20%; archiving one must not make it 19%, and deleting everything
// must not turn yesterday into 0 emails."
import { build } from "./outreach.ts";
import { makeStats, rangeOf } from "./dashboardStats.ts";
import { brandInsights } from "./brandInsights.ts";
import { ghostOf, statsData } from "./ghosts.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

const now = new Date("2026-12-02T18:00:00");
const D = 86400e3, t = now.getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const rec = (id: string, extra = {}) => ({ id, user_id: "u1", name: id, pipeline_status: "contacted", date_contacted: null, archived_at: null, created_at: iso(t - 30 * D), status_updated_at: iso(t - 2 * D), lost_at: null, lost_reason: "", contact_channel: "email", email_followups: true, notes: "secret note", contact_email: `${id}@x.com`, team: [{ email: "mgr@x.com" }], ...extra }) as never;
let n = 0;
const ev = (entity: string, dir: "in" | "out", at: number, extra = {}) => ({ id: `e${++n}`, gmail_id: `g${n}`, thread_id: `t-${entity}`, direction: dir, entity_type: "creator", entity_id: entity, at: iso(at), mailbox: "me@agency.com", scheduled: false, reply_kind: "", subject: "", snippet: "", counterpart: "", message_key: "", in_reply_to: "", ...extra }) as never;

// Five creators emailed yesterday, two replied.
const ids = ["c1", "c2", "c3", "c4", "c5"];
const events = [...ids.map((id) => ev(id, "out", t - D)), ev("c1", "in", t - D + 3600e3), ev("c2", "in", t - D + 7200e3)];
const yesterday = rangeOf("yesterday", now);
const countOf = (creators: never[], followups: never[] = [], activities: never[] = []) => {
  const { sent, received } = build({ creators, brands: [], contacts: [], followups, events, now });
  const st = makeStats({ sent, received, creators, brands: [], contacts: [], campaigns: [], activities });
  return { sent: st.count("emails", "all", yesterday.start, yesterday.end), replies: st.count("replies", "all", yesterday.start, yesterday.end) };
};
const all = ids.map((id) => rec(id));
eq("before: 5 sent, 2 replied yesterday", countOf(all), { sent: 5, replies: 2 });

// Archive c1 (it replied): history stays.
const archived = all.map((c: { id: string }) => (c.id === "c1" ? { ...c, archived_at: iso(t) } : c)) as never[];
eq("archiving someone keeps yesterday's emails and replies", countOf(archived), { sent: 5, replies: 2 });

// A hand-logged contact date (no Gmail) on an archived record still counts as sent.
const manual = [rec("m1", { date_contacted: iso(t - D).slice(0, 10), archived_at: iso(t) })];
const { sent: mSent } = build({ creators: manual, brands: [], contacts: [], followups: [], events: [], now });
eq("archived: a stamped contact date still counts", mSent.length, 1);
eq("…but a record back at New never did", build({ creators: [rec("m2", { date_contacted: iso(t - D).slice(0, 10), pipeline_status: "new" })], brands: [], contacts: [], followups: [], events: [], now }).sent.length, 0);

// Delete everyone (the ghosts stay): numbers unchanged.
const ghosts = all.map((c) => ghostOf("creator", c, { activities: [], followups: [], campaigns: [] }, now));
const hist = statsData({ creators: [], brands: [], followups: [], activities: [], campaigns: [], ghosts });
eq("deleting everyone keeps yesterday's numbers", countOf(hist.creators as never[]), { sent: 5, replies: 2 });
eq("…ghosts are archived (never chased) and known as gone", [hist.creators.every((c) => !!c.archived_at), hist.gone.size], [true, 5]);

// What a ghost keeps — and doesn't.
const g = ghostOf("creator", rec("p1"), { activities: [{ id: "a1", user_id: "u1", text: "p1 updated to roster", at: iso(t - D), entity_type: "creator", entity_id: "p1" }, { id: "a2", user_id: "u1", text: "other", at: iso(t), entity_type: "creator", entity_id: "zz" }], followups: [{ id: "f1", user_id: "u1", creator_id: "p1", note: "called about rates", at: iso(t - D), channel: "call" }] as never[], campaigns: [] }, now);
eq("ghost keeps dates and stage", [g.record.pipeline_status, g.record.created_at, g.record.status_updated_at], ["contacted", iso(t - 30 * D), iso(t - 2 * D)]);
eq("ghost drops notes, addresses and team", [g.record.notes, g.record.contact_email, g.record.team], [undefined, undefined, undefined]);
eq("ghost keeps only its own activity, touches without notes", [g.activities.map((a) => a.id), g.followups.map((f) => [f.id, f.note])], [["a1"], [["f1", ""]]]);

// A restored / re-imported record with the same id: the real one wins (never counted twice).
const twice = statsData({ creators: [rec("c1")], brands: [], followups: [], activities: [], campaigns: [], ghosts: [ghostOf("creator", rec("c1"), { activities: [], followups: [], campaigns: [] }, now)] });
eq("a ghost never doubles a live record", twice.creators.length, 1);

// Brands: money and wins stay; "now" counts only live brands.
const brand = (id: string, extra = {}) => rec(id, { brand_type: "Tech", ...extra });
const signed = brand("b1", { pipeline_status: "signed" });
const negotiating = brand("b2", { pipeline_status: "negotiating" });
const deal = { id: "k1", user_id: "u1", brand_id: "b1", name: "Launch", status: "completed", agreed_payment: 4000, created_at: iso(t - 5 * D), start_date: null, archived_at: null, notes: "", deliverables: [], creator_ids: ["c1"] } as never;
const bg = ghostOf("brand", signed, { activities: [], followups: [], campaigns: [deal] }, now);
eq("brand ghost keeps its agreed deals (money), without notes or creators", [bg.campaigns.length, (bg.campaigns[0] as { agreed_payment: number }).agreed_payment, (bg.campaigns[0] as { creator_ids: string[] }).creator_ids], [1, 4000, []]);
const bh = statsData({ creators: [], brands: [{ ...(negotiating as object), archived_at: iso(t) }] as never[], followups: [], activities: [], campaigns: [], ghosts: [bg] });
const bi = brandInsights({ brands: bh.brands, contacts: [], events: [], activities: bh.activities, campaigns: bh.campaigns, from: t - 30 * D, to: t, now: t });
eq("brand report: archived + deleted brands aren't 'negotiating now' or 'signed now'", [bi.now.negotiating, bi.now.signed], [0, 0]);

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all ghost tests pass");
