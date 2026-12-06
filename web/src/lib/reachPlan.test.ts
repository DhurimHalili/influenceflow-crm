// Run: cd web && node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/reachPlan.test.ts
import { arrange, focusOf, mergePlan, nextMove, overlap, planB, planPeople, readPlan, reorder, teamOf, type Phase } from "./reachPlan.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); };

// The owner's Logitech list (Dec 2 2026) and what a careful read of it says (Gemini agreed).
const logi = [
  { id: "emma", name: "Emma Christon", title: "Global Digital Marketing Lead | Global | Global digital lead with broad consumer campaign scope" },
  { id: "mary", name: "Mary Peppi", title: "Global Head of Community & Influencers at Logitech" },
  { id: "magda", name: "Magdalena Kubacka", title: "Global Head of Social & Digital Marketing" },
  { id: "lucie", name: "Lucie Torrigiani", title: "Digital Marketing | Brand | Social Media, @Logitech | Cannes Lions Academy Alumni 2023" },
  { id: "ben", name: "Benjamin Yu", title: "Head of Strategic Brand Marketing / Management, Logitech G | Global | Senior global brand head for Logitech G" },
  { id: "erin", name: "Erin Chin", title: "Global Head of Brand Marketing, Logitech G | Global | Heads global brand marketing and major campaigns for Logitech G" },
  { id: "gab", name: "Gabriel Costa", title: "Head of Marketing  |  VP of Marketing  |  CMO" },
  { id: "amanda", name: "Amanda Sanyal", title: "Director of Digital Marketing (Social, Creator & Community), Logitech G | Global | Top digital and creator decision-maker for Logitech G" },
];
const plan = planPeople(logi, "Logitech", { employees: 7000 });
const roleOf = (id: string) => plan.find((p) => p.id === id)?.role;
eq("budget owners: Mary (community & influencers) and Amanda (creator, Logitech G)", plan.filter((p) => p.role === "lead").map((p) => p.id).sort(), ["amanda", "mary"]);
eq("plan B: Magdalena, Gabriel (main) and Erin (Logitech G)", plan.filter((p) => p.role === "backup").map((p) => p.id).sort(), ["erin", "gab", "magda"]);
eq("leave out: Emma, Lucie, Benjamin", plan.filter((p) => p.role === "skip").map((p) => p.id).sort(), ["ben", "emma", "lucie"]);
eq("teams read from the titles", [plan.find((p) => p.id === "amanda")?.team, plan.find((p) => p.id === "mary")?.team, plan.find((p) => p.id === "erin")?.team], ["Logitech G", "", "Logitech G"]);
eq("Benjamin is left out as brand strategy", plan.find((p) => p.id === "ben")?.why, "Brand strategy at Logitech G — rarely buys creator videos");
eq("Erin's backup line names Amanda", /Amanda/.test(plan.find((p) => p.id === "erin")?.why || ""), true);
eq("budget owners come first", plan.slice(0, 2).every((p) => p.role === "lead"), true);
void roleOf;

eq("teams", [teamOf("Head of Brand Marketing, Logitech G | Global", "Logitech"), teamOf("Marketing Lead, Logitech for Creators", "Logitech"), teamOf("Head of Community at Logitech", "Logitech"), teamOf("Logitech Global Marketing", "Logitech"), teamOf("Brand lead, Razer Gaming", "Razer")], ["Logitech G", "Logitech for Creators", "", "", "Razer Gaming"]);
eq("focus", [focusOf("Influencer Marketing Manager"), focusOf("Head of Partnerships"), focusOf("Head of Brand"), focusOf("Software Engineer")], [3, 2, 1, 0]);

// Small company: the founder signs off.
const small = planPeople([{ id: "ceo", name: "Ann Lee", title: "Founder & CEO" }, { id: "mk", name: "Bo Kim", title: "Marketing Manager" }, { id: "as", name: "Cy Do", title: "Marketing Assistant" }], "Tiny", { employees: 12 });
eq("small company: founder first, assistant left out", small.map((p) => [p.id, p.role]), [["ceo", "lead"], ["mk", "backup"], ["as", "skip"]]);
// Only a specialist on the creator desk: still your first email.
eq("only hands-on: the creator specialist leads", planPeople([{ id: "s", name: "Di Ro", title: "Influencer Marketing Specialist" }, { id: "x", name: "Ed Fo", title: "Software Engineer" }], "Co").map((p) => [p.id, p.role]), [["s", "lead"], ["x", "skip"]]);
eq("no title = Plan B (unsure)", planPeople([{ id: "n", name: "No One", title: "" }], "Co")[0].role, "backup");
eq("someone at another company is left out", planPeople([{ id: "w", name: "Wa Ho", title: "CEO @WritingHives" }], "EaseUS")[0].role, "skip");
eq("regional lead is a backup to the global one", planPeople([{ id: "g", name: "Gi Ga", title: "Global Head of Influencer Marketing" }, { id: "r", name: "Re Na", title: "NAM Influencer Marketing Lead" }], "Co").map((p) => [p.id, p.role]), [["g", "lead"], ["r", "backup"]]);
// Many budget owners across teams: more than 5 is allowed when the brand really has them.
const many = planPeople(["A", "B", "C"].flatMap((t) => [{ id: `${t}1`, name: `${t} One`, title: `Head of Influencer Marketing, Acme ${t}x` }, { id: `${t}2`, name: `${t} Two`, title: `Creator Partnerships Director, Acme ${t}x` }, { id: `${t}3`, name: `${t} Three`, title: `Influencer Marketing Manager, Acme ${t}x` }]), "Acme");
eq("two budget owners a team, the third is Plan B", [many.filter((p) => p.role === "lead").length, many.filter((p) => p.role === "backup").length], [6, 3]);

