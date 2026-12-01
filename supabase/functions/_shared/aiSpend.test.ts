// Run: node --experimental-strip-types supabase/functions/_shared/aiSpend.test.ts
import { costOf, dailyCeiling, geminiModelFor, priceOf, readSpendConfig, SEARCH_STOP, spendVerdict } from "./aiSpend.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const near = (name: string, got: number, want: number) => eq(name, Math.round(got * 1e6) / 1e6, Math.round(want * 1e6) / 1e6);

// Prices
eq("lite price", priceOf("gemini-3.5-flash-lite"), { in: 0.30, out: 2.50 });
eq("3.8 flash now", priceOf("gemini-3.8-flash", "2026-11-30T12:00:00Z"), { in: 0.75, out: 3.75 });
eq("3.8 flash from 2027", priceOf("gemini-3.8-flash", "2027-01-02T00:00:00Z"), { in: 1.50, out: 7.50 });
eq("3.5 flash routes to 3.6 price", priceOf("gemini-3.5-flash", "2026-11-30T12:00:00Z"), { in: 0.75, out: 3.75 });
eq("unknown model priced high", priceOf("gemini-9-ultra"), { in: 2.00, out: 12.00 });

// Cost: 10k in, 1k out + 2k thinking on lite = (10000*0.30 + 3000*2.50)/1e6
near("tokens incl. thinking", costOf("gemini-3.5-flash-lite", { promptTokenCount: 10000, candidatesTokenCount: 1000, thoughtsTokenCount: 2000 }, 0, 0), (10000 * 0.30 + 3000 * 2.50) / 1e6);
near("searches inside the free 5,000 cost nothing", costOf("gemini-3.5-flash-lite", {}, 2, 100), 0);
near("searches past the free 5,000 cost $14/1k", costOf("gemini-3.5-flash-lite", {}, 3, 4999), 2 * 0.014);
near("tool tokens (url context) billed as input", costOf("gemini-3.5-flash-lite", { promptTokenCount: 1000, toolUsePromptTokenCount: 9000 }, 0, 0), 10000 * 0.30 / 1e6);
near("audio billed at audio rate on 3.1 lite", costOf("gemini-3.1-flash-lite", { promptTokenCount: 5000, promptTokensDetails: [{ modality: "AUDIO", tokenCount: 4000 }] }, 0, 0), (1000 * 0.25 + 4000 * 0.50) / 1e6);

// Models per task
eq("money reads on 3.8 Flash", geminiModelFor("prices"), "gemini-3.8-flash");
eq("listening on 3.8 Flash (falls back to the proven alias in listen.ts)", geminiModelFor("listen"), "gemini-3.8-flash");
eq("decisions on Gemini's decision model", geminiModelFor("decide"), "gemini-decision-1");
eq("decision model: input only", priceOf("gemini-decision-1"), { in: 0.10, out: 0 });
near("1M decision tokens = 10 cents", costOf("gemini-decision-1", { promptTokenCount: 1_000_000 }, 0, 0), 0.10);
eq("sorting on the lite model", geminiModelFor("people"), "gemini-3.5-flash-lite");

// Settings
eq("defaults", readSpendConfig(undefined), { paid: false, monthly: 10 });
eq("cap kept, cents", readSpendConfig({ paid: true, monthly: 12.345 }), { paid: true, monthly: 12.35 });
eq("nonsense cap → default", readSpendConfig({ paid: true, monthly: -4 }), { paid: true, monthly: 10 });

// Ceiling: $10 a month, Nov 30 (last day, 1 day left): everything left × 2
const nov30 = new Date("2026-11-30T12:00:00Z");
eq("last day: all that's left ×2", dailyCeiling({ paid: true, monthly: 10 }, { month: 4, today: 0, searches: 0 }, nov30), 12);
const dec1 = new Date("2026-12-01T12:00:00Z");
eq("first of a 31-day month", dailyCeiling({ paid: true, monthly: 31 }, { month: 0, today: 0, searches: 0 }, dec1), 2);

// Verdicts
const cfg = { paid: true, monthly: 31 };
eq("free tier never blocked", spendVerdict({ paid: false, monthly: 1 }, { month: 99, today: 99, searches: 0 }, "listen", dec1).ok, true);
eq("high priority runs to the ceiling", spendVerdict(cfg, { month: 1.5, today: 1.5, searches: 0 }, "prices", dec1).ok, true);
eq("low priority stops at half the ceiling", spendVerdict(cfg, { month: 1.1, today: 1.1, searches: 0 }, "listen", dec1).ok, false);
eq("day over → waits till tomorrow", spendVerdict(cfg, { month: 2, today: 2, searches: 0 }, "prices", dec1), { ok: false, why: "day", until: Date.UTC(2026, 11, 2, 0, 2) });
eq("month over → waits till next month", spendVerdict(cfg, { month: 31, today: 0, searches: 0 }, "prices", dec1), { ok: false, why: "month", until: Date.UTC(2027, 0, 1, 0, 2) });
eq("low priority stops at 80% of the month", spendVerdict(cfg, { month: 25, today: 0, searches: 0 }, "verify", new Date("2026-12-20T12:00:00Z")).ok, false);
eq("tests always run", spendVerdict(cfg, { month: 99, today: 99, searches: 0 }, "test", dec1).ok, true);

eq("search stops before the free 5,000, even on the free tier", spendVerdict({ paid: false, monthly: 10 }, { month: 0, today: 0, searches: SEARCH_STOP }, "site_find", dec1, true).ok, false);
eq("search under the stop runs", spendVerdict({ paid: true, monthly: 10 }, { month: 0, today: 0, searches: 100 }, "people", dec1, true).ok, true);
eq("no-search work isn't stopped by the search count", spendVerdict({ paid: false, monthly: 10 }, { month: 0, today: 0, searches: 99999 }, "prices", dec1).ok, true);

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all spend-guard tests pass");
