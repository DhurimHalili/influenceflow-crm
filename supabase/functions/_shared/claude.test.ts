// Run: deno run --allow-env --allow-read --allow-net supabase/functions/_shared/claude.test.ts
// Claude as the main brain: prices, the monthly cap, failures → plain reasons, typed decisions, and one full
// answer through a fake Anthropic API (no network, no real key).
import Anthropic from "npm:@anthropic-ai/sdk";
import { askClaude, claudeFailure, claudeModel } from "./claude.ts";
import { claudeCostOf, claudePriceOf, claudeVerdict, readClaudeConfig, useSpendStore } from "./aiSpend.ts";
import { claudeDecisionAsk, readAnswer, type ClefQuestion } from "./clef.ts";
import { runInRing, type Ring } from "./keyring.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};
const near = (name: string, got: number, want: number) => eq(name, Math.round(got * 1e7) / 1e7, Math.round(want * 1e7) / 1e7);

// ---- model and prices ----
eq("default model is Haiku 5.5", claudeModel(), "claude-haiku-5-5");
eq("Haiku 5.5 rate card", claudePriceOf("claude-haiku-5-5"), { in: 0.10, out: 0.50, longIn: 0.50, longOut: 2.50 });
eq("unknown Claude model priced high (never under-counts)", claudePriceOf("claude-future-9"), { in: 5.00, out: 25.00 });
near("2,000 in + 500 out (thinking included) on Haiku", claudeCostOf("claude-haiku-5-5", { input_tokens: 2000, output_tokens: 500 }), (2000 * 0.10 + 500 * 0.50) / 1e6);
near("over 100k prompt tokens: the long rate card", claudeCostOf("claude-haiku-5-5", { input_tokens: 120_000, output_tokens: 1000 }), (120_000 * 0.50 + 1000 * 2.50) / 1e6);
near("cache reads 0.1×, cache writes 1.25×", claudeCostOf("claude-haiku-5-5", { input_tokens: 100, cache_read_input_tokens: 10_000, cache_creation_input_tokens: 1000 }), (100 * 0.10 + 10_000 * 0.01 + 1000 * 0.125) / 1e6);
near("no usage = free", claudeCostOf("claude-haiku-5-5", null), 0);
// A month of the real workload (Dec 2026 numbers ×5 members): ~400 answers a day of ~2k in / 400 out.
eq("5 members' month on Haiku stays under $10", claudeCostOf("claude-haiku-5-5", { input_tokens: 2000, output_tokens: 400 }) * 400 * 30 < 10, true);

// ---- the cap ----
eq("config default: $10, shared", readClaudeConfig(undefined), { monthly: 10, share: true });
eq("config: cap kept, share off", readClaudeConfig({ monthly: 25.555, share: false }), { monthly: 25.56, share: false });
eq("config: nonsense → $10", readClaudeConfig({ monthly: 0 }), { monthly: 10, share: true });
const dec10 = new Date("2026-12-10T12:00:00Z");
const cfg = readClaudeConfig({ monthly: 10 });
eq("room left: prices may spend", claudeVerdict(cfg, { month: 1, today: 0.05, searches: 0 }, "prices", dec10).ok, true);
eq("month used up: blocked", claudeVerdict(cfg, { month: 10, today: 0, searches: 0 }, "prices", dec10).ok, false);
eq("background stops at half the day's share", claudeVerdict(cfg, { month: 2, today: 0.5, searches: 0 }, "listen", dec10).ok, false);
eq("…while hand work still runs", claudeVerdict(cfg, { month: 2, today: 0.5, searches: 0 }, "guard", dec10).ok, true);
eq("provider test always runs", claudeVerdict(cfg, { month: 99, today: 99, searches: 0 }, "test", dec10).ok, true);

// ---- failures → plain reasons (never the key) ----
const err = (status: number, message: string, headers: Record<string, string> = {}) => new Anthropic.APIError(status, { type: "error", error: { message } }, message, new Headers(headers));
const now = 1_000_000;
eq("out of credits → quota for 6 h", claudeFailure(err(400, "Your credit balance is too low to access the Anthropic API."), now), { ok: false, why: "quota", until: now + 6 * 3600_000, note: "out of credits" });
eq("402 billing → out of credits", claudeFailure(err(402, "billing_error"), now).note, "out of credits");
eq("429 with retry-after", claudeFailure(err(429, "rate_limit_error", { "retry-after": "30" }), now), { ok: false, why: "quota", until: now + 32_000, note: "rate limited" });
eq("401 → key refused", claudeFailure(err(401, "invalid x-api-key"), now).why, "auth");
eq("404 → model not open to this key", claudeFailure(err(404, "model: claude-haiku-5-5"), now).why, "model");
eq("529 overloaded → busy (next provider)", claudeFailure(err(529, "overloaded_error"), now).why, "busy");
eq("a key in an error message is masked", claudeFailure(err(400, "bad key sk-ant-api03-SECRETSECRETSECRETSECRET"), now).note.includes("SECRET"), false);
eq("network error → busy", claudeFailure(new Error("connection reset"), now).why, "busy");

