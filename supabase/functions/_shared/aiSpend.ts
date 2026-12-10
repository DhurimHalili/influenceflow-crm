// Gemini spend guard (owner, Nov 30 2026: "I don't want my entire usage drained in a few days — it has to
// last a month, and use a certain model for certain tasks").
//
// Every Gemini call goes through here twice:
//   • before: `spendGate(task)` — may this task spend right now? (paid plan only; the free tier costs nothing)
//   • after:  `noteSpend(task, model, body)` — the REAL cost from Gemini's own usage numbers
//     (input + output + thinking tokens, audio priced as audio, Google Search queries past the free 5,000).
// Spend is kept per key owner in ai_budget as `usd-<task>` (and `gsearch` for search queries): the owner's
// workspace keys unscoped, a member's own key `…@<member id>` — the same scoping as every other budget.
//
// The rule that makes a month last: the DAILY CEILING = what's left this month ÷ days left × 2. One busy day
// may spend twice the even share, never the month. Background work (listening to videos, brand research,
// verification sweeps) stops at half the ceiling and at 80% of the month, so what you do by hand (prices in
// an email, a media kit, ranking people you asked for) always has room. When Gemini may not spend, the AI
// chain moves on to the free providers (Groq, Cloudflare, OpenRouter) or the work waits — never lost.

import { cred, currentRing, scoped } from "./keyring.ts";

export type SpendTask = "prices" | "kits" | "replies" | "followups" | "import" | "brand_research" | "site_find" | "listen" | "verify" | "people" | "family" | "decide" | "inbound" | "guard" | "test";

/** Which model family each task uses, and whether it may run on the last part of the budget. */
export const SPEND_TASKS: Record<SpendTask, { label: string; tier: "lite" | "smart"; priority: "high" | "low" }> = {
  prices: { label: "Prices in emails", tier: "smart", priority: "high" },
  kits: { label: "Media kits & rate cards", tier: "smart", priority: "high" },
  replies: { label: "Reading replies (yes / no)", tier: "lite", priority: "high" },
  followups: { label: "Follow-up wording", tier: "lite", priority: "high" },
  import: { label: "Import help", tier: "lite", priority: "high" },
  people: { label: "Finding & ranking people", tier: "lite", priority: "high" },
  family: { label: "Same-company checks", tier: "lite", priority: "high" },
  verify: { label: "Checking found brands are real", tier: "lite", priority: "low" },
  brand_research: { label: "What brands sell", tier: "lite", priority: "low" },
  site_find: { label: "Finding official websites", tier: "lite", priority: "low" },
  listen: { label: "Listening to sponsor clips", tier: "smart", priority: "low" },
  decide: { label: "Quick yes / no checks", tier: "lite", priority: "low" },
  inbound: { label: "Inbound: who wants to work with you", tier: "lite", priority: "high" },
  guard: { label: "Checking Roster moves", tier: "smart", priority: "high" },
  test: { label: "Provider tests", tier: "lite", priority: "high" },
};

const env = (name: string) => (typeof Deno !== "undefined" ? Deno.env.get(name) || "" : "").trim();
const cleanModel = (m: string) => m.replace(/[^\w.:@/-]/g, "");
/**
 * The model for a task. Smart = money and files (an email's prices, a media kit): accuracy first.
 * Lite = sorting and short checks: the cheapest current model. Both overridable by secrets.
 */
export function geminiModelFor(task: SpendTask): string {
  // Typed yes / no / choice / score answers: Gemini's decision model ($0.10 per 1M input, no output tokens).
  if (task === "decide") return cleanModel(env("GEMINI_DECIDE_MODEL") || "gemini-decision-1");
  // 3.8 Flash (owner, Dec 1 2026: "the best quality and cheapest"): same price as the 3.6 that "gemini-3.5-flash"
  // pointed to, and smarter. Listening falls back to the proven alias if 3.8 refuses a YouTube link (listen.ts).
  if (task === "listen") return cleanModel(env("GEMINI_LISTEN_MODEL") || "gemini-3.8-flash");
  if (SPEND_TASKS[task].tier === "smart") return cleanModel(env("GEMINI_MODEL") || "gemini-3.8-flash");
  return cleanModel(env("GEMINI_LITE_MODEL") || "gemini-3.5-flash-lite");
}

