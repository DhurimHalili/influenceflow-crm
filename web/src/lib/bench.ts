// The Bench (owner, Dec 7 2026: "influencers under criteria that may come back next month — hidden from the CRM so
// it doesn't fill with people I don't need to contact; when they hit the average views criteria the CRM brings them
// back… replies still show, numbers still count, follow-ups and Autopilot leave them alone").
//
// Being on the Bench is a flag beside the status, never a status: someone on the Roster who goes to the Bench is
// still on the Roster (and Gmail can still move them — that is what the "while you were away" popup is for).
//
//   creators.benched_at  when this stay began (null = in your pipeline)
//   creators.bench       { at, status, seen, level, views, how, bounce, past: [{ from, to }] }
//
// While benched: hidden from the Influencers list, board and chip counts (the Bench chip shows them); follow-ups,
// new threads, try-again and Autopilot skip them (followupEngine → idle "bench"); a message of theirs you owe an
// answer to is still "Reply needed" everywhere. YouTube keeps refreshing them and every report keeps counting them.
//
// They come back by themselves when they HIT your criteria — better than when you benched them: under the view floor
// then, slightly below or fitting now (or slightly below then, fitting now). Over your maximum never counts as a hit.
// That shows as a "Hit your criteria" card in your pipeline until you choose Bring back or Keep on the Bench.

import type { Creator, EntityStatus } from "../types";
import type { CriteriaLevel } from "./criteria.ts";

export type BenchHow = "hand" | "bulk" | "status" | "restored";
export type BenchPeriod = { from: string; to: string };
export type BenchInfo = {
  /** When this stay began (same moment as benched_at). */
  at?: string;
  /** Their status when you benched them. */
  status?: EntityStatus;
  /** The last status you saw while they sat here; a different one now = "moved while on the Bench". */
  seen?: EntityStatus;
  /** Criteria level and avg views at the baseline (when benched, or when you last chose "Keep on the Bench"). */
  level?: CriteriaLevel;
  views?: number;
  how?: BenchHow;
  /** The bounce you've already been told about (its time). */
  bounce?: string;
  /** Earlier stays, oldest first (emails in them are still "Bench emails"). */
  past?: BenchPeriod[];
};

type Benchable = Pick<Creator, "archived_at"> & { benched_at?: string | null; bench?: BenchInfo | null };

const PAST_MAX = 20;
const STATUSES: EntityStatus[] = ["new", "inbound", "contacted", "replied", "negotiating", "signed", "roster", "denied", "no_reply"];

/** On the Bench right now (an archived record is in the archive, not here). */
export const isBenched = (c: Benchable) => !!c.benched_at && !c.archived_at;

/** How far from your criteria a level is: lower is better. Unknown numbers count as under the floor. */
const DISTANCE: Record<CriteriaLevel, number> = { fits: 0, slight: 1, hard: 2, none: 2, over: 3 };

/** Read whatever is stored (old rows, hand edits) into a safe shape. */
export function readBench(value: unknown): BenchInfo {
  const v = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const status = (s: unknown) => (typeof s === "string" && (STATUSES as string[]).includes(s) ? (s as EntityStatus) : undefined);
  const level = typeof v.level === "string" && v.level in DISTANCE ? (v.level as CriteriaLevel) : undefined;
  const past = Array.isArray(v.past) ? (v.past as unknown[]).filter((p): p is BenchPeriod => !!p && typeof (p as BenchPeriod).from === "string" && typeof (p as BenchPeriod).to === "string").slice(-PAST_MAX) : [];
  return {
    ...(typeof v.at === "string" ? { at: v.at } : {}),
    ...(status(v.status) ? { status: status(v.status) } : {}),
    ...(status(v.seen) ? { seen: status(v.seen) } : {}),
    ...(level ? { level } : {}),
    ...(Number.isFinite(Number(v.views)) && v.views !== null && v.views !== undefined ? { views: Number(v.views) } : {}),
    ...(typeof v.how === "string" && ["hand", "bulk", "status", "restored"].includes(v.how) ? { how: v.how as BenchHow } : {}),
    ...(typeof v.bounce === "string" ? { bounce: v.bounce } : {}),
    ...(past.length ? { past } : {}),
  };
}