// AI merge: one step, never an assistant up, team only when the title says it.
const rule = plan.find((p) => p.id === "gab")!;
eq("AI may move Plan B → Budget owner", mergePlan(rule, logi[6].title, "Logitech", { role: "lead", why: "CMO of mobile & audio" }).role, "lead");
eq("AI may not jump Leave out → Budget owner", mergePlan(plan.find((p) => p.id === "lucie")!, logi[3].title, "Logitech", { role: "lead" }).role, "skip");
const asst = planPeople([{ id: "a", name: "As Si", title: "Executive Assistant to the CMO" }], "Co")[0];
eq("an assistant never moves up", mergePlan(asst, "Executive Assistant to the CMO", "Co", { role: "backup" }).role, "skip");
eq("team only when the title says it", [mergePlan(rule, logi[6].title, "Logitech", { team: "Mobile & Audio" }).team, mergePlan(plan.find((p) => p.id === "erin")!, logi[5].title, "Logitech", { team: "Logitech G" }).team], ["", "Logitech G"]);

// Stored choices.
eq("readPlan validates", [readPlan({ role: "boss" }), readPlan({ role: "lead", by: "you", order: 2.4, why: "<b>x</b>", at: "2026-12-01T00:00:00Z" })?.order, readPlan({ role: "lead", why: "<b>x</b>" })?.why], [null, 2, "bx/b"]);
const people = logi.map((p) => ({ ...p, plan: p.id === "emma" ? { role: "lead" as const, by: "you" as const, why: "", team: "", order: 0, at: "", title: "", ai: false, locked: false } : p.id === "ben" ? { role: "backup" as const, by: "auto" as const, why: "AI", team: "Logitech G", order: 0, at: "", title: "old title", ai: true, locked: false } : null }));
const arr = arrange(people, "Logitech", { employees: 7000 });
eq("your choice wins (Emma first), an AI prompt pick stays even after a title edit", [arr[0].id, arr[0].by, arr.find((a) => a.id === "ben")?.role], ["emma", "you", "backup"]);
const staleAuto = arrange(logi.map((p) => ({ ...p, plan: p.id === "ben" ? { role: "backup" as const, by: "auto" as const, why: "old", team: "", order: 0, at: "", title: "old title", ai: false, locked: false } : null })), "Logitech", { employees: 7000 });
eq("an old automatic ranking (title changed since) gives way to the rules", staleAuto.find((a) => a.id === "ben")?.role, "skip");
eq("who found them survives a reload, a bad page doesn't", [readPlan({ role: "backup", got: { found: "search", seen: "https://acme.com/team" } })?.got?.seen, readPlan({ role: "backup", got: { found: "search", seen: "javascript:alert(1)" } })?.got?.seen, readPlan({ role: "backup", got: { found: "list", seen: "https://acme.com" } })?.got?.seen, readPlan({ role: "backup", got: { found: "boss" } })?.got?.found], ["https://acme.com/team", undefined, undefined, undefined]);
eq("undecided keeps which two", [readPlan({ role: "skip", between: "top" })?.between, readPlan({ role: "skip" })?.between, readPlan({ role: "lead", between: "top" })?.between], ["top", "drop", undefined]);
const moved = reorder(arr, "amanda", "lead", 0);
eq("move Amanda to the top of the budget owners", moved.map((m) => [m.id, m.order]), [["amanda", 0], ["emma", 1], ["mary", 2]]);
eq("move Lucie into Plan B at the end", reorder(arr, "lucie", "backup", 99).pop(), { id: "lucie", role: "backup", order: 4, moved: true });

