// A pasted AI answer is the brand's whole list, not an add-on (owner, Dec 3 2026): you can tell the chatbot "these
// have no email, swap them" and paste its new list — the people it keeps stay (with the emails, countries and notes
// the CRM already has), the ones it drops go, the new ones come in. Rules:
//   - Only people the AI prompt brought in are the AI's (plan.got, or an older AI-ranked plan). Someone you added by
//     hand is never changed or removed by an answer, even when the answer lists them.
//   - On the AI's people, a field still holding what the AI last wrote is the AI's to change (title, name, country,
//     city, region, LinkedIn, email); a field you edited since is yours and stays. An email is filled when empty, and
//     replaced only while it is still the one the AI gave and you haven't written to it (Apollo's / Hunter's / yours
//     stay); never cleared.
//   - A place you set by hand (Top / Backup, the order) stays yours; otherwise the answer's place wins.
//   - The AI's people the answer leaves out are removed — except anyone you've already emailed, or anyone ranked by
//     the older AI before the prompt existed (they may have been added by hand): those stay unless you tick them.
//     When the answer names them in "removed" (v5) with a reason, the reason shows, and an emailed person who never
//     answered is ticked too (the AI says why) — someone who answered you still stays unless you tick them.
//     A cut-off answer, or one for another company, removes nobody.
//   - Who found a person (your list, or the AI's own search, with the page) is kept from the first answer that said it.
// Pure; no network. The card (components/AiPeople.tsx) shows the result and applies what you keep ticked.

import { linkedinFor, type AiPerson, type AiRead, type AiRemoved } from "./aiPeople.ts";
import type { AiGot, Role, StoredPlan } from "./reachPlan.ts";

export type SyncContact = {
  id: string; first_name: string; last_name: string; title: string; email: string; linkedin_url: string;
  country?: string; city?: string; scope?: string; pipeline_status: string; date_contacted: string | null; plan?: StoredPlan | null;
};
export type SyncPatch = Partial<Pick<SyncContact, "first_name" | "last_name" | "title" | "email" | "linkedin_url" | "country" | "city" | "scope">> & { plan?: StoredPlan };

export type SyncRow =
  | { kind: "new"; p: AiPerson; plan: StoredPlan }
  | { kind: "update"; p: AiPerson; c: SyncContact; patch: SyncPatch; changes: string[]; kept: string[] }
  | { kind: "same"; p: AiPerson; c: SyncContact; kept: string[] }
  | { kind: "mine"; p: AiPerson; c: SyncContact };
/**
 * `ask` = kept unless you tick them: you've emailed them (and the AI gave no reason), they answered you, or they were
 * saved before the AI prompt (no plan.got). `why` = the AI's reason from "removed", when it gave one.
 */
export type SyncLeave = { c: SyncContact; emailed: boolean; answered: boolean; older: boolean; ask: boolean; why: string; named: boolean };
export type SyncPlan = { rows: SyncRow[]; leaving: SyncLeave[]; removes: boolean };

const ROLE_OF: Record<AiPerson["group"], Role> = { top: "lead", backup: "backup", undecided: "skip" };
const ROLE_WORD: Record<Role, string> = { lead: "Top", backup: "Backup", skip: "Undecided" };
const fold = (s: string | undefined | null) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9@.]+/g, " ").trim();
const same = (a: string | undefined | null, b: string | undefined | null) => fold(a) === fold(b);
const MASKED = /^\p{Lu}[.\-*…]*$/u;
/** The same stored fields, whatever order their keys were written in (a quiet re-save is a needless write). */
const sameGot = (a: AiGot | undefined, b: AiGot) => !!a && JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y))) === JSON.stringify(Object.entries(b).sort(([x], [y]) => x.localeCompare(y)));

/** Brought in by the AI prompt (or ranked by the older AI before it): the answer may update or remove them. */
export const isAiPerson = (c: { plan?: StoredPlan | null }) => !!c.plan?.got || !!c.plan?.ai;

/** The AI's place and fields for one answer person: stored on the contact as plan.got. */
export function gotOf(p: AiPerson, order: number, linkedin: string): AiGot {
  return { first: p.first, last: p.last, title: p.title, country: p.country, ...(p.city ? { city: p.city.slice(0, 80) } : {}), scope: p.covers.slice(0, 80), linkedin, role: ROLE_OF[p.group], order, why: p.why, ...(p.email ? { email: p.email } : {}), ...(p.group === "undecided" ? { between: p.between === "backup_or_drop" ? "drop" as const : "top" as const } : {}), ...(p.found ? { found: p.found } : {}), ...(p.found === "search" && p.seen ? { seen: p.seen.slice(0, 300) } : {}) };
}
function planOf(p: AiPerson, order: number, at: string, got: AiGot): StoredPlan {
  return { role: ROLE_OF[p.group], by: "auto", why: p.why, team: "", order, at, title: p.title, ai: true, locked: false, ...(got.between ? { between: got.between } : {}), got };
}

