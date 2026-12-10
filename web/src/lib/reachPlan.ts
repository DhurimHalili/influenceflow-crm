// Who to email at a brand, in order (owner, Dec 2 2026 — Logitech: "not everyone can have the budget for YouTube
// influencers, so like 5 people you can email, not a long list"). Every saved person at a brand gets one place:
//   lead   = "Top"       — decides on, and holds the budget for, creator sponsorships; email these first;
//   backup = "Backup"    — worth an email if the top people go quiet;
//   skip   = "Undecided" — the sources disagree (owner, Dec 3 2026): you choose Top / Backup / Delete when it's
//                          between top and backup, Backup / Delete when it's between backup and not worth an email.
// Places come from the brand's AI prompt (lib/aiPeople.ts) or from you; people saved before that are placed by the
// rules here (no network) until you move them. You can move anyone and change their place by hand.
// Shared by the app and brand-match (explicit `.ts` imports only).

import { isExec, powerOf, regionOf, seniorityOf, sizeClass, type Power } from "./peopleFinder.ts";
import { ownKind, ownWhy, type Own } from "./ownAddress.ts";

export type Role = "lead" | "backup" | "skip";
export const ROLES: Role[] = ["lead", "backup", "skip"];
export const ROLE_LABEL: Record<Role, string> = { lead: "Top", backup: "Backup", skip: "Undecided" };
export const ROLE_PLURAL: Record<Role, string> = { lead: "Top", backup: "Backup", skip: "Undecided" };
export const ROLE_HINT: Record<Role, string> = {
  lead: "Decide on creator deals and hold the budget — email first",
  backup: "Worth an email if the top people go quiet",
  skip: "The sources disagree — you decide",
};
/** For an Undecided person: between Top and Backup, or between Backup and not worth an email. */
export type Between = "top" | "drop";

/**
 * What's stored on a contact (`brand_contacts.plan`). `title` = the title it was decided on. `between` = which two an
 * Undecided person sits between. `locked` / `by` are kept from older plans (a place you set is yours).
 */
export type StoredPlan = { role: Role; by: "auto" | "you"; why: string; team: string; order: number | null; at: string; title: string; ai: boolean; locked: boolean; between?: Between; got?: AiGot };
/**
 * What the AI prompt last wrote for a person it brought in (lib/aiSync.ts). Its presence marks them as the AI's: the
 * next pasted answer may update or remove them. A field whose value still equals what's here is the AI's to change;
 * one you edited since is yours and stays. role / order / why / between = the AI's own place ("back to the AI's place").
 */
/** email: the address the AI gave (published at the brand's domain) — the next answer may replace it while it's still that. */
export type AiGot = { first: string; last: string; title: string; country: string; city?: string; scope: string; linkedin: string; role: Role; order: number | null; why: string; between?: Between; found?: "list" | "search"; seen?: string; email?: string };

function readGot(v: unknown): AiGot | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const role = ROLES.find((r) => r === o.role) || "backup";
  const order = typeof o.order === "number" && Number.isFinite(o.order) ? Math.max(0, Math.min(10_000, Math.round(o.order))) : null;
  const between = role === "skip" ? (o.between === "top" ? "top" : "drop") : undefined;
  // Who found them (the AI prompt's "found"): your list or the AI's own search, and the page that shows it.
  const found = o.found === "search" || o.found === "list" ? o.found : undefined;
  const seen = found === "search" && typeof o.seen === "string" && /^https:\/\/[^\s<>"]+$/.test(o.seen) ? o.seen.slice(0, 300) : "";
  const email = typeof o.email === "string" && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(o.email) && o.email.length <= 120 ? o.email : "";
  const city = str(o.city, 80).replace(/[<>]/g, "");
  return { first: str(o.first, 80), last: str(o.last, 80), title: str(o.title, 200), country: str(o.country, 60), ...(city ? { city } : {}), scope: str(o.scope, 80), linkedin: str(o.linkedin, 200), role, order, why: str(o.why, 160), ...(between ? { between } : {}), ...(found ? { found } : {}), ...(seen ? { seen } : {}), ...(email ? { email } : {}) };
}

