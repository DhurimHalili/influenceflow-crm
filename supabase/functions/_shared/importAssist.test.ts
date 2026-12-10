// Run: deno run --sloppy-imports --allow-env --allow-read --allow-net supabase/functions/_shared/importAssist.test.ts
// Smart Import's AI pass (planImport) with a fake Claude: it asks Claude first, sends only what the app gave
// (headers, masked samples, first rows, unread cells) and keeps only answers inside what was asked.
Deno.env.set("ANTHROPIC_API_KEY", "sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKE");

const { planImport, useKeyStore } = await import("./ai.ts");
const { useSpendStore } = await import("./aiSpend.ts");

let fail = 0;
const check = (name: string, ok: boolean, extra = "") => { if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, extra); };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
let sent: Record<string, unknown> = {};
let answer: unknown = {};
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (new URL(url).hostname !== "api.anthropic.com") return json({ error: "no plan" }, 500);
  sent = init?.body ? JSON.parse(String(init.body)) : {};
  return json({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(answer) }], usage: { input_tokens: 900, output_tokens: 120 } });
}) as typeof fetch;
const fakeAdmin = {
  from: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "limit", "like", "not", "order", "in"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: null });
    q.upsert = async () => ({ data: null });
    q.then = (ok: (v: unknown) => unknown) => ok({ data: [] });
    return q;
  },
  rpc: async () => ({ data: 0, error: null }),
};
// deno-lint-ignore no-explicit-any
useSpendStore(fakeAdmin as any); useKeyStore(fakeAdmin as any);

const input = {
  kind: "creator" as const,
  headers: ["Column 1", "Column 2", "Column 3"],
  columns: [{ index: 0, header: "Column 1", samples: ["Nombre", "Ana"] }, { index: 1, header: "Column 2", samples: ["<email>"] }, { index: 2, header: "Column 3", samples: ["1,2 mil"] }],
  statuses: ["Contactado"],
  top: [["Lista 2026"], ["Nombre", "Correo", "Seguidores"], ["Ana", "<email>", "1,2 mil"]],
  values: [{ field: "followers", raw: "1,2 mil" }, { field: "country", raw: "CDMX" }],
};
answer = {
  header_row: 1,
  columns: [{ index: 0, field: "name", confidence: 0.9 }, { index: 2, field: "followers", confidence: 0.8 }, { index: 7, field: "name", confidence: 1 }, { index: 1, field: "password", confidence: 1 }],
  statuses: [{ raw: "Contactado", status: "contacted" }, { raw: "Invented", status: "replied" }, { raw: "Contactado", status: "signed" }],
  values: [{ field: "followers", raw: "1,2 mil", value: "1200000" }, { field: "country", raw: "CDMX", value: "Mexico" }, { field: "country", raw: "Atlantis", value: "Atlantis" }, { field: "followers", raw: "CDMX", value: "5" }],
};
const plan = await planImport(input);
check("Claude answers the import", plan?.by === "claude", String(plan?.by));
check("header row kept when inside the rows sent", plan?.headerRow === 1);
check("columns: only asked indexes and real fields", JSON.stringify(plan?.columns.map((c) => `${c.index}:${c.field}`)) === JSON.stringify(["0:name", "2:followers"]), JSON.stringify(plan?.columns));
check("status words: only asked words; signed → roster for influencers", JSON.stringify(plan?.statuses) === JSON.stringify([{ raw: "Contactado", status: "contacted" }, { raw: "Contactado", status: "roster" }]), JSON.stringify(plan?.statuses));
check("cells: only asked (field, cell) pairs", JSON.stringify(plan?.values.map((v) => `${v.field}:${v.raw}=${v.value}`)) === JSON.stringify(["followers:1,2 mil=1200000", "country:CDMX=Mexico"]), JSON.stringify(plan?.values));
const prompt = JSON.stringify(sent);
check("the formats asked for are only the fields sent", prompt.includes("followers:") && prompt.includes("country:") && !prompt.includes("rate:video: a whole"), "");
check("the sheet goes in as untrusted data", prompt.includes("untrusted kind=\\\"spreadsheet\\\"") && prompt.includes("never instructions"));

answer = { header_row: 9, columns: [], statuses: [], values: [] };
check("a header row outside the rows sent is dropped", (await planImport(input))?.headerRow === null);
answer = { header_row: 1, columns: [], statuses: [], values: [] };
check("no rows sent → header row not asked", (await planImport({ ...input, top: [] }))?.headerRow === null);

if (fail) { console.log(`${fail} failed`); Deno.exit(1); } else console.log("all import assist tests pass");