/** The patch that puts someone on the Bench. Their status, emails and history stay exactly as they are. */
export function benchPatch(c: Benchable & Pick<Creator, "pipeline_status" | "avg_views">, level: CriteriaLevel, how: BenchHow, now = new Date()) {
  const at = now.toISOString();
  const prev = readBench(c.bench);
  const bench: BenchInfo = { at, status: c.pipeline_status, seen: c.pipeline_status, level, views: Math.round(c.avg_views || 0), how, ...(prev.past?.length ? { past: prev.past } : {}) };
  return { benched_at: at, bench };
}

/** The patch that brings someone back to your pipeline: the stay is kept as history (for "Bench email" tags). */
export function unbenchPatch(c: Benchable, now = new Date()) {
  const prev = readBench(c.bench);
  const from = c.benched_at || prev.at;
  const past = [...(prev.past || []), ...(from ? [{ from, to: now.toISOString() }] : [])].slice(-PAST_MAX);
  return { benched_at: null, bench: past.length ? { past } : null };
}

/** "Keep on the Bench": what they are now becomes the new baseline (they hit again only by getting better than this). */
export function keepPatch(c: Benchable & Pick<Creator, "pipeline_status" | "avg_views">, level: CriteriaLevel) {
  const b = readBench(c.bench);
  return { bench: { ...b, level, views: Math.round(c.avg_views || 0), seen: c.pipeline_status } };
}

/** They hit your criteria while on the Bench: better than the baseline, and fitting or only slightly below now. */
export function hitCriteria(c: Benchable, now: CriteriaLevel) {
  if (!isBenched(c)) return false;
  if (now !== "fits" && now !== "slight") return false;
  const base = readBench(c.bench).level ?? "hard";
  return DISTANCE[now] < DISTANCE[base];
}

/** They got further from your criteria since the baseline (e.g. slightly below → under the floor): the baseline
 *  should follow, so a later climb back counts as a hit again. Returns the new baseline level, or null. */
export function rebaseline(c: Benchable, now: CriteriaLevel): CriteriaLevel | null {
  // Over your maximum, or numbers missing for a while (a channel YouTube couldn't read): not "worse", so no rebase —
  // otherwise a blip would turn the next normal read into a false "hit".
  if (!isBenched(c) || now === "over" || now === "none") return null;
  const base = readBench(c.bench).level;
  if (!base) return null;
  return DISTANCE[now] > DISTANCE[base] ? now : null;
}

/** Their status moved while they sat on the Bench (Gmail read a yes, a no, a reopen…), and you haven't seen it. */
export function movedOnBench(c: Benchable & Pick<Creator, "pipeline_status">): { from: EntityStatus; to: EntityStatus } | null {
  if (!isBenched(c)) return null;
  const b = readBench(c.bench);
  const seen = b.seen || b.status;
  if (!seen || seen === c.pipeline_status) return null;
  return { from: seen, to: c.pipeline_status };
}

/** Was this moment inside one of their Bench stays? (Emails sent then are "Bench emails"; the numbers still count them.) */
export function benchedWhen(c: Benchable, iso: string | null | undefined) {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  const b = readBench(c.bench);
  const inside = (from?: string | null, to?: string | null) => !!from && t >= new Date(from).getTime() && (!to || t <= new Date(to).getTime());
  if (c.benched_at && !c.archived_at && inside(c.benched_at, null)) return true;
  return (b.past || []).some((p) => inside(p.from, p.to));
}

/** How many of each status sit on the Bench (the small mark beside every stage count). */
export function benchByStatus(creators: (Benchable & Pick<Creator, "pipeline_status">)[], skip?: (c: Benchable & Pick<Creator, "pipeline_status" | "id">) => boolean) {
  const out = new Map<EntityStatus, number>();
  for (const c of creators) {
    if (!isBenched(c) || skip?.(c as Benchable & Pick<Creator, "pipeline_status" | "id">)) continue;
    out.set(c.pipeline_status, (out.get(c.pipeline_status) || 0) + 1);
  }
  return out;
}

/** "3 days" / "2 weeks" on the Bench, for the cards. */
export function benchAge(c: Benchable, now = new Date()) {
  if (!c.benched_at) return "";
  const days = Math.max(0, Math.floor((now.getTime() - new Date(c.benched_at).getTime()) / 86_400_000));
  if (days < 1) return "today";
  if (days < 14) return `${days} day${days === 1 ? "" : "s"}`;
  if (days < 60) return `${Math.floor(days / 7)} weeks`;
  return `${Math.floor(days / 30)} months`;
}