// ---- prices (USD per 1M tokens), from Google's pricing page, Nov 30 2026 ----------------------------------
type Price = { in: number; out: number; audio?: number };
const ERA = (until: string, before: Price, after: Price) => (at: string) => (at < until ? before : after);
const PRICES: [RegExp, (at: string) => Price][] = [
  // Decision models bill input only (answers are probabilities, no output tokens).
  [/^gemini-decision/, () => ({ in: 0.10, out: 0 })],
  [/^gemini-3\.5-flash-lite/, () => ({ in: 0.30, out: 2.50 })],
  [/^gemini-3\.1-flash-lite/, () => ({ in: 0.25, out: 1.50, audio: 0.50 })],
  [/^gemini-2\.5-flash-lite/, () => ({ in: 0.10, out: 0.40, audio: 0.30 })],
  // 3.5 Flash now routes to 3.6 Flash; 3.6 and 3.8 Flash double on Jan 1, 2027.
  [/^gemini-3\.(5|6|7|8)-flash/, ERA("2027-01-01", { in: 0.75, out: 3.75 }, { in: 1.50, out: 7.50 })],
  [/^gemini-3-flash/, () => ({ in: 0.50, out: 3.00, audio: 1.00 })],
  [/^gemini-2\.5-flash/, ERA("2026-12-01", { in: 0.30, out: 2.50, audio: 1.00 }, { in: 0.30, out: 2.50 })],
  [/^gemini-4-hydrogen/, () => ({ in: 1.50, out: 7.50 })],
  [/^gemini-4-(carbon|argon)/, ERA("2026-12-01", { in: 2.00, out: 10.00 }, { in: 4.00, out: 20.00 })],
  [/^gemini-4-neon/, () => ({ in: 3.00, out: 15.00 })],
  [/^gemini-3(\.\d)?-pro/, () => ({ in: 2.00, out: 12.00 })],
  [/^gemini-2\.5-pro/, () => ({ in: 1.25, out: 10.00 })],
];
/** Unknown models are priced like a premium model, so the guard never under-counts. */
const UNKNOWN: Price = { in: 2.00, out: 12.00 };
export const priceOf = (model: string, at = new Date().toISOString()): Price => (PRICES.find(([re]) => re.test(model))?.[1](at)) || UNKNOWN;

/** Google Search grounding, Gemini 3 and newer: 5,000 queries a month free, then $14 per 1,000 queries. */
export const FREE_SEARCHES = 5000;
export const SEARCH_USD = 14 / 1000;

export type Usage = {
  promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; toolUsePromptTokenCount?: number; cachedContentTokenCount?: number;
  promptTokensDetails?: { modality?: string; tokenCount?: number }[];
};
const n = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** What one answer cost, in USD. `searchesThisMonth` = searches already used before this call. */
export function costOf(model: string, usage: Usage | null | undefined, queries: number, searchesThisMonth: number, at = new Date().toISOString()): number {
  const p = priceOf(model, at);
  const u = usage || {};
  const audio = (u.promptTokensDetails || []).filter((d) => /audio/i.test(d.modality || "")).reduce((s, d) => s + n(d.tokenCount), 0);
  const cached = n(u.cachedContentTokenCount);
  const input = Math.max(0, n(u.promptTokenCount) + n(u.toolUsePromptTokenCount) - audio - cached);
  const output = n(u.candidatesTokenCount) + n(u.thoughtsTokenCount);
  const tokens = (input * p.in + audio * (p.audio ?? p.in) + cached * p.in * 0.1 + output * p.out) / 1_000_000;
  const paidSearches = /^gemini-(3|4)/.test(model) ? Math.max(0, searchesThisMonth + queries - Math.max(FREE_SEARCHES, searchesThisMonth)) : queries;
  const search = /^gemini-(3|4)/.test(model) ? paidSearches * SEARCH_USD : queries * 0.035;
  return Math.round((tokens + search) * 1_000_000) / 1_000_000;
}

// ---- the decision ------------------------------------------------------------------------------------------
export type SpendConfig = { paid: boolean; monthly: number };
export type SpendState = { month: number; today: number; searches: number };
export const DEFAULT_SPEND: SpendConfig = { paid: false, monthly: 10 };

