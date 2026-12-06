// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/aiSync.test.ts
import type { AiPerson, AiRead } from "./aiPeople.ts";
import { gotOf, isAiPerson, pairUp, planSync, type SyncContact } from "./aiSync.ts";
import type { StoredPlan } from "./reachPlan.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

const AT = "2026-12-03T20:00:00.000Z";
const P = (name: string, o: Partial<AiPerson> = {}): AiPerson => {
  const [first, ...rest] = name.split(" ");
  return { name, first, last: rest.join(" "), masked: false, title: "", group: "backup", between: "", why: "", titleFrom: "", linkedin: "", country: "", city: "", covers: "", email: "", emailSource: "", found: "", seen: "", ...o };
};
const R = (people: AiPerson[], o: Partial<AiRead> = {}): AiRead => ({ company: "Logitech", domain: "logitech.com", people, noDecider: false, dropped: [], cut: false, ...o });
/** Someone the AI prompt brought in earlier, as stored. */
const ai = (id: string, p: AiPerson, order: number, over: Partial<SyncContact> = {}, plan: Partial<StoredPlan> = {}): SyncContact => {
  const got = gotOf(p, order, p.linkedin);
  return { id, first_name: p.first, last_name: p.last, title: p.title, email: "", linkedin_url: p.linkedin, country: p.country, scope: p.covers, pipeline_status: "new", date_contacted: null,
    plan: { role: got.role, by: "auto", why: p.why, team: "", order, at: "2026-12-01T00:00:00.000Z", title: p.title, ai: true, locked: false, got, ...plan }, ...over };
};
const hand = (id: string, first: string, last: string, title = "", over: Partial<SyncContact> = {}): SyncContact => ({ id, first_name: first, last_name: last, title, email: "", linkedin_url: "", country: "", scope: "", pipeline_status: "new", date_contacted: null, plan: null, ...over });
const sync = (read: AiRead, saved: SyncContact[], emailed: string[] = [], otherCompany = false) => planSync(read, saved, { brandName: "Logitech", otherCompany, emailed: (c) => emailed.includes(c.id), at: AT });
const kinds = (s: ReturnType<typeof sync>) => s.rows.map((r) => `${r.kind}:${r.p.name}`);

// ---- the owner's loop: paste, find emails, "these two have no email — swap them", paste again
const jane = P("Jane Doe", { title: "Head of Influencer Marketing", group: "top", why: "Owns the creator budget", country: "Germany" });
const mark = P("Mark Lee", { title: "Brand Manager", group: "backup" });
const tom = P("Tom Ray", { title: "Social Lead", group: "backup" });
const saved1 = [
  ai("j", jane, 0, { email: "jane@logitech.com", country: "Germany" }), // Apollo found her email since
  ai("m", mark, 0),
  ai("t", tom, 1),
  hand("h", "Sam", "Hand", "Partnerships"),
];
const second = R([P("Jane Doe", { title: "Head of Influencer & Creator Marketing", group: "top", why: "Owns the creator budget", country: "Germany" }), P("Nina Park", { title: "Marketing Director", group: "top" }), P("Mark Lee", { title: "Brand Manager", group: "backup" })]);
const s1 = sync(second, saved1);
eq("second paste: kept, new, kept", kinds(s1), ["update:Jane Doe", "new:Nina Park", "same:Mark Lee"]);
const j1 = s1.rows[0];
eq("kept person: her email stays, the new title comes in", j1.kind === "update" ? [j1.patch.email, j1.patch.title, j1.changes] : null, [undefined, "Head of Influencer & Creator Marketing", ["new title"]]);
eq("dropped by the AI: removed; hand-added: untouched", s1.leaving.map((l) => [l.c.id, l.ask]), [["t", false]]);