const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n) : "");
/** Validate a stored plan (on load and before save). Anything odd = no plan (the rules decide). */
export function readPlan(v: unknown): StoredPlan | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const role = ROLES.find((r) => r === o.role);
  if (!role) return null;
  const order = typeof o.order === "number" && Number.isFinite(o.order) ? Math.max(0, Math.min(10_000, Math.round(o.order))) : null;
  const at = typeof o.at === "string" && !Number.isNaN(Date.parse(o.at)) ? new Date(o.at).toISOString() : "";
  const between = role === "skip" ? (o.between === "top" ? "top" : "drop") : undefined;
  return { role, by: o.by === "you" ? "you" : "auto", why: str(o.why, 160), team: str(o.team, 60), order, at, title: str(o.title, 300), ai: o.ai === true, locked: o.locked === true, ...(between ? { between } : {}), ...(o.got ? { got: readGot(o.got) } : {}) };
}

// ---- how close a title is to buying creator videos -----------------------------------------------------------
const fold = (s: string) => ` ${String(s || "").toLowerCase().replace(/co-founder/g, "cofounder").replace(/[^a-z0-9&]+/g, " ").trim()} `;
// 3 = the creator desk itself; 2 = right next to it; 1 = marketing in general; 0 = none of it.
const CREATOR = /\b(influencers?|creators?|kol|kols|ambassadors?|sponsorships?|youtube|talent partnerships?|content partnerships?|creator partnerships?)\b/;
const NEAR = /\b(partnerships?|partner marketing|affiliates?|community|communities|social|social media|business development|bizdev)\b/;
const BROAD = /\b(marketing|marketer|brand|brands|growth|digital|content|communications?|comms|pr|ecommerce|cmo|campaigns?|advertising|media)\b/;
// Brand strategy, insights, product / performance / trade marketing: senior, but they rarely buy creator videos.
const STRATEGY = /\b(strategic|strategy|strategist|positioning|insights?|product marketing|research|analytics|performance marketing|media buying|paid media|crm|lifecycle|retention|pricing|trade marketing|channel marketing|retail marketing|shopper|b2b|demand gen(eration)?|events?)\b/;
export function focusOf(title: string): number {
  const t = fold(title);
  if (CREATOR.test(t)) return 3;
  if (NEAR.test(t)) return 2;
  if (BROAD.test(t)) return 1;
  return 0;
}
const isStrategy = (title: string) => STRATEGY.test(fold(title));

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const GENERIC = /^(global|inc|group|international|worldwide|corporate|company|ltd|llc|gmbh|sa|ag|team|europe|emea|us|usa|uk|na|apac|latam|hq|official|brand)$/i;
/**
 * The team (product division) a title names: "Head of Brand Marketing, Logitech G" → "Logitech G",
 * "Marketing Lead, Logitech for Creators" → "Logitech for Creators". "" = the company itself (or not said).
 */