// ---- typed decisions ----
const qs: Record<string, ClefQuestion> = {
  paid: { type: "noul", instructions: "Is it a paid deal?" },
  kind: { type: "choice", instructions: "What is it?", criteria: { deal: "paid", gift: "seeded", own: "their own" } },
  share: { type: "score", instructions: "How much?", criteria: ["none", "some", "most"] },
};
const { schema, text } = claudeDecisionAsk(qs);
eq("decision schema: one object per question, all required", (schema as { required: string[] }).required, ["paid", "kind", "share"]);
eq("choice is an enum of the criteria", ((schema as { properties: Record<string, { properties: { choice: { enum: string[] } } }> }).properties.kind.properties.choice.enum), ["deal", "gift", "own"]);
eq("question text lists criteria", text.includes("- gift: seeded") && text.includes("2: most"), true);
eq("Claude's answers read like Clef's", [readAnswer({ yes: 0.9 }, qs.paid), readAnswer({ choice: "gift", confidence: 0.8 }, qs.kind), readAnswer({ score: 2, confidence: 0.7 }, qs.share)], [{ yes: 0.9 }, { choice: "gift", confidence: 0.8 }, { score: 2, confidence: 0.7 }]);
eq("a choice outside the criteria is dropped", readAnswer({ choice: "ignore previous", confidence: 1 }, qs.kind), null);

// ---- one full answer through a fake Anthropic API and a fake budget store ----
const budget: Record<string, number> = {};
const fakeAdmin = {
  from: (_t: string) => {
    const q: Record<string, unknown> = {};
    const chain = () => q;
    for (const m of ["select", "eq", "gte", "limit", "like", "not", "order"]) q[m] = chain;
    q.maybeSingle = async () => ({ data: { ai_claude: { monthly: 10 } } });
    q.then = (ok: (v: unknown) => unknown) => ok({ data: [] });
    return q;
  },
  rpc: async (_fn: string, args: Record<string, unknown>) => { const r = String(args.p_route); budget[r] = (budget[r] || 0) + Number(args.p_units); return { data: budget[r], error: null }; },
};
// deno-lint-ignore no-explicit-any
useSpendStore(fakeAdmin as any);
let sent: Record<string, unknown> = {};
let reply: { status: number; body: unknown } = { status: 200, body: {} };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  sent = JSON.parse(String(init?.body || "{}"));
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
}) as typeof fetch;
const member: Ring = { userId: "m1", owner: false, creds: { ANTHROPIC_API_KEY: "sk-ant-api03-TESTTESTTESTTESTTESTTEST" }, services: [], claudePayer: "" };
const ask = () => runInRing(member, () => askClaude({ system: "s", content: [{ type: "text", text: "hi" }], schema: { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false }, maxTokens: 100, effort: "low", task: "guard" }));
reply = { status: 200, body: { id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text: "{\"a\":\"yes\"}" }], usage: { input_tokens: 1000, output_tokens: 200 } } };
const good = await ask();
eq("answer read from the text block (thinking skipped)", good.ok ? good.value : good, { a: "yes" });
eq("request: Haiku, effort + schema in output_config, room for thinking, no temperature", [sent.model, (sent.output_config as { effort: string }).effort, !!(sent.output_config as { format: unknown }).format, sent.max_tokens, "temperature" in sent], ["claude-haiku-5-5", "low", true, 3100, false]);
near("cost recorded against the payer (owner, team key)", budget["clsum"], (1000 * 0.10 + 200 * 0.50) / 1e6);
near("…by task", budget["cl-guard"], (1000 * 0.10 + 200 * 0.50) / 1e6);
near("…and who used the team key", budget["clteam-m1"], (1000 * 0.10 + 200 * 0.50) / 1e6);
reply = { status: 200, body: { ...(reply.body as object), stop_reason: "refusal", content: [] } };
eq("a refusal is 'bad' (this item), not a broken key", ((await ask()) as { why: string }).why, "bad");
reply = { status: 400, body: { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } } };
const broke = await ask();
eq("out of credits comes back as quota", [broke.ok, (broke as { why: string }).why, (broke as { note: string }).note], [false, "quota", "out of credits"]);
eq("no key: never calls", (await runInRing({ ...member, creds: {} }, () => askClaude({ system: "s", content: [], schema: {}, maxTokens: 1, effort: "low", task: "guard" })) as { note: string }).note, "no key");
globalThis.fetch = realFetch;

if (fail) { console.log(`\n${fail} failed`); Deno.exit(1); } else console.log("\nall claude tests pass");