export const readSpendConfig = (value: unknown): SpendConfig => {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const monthly = Number(v.monthly);
  return { paid: v.paid === true, monthly: Number.isFinite(monthly) && monthly >= 1 ? Math.min(Math.round(monthly * 100) / 100, 10_000) : DEFAULT_SPEND.monthly };
};

const daysIn = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
/** Today's ceiling: what's left this month ÷ days left (today included) × 2. */
export function dailyCeiling(cfg: SpendConfig, s: SpendState, now = new Date()): number {
  const left = Math.max(0, cfg.monthly - (s.month - s.today));
  const daysLeft = daysIn(now) - now.getUTCDate() + 1;
  return Math.round((left / daysLeft) * 2 * 10_000) / 10_000;
}
const nextUtcDay = (now: Date) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 2);
const nextUtcMonth = (now: Date) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 2);

export type Verdict = { ok: true } | { ok: false; why: "month" | "day" | "search"; until: number };
/**
 * Google Search through Gemini stops BEFORE the free 5,000 a month runs out (owner, Dec 1 2026: "cap it at free
 * search — never $14 per 1,000"), on every plan. 100 are kept back because one answer can run several queries.
 */
export const SEARCH_STOP = FREE_SEARCHES - 100;
/** May this task spend now? The free tier always may (Google's own limits apply there) — except past the free searches. */
export function spendVerdict(cfg: SpendConfig, s: SpendState, task: SpendTask, now = new Date(), search = false): Verdict {
  if (search && s.searches >= SEARCH_STOP) return { ok: false, why: "search", until: nextUtcMonth(now) };
  if (!cfg.paid || task === "test") return { ok: true };
  const low = SPEND_TASKS[task].priority === "low";
  if (s.month >= cfg.monthly * (low ? 0.8 : 1)) return { ok: false, why: "month", until: nextUtcMonth(now) };
  if (s.today >= dailyCeiling(cfg, s, now) * (low ? 0.5 : 1)) return { ok: false, why: "day", until: nextUtcDay(now) };
  return { ok: true };
}

// ---- storage -----------------------------------------------------------------------------------------------
// deno-lint-ignore no-explicit-any
type Admin = { from: (t: string) => any; rpc: (fn: string, args: Record<string, unknown>) => any };
let admin: Admin | null = null;
export function useSpendStore(a: Admin) { admin = a; }

const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);
const monthStart = (d = new Date()) => `${d.toISOString().slice(0, 7)}-01`;
/** The scope of the work running now: "" = the owner's workspace keys, else the member's id. */
const scopeId = () => { const r = currentRing(); return r && !r.owner ? r.userId : ""; };

const cfgCache = new Map<string, { at: number; cfg: SpendConfig }>();
async function configFor(scope: string): Promise<SpendConfig> {
  const hit = cfgCache.get(scope);
  if (hit && Date.now() - hit.at < 60_000) return hit.cfg;
  let cfg = DEFAULT_SPEND;
  if (admin) {
    try {
      const q = admin.from("profiles").select("preferences").limit(1);
      const { data } = await (scope ? q.eq("id", scope) : q.eq("role", "owner").eq("access", "approved")).maybeSingle();
      cfg = readSpendConfig((data?.preferences as { ai_spend?: unknown } | null)?.ai_spend);
    } catch { /* unreadable: the default (free tier, nothing blocked) */ }
  }
  cfgCache.set(scope, { at: Date.now(), cfg });
  return cfg;
}

const stateCache = new Map<string, { at: number; day: string; state: SpendState }>();
/** Month-to-date and today's spend for one scope (two index reads; cached 30 s, added to locally). */
export async function spendState(scope = scopeId()): Promise<SpendState> {
  const day = utcDay();
  const hit = stateCache.get(scope);
  if (hit && hit.day === day && Date.now() - hit.at < 30_000) return hit.state;
  const state: SpendState = { month: 0, today: 0, searches: 0 };
  if (admin) {
    const { data } = await admin.from("ai_budget").select("route, day, units").gte("day", monthStart()).or("route.like.usd-*,route.like.gsearch*").limit(3000);
    for (const r of (data || []) as { route: string; day: string; units: number }[]) {
      const at = r.route.indexOf("@");
      const owner = at < 0 ? "" : r.route.slice(at + 1);
      if (owner !== scope) continue;
      const units = Number(r.units) || 0;
      if (r.route.startsWith("gsearch")) state.searches += units;
      else { state.month += units; if (r.day === day) state.today += units; }
    }
  }
  stateCache.set(scope, { at: Date.now(), day, state });
  return state;
}