export function teamOf(title: string, company: string): string {
  const c = String(company || "").trim();
  if (c.length < 2) return "";
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escape(c)}\\s+((?:for\\s+)?[\\p{Lu}\\p{N}][\\p{L}\\p{N}&+'’-]*(?:\\s+(?:&\\s+)?[\\p{Lu}\\p{N}][\\p{L}\\p{N}&+'’-]*){0,2})`, "u");
  const m = re.exec(String(title || ""));
  if (!m) return "";
  // Stop at the first generic word ("Logitech Global Marketing" is not a team).
  const words: string[] = [];
  for (const w of m[2].split(/\s+/)) { if (GENERIC.test(w) || /^(head|director|manager|lead|vp|marketing|brand|social|global)$/i.test(w)) break; words.push(w); }
  if (!words.length || (words.length === 1 && words[0].toLowerCase() === "for")) return "";
  return `${c} ${words.join(" ")}`.slice(0, 60);
}

// ---- the plan ----------------------------------------------------------------------------------------------
export type PlanIn = { id: string; name: string; title: string; status?: string; scope?: string; email?: string };
/** own = your own address or a teammate's (lib/ownAddress): always left out, whatever was stored. */
export type PlanOut = { id: string; role: Role; why: string; team: string; score: number; power: Power; focus: number; level: number; own?: boolean };
const POWER_W: Record<Power, number> = { budget: 40, decides: 30, hands_on: 14, routes: 4, other: 0 };
const first = (name: string) => String(name || "").trim().split(/\s+/)[0] || "them";
const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
/** Most budget owners a team gets; more go to Plan B. */
export const LEADS_PER_TEAM = 2;
/** Most Plan B people a team keeps; the rest are left out. */
export const BACKUPS_PER_TEAM = 3;

/**
 * Rules only, for everyone at one brand together. Per team (product division): the people closest to creator deals
 * who hold the budget or decide are the budget owners (≤ 2 a team); other marketing heads and partnership / social
 * people there are Plan B (≤ 3); assistants, roles outside marketing, people at another company, brand strategists
 * and the rest are left out. A small company's founder / CEO is a budget owner. Someone with no title is Plan B
 * (unsure = backup). Returned best first.
 */
export type PlanOpts = { employees?: number | null; own?: Own; domain?: string };
export function planPeople(people: PlanIn[], company: string, opts: PlanOpts = {}): PlanOut[] {
  const size = sizeClass(opts.employees);
  const rows = people.map((p) => {
    const pw = powerOf(p.title, company);
    const focus = focusOf(p.title);
    const level = seniorityOf(p.title);
    const exec = isExec(p.title);
    const strat = isStrategy(p.title) && focus < 2;
    // Regional = the title names a region, or what they cover is a region (not "Global …").
    const region = regionOf(p.title) || (p.scope && !/^(global|worldwide|international|ww)\b/i.test(p.scope.trim()) ? p.scope.trim() : "");
    const score = POWER_W[pw.power] + focus * 10 + level * 2 - (strat ? 14 : 0) - (region ? 6 : 0) + (exec ? (size === "small" ? 30 : size === "big" ? -10 : 0) : 0) - (p.status === "denied" ? 20 : 0);
    return { p, pw, focus, level, exec, strat, region, score, team: teamOf(p.title, company) };
  });
  const out = new Map<string, PlanOut>();
  const put = (r: (typeof rows)[number], role: Role, why: string, own = false) => out.set(r.p.id, { id: r.p.id, role, why: why.slice(0, 160), team: r.team, score: r.score, power: r.pw.power, focus: r.focus, level: r.level, ...(own ? { own } : {}) });

  for (const r of rows) {
    const mine = opts.own ? ownKind(r.p.email, opts.own, opts.domain) : "";
    if (mine) put(r, "skip", ownWhy(mine, company, r.p.email), true);
    else if (!r.p.title.trim()) put(r, "backup", "No role on file — add their title so the CRM can place them");
    else if (r.pw.why.startsWith("Works at ")) put(r, "skip", r.pw.why);
    else if (r.pw.power === "routes") put(r, "skip", `${r.pw.why} — write their boss instead`);
    else if (r.pw.power === "other") put(r, "skip", r.pw.why);
  }
  const teams = new Map<string, typeof rows>();
  for (const r of rows) if (!out.has(r.p.id)) { const l = teams.get(r.team) || []; l.push(r); teams.set(r.team, l); }
  const byScore = (a: (typeof rows)[number], b: (typeof rows)[number]) => b.score - a.score || b.level - a.level || a.p.name.localeCompare(b.p.name);
  const where = (team: string) => (team ? ` at ${team}` : "");
  // A head / director of digital, social or growth marketing is the closest marketing head to creator videos.
  const digitalHead = (r: (typeof rows)[number]) => r.level >= 3 && /\b(digital|social|growth)\b/.test(fold(r.p.title));

  for (const [team, members] of teams) {
    const eligible = members.filter((r) => r.pw.power === "budget" || r.pw.power === "decides").sort(byScore);
    let leads: typeof rows = [];
    let leadWhy = (r: (typeof rows)[number]) => r.pw.why;
    const smallBoss = size === "small" ? eligible.find((r) => r.exec) : undefined;
    const best = Math.max(0, ...eligible.filter((r) => !r.strat).map((r) => r.focus));
    if (best >= 2) {
      // The creator desk (or partnerships / community / social when there's no creator desk) — global before regional.
      const desk = eligible.filter((r) => r.focus === best && !r.strat);
      const global = desk.filter((r) => !r.region);
      leads = (global.length ? global : desk).slice(0, LEADS_PER_TEAM);
      leadWhy = (r) => r.focus === 3 ? `Leads creator and influencer work${where(team)} — owns the creator budget` : `Runs ${/community/.test(fold(r.p.title)) ? "community" : /social/.test(fold(r.p.title)) ? "social" : /affiliat/.test(fold(r.p.title)) ? "affiliates" : "partnerships"}${where(team)} — the closest to creator deals here`;
    } else if (eligible.length) {
      // No creator, partnerships or social person saved: the top marketing head decides.
      // Owner, Dec 2 2026: role over rank — a head of (digital) marketing before the CMO; the CMO only when nobody
      // below them is saved (and the founder / CEO only at a small company, below).
      const top = eligible.filter((r) => !r.strat && !r.region);
      const pool = top.length ? top : eligible;
      const heads = pool.filter((r) => r.level < 6 && !r.exec).sort((a, b) => Number(digitalHead(b)) - Number(digitalHead(a)) || byScore(a, b));
      leads = (heads.length && size !== "small" ? heads : pool).slice(0, 1);
      leadWhy = (r) => r.exec ? "Runs the company — signs off spend" : `Top marketing head${where(team)} saved — no creator or partnerships lead on file`;
    } else {
      // Only hands-on people: the one closest to creator deals is your best first email.
      const hands = members.filter((r) => r.pw.power === "hands_on" && r.focus >= 2).sort(byScore);
      if (hands[0]) { leads = [hands[0]]; leadWhy = () => `Works on creator deals day to day — nobody above them saved${where(team)}`; }
    }
    if (smallBoss && !leads.includes(smallBoss)) { leads = [smallBoss, ...leads].slice(0, LEADS_PER_TEAM); }
    for (const r of leads) put(r, "lead", r === smallBoss ? "Small company — the founder or CEO signs off on creators" : leadWhy(r));
    const names = leads.map((r) => first(r.p.name));
    const rest = members.filter((r) => !leads.includes(r)).sort(byScore);
    let backups = 0;
    for (const r of rest) {
      const deciding = r.pw.power === "budget" || r.pw.power === "decides";
      // Plan B = someone who could still say yes: a marketing head with budget, or someone next to creator deals.
      // A general marketing manager / lead ("Global Digital Marketing Lead") would only pass you on — except at a
      // small company, where the marketing manager often picks creators.
      if (deciding && !r.strat && (r.focus >= 2 || (r.focus >= 1 && (r.pw.power === "budget" || size === "small"))) && backups < BACKUPS_PER_TEAM) {
        backups++;
        put(r, "backup", r.region ? `${r.region} lead — a backup to ${names.length ? list(names) : "the global team"}`
          : r.focus >= 2 ? `${r.focus === 3 ? "Also on creator work" : `Runs ${/community/.test(fold(r.p.title)) ? "community" : /social/.test(fold(r.p.title)) ? "social" : /affiliat/.test(fold(r.p.title)) ? "affiliates" : "partnerships"}`}${where(team)} — next in line if ${list(names) || "the top people"} go${names.length === 1 ? "es" : ""} quiet`
          : names.length ? `${r.level >= 4 ? "Senior marketing head" : "Marketing"}${where(team)} — write if ${list(names)} go${names.length === 1 ? "es" : ""} quiet; can hand you on`
            : `${r.level >= 4 ? "Senior marketing head" : "Marketing"}${where(team)} — can hand you to whoever runs creators`);
      } else if (deciding && r.strat) put(r, "skip", `Brand strategy${where(team)} — rarely buys creator videos`);
      else if (deciding && backups >= BACKUPS_PER_TEAM) put(r, "skip", `Same team as ${list(names) || "your backups"} — enough people there already`);
      else if (deciding && r.focus >= 1) put(r, "skip", `General ${/digital/.test(fold(r.p.title)) ? "digital " : ""}marketing, not a creator buyer${names.length ? ` — ${list(names)} decide${names.length === 1 ? "s" : ""}` : ""}`);
      else if (r.pw.power === "hands_on") put(r, "skip", `${r.pw.why}${names.length ? ` — ${list(names)} decide${names.length === 1 ? "s" : ""}` : ""}`);
      else put(r, "skip", r.pw.why);
    }
  }
  const idx = (r: Role) => ROLES.indexOf(r);
  return [...out.values()].sort((a, b) => idx(a.role) - idx(b.role) || b.score - a.score);
}

// ---- the AI's read, kept honest ------------------------------------------------------------------------------
export type AiPlan = { role?: string; team?: string; why?: string; order?: number };
/**
 * Merge the AI's read of one person into the rules': it may move a person ONE step (Budget owner ↔ Plan B ↔
 * Leave out), but never makes someone who'd pass you on (assistants), works elsewhere, or works outside marketing
 * a budget owner, and never leaves out a VP / C-suite who holds the budget on a team without a budget owner
 * (the caller checks that). A team name is only taken when the title says it (or it's the company).
 */
export function mergePlan(rule: PlanOut, title: string, company: string, ai?: AiPlan | null): { role: Role; why: string; team: string; ai: boolean } {
  const want = ROLES.find((r) => r === ai?.role);
  const said = (ai?.team || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const foldT = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const team = said && (foldT(title).includes(foldT(said)) || foldT(said) === foldT(company)) ? (foldT(said) === foldT(company) ? "" : said) : rule.team;
  if (!want || want === rule.role) return { role: rule.role, why: want && ai?.why ? str(ai.why, 160) : rule.why, team, ai: !!want };
  const from = ROLES.indexOf(rule.role), to = ROLES.indexOf(want);
  const blocked = Math.abs(to - from) > 1
    || (want === "lead" && (rule.power === "routes" || rule.power === "other" || (rule.power === "hands_on" && rule.focus < 2)))
    || (want !== "skip" && (rule.power === "routes" || rule.power === "other") && !!title.trim());
  if (blocked) return { role: rule.role, why: rule.why, team, ai: false };
  return { role: want, why: str(ai?.why, 160) || rule.why, team, ai: true };
}

/** A title as stored with a plan (spaces squeezed, ≤ 300) — so "Head of Marketing  |  CMO" still matches. */
export const sameTitle = (t: string) => str(t, 300);

// ---- what the app shows ----------------------------------------------------------------------------------------
export type Arranged = { id: string; role: Role; why: string; team: string; by: "rules" | "auto" | "you"; ai: boolean; order: number; rule: PlanOut; locked: boolean; between: Between; got?: AiGot };
/**
 * Everyone at the brand in email order: your own choices first, then the last ranking (if the title hasn't changed
 * since), else the rules. Inside a role: your order, else the ranking's, else the rules'.
 */
export function arrange<T extends PlanIn & { plan?: StoredPlan | null }>(people: T[], company: string, opts: PlanOpts = {}): Arranged[] {
  const rules = planPeople(people, company, opts);
  const ruleAt = new Map(rules.map((r, i) => [r.id, i]));
  const byId = new Map(rules.map((r) => [r.id, r]));
  const out = people.map((p) => {
    const rule = byId.get(p.id)!;
    const s = p.plan;
    // A place you set, or one the AI prompt gave, stays; an older automatic ranking only while the title is the same.
    // Your own address never keeps a stored place (it can't be the brand's person).
    const fresh = !rule.own && !!s && (s.by === "you" || s.locked || s.ai || s.title === sameTitle(p.title));
    const role = fresh ? s!.role : rule.role;
    const by = fresh ? s!.by : "rules" as const;
    const why = fresh ? (s!.why || (s!.by === "you" ? "Set by you" : rule.why)) : rule.why;
    const order = fresh && s!.order != null ? s!.order : 1000 + (ruleAt.get(p.id) ?? 0);
    return { id: p.id, role, why, team: fresh && s!.team ? s!.team : rule.team, by, ai: fresh && s!.ai, order, rule, locked: !!s?.locked, between: fresh && s!.between === "top" ? "top" as const : "drop" as const, ...(s?.got ? { got: s.got } : {}) };
  });
  // Inside each role: everyone without a stored place in the rules' order, then each stored place put back at its
  // index ("#4 in Plan B" stays 4th, not first, when the others were never placed).
  const result: Arranged[] = [];
  for (const role of ROLES) {
    const here = out.filter((a) => a.role === role);
    const free = here.filter((a) => a.order >= 1000).sort((a, b) => a.order - b.order);
    const placed = here.filter((a) => a.order < 1000).sort((a, b) => a.order - b.order || b.rule.score - a.rule.score);
    const line = [...free];
    for (const a of placed) line.splice(Math.min(a.order, line.length), 0, a);
    result.push(...line);
  }
  return result;
}

/** The plan to store after a move: everyone in that role gets their place (0, 1, 2…), your role choices kept. */
export function reorder(arranged: Arranged[], id: string, to: Role, index: number): { id: string; role: Role; order: number; moved: boolean }[] {
  const me = arranged.find((a) => a.id === id);
  if (!me) return [];
  const lane = arranged.filter((a) => a.role === to && a.id !== id);
  const at = Math.max(0, Math.min(lane.length, index));
  lane.splice(at, 0, { ...me, role: to });
  return lane.map((a, i) => ({ id: a.id, role: to, order: i, moved: a.id === id }));
}

// ---- Plan B waits for the budget owners -------------------------------------------------------------------------
export type Phase = "unsent" | "noemail" | "sequence" | "away" | "quiet" | "no" | "answered";
export type LeadState = { name: string; phase: Phase; next?: string };
/**
 * Whether a Plan B person should be written now, from how their team's budget owners stand: someone answered =
 * hold; all quiet / said no / unreachable = go; anyone still in follow-ups or not yet written = wait.
 */
export function planB(leads: LeadState[]): { ready: boolean; tone: "go" | "wait" | "hold"; text: string } {
  if (!leads.length) return { ready: true, tone: "go", text: "No top person saved on their team — they're your best shot" };
  const n = (p: Phase[]) => leads.filter((l) => p.includes(l.phase)).map((l) => first(l.name));
  const answered = n(["answered"]);
  if (answered.length) return { ready: false, tone: "hold", text: `${list(answered)} answered — hold this one while that conversation runs` };
  const away = leads.filter((l) => l.phase === "away");
  if (away.length) return { ready: false, tone: "wait", text: `Wait — ${list(away.map((l) => first(l.name)))} ${away.length === 1 ? "is" : "are"} away${away[0].next ? ` until ${away[0].next}` : ""}` };
  const inSeq = leads.filter((l) => l.phase === "sequence");
  if (inSeq.length) { const s = inSeq[0]; return { ready: false, tone: "wait", text: `Wait — ${list(inSeq.map((l) => first(l.name)))} ${inSeq.length === 1 ? "is" : "are"} still in follow-ups${s.next ? ` (next ${s.next})` : ""}` }; }
  const unsent = n(["unsent"]);
  if (unsent.length) return { ready: false, tone: "wait", text: `Wait — email ${list(unsent)} first` };
  const quiet = n(["quiet"]), no = n(["no"]), noemail = n(["noemail"]);
  const bits = [quiet.length ? `${list(quiet)} went quiet` : "", no.length ? `${list(no)} said no` : "", noemail.length ? `no email for ${list(noemail)}` : ""].filter(Boolean);
  return { ready: true, tone: "go", text: `Ready — ${bits.join(", ")}. Write them now` };
}

/**
 * Too many at once (Gemini's warning, owner Dec 2 2026): on one team, Plan B or left-out people being chased while a
 * budget owner there is still in follow-ups — the brand sees the same pitch twice.
 */
export function overlap(arranged: Arranged[], phases: Map<string, Phase>, names: Map<string, string>): { team: string; lead: string; extra: string[] }[] {
  const out: { team: string; lead: string; extra: string[] }[] = [];
  const teams = new Set(arranged.map((a) => a.team));
  for (const team of teams) {
    const here = arranged.filter((a) => a.team === team);
    const lead = here.find((a) => a.role === "lead" && phases.get(a.id) === "sequence");
    if (!lead) continue;
    const extra = here.filter((a) => a.role !== "lead" && phases.get(a.id) === "sequence").map((a) => first(names.get(a.id) || ""));
    if (extra.length) out.push({ team, lead: first(names.get(lead.id) || ""), extra });
  }
  return out;
}

export type StepIn = { name: string; role: Role; phase: Phase; next?: string; due?: boolean; ready?: boolean };
/** The next move at this brand, in one line (over the cards). */
export function nextMove(steps: StepIn[]): { text: string; tone: "go" | "wait" | "done" | "none" } {
  const leads = steps.filter((s) => s.role === "lead"), backs = steps.filter((s) => s.role === "backup");
  if (!steps.length) return { text: "Nobody saved yet — run the AI prompt, or add who you know.", tone: "none" };
  const talking = steps.find((s) => s.phase === "answered");
  if (talking) return { text: `${first(talking.name)} answered — keep that conversation going; nobody else needs an email now.`, tone: "done" };
  const due = steps.find((s) => s.role !== "skip" && s.due);
  if (due) return { text: `Follow up with ${first(due.name)} today${due.role === "backup" ? " (backup)" : ""}.`, tone: "go" };
  const fresh = leads.find((s) => s.phase === "unsent");
  if (fresh) return { text: `Write ${first(fresh.name)} — ${leads.length > 1 ? `top #${leads.indexOf(fresh) + 1}` : "the top person"}, not emailed yet.`, tone: "go" };
  const noMail = leads.find((s) => s.phase === "noemail");
  const readyB = backs.find((s) => s.ready && s.phase === "unsent");
  if (readyB) return { text: `${leads.length ? `${list(leads.filter((l) => l.phase === "quiet" || l.phase === "no" || l.phase === "noemail").map((l) => first(l.name)))} ${leads.length === 1 ? "is" : "are"} out of reach — ` : ""}write ${first(readyB.name)} next (backup).`, tone: "go" };
  if (noMail) return { text: `Find ${first(noMail.name)}'s email (Find email on their card) — or message them on LinkedIn.`, tone: "go" };
  const waiting = steps.filter((s) => s.role !== "skip" && (s.phase === "sequence" || s.phase === "away"));
  if (waiting.length) { const w = waiting[0]; return { text: `Wait for ${list(waiting.map((s) => first(s.name)))}${w.next ? w.phase === "away" ? ` — away until ${w.next}` : ` — next follow-up ${w.next}` : ""}. Backups wait till then.`, tone: "wait" }; }
  return { text: "Everyone you planned went quiet or said no — try LinkedIn, or add someone new.", tone: "wait" };
}
