// The weekly ramp for the daily goal (owner's rule): every mailbox sends 10 a day in its first week and 10 more
// each week after, up to 50 a day. The daily goal = the sum over your mailboxes. 2 mailboxes in their 2nd week
// = 40; a mailbox at 20 plus a new one at 10 last week = 30 + 20 = 50 this week; 4 mailboxes at full speed = 200.
// Weeks run Monday to Sunday on your clock. `preferences.mailbox_ramp` keeps each mailbox's first week (its Monday).
//
// A step is earned, not given by the calendar (owner, Dec 7 2026: "I had it at 80 but failed to reach even 60 —
// it asked me to set 100. It should have asked 80 again, since I never hit 80"): a mailbox moves up only after a
// week with FULL_DAYS full days at its number; otherwise it repeats that week (its first week moves a week later).
// The daily goal is what the mailboxes send (`mailboxLimits`, owner Dec 7 2026: "the auto is depending on the
// goal"): goal 80 on two mailboxes = 40 each, goal 100 = 50 each, never past 50 a mailbox. The ramp only says which
// goal is healthy this week (the Monday popup) and weighs the split (a new mailbox takes less). A number you set on
// a mailbox yourself (`preferences.mailbox_pins`) stays until you let it follow the goal again.
//
// Where the ramp stands lives in ONE key (`preferences.ramp_checked`: the week counted + every mailbox's first week
// after counting), never written back into `mailbox_ramp` (the first weeks as stamped). Dec 7 2026: the count and its
// marker were two keys; a copy that had the new first weeks but not the marker counted the same week again and put
// Dhurim's mailboxes two weeks back (30 instead of 40). Now any re-run starts from the same inputs → the same answer.

export const RAMP_STEP = 10;
export const RAMP_MAX = 50;
/** Mailboxes connected before the ramp existed started together the week of 9 November 2026 (so 16 Nov = 20 each). */
export const RAMP_ANCHOR = "2026-11-09";

const DAY = 86_400_000;
const toMs = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));
const toKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const isDayKey = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toMs(v));