// ---- a field you edited stays yours
const edited = [ai("j", jane, 0, { title: "VP Creators (my note)", country: "Austria", first_name: "Janet" })];
const s2 = sync(R([P("Jane Doe", { title: "Head of Influencer & Creator Marketing", group: "top", country: "Germany" })]), edited);
const j2 = s2.rows[0];
eq("your edits: title, country, renamed — all kept, still the same person", j2.kind === "update" || j2.kind === "same" ? [j2.c.id, "patch" in j2 ? [j2.patch.title, j2.patch.country, j2.patch.first_name] : null, j2.kept] : j2.kind, ["j", [undefined, undefined, undefined], ["title", "country", "name"]]);
eq("your edits: what the AI last wrote stays the old value (so it stays your edit)", j2.kind === "update" ? [j2.patch.plan?.got?.title, j2.patch.plan?.got?.country] : null, ["Head of Influencer Marketing", "Germany"]);

// ---- an empty field is filled, a hidden name becomes the full one, never back
const masked = [ai("x", P("Mario L.", { masked: true, group: "backup" }), 0)];
const s3 = sync(R([P("Mario Lessie", { title: "Head of Partnerships", group: "top", email: "mario@logitech.com", emailSource: "https://logitech.com/press", linkedin: "https://www.linkedin.com/in/mlessie" })]), masked);
const x3 = s3.rows[0];
eq("fills: full name, title, email, LinkedIn; Backup → Top", x3.kind === "update" ? [x3.patch.last_name, x3.patch.title, x3.patch.email, x3.patch.linkedin_url, x3.changes[0]] : x3.kind, ["Lessie", "Head of Partnerships", "mario@logitech.com", "https://www.linkedin.com/in/mlessie", "Backup → Top"]);
const full = [ai("x", P("Mario Lessie", { group: "backup" }), 0)];
const s4 = sync(R([P("Mario L.", { masked: true, group: "backup" })]), full);
eq("a hidden name in the answer never replaces the full one", [s4.rows[0].kind, s4.leaving.length], ["same", 0]);

// ---- your place stays yours; the AI's place moves
const placed = [ai("m", mark, 0, {}, { by: "you", role: "lead" })];
const s5 = sync(R([P("Mark Lee", { title: "Brand Manager", group: "backup", why: "Near the budget" })]), placed);
const m5 = s5.rows[0];
eq("placed by you: role kept, noted", m5.kind === "update" ? [m5.patch.plan?.role, m5.patch.plan?.by, m5.kept] : m5.kind, ["lead", "you", ["your place"]]);
eq("placed by you: the AI's own place is remembered", m5.kind === "update" ? m5.patch.plan?.got?.role : null, "backup");

// ---- hand-added people are never touched, even when listed
const s6 = sync(R([P("Sam Hand", { title: "CEO", group: "top", email: "sam@logitech.com", emailSource: "https://logitech.com" })]), [hand("h", "Sam", "Hand", "Partnerships")]);
eq("hand-added: listed = no change, never removed", [kinds(s6), s6.leaving.length], [["mine:Sam Hand"], 0]);

// ---- removing: emailed people and older AI rankings are kept unless ticked
const older: SyncContact = { ...hand("o", "Old", "Rank", "Marketing Manager"), plan: { role: "backup", by: "auto", why: "", team: "", order: 0, at: AT, title: "Marketing Manager", ai: true, locked: false } };
const s7 = sync(R([P("Nina Park", { group: "top" })]), [ai("t", tom, 0), ai("e", mark, 1, { pipeline_status: "contacted" }), older], ["e"]);
eq("leaving: new = remove; emailed / older = ask", s7.leaving.map((l) => [l.c.id, l.emailed, l.older, l.ask]), [["t", false, false, false], ["e", true, false, true], ["o", false, true, true]]);
eq("older AI ranking counts as the AI's", [isAiPerson(older), isAiPerson(hand("h", "A", "B"))], [true, false]);

// ---- nothing is removed from a cut-off answer or one for another company
eq("cut-off answer removes nobody", sync(R([P("Nina Park")], { cut: true }), saved1).leaving.length, 0);
eq("another company's answer removes nobody", sync(R([P("Nina Park")]), saved1, [], true).leaving.length, 0);