/**
 * May this task use Gemini right now (for the key owner of the work running now)? `billed` = on the pay-as-you-go
 * key: the monthly cap and today's ceiling apply. A free key only ever checks the search stop (Google limits it).
 */
export async function spendGate(task: SpendTask, opts: { search?: boolean; billed?: boolean } = {}): Promise<Verdict> {
  const scope = scopeId();
  const cfg = await configFor(scope).catch(() => DEFAULT_SPEND);
  if (!opts.billed && !opts.search) return { ok: true };
  // A free key never counts against the money cap; the paid key never runs off a plan that says "Free tier".
  const asFree = { ...cfg, paid: false };
  if (opts.billed && !cfg.paid) return { ok: false, why: "month", until: nextUtcMonth(new Date()) };
  return spendVerdict(opts.billed ? cfg : asFree, await spendState(scope).catch(() => ({ month: 0, today: 0, searches: 0 })), task, new Date(), !!opts.search);
}

// ---- which Gemini key and model, in order (owner, Dec 1 2026: "free first, the paid key only when free is drained") --
const keyList = (v: string) => Array.from(new Set(String(v || "").split(/[\s,;]+/).map((k) => k.trim().replace(/^["']+|["']+$/g, "")).filter((k) => /^[\w.-]{20,300}$/.test(k))));
/** The pay-as-you-go key (a key from a Google Cloud project WITH billing): member key "gemini_paid" / GEMINI_PAID_API_KEY. */
export const geminiPaidKey = () => keyList(cred("GEMINI_PAID_API_KEY"))[0] || "";
/** Free keys (projects with NO billing). The paid key is never treated as free, even if it was pasted in both places. */
export const geminiFreeKeys = () => { const paid = geminiPaidKey(); return keyList(`${cred("GEMINI_API_KEYS")} ${cred("GEMINI_API_KEY")}`).filter((k) => k !== paid); };
export const geminiConfigured = () => geminiFreeKeys().length > 0 || !!geminiPaidKey();
/**
 * Each model has its OWN daily quota per project, so when the best one is used up the next one still answers:
 * smart 3.8 → 3.7 → 3.6 Flash, lite 3.5 → 3.1 Flash-Lite, listening 3.8 → the proven 3.5 alias. Decisions: one model.
 */
export function modelLadder(task: SpendTask): string[] {
  const first = geminiModelFor(task);
  if (task === "decide") return [first];
  const rest = task === "listen" ? ["gemini-3.5-flash"] : SPEND_TASKS[task].tier === "smart" ? ["gemini-3.7-flash", "gemini-3.6-flash"] : ["gemini-3.1-flash-lite"];
  return Array.from(new Set([first, ...rest]));
}
export type GeminiTry = { key: string; model: string; paid: boolean };
/**
 * The attempts for one piece of work, in order: every free key × the model ladder, then — only on "Pay as you go",
 * only when the spend store is wired (so every cent is counted) and only inside the monthly cap / today's ceiling —
 * the paid key × the ladder. `paidOnly`: the free tier may not be used (decisions: Google trains on free-tier data).
 * Pure ordering + gates; the callers make the requests and record the spend with `noteSpend(..., paid)`.
 */
export async function geminiTries(task: SpendTask, opts: { search?: boolean; paidOnly?: boolean } = {}): Promise<GeminiTry[]> {
  const ladder = modelLadder(task);
  const out: GeminiTry[] = [];
  if (!opts.paidOnly && (!opts.search || (await spendGate(task, { search: true })).ok)) {
    for (const key of geminiFreeKeys()) for (const model of ladder) out.push({ key, model, paid: false });
  }
  const paid = geminiPaidKey();
  if (paid && admin && (await spendGate(task, { search: opts.search, billed: true })).ok) {
    for (const model of ladder) out.push({ key: paid, model, paid: true });
  }
  return out;
}

// ---- Brave Search (a member's own free key: $5 of searches a month ≈ 1,000) ----------------------------------
// The CRM stops at BRAVE_MONTHLY (default 950) so the free credit is never passed and nothing is billed.
const braveCap = () => Math.max(0, Number(env("BRAVE_MONTHLY")) || 950);
/** Brave searches used this month by the key owner of the work running now. */
export async function braveUsed(): Promise<number> {
  if (!admin) return 0;
  const { data } = await admin.from("ai_budget").select("units").eq("route", scoped("brave")).gte("day", monthStart()).limit(40);
  return ((data || []) as { units: number }[]).reduce((n, r) => n + (Number(r.units) || 0), 0);
}
/** Room for `n` more Brave searches this month inside the free credit. */
export async function braveOk(n = 1): Promise<boolean> { return (await braveUsed().catch(() => braveCap())) + n <= braveCap(); }
export async function noteBrave(n: number) { if (admin && n > 0) await Promise.resolve(admin.rpc("ai_budget_use", { p_route: scoped("brave"), p_units: n })).catch(() => null); }
export const BRAVE_CAP = braveCap;

type GeminiBody = { usageMetadata?: Usage; candidates?: { groundingMetadata?: { webSearchQueries?: string[] } }[] } | null;
/** Record what an answer cost (always — on the free tier it shows what the work would cost on a paid plan). */
export async function noteSpend(task: SpendTask, model: string, body: GeminiBody, paid = false): Promise<number> {
  const scope = scopeId();
  const queries = (body?.candidates?.[0]?.groundingMetadata?.webSearchQueries || []).length;
  const s = await spendState(scope).catch(() => ({ month: 0, today: 0, searches: 0 }));
  const usd = costOf(model, body?.usageMetadata, queries, s.searches);
  // Only what the pay-as-you-go key spent is money ("usd-"); a free key's use is what it WOULD cost ("free-").
  if (paid) { s.month += usd; s.today += usd; }
  s.searches += queries;
  if (admin) {
    await Promise.resolve(admin.rpc("ai_budget_use", { p_route: scoped(`${paid ? "usd" : "free"}-${task}`), p_units: usd })).catch(() => null);
    if (queries) await Promise.resolve(admin.rpc("ai_budget_use", { p_route: scoped("gsearch"), p_units: queries })).catch(() => null);
  }
  return usd;
}

/** For Settings → AI spending: this month by task (USD + calls), today, searches, the ceiling and each task's model. */
export async function spendReport(cfgValue: unknown) {
  const scope = scopeId();
  const cfg = readSpendConfig(cfgValue);
  const now = new Date();
  const day = utcDay(now);
  // month / today = money (the pay-as-you-go key); free / freeCalls = what free keys did (what it WOULD cost).
  const tasks: Record<string, { month: number; today: number; calls: number; free: number; freeCalls: number }> = {};
  const byDay: Record<string, number> = {};
  let searches = 0;
  if (admin) {
    const { data } = await admin.from("ai_budget").select("route, day, units, calls").gte("day", monthStart(now)).or("route.like.usd-*,route.like.free-*,route.like.gsearch*").limit(3000);
    for (const r of (data || []) as { route: string; day: string; units: number; calls: number }[]) {
      const at = r.route.indexOf("@");
      if ((at < 0 ? "" : r.route.slice(at + 1)) !== scope) continue;
      const units = Number(r.units) || 0;
      if (r.route.startsWith("gsearch")) { searches += units; continue; }
      const billed = r.route.startsWith("usd-");
      const task = (at < 0 ? r.route : r.route.slice(0, at)).slice(billed ? 4 : 5);
      const t = (tasks[task] ||= { month: 0, today: 0, calls: 0, free: 0, freeCalls: 0 });
      if (billed) {
        t.month += units; t.calls += Number(r.calls) || 0;
        if (r.day === day) t.today += units;
        byDay[r.day] = (byDay[r.day] || 0) + units;
      } else { t.free += units; t.freeCalls += Number(r.calls) || 0; }
    }
  }
  const month = Object.values(tasks).reduce((s, t) => s + t.month, 0);
  const today = Object.values(tasks).reduce((s, t) => s + t.today, 0);
  const freeWorth = Object.values(tasks).reduce((s, t) => s + t.free, 0);
  const state = { month, today, searches };
  const days = daysIn(now);
  const elapsed = now.getUTCDate();
  const brave = await braveUsed().catch(() => 0);
  return {
    cfg, month, today, freeWorth, keys: { free: geminiFreeKeys().length, paid: !!geminiPaidKey() }, searches, freeSearches: FREE_SEARCHES, searchStop: SEARCH_STOP, brave, braveCap: braveCap(),
    ceiling: dailyCeiling(cfg, state, now), days, elapsed,
    // Straight-line estimate for the whole month from the days so far.
    projected: elapsed ? Math.round((month / elapsed) * days * 100) / 100 : 0,
    byDay, tasks,
    models: Object.fromEntries((Object.keys(SPEND_TASKS) as SpendTask[]).filter((t) => t !== "test").map((t) => [t, { model: geminiModelFor(t), ladder: modelLadder(t), label: SPEND_TASKS[t].label, priority: SPEND_TASKS[t].priority, price: priceOf(geminiModelFor(t), now.toISOString()) }])),
    blocked: { high: !spendVerdict(cfg, state, "prices", now).ok, low: !spendVerdict(cfg, state, "listen", now).ok },
  };
}

/**
 * On a paid plan the free-tier daily caps (20 sponsor clips, 25 website searches, 12 brand researches) give way:
 * the spend guard is what limits the work then. Cached per scope like the config.
 */
export async function paidPlan(): Promise<boolean> {
  return (await configFor(scopeId()).catch(() => DEFAULT_SPEND)).paid;
}

// ---- one task's own monthly cap (Gemini Decision: owner, Dec 1 2026 — "if it's no more than $5 a month") -------
const taskCache = new Map<string, { at: number; usd: number }>();
/** This month's spend on one task for the key owner of the work running now (cached 60 s, added to locally). */
export async function taskMonth(task: SpendTask): Promise<number> {
  const route = scoped(`usd-${task}`);
  const hit = taskCache.get(route);
  if (hit && Date.now() - hit.at < 60_000) return hit.usd;
  let usd = 0;
  if (admin) {
    const { data } = await admin.from("ai_budget").select("units").eq("route", route).gte("day", monthStart()).limit(40);
    usd = ((data || []) as { units: number }[]).reduce((n, r) => n + (Number(r.units) || 0), 0);
  }
  taskCache.set(route, { at: Date.now(), usd });
  return usd;
}
export function addTaskSpend(task: SpendTask, usd: number) { const hit = taskCache.get(scoped(`usd-${task}`)); if (hit) hit.usd += usd; }
/** Gemini Decision stops here each month (then Cloudflare's Clef answers). */
export const DECIDE_MONTHLY = () => Math.max(0, Number(env("GEMINI_DECIDE_MONTHLY")) || 3);

// ---- Claude (Anthropic): the main brain, paid per use, inside its own monthly cap ------------------------------
// Owner, Dec 10 2026: "Haiku number 1, Gemini second — and it has to stay within $10 a month for everyone."
// Every Claude answer is priced from Anthropic's own usage numbers and kept per PAYER (whose key it was): the owner
// (unscoped, and that includes members working on the owner's shared team key) or a member with their own key
// (`@<member id>`). Routes: `cl-<task>` (per task, for the report), `clsum` (the month's money, for the gate — one
// row a day, so the check reads ≤ 31 rows), `clteam-<member id>` (who used the shared team key).

/** USD per 1M tokens. Haiku 5.5 has two rate cards: prompts over 100,000 tokens pay 5×. Anthropic pricing, Dec 2026. */
export type ClaudePrice = { in: number; out: number; longIn?: number; longOut?: number };
const CLAUDE_PRICES: [RegExp, ClaudePrice][] = [
  [/^claude-haiku-5-5/, { in: 0.10, out: 0.50, longIn: 0.50, longOut: 2.50 }],
  [/^claude-sonnet-5(-5)?$/, { in: 2.00, out: 10.00 }],
  [/^claude-opus-5-5/, { in: 4.00, out: 20.00 }],
  [/^claude-haiku-4-5/, { in: 1.00, out: 5.00 }],
];
/** An unknown Claude model is priced like Opus, so the cap never under-counts. */
const CLAUDE_UNKNOWN: ClaudePrice = { in: 5.00, out: 25.00 };
export const claudePriceOf = (model: string): ClaudePrice => CLAUDE_PRICES.find(([re]) => re.test(model))?.[1] || CLAUDE_UNKNOWN;
export const CLAUDE_LONG_PROMPT = 100_000;

export type ClaudeUsage = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
/** What one Claude answer cost in USD (thinking is billed as output; cache reads 0.1×, cache writes 1.25×). */
export function claudeCostOf(model: string, usage: ClaudeUsage | null | undefined): number {
  const u = usage || {};
  const input = n(u.input_tokens), read = n(u.cache_read_input_tokens), write = n(u.cache_creation_input_tokens), output = n(u.output_tokens);
  const p = claudePriceOf(model);
  const long = input + read + write > CLAUDE_LONG_PROMPT && p.longIn !== undefined;
  const pin = long ? p.longIn! : p.in, pout = long ? (p.longOut ?? p.out) : p.out;
  return Math.round(((input * pin + read * pin * 0.1 + write * pin * 1.25 + output * pout) / 1_000_000) * 1_000_000) / 1_000_000;
}

/** `preferences.ai_claude` of the payer: their monthly cap ($1–$10,000, default $10) and — the owner's — sharing. */
export type ClaudeConfig = { monthly: number; share: boolean };
export const DEFAULT_CLAUDE: ClaudeConfig = { monthly: 10, share: true };
export const readClaudeConfig = (value: unknown): ClaudeConfig => {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const monthly = Number(v.monthly);
  return { monthly: Number.isFinite(monthly) && monthly >= 1 ? Math.min(Math.round(monthly * 100) / 100, 10_000) : DEFAULT_CLAUDE.monthly, share: v.share !== false };
};
/** May Claude spend for this task now? Same month / day rule as Gemini's pay-as-you-go key, always on. */
export const claudeVerdict = (cfg: ClaudeConfig, s: SpendState, task: SpendTask, now = new Date()): Verdict =>
  task === "test" ? { ok: true } : spendVerdict({ paid: true, monthly: cfg.monthly }, s, task, now);

/** Whose Claude budget the work running now spends: "" = the owner's (also the shared team key), else a member id. */
export const claudePayer = () => { const r = currentRing(); return r ? r.claudePayer ?? (r.owner ? "" : r.userId) : ""; };
const payerRoute = (base: string, payer: string) => (payer ? `${base}@${payer}` : base);

const claudeCfgCache = new Map<string, { at: number; cfg: ClaudeConfig }>();
export async function claudeConfigFor(payer: string): Promise<ClaudeConfig> {
  const hit = claudeCfgCache.get(payer);
  if (hit && Date.now() - hit.at < 60_000) return hit.cfg;
  let cfg = DEFAULT_CLAUDE;
  if (admin) {
    try {
      const q = admin.from("profiles").select("ai_claude:preferences->ai_claude").limit(1);
      const { data } = await (payer ? q.eq("id", payer) : q.eq("role", "owner").eq("access", "approved")).maybeSingle();
      cfg = readClaudeConfig(data?.ai_claude);
    } catch { /* unreadable: the default $10 cap */ }
  }
  claudeCfgCache.set(payer, { at: Date.now(), cfg });
  return cfg;
}

const claudeStateCache = new Map<string, { at: number; day: string; state: SpendState }>();
/** The payer's Claude spend this month and today: one row a day (`clsum`), cached 30 s and added to locally. */
export async function claudeState(payer = claudePayer()): Promise<SpendState> {
  const day = utcDay();
  const hit = claudeStateCache.get(payer);
  if (hit && hit.day === day && Date.now() - hit.at < 30_000) return hit.state;
  const state: SpendState = { month: 0, today: 0, searches: 0 };
  if (admin) {
    const { data } = await admin.from("ai_budget").select("day, units").eq("route", payerRoute("clsum", payer)).gte("day", monthStart()).limit(40);
    for (const r of (data || []) as { day: string; units: number }[]) { const u = Number(r.units) || 0; state.month += u; if (r.day === day) state.today += u; }
  }
  claudeStateCache.set(payer, { at: Date.now(), day, state });
  return state;
}

/** May the work running now spend Claude on this task? No store wired = never (every cent must be counted). */
export async function claudeGate(task: SpendTask): Promise<Verdict> {
  if (task === "test") return { ok: true };
  if (!admin) return { ok: false, why: "month", until: nextUtcMonth(new Date()) };
  const payer = claudePayer();
  const [cfg, s] = await Promise.all([claudeConfigFor(payer).catch(() => DEFAULT_CLAUDE), claudeState(payer).catch(() => null)]);
  if (!s) return { ok: false, why: "day", until: Date.now() + 10 * 60_000 };
  return claudeVerdict(cfg, s, task);
}

/** Record what one Claude answer cost, against its payer (and, on the shared team key, who used it). */
export async function noteClaude(task: SpendTask, model: string, usage: ClaudeUsage | null | undefined): Promise<number> {
  const usd = claudeCostOf(model, usage);
  const payer = claudePayer();
  const r = currentRing();
  const hit = claudeStateCache.get(payer);
  if (hit) { hit.state.month += usd; hit.state.today += usd; }
  if (admin) {
    const use = (route: string) => Promise.resolve(admin!.rpc("ai_budget_use", { p_route: route, p_units: usd })).catch(() => null);
    await Promise.all([use(payerRoute(`cl-${task}`, payer)), use(payerRoute("clsum", payer)), ...(r && !r.owner && payer !== r.userId ? [use(`clteam-${r.userId}`)] : [])]);
  }
  return usd;
}

/** For Settings → AI spending: Claude this month (by task, today, pace) for the payer of the person asking. */
export async function claudeReport() {
  const payer = claudePayer();
  const r = currentRing();
  const shared = !!r && !r.owner && payer !== r.userId;
  const cfg = await claudeConfigFor(payer).catch(() => DEFAULT_CLAUDE);
  const now = new Date();
  const day = utcDay(now);
  const tasks: Record<string, { month: number; today: number; calls: number }> = {};
  const team: Record<string, { month: number; calls: number }> = {};
  let month = 0, today = 0;
  if (admin) {
    // Per-task rows of this payer only (a like() per scope; the owner's rows have no "@").
    const q = admin.from("ai_budget").select("route, day, units, calls").gte("day", monthStart(now)).limit(2000);
    const { data } = await (payer ? q.like("route", `cl%@${payer}`) : q.like("route", "cl%").not("route", "like", "%@%"));
    for (const row of (data || []) as { route: string; day: string; units: number; calls: number }[]) {
      const units = Number(row.units) || 0, calls = Number(row.calls) || 0;
      const base = row.route.split("@")[0];
      if (base === "clsum") { month += units; if (row.day === day) today += units; continue; }
      if (base.startsWith("clteam-")) { const t = (team[base.slice(7)] ||= { month: 0, calls: 0 }); t.month += units; t.calls += calls; continue; }
      if (!base.startsWith("cl-")) continue;
      const t = (tasks[base.slice(3)] ||= { month: 0, today: 0, calls: 0 });
      t.month += units; t.calls += calls; if (row.day === day) t.today += units;
    }
  }
  const state = { month, today, searches: 0 };
  const days = daysIn(now), elapsed = now.getUTCDate();
  return {
    cfg, shared, month, today, days, elapsed,
    ceiling: dailyCeiling({ paid: true, monthly: cfg.monthly }, state, now),
    projected: elapsed ? Math.round((month / elapsed) * days * 100) / 100 : 0,
    // A member on the team key sees their own share only, never the others'.
    tasks, team: r && !r.owner ? {} : team,
    // A member on the team key: what they themselves used of it.
    mine: shared && r ? team[r.userId] || { month: 0, calls: 0 } : null,
    blocked: { high: !claudeVerdict(cfg, state, "prices", now).ok, low: !claudeVerdict(cfg, state, "listen", now).ok },
  };
}
