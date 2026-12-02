// What the brand side of the agency is really doing (owner's rule, Nov 30 2026): not just "emails sent",
// but how many brands got interested, how fast each stage moves, why deals die, what the won ones had
// in common, and who at a brand actually answers. Pure — shared by Reports, the Dashboard and the
// weekly report email (server), so every number agrees.
import type { Activity, Brand, BrandContact, Campaign, EmailEvent } from "../types/index.ts";
import { NO_REASON_LABEL, noReason } from "./brandReply.ts";
import { brandRank, daysBetween, journeys, stalled, type BrandJourney } from "./brandStages.ts";
import { LOSS_REASONS } from "./lossReasons.ts";

export type Named = { id: string; name: string };
export type ReasonLine = { key: string; label: string; count: number; brands: Named[] };
export type WinLine = Named & { at: string; days: number | null; people: number; nudges: number | null; value: number; firstFrom: string };
export type StallLine = Named & { status: string; days: number };
export type RoleLine = { role: string; replies: number; interested: number; said_no: number };
export type Traits = { brands: number; people: number | null; nudges: number | null; days: number | null };

export type BrandInsights = {
  /** Right now, whatever the period. */
  now: { open: number; replied: number; interested: number; negotiating: number; signed: number; stalled: StallLine[]; dealValue: number; dealValued: number };
  /** Moves that happened inside the period (by the day they reached the stage). */
  period: { contacted: Named[]; replied: Named[]; interested: Named[]; negotiating: Named[]; signed: Named[]; notInterested: Named[]; lost: Named[] };
  /** Brands first contacted in the period: how far they got. */
  funnel: { reached: number; replied: number; interested: number; negotiating: number; signed: number };
  /** Median days per step, over every brand that made that step. */
  speed: { toReply: number | null; toInterest: number | null; toNegotiate: number | null; toSign: number | null };
  /** Why brands said no before any interest / why interested brands were lost (closed in the period). */
  notInterestedWhy: ReasonLine[];
  lostWhy: ReasonLine[];
  /** Where lost deals stopped. */
  droppedAfter: { stage: string; count: number }[];
  /** Deals signed in the period, and what won vs lost brands had in common (all time). */
  wins: WinLine[];
  traits: { won: Traits; lost: Traits; open: Traits };
  /** How their answers read (emails received in the period). */
  answers: { interested: number; redirect: number; away: number; noBrand: number; noPerson: number; plain: number };
  /** Who at a brand answers you, by role. */
  whoAnswers: RoleLine[];
};

const median = (xs: number[]) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round(((v[m - 1] + v[m]) / 2) * 10) / 10;
};
const inRange = (iso: string | undefined | null, from: number, to: number) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t >= from && t < to;
};
const gap = (a?: string, b?: string) => (a && b ? Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000)) : null);
const realIn = (e: EmailEvent) => e.direction === "in" && e.reply_kind !== "auto" && e.reply_kind !== "reaction" && !e.bounced_at;
const low = (s: string | null | undefined) => String(s || "").trim().toLowerCase();

/** A person's title in a few groups (who decides on creator deals). */
export function roleOf(title: string, inbox: boolean): string {
  if (inbox) return "Shared inbox";
  const t = title.toLowerCase();
  if (!t) return "Role not known";
  if (/partner|influenc|creator|affiliat|talent|ambassador|sponsor|collab/.test(t)) return "Partnerships & influencer";
  if (/founder|ceo|owner|president|managing director|\bmd\b|chief executive/.test(t)) return "Founder / CEO";
  if (/market|brand|social|growth|pr\b|public relations|communication|content|cmo|digital|community|e-?commerce/.test(t)) return "Marketing & brand";
  return "Other roles";
}

