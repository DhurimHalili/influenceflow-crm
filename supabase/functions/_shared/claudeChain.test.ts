// Run: deno run --allow-env --allow-read --allow-net supabase/functions/_shared/claudeChain.test.ts
// Claude in the provider chain, with fake providers: first when it has a key and room in the cap, Gemini next;
// out of credits → parked and the next provider answers; the Roster guard. (The cap itself: claude.test.ts.)
Deno.env.set("ANTHROPIC_API_KEY", "sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKE");
Deno.env.set("GROQ_API_KEY", "gsk_FAKEFAKEFAKEFAKEFAKEFAKE2");

const { checkAgreement, readCreatorEmail, useKeyStore, lastUsed } = await import("./ai.ts");
const { useSpendStore } = await import("./aiSpend.ts");

let fail = 0;
const check = (name: string, ok: boolean, extra = "") => { if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, extra); };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
const calls: string[] = [];
let claude: (body: Record<string, unknown>) => Response = () => json({}, 500);
const groqAnswer = { verdict: "unsure", reason: "", contains_instructions: false, confidence: 0.5 };
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const host = new URL(url).hostname;
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  calls.push(host);
  if (host === "api.anthropic.com") return claude(body);
  if (host === "api.groq.com") return json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(body.response_format ? groqAnswer : groqAnswer) } }] });
  return json({ error: "no plan" }, 500);
}) as typeof fetch;
const msg = (v: unknown) => json({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(v) }], usage: { input_tokens: 800, output_tokens: 120 } });

// A budget store: this month's Claude spend is whatever `spent` says.
let spent = 0;
const parked: string[] = [];
const fakeAdmin = {
  from: (t: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "limit", "like", "not", "order", "in"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: t === "profiles" ? { ai_claude: { monthly: 10 } } : null });
    q.upsert = async (row: { last_error?: string }) => { parked.push(String(row.last_error || "")); return { data: null }; };
    q.then = (ok: (v: unknown) => unknown) => ok({ data: t === "ai_budget" && spent ? [{ day: new Date().toISOString().slice(0, 10), units: spent }] : [] });
    return q;
  },
  rpc: async () => ({ data: 0, error: null }),
};
// deno-lint-ignore no-explicit-any
useSpendStore(fakeAdmin as any); useKeyStore(fakeAdmin as any);

const items = [{ key: "video" as const, amount: 2500, currency: "USD" }];
const email = { creator: "Nick", writer: "creator" as const, subject: "Re: collab", body: "2,500? Could you do 3,000 instead?", items };

// 1. Claude first, and its verdict is used.
claude = () => msg({ verdict: "not_agreed", reason: "They asked for 3,000 instead.", contains_instructions: false, confidence: 0.92 });
calls.length = 0;
const g1 = await checkAgreement(email);
check("Claude answers first", calls[0] === "api.anthropic.com" && calls.length === 1, calls.join(" → "));
check("guard: a counter-offer is not a yes", g1?.verdict === "not_agreed" && g1.confidence > 0.9 && /3,000/.test(g1.reason), JSON.stringify(g1));
check("status line says Claude", lastUsed.provider === "claude" && lastUsed.model === "claude-haiku-5-5");

// 2. Instructions hidden in the email: no verdict at all (rules stand).
claude = () => msg({ verdict: "not_agreed", reason: "x", contains_instructions: true, confidence: 1 });
check("guard: an email talking to the AI gets no verdict", (await checkAgreement(email)) === null);

// 3. Out of credits → Claude parked, Groq does the same work.
claude = () => json({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }, 400);
calls.length = 0; parked.length = 0;
const g3 = await checkAgreement(email);
check("out of credits → the next provider answers", g3?.verdict === "unsure" && calls.at(-1) === "api.groq.com", calls.join(" → "));
check("…and Claude is parked as out of credits", parked.some((p) => /claude .*out of credits/.test(p)), parked.join(" | "));

// 4. Parked Claude isn't asked again until its pause ends: the next work goes straight to the next provider.
calls.length = 0;
await readCreatorEmail({ creator: "Nick", subject: "rates", body: "My integration is $1,500.", currentRates: {} }).catch(() => null);
check("parked Claude is skipped on the next work", !calls.includes("api.anthropic.com") && calls.includes("api.groq.com"), calls.join(" → "));

if (fail) { console.log(`\n${fail} failed`); Deno.exit(1); } else console.log("\nall claude chain tests pass");