/**
 * Who in the answer is who at the brand: same email, same LinkedIn profile, same full name (or the name the AI gave
 * them before you renamed them), then a hidden last name ("Mario L.") with the same first name and initial. Each saved
 * person pairs with one answer person at most.
 */
export function pairUp<C extends SyncContact>(people: AiPerson[], saved: C[]): (C | undefined)[] {
  const used = new Set<string>();
  const out: (C | undefined)[] = people.map(() => undefined);
  const li = (u: string) => { const l = linkedinFor({ first: "", last: "", linkedin: u }, ""); return l.exact ? l.href.toLowerCase() : ""; };
  const tries: ((p: AiPerson, c: C) => boolean)[] = [
    (p, c) => (!!p.email && same(p.email, c.email)) || (!!li(p.linkedin) && li(p.linkedin) === li(c.linkedin_url)),
    (p, c) => same(`${p.first} ${p.last}`, `${c.first_name} ${c.last_name}`) || (!!c.plan?.got && same(`${p.first} ${p.last}`, `${c.plan.got.first} ${c.plan.got.last}`)),
    (p, c) => {
      const hidden = p.masked || MASKED.test(c.last_name.trim());
      return hidden && !!fold(p.first) && same(p.first, c.first_name) && !!fold(p.last) && fold(p.last).charAt(0) === fold(c.last_name).charAt(0);
    },
  ];
  for (const t of tries) {
    people.forEach((p, i) => {
      if (out[i]) return;
      const c = saved.find((x) => !used.has(x.id) && t(p, x));
      if (c) { out[i] = c; used.add(c.id); }
    });
  }
  return out;
}

/** What pasting this answer does at the brand. `emailed(c)` = you've written with them (kept unless you tick them). */
/** Who in the AI's "removed" list a saved person is: same full name, the name the AI gave them, or a hidden last name. */
function removedOf(list: AiRemoved[], c: SyncContact): AiRemoved | undefined {
  const names = [`${c.first_name} ${c.last_name}`, c.plan?.got ? `${c.plan.got.first} ${c.plan.got.last}` : ""].filter((n) => fold(n));
  return list.find((r) => names.some((n) => same(r.name, n)))
    || list.find((r) => same(r.first, c.first_name) && (MASKED.test(r.last.trim()) || MASKED.test(c.last_name.trim())) && fold(r.last).charAt(0) === fold(c.last_name).charAt(0));
}

/**
 * What pasting this answer does at the brand. `emailed(c)` = you've written with them; `answered(c)` = they wrote
 * back (kept unless you tick them, whatever the AI says).
 */