/** Why one closed brand said no: your pick when you closed it, else their own words, else unknown. */
export function reasonOf(brand: Brand, lastNo: EmailEvent | undefined): { key: string; label: string } {
  const picked = LOSS_REASONS.find((r) => r.value === brand.lost_reason);
  if (picked) return { key: picked.value, label: picked.label };
  const why = lastNo ? noReason(`${lastNo.snippet || ""}`) : "";
  if (why) return { key: why, label: NO_REASON_LABEL[why] };
  return lastNo || brand.lost_reason === "Said no by email" ? { key: "said_no", label: "Said no, no reason given" } : { key: "unknown", label: "Closed by you, no reason given" };
}

export type InsightInput = { brands: Brand[]; contacts: BrandContact[]; events: EmailEvent[]; activities: Activity[]; campaigns: Campaign[]; from: number; to: number; now?: number };

export function brandInsights(input: InsightInput): BrandInsights {
  const now = input.now ?? Date.now();
  // History (moves, funnel, wins, why they said no) counts every brand you worked, archived or deleted
  // (ghosts, lib/ghosts.ts) — tidying up never shrinks it. "Now" counts only brands still live.
  const brands = input.brands;
  const current = brands.filter((b) => !b.archived_at);
  const js = journeys(brands, input.activities);
  const byBrand = new Map<string, EmailEvent[]>();
  for (const e of input.events) if (e.entity_type === "brand" && !e.bounced_at) { const l = byBrand.get(e.entity_id); if (l) l.push(e); else byBrand.set(e.entity_id, [e]); }
  for (const l of byBrand.values()) l.sort((a, b) => a.at.localeCompare(b.at));
  const contactsOf = new Map<string, BrandContact[]>();
  for (const c of input.contacts) { const l = contactsOf.get(c.brand_id); if (l) l.push(c); else contactsOf.set(c.brand_id, [c]); }
  const campaignsOf = new Map<string, Campaign[]>();
  for (const c of input.campaigns) if (c.brand_id && c.status !== "cancelled") { const l = campaignsOf.get(c.brand_id); if (l) l.push(c); else campaignsOf.set(c.brand_id, [c]); }
  const named = (b: Brand): Named => ({ id: b.id, name: b.name });
  const { from, to } = input;

  // Per brand: first email out, first real answer, emails before it, people emailed.
  const facts = new Map<string, { firstOut?: string; firstIn?: EmailEvent; nudges: number | null; people: number; lastNo?: EmailEvent }>();
  for (const b of brands) {
    const mail = (byBrand.get(b.id) || []).filter((e) => !e.scheduled);
    const firstOut = mail.find((e) => e.direction === "out")?.at;
    const firstIn = mail.find((e) => realIn(e) && (!firstOut || e.at > firstOut));
    const nudges = firstIn && firstOut ? Math.max(0, mail.filter((e) => e.direction === "out" && e.at < firstIn.at).length - 1) : null;
    const people = new Set(mail.filter((e) => e.direction === "out").map((e) => low(e.counterpart))).size;
    const lastNo = [...mail].reverse().find((e) => realIn(e) && (e.intent === "no_brand" || e.intent === "no_person" || e.reply_kind === "no"));
    facts.set(b.id, { firstOut, firstIn, nudges, people, lastNo });
  }
  const reached = (j: BrandJourney | undefined, s: string) => j?.reached.get(s as never);
  const value = (b: Brand) => (campaignsOf.get(b.id) || []).reduce((sum, c) => sum + (Number(c.agreed_payment) || 0), 0);

  // ---- now
  const live = current.filter((b) => b.pipeline_status !== "denied" && b.pipeline_status !== "new");
  const zone = current.filter((b) => b.pipeline_status === "interested" || b.pipeline_status === "negotiating");
  let dealValue = 0, dealValued = 0;
  for (const b of zone) {
    const v = value(b) || Number(b.brief?.budget_max) || Number(b.brief?.budget_min) || 0;
    if (v > 0) { dealValue += v; dealValued++; }
  }
  const stalls: StallLine[] = zone
    .map((b) => ({ ...named(b), status: b.pipeline_status as string, days: daysBetween(js.get(b.id)?.since || b.status_updated_at, now) }))
    .filter((s) => stalled(s.status, js.get(s.id)?.since || "", now))
    .sort((a, b) => b.days - a.days);

  // ---- moves in the period
  const period: BrandInsights["period"] = { contacted: [], replied: [], interested: [], negotiating: [], signed: [], notInterested: [], lost: [] };
  for (const b of brands) {
    const j = js.get(b.id);
    const f = facts.get(b.id)!;
    if (inRange(f.firstOut || (b.date_contacted ? `${b.date_contacted}T12:00:00Z` : ""), from, to)) period.contacted.push(named(b));
    if (inRange(f.firstIn?.at || reached(j, "replied"), from, to)) period.replied.push(named(b));
    if (inRange(reached(j, "interested"), from, to)) period.interested.push(named(b));
    if (inRange(reached(j, "negotiating"), from, to)) period.negotiating.push(named(b));
    if (inRange(reached(j, "signed"), from, to)) period.signed.push(named(b));
    if (b.pipeline_status === "denied" && inRange(j?.since || b.lost_at, from, to)) (j?.closed?.kind === "lost" ? period.lost : period.notInterested).push(named(b));
  }

  // ---- cohort funnel (first contacted in the period)
  const cohort = brands.filter((b) => { const f = facts.get(b.id)!; return inRange(f.firstOut || (b.date_contacted ? `${b.date_contacted}T12:00:00Z` : ""), from, to); });
  const furthest = (b: Brand) => {
    const j = js.get(b.id);
    let r = brandRank(j?.furthest || b.pipeline_status);
    if (facts.get(b.id)?.firstIn) r = Math.max(r, 2);
    if ((campaignsOf.get(b.id) || []).length) r = Math.max(r, 5);
    return r;
  };
  const funnel = { reached: cohort.length, replied: cohort.filter((b) => furthest(b) >= 2).length, interested: cohort.filter((b) => furthest(b) >= 3).length, negotiating: cohort.filter((b) => furthest(b) >= 4).length, signed: cohort.filter((b) => furthest(b) >= 5).length };

  // ---- speed per step (all time)
  const steps = { toReply: [] as number[], toInterest: [] as number[], toNegotiate: [] as number[], toSign: [] as number[] };
  for (const b of brands) {
    const j = js.get(b.id); const f = facts.get(b.id)!;
    const contacted = f.firstOut || reached(j, "contacted");
    const replied = f.firstIn?.at || reached(j, "replied");
    const interested = reached(j, "interested"), negotiating = reached(j, "negotiating"), signed = reached(j, "signed");
    const push = (l: number[], d: number | null) => { if (d !== null) l.push(d); };
    push(steps.toReply, gap(contacted, replied));
    push(steps.toInterest, gap(replied || contacted, interested));
    push(steps.toNegotiate, gap(interested, negotiating));
    push(steps.toSign, gap(negotiating || interested, signed));
  }
  const speed = { toReply: median(steps.toReply), toInterest: median(steps.toInterest), toNegotiate: median(steps.toNegotiate), toSign: median(steps.toSign) };

  // ---- why deals end (closed in the period)
  const tally = (list: Named[]) => {
    const m = new Map<string, ReasonLine>();
    for (const n of list) {
      const b = brands.find((x) => x.id === n.id)!;
      const r = reasonOf(b, facts.get(b.id)?.lastNo);
      const line = m.get(r.key) || { key: r.key, label: r.label, count: 0, brands: [] };
      line.count++; line.brands.push(n); m.set(r.key, line);
    }
    return [...m.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  };
  const dropped = new Map<string, number>();
  for (const n of period.lost) { const after = js.get(n.id)?.closed?.after || "interested"; dropped.set(after, (dropped.get(after) || 0) + 1); }

  // ---- wins and what they had in common
  const wins: WinLine[] = period.signed.map((n) => {
    const b = brands.find((x) => x.id === n.id)!; const j = js.get(b.id); const f = facts.get(b.id)!;
    const who = f.firstIn ? (contactsOf.get(b.id) || []).find((c) => low(c.email) === low(f.firstIn!.counterpart)) : undefined;
    const inbox = !!f.firstIn && [b.contact_email, b.secondary_email].map(low).includes(low(f.firstIn.counterpart));
    return { ...n, at: reached(j, "signed") || "", days: gap(f.firstOut || reached(j, "contacted"), reached(j, "signed")), people: f.people, nudges: f.nudges, value: value(b), firstFrom: f.firstIn ? (who ? `${who.first_name}${who.title ? ` · ${who.title}` : ""}` : inbox ? "Shared inbox" : f.firstIn.counterpart) : "" };
  }).sort((a, b) => b.at.localeCompare(a.at));
  const traitsOf = (list: Brand[]): Traits => ({
    brands: list.length,
    people: median(list.map((b) => facts.get(b.id)!.people).filter((p) => p > 0)),
    nudges: median(list.map((b) => facts.get(b.id)!.nudges).filter((x): x is number => x !== null)),
    days: median(list.map((b) => gap(facts.get(b.id)!.firstOut, js.get(b.id)?.since)).filter((x): x is number => x !== null)),
  });
  const won = brands.filter((b) => b.pipeline_status === "signed");
  const lostAll = brands.filter((b) => b.pipeline_status === "denied" && js.get(b.id)?.closed?.kind === "lost");
  const openAll = current.filter((b) => b.pipeline_status === "interested" || b.pipeline_status === "negotiating");

  // ---- how they answer, and who
  const answers = { interested: 0, redirect: 0, away: 0, noBrand: 0, noPerson: 0, plain: 0 };
  const roles = new Map<string, RoleLine>();
  for (const b of brands) {
    const people = contactsOf.get(b.id) || [];
    const inboxes = [b.contact_email, b.secondary_email].map(low).filter(Boolean);
    for (const e of byBrand.get(b.id) || []) {
      if (e.direction !== "in" || !inRange(e.at, from, to)) continue;
      if (e.intent === "away") { answers.away++; continue; }
      if (!realIn(e)) continue;
      if (e.intent === "interested") answers.interested++;
      else if (e.intent === "redirect") answers.redirect++;
      else if (e.intent === "no_brand") answers.noBrand++;
      else if (e.intent === "no_person" || e.reply_kind === "no") answers.noPerson++;
      else answers.plain++;
      const c = people.find((p) => low(p.email) === low(e.counterpart));
      const role = roleOf(c?.title || "", !c && inboxes.includes(low(e.counterpart)));
      const line = roles.get(role) || { role, replies: 0, interested: 0, said_no: 0 };
      line.replies++;
      if (e.intent === "interested") line.interested++;
      if (e.intent === "no_brand" || e.intent === "no_person" || e.reply_kind === "no") line.said_no++;
      roles.set(role, line);
    }
  }

  return {
    now: { open: live.length, replied: current.filter((b) => b.pipeline_status === "replied").length, interested: current.filter((b) => b.pipeline_status === "interested").length, negotiating: current.filter((b) => b.pipeline_status === "negotiating").length, signed: won.filter((w) => current.some((b) => b.id === w.id)).length, stalled: stalls, dealValue, dealValued },
    period,
    funnel,
    speed,
    notInterestedWhy: tally(period.notInterested),
    lostWhy: tally(period.lost),
    droppedAfter: [...dropped.entries()].map(([stage, count]) => ({ stage, count })).sort((a, b) => brandRank(a.stage) - brandRank(b.stage)),
    wins,
    traits: { won: traitsOf(won), lost: traitsOf(lostAll), open: traitsOf(openAll) },
    answers,
    whoAnswers: [...roles.values()].sort((a, b) => b.replies - a.replies || a.role.localeCompare(b.role)),
  };
}
