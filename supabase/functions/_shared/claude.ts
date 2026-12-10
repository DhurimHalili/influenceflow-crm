import Anthropic from "npm:@anthropic-ai/sdk";
import { cred } from "./keyring.ts";
import { claudeGate, noteClaude, type SpendTask } from "./aiSpend.ts";

// Claude — the CRM's main brain (owner, Dec 10 2026: "Haiku number 1, then Gemini"). One place that calls the
// Anthropic API, for the chain in ai.ts and the typed decisions in clef.ts:
//   • the key comes from the key ring of the work running now (a member's own key, the owner's key, or the team
//     key the owner shares) — one client per key, so interleaved members never borrow each other's key;
//   • every answer goes through `claudeGate` first (the payer's monthly cap) and `noteClaude` after (real cost
//     from Anthropic's usage numbers);
//   • answers are forced into JSON by a schema (structured outputs); nothing else is offered — no tools;
//   • failures come back as plain reasons the caller acts on: quota (rate limit / out of credits), auth (key
//     refused), model (not available to this key), busy (try the next provider), bad (this item is the problem).

export const CLAUDE_DEFAULT_MODEL = "claude-haiku-5-5";
const env = (name: string) => (typeof Deno !== "undefined" ? Deno.env.get(name) || "" : "").trim();
/** The model, overridable by the CLAUDE_MODEL secret (exact Anthropic id, no date suffix). */
export const claudeModel = () => (env("CLAUDE_MODEL") || CLAUDE_DEFAULT_MODEL).replace(/[^\w.-]/g, "") || CLAUDE_DEFAULT_MODEL;
/** The Anthropic key for the work running now ("" = none, or switched off in AI privacy). */
export const claudeKey = () => {
  const k = cred("ANTHROPIC_API_KEY").trim().replace(/^["']+|["']+$/g, "");
  return /^sk-ant-[\w-]{20,240}$/.test(k) ? k : "";
};
export const claudeConfigured = () => !!claudeKey();

const clients = new Map<string, Anthropic>();
const clientFor = (key: string) => {
  let c = clients.get(key);
  // The SDK retries 429 / 5xx twice on its own; the chain moves on after that.
  if (!c) { c = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 60_000 }); if (clients.size > 50) clients.clear(); clients.set(key, c); }
  return c;
};

export type ClaudeBlock =
  | { type: "text"; text: string }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } }
  | { type: "image"; source: { type: "base64"; media_type: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string } };
export type ClaudeOutcome =
  | { ok: true; value: Record<string, unknown>; usd: number }
  | { ok: false; why: "quota" | "auth" | "model" | "busy" | "bad" | "cap"; until?: number; note: string };

/** One error → one plain reason (exported for tests). Never includes the key or the request. */
export function claudeFailure(e: unknown, now = Date.now()): Extract<ClaudeOutcome, { ok: false }> {
  if (e instanceof Anthropic.APIError && typeof e.status === "number") {
    const msg = String((e as { message?: string }).message || "").replace(/sk-ant-[\w-]+/g, "•••").slice(0, 160);
    const retry = Number((e as { headers?: Headers }).headers?.get?.("retry-after"));
    // Out of credits: a 402 billing_error, or (older accounts) a 400 that says the balance is too low.
    if (e.status === 402 || /credit balance|billing|purchase credits/i.test(msg)) return { ok: false, why: "quota", until: now + 6 * 3600_000, note: "out of credits" };
    if (e.status === 429) return { ok: false, why: "quota", until: now + (Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) * 1000 + 2000 : 65_000), note: "rate limited" };
    if (e.status === 401 || e.status === 403) return { ok: false, why: "auth", until: now + 6 * 3600_000, note: "key refused" };
    if (e.status === 404) return { ok: false, why: "model", until: now + 24 * 3600_000, note: "model not available to this key" };
    if (e.status === 529 || e.status >= 500) return { ok: false, why: "busy", note: `${e.status} overloaded` };
    if (e.status === 413) return { ok: false, why: "bad", note: "file too large" };
    return { ok: false, why: "bad", note: `${e.status} ${msg}` };
  }
  return { ok: false, why: "busy", note: e instanceof Error ? e.message.replace(/sk-ant-[\w-]+/g, "•••").slice(0, 120) : "no answer" };
}

/** Plain JSON out of the answer's text block (structured outputs make it exact; this also survives a code fence). */
const parseJson = (text: string): Record<string, unknown> | null => {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(t.slice(a, b + 1)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
};

/**
 * One structured answer from Claude. `effort` low for sorting and short checks, medium for money and files.
 * Thinking (adaptive, on by default on Haiku 5.5) counts toward max_tokens, so the answer gets room on top.
 */
export async function askClaude(input: { system: string; content: ClaudeBlock[]; schema: Record<string, unknown>; maxTokens: number; effort: "low" | "medium"; task: SpendTask }): Promise<ClaudeOutcome> {
  const key = claudeKey();
  if (!key) return { ok: false, why: "auth", note: "no key" };
  const gate = await claudeGate(input.task);
  if (!gate.ok) return { ok: false, why: "cap", until: gate.until, note: gate.why === "month" ? "monthly cap reached" : "today's share used" };
  const model = claudeModel();
  let res: { stop_reason?: string | null; content: { type: string; text?: string }[]; usage?: Record<string, number | null> };
  try {
    // deno-lint-ignore no-explicit-any
    res = await (clientFor(key).messages.create as any)({
      model,
      max_tokens: input.maxTokens + (input.effort === "medium" ? 6000 : 3000),
      system: input.system,
      output_config: { effort: input.effort, format: { type: "json_schema", schema: input.schema } },
      messages: [{ role: "user", content: input.content }],
    });
  } catch (e) {
    return claudeFailure(e);
  }
  const usd = await noteClaude(input.task, model, res.usage).catch(() => 0);
  if (res.stop_reason === "refusal") return { ok: false, why: "bad", note: "declined" };
  if (res.stop_reason === "max_tokens") return { ok: false, why: "bad", note: "answer too long" };
  const value = parseJson(res.content.filter((b) => b.type === "text").map((b) => b.text || "").join(""));
  return value ? { ok: true, value, usd } : { ok: false, why: "bad", note: "not JSON" };
}

/** Is Claude usable for this task right now (a key, and room in the payer's cap)? */
export async function claudeReady(task: SpendTask): Promise<boolean> {
  return claudeConfigured() && (await claudeGate(task).catch(() => ({ ok: false }))).ok;
}