eq("a stored pick survives a title with double spaces", arrange([{ id: "g", name: "Gabriel Costa", title: "Head of Marketing  |  CMO", plan: readPlan({ role: "skip", by: "auto", why: "AI", title: "Head of Marketing  |  CMO", ai: true }) }], "Logitech")[0].role, "skip");

{ const a = arrange([{ id: "i", name: "In Tern", title: "Marketing Intern (now Head of Influencer)", plan: readPlan({ role: "skip", by: "you", locked: true, title: "Marketing Intern", order: 0 }) }, { id: "h", name: "He Ad", title: "Head of Influencer Marketing" }], "Co"); eq("a locked person stays exactly as set (an intern can be left as you put them)", [a.find((x) => x.id === "i")?.role, a.find((x) => x.id === "i")?.locked], ["skip", true]); }
eq("locked flag read", [readPlan({ role: "skip", locked: true })?.locked, readPlan({ role: "skip" })?.locked], [true, false]);

{ const people2 = logi.map((p) => ({ ...p, plan: p.id === "lucie" ? readPlan({ role: "backup", by: "you", locked: true, order: 3 }) : null })); const b = arrange(people2, "Logitech", { employees: 7000 }).filter((a) => a.role === "backup").map((a) => a.id); eq("a pinned #4 stays 4th in Plan B", b.indexOf("lucie"), 3); }

// Plan B waits.
eq("plan B: lead in follow-ups → wait", planB([{ name: "Mary Peppi", phase: "sequence", next: "Dec 7" }]).text, "Wait — Mary is still in follow-ups (next Dec 7)");
eq("plan B: lead quiet → go", planB([{ name: "Mary Peppi", phase: "quiet" }, { name: "Amanda S", phase: "no" }]), { ready: true, tone: "go", text: "Ready — Mary went quiet, Amanda said no. Write them now" });
eq("plan B: lead away (out-of-office) → wait, not quiet", planB([{ name: "Anna Berg", phase: "away", next: "Jan 5" }]), { ready: false, tone: "wait", text: "Wait — Anna is away until Jan 5" });
eq("plan B: lead answered → hold", planB([{ name: "Mary Peppi", phase: "answered" }]).tone, "hold");
eq("plan B: lead not written → wait", planB([{ name: "Amanda Sanyal", phase: "unsent" }]).text, "Wait — email Amanda first");
const phases = new Map<string, Phase>([["mary", "sequence"], ["magda", "sequence"], ["emma", "sequence"]]);
eq("same pitch twice on one team", overlap(arrange(logi, "Logitech", { employees: 7000 }), phases, new Map(logi.map((p) => [p.id, p.name]))), [{ team: "", lead: "Mary", extra: ["Magdalena", "Emma"] }]);

// The next move, in one line.
eq("next: write the unwritten budget owner", nextMove([{ name: "Mary P", role: "lead", phase: "sequence", next: "Dec 7" }, { name: "Amanda S", role: "lead", phase: "unsent" }]).text, "Write Amanda — top #2, not emailed yet.");
eq("next: follow-up due today", nextMove([{ name: "Mary P", role: "lead", phase: "sequence", due: true }]).text, "Follow up with Mary today.");
eq("next: wait", nextMove([{ name: "Mary P", role: "lead", phase: "sequence", next: "Dec 7" }, { name: "Magda K", role: "backup", phase: "unsent" }]), { text: "Wait for Mary — next follow-up Dec 7. Backups wait till then.", tone: "wait" });
eq("next: plan B unlocked", nextMove([{ name: "Mary P", role: "lead", phase: "quiet" }, { name: "Magda K", role: "backup", phase: "unsent", ready: true }]).text, "Mary is out of reach — write Magda next (backup).");
eq("next: someone answered", nextMove([{ name: "Mary P", role: "lead", phase: "answered" }]).tone, "done");

// Owner, Dec 2 2026: role over rank — no creator desk saved: a head of digital marketing before the CMO; CEO only when small.
{
  const ppl = [{ id: "a", name: "Cora CMO", title: "Chief Marketing Officer" }, { id: "b", name: "Hal Head", title: "Head of Marketing" }, { id: "c", name: "Dee Digital", title: "Head of Digital Marketing" }, { id: "d", name: "Finn Founder", title: "Founder & CEO" }];
  const big = planPeople(ppl, "Acme", { employees: 2000 });
  eq("big company, no creator desk: head of digital leads, CMO is plan B, founder not first", [big[0].id, big.find((x) => x.id === "a")?.role], ["c", "backup"]);
  const small = planPeople(ppl, "Acme", { employees: 12 });
  eq("small company: the founder leads", small[0].id, "d");
}
if (fail) { console.log(`${fail} failed`); process.exit(1); }
console.log("all reachPlan tests pass");