export function planSync<C extends SyncContact>(read: AiRead, saved: C[], opts: { brandName: string; otherCompany: boolean; emailed: (c: C) => boolean; answered?: (c: C) => boolean; at?: string }): SyncPlan {
  const at = opts.at || new Date().toISOString();
  const pairs = pairUp(read.people, saved);
  const order: Record<AiPerson["group"], number> = { top: 0, backup: 0, undecided: 0 };
  const rows: SyncRow[] = read.people.map((p, i) => {
    const n = order[p.group]++;
    const li = linkedinFor(p, opts.brandName);
    const link = li.exact ? li.href : "";
    const got = gotOf(p, n, link);
    const c = pairs[i];
    if (!c) return { kind: "new", p, plan: planOf(p, n, at, got) };
    if (!isAiPerson(c)) return { kind: "mine", p, c };
    const was = c.plan?.got;
    const patch: SyncPatch = {};
    const changes: string[] = [];
    const kept: string[] = [];
    // A field is the AI's when it's empty or still what the AI last wrote; otherwise you changed it and it stays.
    const field = (key: "title" | "country" | "city" | "scope" | "linkedin_url", next: string, before: string | undefined, label: string) => {
      const cur = String(c[key] || "").trim();
      if (!next || same(cur, next)) return true;
      if (!cur) { patch[key] = next; changes.push(`adds ${label}`); return true; }
      if (before !== undefined && same(cur, before)) { patch[key] = next; changes.push(`new ${label}`); return true; }
      kept.push(label);
      return false;
    };
    const ownTitle = field("title", p.title, was ? was.title : c.plan?.title, "title");
    const ownCountry = field("country", p.country, was?.country, "country");
    const ownCity = field("city", got.city || "", was?.city, "city");
    const ownScope = field("scope", got.scope, was?.scope, "region");
    const ownLink = field("linkedin_url", link, was?.linkedin, "LinkedIn");
    // The name: a hidden last name ("L.") becomes the full one; a name the AI wrote can be corrected by it; a name you
    // typed stays. Never from a full name back to a hidden one.
    let ownName = true;
    const nameAi = was ? same(c.first_name, was.first) && same(c.last_name, was.last) : false;
    if (!p.masked && !same(`${p.first} ${p.last}`, `${c.first_name} ${c.last_name}`)) {
      if (MASKED.test(c.last_name.trim()) && same(c.first_name, p.first)) { patch.last_name = p.last; changes.push("full name"); }
      else if (nameAi) { patch.first_name = p.first; patch.last_name = p.last; changes.push("name"); }
      else { kept.push("name"); ownName = false; }
    }
    // The email: filled when empty; replaced only while it's still the one the AI gave and you haven't written to it.
    let aiEmail = was?.email || "";
    const curEmail = c.email.trim();
    if (p.email && !curEmail) { patch.email = p.email; changes.push("adds email"); aiEmail = p.email; }
    else if (p.email && !same(curEmail, p.email)) {
      if (was?.email && same(curEmail, was.email) && !opts.emailed(c)) { patch.email = p.email; changes.push("new email"); aiEmail = p.email; }
      else kept.push("email");
    } else if (p.email) aiEmail = p.email;
    // Their place: yours if you set it, else the answer's.
    const mine = c.plan?.by === "you" || !!c.plan?.locked;
    const role = ROLE_OF[p.group];
    if (!mine && c.plan?.role !== role) changes.unshift(`${ROLE_WORD[c.plan?.role || "backup"]} → ${ROLE_WORD[role]}`);
    if (mine && c.plan?.role !== role) kept.push("your place");
    // What the AI "last wrote" moves on only for fields that are still the AI's — an edit of yours stays an edit.
    const nextGot: AiGot = {
      ...got,
      // A hidden name ("Mario L.") is never what the AI "wrote" over a full one.
      first: ownName && !p.masked ? got.first : was?.first ?? c.first_name, last: ownName && !p.masked ? got.last : was?.last ?? c.last_name,
      title: ownTitle ? got.title : was?.title ?? c.plan?.title ?? "", country: ownCountry ? got.country : was?.country ?? "",
      scope: ownScope ? got.scope : was?.scope ?? "", linkedin: ownLink ? got.linkedin : was?.linkedin ?? "",
    };
    // The city: the answer's while it's the AI's; one you typed stays what the AI "last wrote" was.
    delete nextGot.city;
    const aiCity = ownCity ? got.city || was?.city : was?.city;
    if (aiCity) nextGot.city = aiCity;
    delete nextGot.email;
    if (aiEmail) nextGot.email = aiEmail;
    // Who found them is a fact of the first answer that said it: a later one (where they sit in "your CRM list") can't
    // turn the AI's own find into "yours". A find with no page yet takes the first page a later answer gives.
    delete nextGot.found; delete nextGot.seen;
    const found = was?.found || got.found;
    const seen = found === "search" ? was?.seen || got.seen : "";
    if (found) nextGot.found = found;
    if (seen) nextGot.seen = seen;
    const plan: StoredPlan = mine
      ? { ...c.plan!, ai: true, got: nextGot }
      : { ...planOf(p, n, c.plan?.at || at, nextGot), title: patch.title ?? c.title, at: changes.length ? at : c.plan?.at || at };
    const placeMoved = !mine && (c.plan?.order !== n || (c.plan?.why || "") !== p.why || c.plan?.between !== plan.between);
    if (!changes.length) {
      // Nothing you'd notice — the AI's place inside its group and its note still update quietly.
      return placeMoved || !sameGot(c.plan?.got, nextGot) ? { kind: "update", p, c, patch: { plan }, changes: [], kept } : { kind: "same", p, c, kept };
    }
    return { kind: "update", p, c, patch: { ...patch, plan }, changes, kept };
  });
  // The AI's people this answer leaves out — only when it's a whole answer for this brand.
  const removes = !read.cut && !opts.otherCompany;
  const kept = new Set(pairs.filter(Boolean).map((c) => c!.id));
  const leaving = removes ? saved.filter((c) => isAiPerson(c) && !kept.has(c.id)).map((c) => {
    const emailed = opts.emailed(c), answered = !!opts.answered?.(c), older = !c.plan?.got;
    const said = removedOf(read.removed || [], c);
    return { c, emailed, answered, older, ask: older || answered || (emailed && !said), why: said?.why || "", named: !!said };
  }) : [];
  return { rows, leaving, removes };
}