/** The Monday of the week a day ("YYYY-MM-DD") is in. */
export function mondayOf(day: string): string {
  const ms = toMs(day);
  const dow = (new Date(ms).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  return toKey(ms - dow * DAY);
}

/** Which week of its ramp a mailbox is in on `today` (1 = its first week). */
export function weekOf(start: string, today: string): number {
  return Math.max(1, Math.floor((toMs(mondayOf(today)) - toMs(mondayOf(start))) / (7 * DAY)) + 1);
}

export const perDay = (week: number) => Math.min(RAMP_MAX, RAMP_STEP * Math.max(1, week));

export type RampBox = { mailbox: string; start: string; week: number; perDay: number; next: number; full: boolean };
/** `unstamped`: connected mailboxes whose first week isn't saved yet — the numbers are a guess until `stampNew` writes it. */
export type RampPlan = { boxes: RampBox[]; total: number; nextTotal: number; week: string; unstamped: number };

/** This week's target for each mailbox you have, and the sum. A mailbox with no start yet counts as starting this week. */
export function rampPlan(starts: Record<string, string> | undefined, mailboxes: string[], today: string): RampPlan {
  const week = mondayOf(today);
  const seen = new Set<string>();
  const boxes: RampBox[] = [];
  let unstamped = 0;
  for (const raw of mailboxes) {
    const mailbox = raw.trim().toLowerCase();
    if (!mailbox || seen.has(mailbox)) continue;
    seen.add(mailbox);
    if (!isDayKey(starts?.[mailbox])) unstamped++;
    const start = isDayKey(starts?.[mailbox]) ? mondayOf(starts![mailbox]) : week;
    const w = toMs(start) > toMs(week) ? 1 : weekOf(start, today);
    boxes.push({ mailbox, start, week: w, perDay: perDay(w), next: perDay(w + 1), full: perDay(w) >= RAMP_MAX });
  }
  return { boxes, total: boxes.reduce((s, b) => s + b.perDay, 0), nextTotal: boxes.reduce((s, b) => s + b.next, 0), week, unstamped };
}

/** The ramp went live this week: a mailbox the CRM already tracked before it started with the others (anchor). */
export const RAMP_LIVE = "2026-11-16";

/**
 * Mailboxes that need a first week written down. `firstSeen` = the day the CRM first recorded mail from that
 * mailbox (email_events.created_at, not the email's own date — a new mailbox's old history doesn't count):
 * before the ramp went live → the anchor week; later → that week; never seen yet → this week.
 */
export function stampNew(starts: Record<string, string> | undefined, mailboxes: string[], today: string, firstSeen: Record<string, string> = {}): Record<string, string> | null {
  const out = { ...(starts || {}) };
  let changed = false;
  const week = mondayOf(today);
  for (const raw of mailboxes) {
    const m = raw.trim().toLowerCase();
    if (!m || isDayKey(out[m])) continue;
    const seen = firstSeen[m];
    const start = isDayKey(seen) && seen < RAMP_LIVE ? RAMP_ANCHOR : isDayKey(seen) ? mondayOf(seen) : week;
    out[m] = toMs(start) > toMs(week) ? week : toMs(start) < toMs(RAMP_ANCHOR) ? RAMP_ANCHOR : start;
    changed = true;
  }
  return changed ? out : null;
}

/** Ask when the goal isn't this week's number and they haven't said "keep mine" to this exact number this week. */
export function shouldAsk(o: { goal: number; plan: RampPlan; skip?: { week?: string; total?: number } | null; checked?: RampChecked | null }): boolean {
  // Never on a guess: a mailbox whose first week isn't saved yet would read as week 1 (Granit saw "50 → 20" for
  // two week-2 mailboxes on the morning the ramp went live, before their start was written) — nor before this
  // week's steps are counted (the calendar alone would offer a step nobody earned).
  if (!o.plan.boxes.length || o.plan.unstamped > 0 || o.plan.total === o.goal) return false;
  if (o.checked !== undefined && o.checked?.week !== o.plan.week) return false;
  return !(o.skip && o.skip.week === o.plan.week && o.skip.total === o.plan.total);
}

// ---- earned steps ------------------------------------------------------------------------------------------------
/** Full days a week at its number before a mailbox moves up a step. */
export const FULL_DAYS = 4;
/** A full day at `level`: 90 % of it or more (36 of 40) — a reply you held back or a bounce doesn't cost the day. */
export const fullAt = (level: number) => Math.max(1, Math.ceil(level * 0.9));
/** Weeks back the CRM can still count; an older week no one checked counts as not full (no step without proof). */
const LOOK_BACK = 8;
export const addDays = (key: string, n: number) => toKey(toMs(key) + n * DAY);

export type RampWeek = { level: number; days: number; held: boolean };
/** The last check: the Monday it was done for, and how each mailbox did the week before it. */
export type RampChecked = { week: string; last: Record<string, RampWeek>; starts?: Record<string, string> };

/** Each mailbox's first week as the ramp counts it: the stamped one, moved by the weeks it repeated (`ramp_checked`). */
export function rampStarts(stamped: Record<string, string> | undefined, checked: RampChecked | null | undefined): Record<string, string> {
  return { ...(stamped || {}), ...(checked?.starts || {}) };
}

/**
 * Bring the ramp up to this week. For every week since the last check (only last week, the first time), each
 * mailbox that had FULL_DAYS full days at its number that week moves on; any other repeats the week (its start
 * moves a week later, so it stays at that number). A mailbox already at full speed stays there.
 * `stamped` = `mailbox_ramp` as stamped (never changed here); the answer is the whole new `ramp_checked`, starts
 * included — save only that. `sent(mailbox, day)` = the emails it sent that day. null = already done this week.
 */
export function advanceRamp(stamped: Record<string, string> | undefined, mailboxes: string[], today: string, checked: RampChecked | null | undefined, sent: (mailbox: string, day: string) => number): RampChecked | null {
  const week = mondayOf(today);
  if (checked?.week === week) return null;
  const out = rampStarts(stamped, checked);
  const from = checked && isDayKey(checked.week) && toMs(checked.week) < toMs(week) ? mondayOf(checked.week) : addDays(week, -7);
  const lastWeek = addDays(week, -7);
  const last: Record<string, RampWeek> = {};
  const boxes = [...new Set(mailboxes.map((m) => m.trim().toLowerCase()).filter(Boolean))];
  for (let w = from; toMs(w) < toMs(week); w = addDays(w, 7)) {
    const known = (toMs(week) - toMs(w)) / (7 * DAY) <= LOOK_BACK;
    for (const m of boxes) {
      if (!isDayKey(out[m]) || toMs(mondayOf(out[m])) > toMs(w)) continue;
      const level = perDay(weekOf(out[m], w));
      let days = 0;
      if (known) for (let d = 0; d < 7; d++) if (sent(m, addDays(w, d)) >= fullAt(level)) days++;
      const held = level >= RAMP_MAX || days >= FULL_DAYS;
      if (!held) out[m] = addDays(mondayOf(out[m]), 7);
      if (w === lastWeek) last[m] = { level, days, held };
    }
  }
  return { week, last, starts: out };
}

/** The day to read ramp numbers on: a week the app hasn't checked yet keeps last week's numbers (no unearned step). */
export function rampDay(today: string, checked: RampChecked | null | undefined): string {
  return checked && isDayKey(checked.week) && toMs(checked.week) < toMs(mondayOf(today)) ? mondayOf(checked.week) : today;
}

export function readChecked(v: unknown): RampChecked | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (!isDayKey(o.week)) return undefined;
  const last: Record<string, RampWeek> = {};
  const raw = o.last && typeof o.last === "object" ? Object.entries(o.last as Record<string, unknown>).slice(0, 30) : [];
  for (const [k, x] of raw) {
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(k) || !x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const level = Math.round(Number(r.level)), days = Math.round(Number(r.days));
    if (Number.isFinite(level) && level >= 0 && level <= RAMP_MAX && Number.isFinite(days) && days >= 0 && days <= 7) last[k.toLowerCase()] = { level, days, held: r.held === true };
  }
  const starts = readRamp(o.starts);
  return { week: mondayOf(o.week as string), last, ...(Object.keys(starts).length ? { starts } : {}) };
}

