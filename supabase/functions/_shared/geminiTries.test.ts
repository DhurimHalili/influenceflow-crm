// Run: node --experimental-strip-types supabase/functions/_shared/geminiTries.test.ts
// The money rules (owner, Dec 1 2026: "double check no errors here that drain the bank account").
import { runInRing } from "./keyring.ts";
import { geminiTries, modelLadder, noteSpend, spendGate, useSpendStore } from "./aiSpend.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

// A tiny fake database: one member's preferences + the ai_budget rows the guard reads and writes.
type Row = { route: string; day: string; units: number; calls: number };
function fakeDb(prefs: Record<string, unknown>, rows: Row[] = []) {
  const chain = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const q = {
      select: () => q, limit: () => q, eq: (c: string, v: unknown) => { filters.push((r) => (r as Record<string, unknown>)[c] === v); return q; },
      gte: (c: string, v: string) => { filters.push((r) => String((r as Record<string, unknown>)[c]) >= v); return q; },
      or: (spec: string) => { const pre = [...spec.matchAll(/route\.like\.([\w-]+)\*/g)].map((m) => m[1]); filters.push((r) => pre.some((p) => r.route.startsWith(p))); return q; },
      maybeSingle: async () => ({ data: table === "profiles" ? { preferences: prefs } : null }),
      then: (ok: (v: { data: Row[] }) => void) => ok({ data: table === "ai_budget" ? rows.filter((r) => filters.every((f) => f(r))) : [] }),
    };
    return q;
  };
  return { from: chain, rpc: async (_fn: string, a: { p_route: string; p_units: number }) => { rows.push({ route: a.p_route, day: new Date().toISOString().slice(0, 10), units: a.p_units, calls: 1 }); return { data: null }; }, rows };
}
const FREE = "AIzaFREEfreeFREEfreeFREEfreeFREEfree1234";
const PAID = "AIzaPAIDpaidPAIDpaidPAIDpaidPAIDpaid5678";
const ring = (creds: Record<string, string>, id: string) => ({ userId: id, owner: false, creds, services: [] });
const keysOf = (t: { key: string; paid: boolean }[]) => t.map((x) => `${x.key === PAID ? "PAID" : "FREE"}${x.paid ? "$" : ""}`);
let n = 0;
const member = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

eq("smart ladder: 3.8 → 3.7 → 3.6", modelLadder("prices"), ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash"]);
eq("lite ladder", modelLadder("people"), ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
eq("listening ladder ends on the proven model", modelLadder("listen"), ["gemini-3.8-flash", "gemini-3.5-flash"]);
eq("decisions: one model", modelLadder("decide"), ["gemini-decision-1"]);

// 1. Free plan: the paid key is never tried, even when saved.
useSpendStore(fakeDb({ ai_spend: { paid: false, monthly: 10 } }));
eq("free plan: free keys only", keysOf(await runInRing(ring({ GEMINI_API_KEYS: FREE, GEMINI_PAID_API_KEY: PAID }, member()), () => geminiTries("prices"))), ["FREE", "FREE", "FREE"]);
eq("free plan: decisions never run", (await runInRing(ring({ GEMINI_API_KEYS: FREE, GEMINI_PAID_API_KEY: PAID }, member()), () => geminiTries("decide", { paidOnly: true }))).length, 0);

// 2. Pay as you go: free first, the paid key after; decisions only on the paid key.
useSpendStore(fakeDb({ ai_spend: { paid: true, monthly: 10 } }));
eq("paid plan: free first, then paid", keysOf(await runInRing(ring({ GEMINI_API_KEYS: FREE, GEMINI_PAID_API_KEY: PAID }, member()), () => geminiTries("prices"))), ["FREE", "FREE", "FREE", "PAID$", "PAID$", "PAID$"]);
eq("decisions: the paid key only", keysOf(await runInRing(ring({ GEMINI_API_KEYS: FREE, GEMINI_PAID_API_KEY: PAID }, member()), () => geminiTries("decide", { paidOnly: true }))), ["PAID$"]);
eq("the same key pasted twice is never free", keysOf(await runInRing(ring({ GEMINI_API_KEYS: PAID, GEMINI_PAID_API_KEY: PAID }, member()), () => geminiTries("people"))), ["PAID$", "PAID$"]);

// 3. Over the cap: the paid key stops; free keys still work.
const id3 = member();
const over = fakeDb({ ai_spend: { paid: true, monthly: 5 } }, [{ route: `usd-prices@${id3}`, day: new Date().toISOString().slice(0, 10), units: 5.01, calls: 1 }]);
useSpendStore(over);
eq("over the monthly cap: free keys only", keysOf(await runInRing(ring({ GEMINI_API_KEYS: FREE, GEMINI_PAID_API_KEY: PAID }, id3), () => geminiTries("prices"))), ["FREE", "FREE", "FREE"]);

// 4. Free-key use never counts as money; paid-key use does.
const id4 = member();
const db4 = fakeDb({ ai_spend: { paid: true, monthly: 10 } });
useSpendStore(db4);
await runInRing(ring({ GEMINI_API_KEYS: FREE }, id4), () => noteSpend("prices", "gemini-3.8-flash", { usageMetadata: { promptTokenCount: 1_000_000 } }, false));
await runInRing(ring({ GEMINI_API_KEYS: FREE }, id4), () => noteSpend("prices", "gemini-3.8-flash", { usageMetadata: { promptTokenCount: 1_000_000 } }, true));
eq("free use goes to free-, paid to usd-", db4.rows.map((r) => r.route), [`free-prices@${id4}`, `usd-prices@${id4}`]);

// 5. A free key is never stopped by the money cap (only the search stop applies).
useSpendStore(over);
eq("free key ignores the money cap", (await runInRing(ring({ GEMINI_API_KEYS: FREE }, id3), () => spendGate("prices"))).ok, true);
eq("billed use on a free plan is refused", (await (useSpendStore(fakeDb({ ai_spend: { paid: false, monthly: 10 } })), runInRing(ring({}, member()), () => spendGate("prices", { billed: true })))).ok, false);

// 6. No spend store wired (a function that forgot useSpendStore): the paid key is never used — nothing uncounted.
useSpendStore(null as unknown as Parameters<typeof useSpendStore>[0]);
eq("no store: free keys only", keysOf(await runInRing(ring({ GEMINI_API_KEYS: FREE, GEMINI_PAID_API_KEY: PAID }, member()), () => geminiTries("people"))), ["FREE", "FREE"]);

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all key-tier tests pass");