// ---- pairing: email / profile first, each saved person once, the name the AI gave before you renamed them
const pool = [hand("1", "Jane", "Doe"), hand("2", "Mario", "L."), hand("3", "Ken", "Ito", "", { email: "ken@logitech.com", linkedin_url: "linkedin.com/in/kenito" })];
const ids = (people: AiPerson[]) => pairUp(people, pool).map((c) => c?.id ?? null);
eq("pair: by name (accents, case)", ids([P("JANE Dóe")]), ["1"]);
eq("pair: hidden name on our side / in the answer", [ids([P("Mario Lessie")]), ids([P("Jane D.", { masked: true })])], [["2"], ["1"]]);
eq("pair: by email / by profile", [ids([P("K I", { email: "ken@logitech.com" })]), ids([P("Kenneth Ito", { linkedin: "https://www.linkedin.com/in/kenito/" })])], [["3"], ["3"]]);
eq("pair: a different person", ids([P("Mario Rossi"), P("Jane Smith")]), [null, null]);
eq("pair: one saved person, one answer person", ids([P("Jane Doe"), P("Jane Doe", { email: "x@logitech.com" })]), ["1", null]);
eq("pair: an email match wins over an earlier same-name row", ids([P("Ken Ito"), P("K I", { email: "ken@logitech.com" })]), [null, "3"]);
const renamed = [ai("j", jane, 0, { first_name: "Janet", last_name: "Doe-Smith" })];
eq("pair: renamed by you, the AI's name still finds them", pairUp([P("Jane Doe")], renamed).map((c) => c?.id), ["j"]);

// ---- quiet updates: the AI's order inside a group moves without counting as a change
const s8 = sync(R([P("Tom Ray", { title: "Social Lead", group: "backup" }), P("Mark Lee", { title: "Brand Manager", group: "backup" })]), [ai("m", mark, 0), ai("t", tom, 1)]);
eq("reorder only: quiet updates", s8.rows.map((r) => [r.kind, r.kind === "update" ? [r.changes.length, r.patch.plan?.order] : null]), [["update", [0, 0]], ["update", [0, 1]]]);
eq("unchanged answer: nothing to do", sync(R([P("Mark Lee", { title: "Brand Manager", group: "backup" }), P("Tom Ray", { title: "Social Lead", group: "backup" })]), [ai("m", mark, 0), ai("t", tom, 1)]).rows.map((r) => r.kind), ["same", "same"]);

// ---- who found them: the first answer that says it wins; a page arrives later if the find had none
const matt = P("Matt Chan", { group: "backup", found: "search", seen: "https://www.businesswire.com/x" });
eq("new AI find: found + page saved", (sync(R([matt]), []).rows[0] as { plan: StoredPlan }).plan.got?.found, "search");
eq("new from your list: no page kept", JSON.stringify((sync(R([P("Ana Ruiz", { found: "list", seen: "https://x.com" })]), []).rows[0] as { plan: StoredPlan }).plan.got).includes("seen"), false);
const gotAfter = (r: ReturnType<typeof sync>["rows"][number]) => (r.kind === "update" ? r.patch.plan?.got : r.kind === "same" ? r.c.plan?.got : undefined);
eq("a later answer can't turn the AI's find into yours", [gotAfter(sync(R([P("Matt Chan", { group: "backup", found: "list" })]), [ai("m", matt, 0)]).rows[0])?.found, gotAfter(sync(R([P("Matt Chan", { group: "backup", found: "list" })]), [ai("m", matt, 0)]).rows[0])?.seen], ["search", "https://www.businesswire.com/x"]);
const noPage = P("Lia Wong", { group: "backup", found: "search" });
eq("a find with no page takes the first page a later answer gives", gotAfter(sync(R([P("Lia Wong", { group: "backup", found: "search", seen: "https://www.linkedin.com/in/lia" })]), [ai("l", noPage, 0)]).rows[0])?.seen, "https://www.linkedin.com/in/lia");
eq("saved before answers said (older): takes the answer's word", gotAfter(sync(R([P("Mark Lee", { title: "Brand Manager", group: "backup", found: "search", seen: "https://acme.com/team" })]), [ai("m", mark, 0)]).rows[0])?.found, "search");
eq("from your list stays yours", gotAfter(sync(R([P("Ana Ruiz", { group: "backup", found: "search", seen: "https://acme.com/team" })]), [ai("a", P("Ana Ruiz", { group: "backup", found: "list" }), 0)]).rows[0])?.found, "list");

if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all aiSync tests pass");