// ---- each mailbox's limit -----------------------------------------------------------------------------------------
export type BoxLimit = { mailbox: string; limit: number; pinned: boolean; level: number };

/**
 * The daily goal split over your mailboxes: what Autopilot and the guard hold each one to. A number you set on a
 * mailbox stays (pinned, 0–50); the rest of the goal goes to the others in proportion to their ramp (a new mailbox at
 * 10 next to one at 50 takes less), one whole email at a time, never past 50 a mailbox. Goal 80 on two → 40 + 40;
 * goal 100 → 50 + 50; a goal above 50 a mailbox leaves them all at 50 (the Settings card says how many short).
 */
export function mailboxLimits(plan: RampPlan, goal: number, pins: Record<string, number> = {}): BoxLimit[] {
  const out: BoxLimit[] = plan.boxes.map((b) => {
    const pin = pins[b.mailbox];
    return Number.isFinite(pin) ? { mailbox: b.mailbox, limit: Math.max(0, Math.min(RAMP_MAX, Math.round(pin))), pinned: true, level: b.perDay } : { mailbox: b.mailbox, limit: 0, pinned: false, level: b.perDay };
  });
  const free = out.filter((b) => !b.pinned);
  let rest = Math.max(0, Math.round(goal) - out.reduce((s, b) => s + (b.pinned ? b.limit : 0), 0));
  const weight = (b: BoxLimit) => Math.max(RAMP_STEP, b.level);
  // Each next email goes to the mailbox furthest below its share (ties: the first one) — exact, whole emails.
  while (rest > 0) {
    let pick: BoxLimit | null = null;
    for (const b of free) if (b.limit < RAMP_MAX && (!pick || b.limit / weight(b) < pick.limit / weight(pick))) pick = b;
    if (!pick) break;
    pick.limit++;
    rest--;
  }
  return out;
}

/** Keeps only well-formed numbers you set on a mailbox (0–50), at most 30. */
export function readPins(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>).slice(0, 30)) {
    const x = Math.round(Number(n));
    if (/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(k) && Number.isFinite(x) && x >= 0 && x <= RAMP_MAX) out[k.toLowerCase()] = x;
  }
  return out;
}

/** Move a mailbox's ramp by whole weeks (Settings: it was already warm, or started later). Never past this week. */
export function shiftStart(start: string, weeks: number, today: string): string {
  const moved = toMs(mondayOf(start)) - weeks * 7 * DAY;
  return toKey(Math.min(moved, toMs(mondayOf(today))));
}

/** Keeps only well-formed entries (address → Monday), at most 30. */
export function readRamp(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, d] of Object.entries(v as Record<string, unknown>).slice(0, 30)) if (/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(k) && isDayKey(d)) out[k.toLowerCase()] = mondayOf(d);
  return out;
}
