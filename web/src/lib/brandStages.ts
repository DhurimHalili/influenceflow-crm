// A brand's road, stage by stage (owner's rule, Nov 30 2026 — "there is no roster for brands").
//
//   New → Contacted (→ No reply) → Replied → Interested → Creators sent → Negotiating → Deal signed
//   Inbound = they came to you. Denied = "Not interested" when it ends before any interest,
//   "Lost" when it ends after they were interested (a deal that fell through).
//
// Pure: the journey of each brand is read from its activity lines ("X updated to interested",
// "Gmail: X moved to Interested — …"), the same lines every status change already writes.
import type { Activity, Brand, EntityStatus } from "../types/index.ts";
import { statusOfActivity } from "./dashboardStats.ts";

/** The road in order (Inbound and No reply sit beside Contacted; Denied is the exit). */
export const BRAND_ROAD: EntityStatus[] = ["new", "contacted", "replied", "interested", "pitched", "negotiating", "signed"];

/** How far along the road a status is. Denied has no place on it. */
export const brandRank = (s: string): number =>
  ({ new: 0, inbound: 1, contacted: 1, no_reply: 1, replied: 2, interested: 3, pitched: 4, negotiating: 5, signed: 6, roster: 6 } as Record<string, number>)[s] ?? -1;

/** Interested or further: there is a deal in the air. */
export const inDeal = (s: string) => brandRank(s) >= 3;

/** What each stage means and the move that takes it forward — shown on the brand's journey. */
export const BRAND_STAGE: Record<string, { what: string; next: string }> = {
  new: { what: "Not contacted yet", next: "Write the first email" },
  inbound: { what: "They came to you", next: "Answer them" },
  contacted: { what: "You wrote, waiting on them", next: "Follow up if they stay quiet" },
  no_reply: { what: "No answer after your follow-ups", next: "Try a new person or a new thread" },
  replied: { what: "They answered", next: "Find out if they're interested" },
  interested: { what: "They want to hear more", next: "Send them creators" },
  pitched: { what: "Creators sent, waiting for their pick", next: "Ask which creators they like" },
  negotiating: { what: "Price and terms on the table", next: "Agree the deal" },
  signed: { what: "Deal agreed", next: "Run the campaign" },
  denied: { what: "Closed", next: "Reach back later" },
};

export type BrandStep = { status: EntityStatus; at: string; by: "you" | "gmail" };
export type BrandJourney = {
  /** Every move on file, oldest first (consecutive repeats folded). */
  steps: BrandStep[];
  /** When each stage was first reached. */
  reached: Map<EntityStatus, string>;
  /** The furthest stage ever reached (the current one included). */
  furthest: EntityStatus;
  /** When the current stage started. */
  since: string;
  /** Closed: "not_interested" (never got to Interested) or "lost" (after interest), with the stage it ended after. */
  closed: null | { kind: "not_interested" | "lost"; after: EntityStatus };
};

const KNOWN = new Set<string>(["new", "inbound", "contacted", "no_reply", "replied", "interested", "pitched", "negotiating", "signed", "roster", "denied"]);

/** One brand's journey from its activity lines (any order) and its current record. */
export function journeyOf(brand: Pick<Brand, "id" | "pipeline_status" | "status_updated_at" | "created_at" | "date_contacted">, activities: Pick<Activity, "text" | "at" | "entity_id">[]): BrandJourney {
  const steps: BrandStep[] = [];
  const own = activities.filter((a) => a.entity_id === brand.id).sort((a, b) => a.at.localeCompare(b.at));
  for (const a of own) {
    const s = statusOfActivity(a.text);
    if (!KNOWN.has(s)) continue;
    const status = (s === "roster" ? "signed" : s) as EntityStatus;
    if (steps.length && steps[steps.length - 1].status === status) continue;
    steps.push({ status, at: a.at, by: /^Gmail:/.test(a.text) ? "gmail" : "you" });
  }
  const now = brand.pipeline_status === "roster" ? "signed" : brand.pipeline_status;
  // The record is the truth for where it stands now, even when the line that moved it is older than what's loaded.
  if (!steps.length || steps[steps.length - 1].status !== now) steps.push({ status: now, at: brand.status_updated_at || brand.created_at, by: "you" });
  const reached = new Map<EntityStatus, string>();
  if (brand.date_contacted && brandRank(now) >= 1 && now !== "inbound") reached.set("contacted", `${brand.date_contacted}T00:00:00.000Z`);
  for (const st of steps) if (!reached.has(st.status)) reached.set(st.status, st.at);
  let furthest: EntityStatus = "new";
  for (const st of steps) if (brandRank(st.status) > brandRank(furthest)) furthest = st.status;
  let closed: BrandJourney["closed"] = null;
  if (now === "denied") {
    let after: EntityStatus = "new";
    // The furthest stage before the LAST close (a brand reopened and closed again counts from the start).
    for (const st of steps.slice(0, -1)) if (brandRank(st.status) > brandRank(after)) after = st.status;
    closed = { kind: inDeal(after) ? "lost" : "not_interested", after };
  }
  return { steps, reached, furthest, since: steps[steps.length - 1].at, closed };
}

/** Every brand's journey at once: activities are grouped first, so 500 brands × 3,000 lines stays one pass. */
export function journeys(brands: Pick<Brand, "id" | "pipeline_status" | "status_updated_at" | "created_at" | "date_contacted">[], activities: Pick<Activity, "text" | "at" | "entity_id" | "entity_type">[]): Map<string, BrandJourney> {
  const ids = new Set(brands.map((b) => b.id));
  const by = new Map<string, Pick<Activity, "text" | "at" | "entity_id">[]>();
  for (const a of activities) {
    if (!a.entity_id || !ids.has(a.entity_id) || (a.entity_type && a.entity_type !== "brand")) continue;
    const list = by.get(a.entity_id);
    if (list) list.push(a);
    else by.set(a.entity_id, [a]);
  }
  return new Map(brands.map((b) => [b.id, journeyOf(b, by.get(b.id) || [])]));
}

/** "Lost · after Negotiating" / "Not interested" — a closed brand in a few words. */
export const closedLabel = (j: BrandJourney | undefined) => (!j?.closed ? "Not interested" : j.closed.kind === "lost" ? "Lost" : "Not interested");

/** Whole days between two moments (never negative). */
export const daysBetween = (from: string, to: number) => Math.max(0, Math.floor((to - new Date(from).getTime()) / 86400000));

/** A live deal that hasn't moved: Interested / Creators sent / Negotiating for `days`+ days. */
export const stalled = (status: string, since: string, now: number, days = 10) => ["interested", "pitched", "negotiating"].includes(status) && daysBetween(since, now) >= days;
