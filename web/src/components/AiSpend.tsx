import { CircleAlert, Gauge, RefreshCw, Search, Sparkles, Wallet } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { keysCall } from "../lib/apiKeys";
import { readAiSpend } from "../lib/prefs";
import { hasSupabase } from "../lib/supabase";
import { Button } from "./ui";

// Settings → AI spending. Gemini on a paid plan bills per use, so the CRM keeps the bill inside a monthly cap
// you choose (owner, Nov 30 2026: "it has to last a month"). The server enforces it (_shared/aiSpend.ts): every
// Gemini answer's real cost is recorded from Google's own token counts, today's ceiling is what's left ÷ days
// left × 2, background work stops at half of it, and past the cap the free AIs take over or the work waits.

type TaskRow = { month: number; today: number; calls: number };
type Report = {
  cfg: { paid: boolean; monthly: number }; month: number; today: number; searches: number; freeSearches: number; searchStop?: number; brave?: number; braveCap?: number;
  ceiling: number; days: number; elapsed: number; projected: number; byDay: Record<string, number>;
  tasks: Record<string, TaskRow>;
  models: Record<string, { model: string; label: string; priority: "high" | "low"; price: { in: number; out: number } }>;
  blocked: { high: boolean; low: boolean };
};

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : n < 10 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString("en-US")}`);
const PRESETS = [5, 10, 20, 50];
// One hue per task family, from the theme's chart colours.
const TONE: Record<string, string> = { prices: "c1", kits: "c1", replies: "c2", followups: "c2", import: "c2", people: "c3", family: "c3", verify: "c4", brand_research: "c4", site_find: "c4", listen: "c5", decide: "c2" };

export function AiSpendSettings() {
  const data = useData();
  const { toast } = useToast();
  const cloud = hasSupabase && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(data.profile.id || "") && !data.demoSeeded;
  const saved = readAiSpend(data.profile.preferences?.ai_spend);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cap, setCap] = useState(String(saved.monthly));
  useEffect(() => setCap(String(saved.monthly)), [saved.monthly]);

  const load = async () => {
    setBusy(true);
    const r = await keysCall<Report & { ok: boolean }>({ action: "ai_spend" });
    setBusy(false);
    if (r.data?.ok) { setReport(r.data); setError(""); } else setError(r.error || "Couldn't load the spending.");
  };
  useEffect(() => { if (cloud) void load(); }, [cloud]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (next: { paid: boolean; monthly: number }, msg: string) => {
    const before = data.profile.preferences?.ai_spend;
    data.updateProfile({ preferences: { ...data.profile.preferences, ai_spend: readAiSpend(next) } });
    toast(msg, "success", { label: "Undo", run: () => data.updateProfile({ preferences: { ...data.profile.preferences, ai_spend: readAiSpend(before) } }) });
    // The server reads the new cap within a minute; refresh the numbers shortly after.
    window.setTimeout(() => void load(), 1500);
  };
  const typedCap = Math.round(Number(cap) * 100) / 100;
  const capOk = Number.isFinite(typedCap) && typedCap >= 1 && typedCap <= 10_000;

  const tasks = useMemo(() => {
    if (!report) return [];
    return Object.entries(report.models).map(([key, m]) => ({ key, ...m, ...(report.tasks[key] || { month: 0, today: 0, calls: 0 }) }))
      .sort((a, b) => b.month - a.month || a.label.localeCompare(b.label));
  }, [report]);
  const cfg = report?.cfg || saved;
  const month = report?.month || 0;
  const pct = cfg.monthly ? Math.min(100, (month / cfg.monthly) * 100) : 0;

  return <section id="ai-spend" className="settings-section"><div className="settings-heading"><span><Wallet /></span><div><h2>AI spending</h2><p>What Gemini costs, task by task — and a monthly cap so a paid plan lasts the whole month. Rules still read first; the AI only looks when they can't.</p></div></div><div className="settings-body aisp">
    {!cloud ? <p className="lk-note">Sign in to your cloud workspace to see AI spending.</p> : <>
      <div className="aisp-plan" role="radiogroup" aria-label="Your Gemini plan">
        <button type="button" role="radio" aria-checked={!saved.paid} className={!saved.paid ? "on" : ""} onClick={() => saved.paid && save({ ...saved, paid: false }, "Free tier — nothing is capped by the CRM")}>
          <b>Free tier</b><small>Google limits how much you can use each day. Nothing costs money; the numbers below show what it would cost with billing on.</small>
        </button>
        <button type="button" role="radio" aria-checked={saved.paid} className={saved.paid ? "on" : ""} onClick={() => !saved.paid && save({ ...saved, paid: true }, `Pay as you go — capped at ${usd(saved.monthly)} a month`)}>
          <b>Pay as you go</b><small>Billing is on for your Gemini API key in Google AI Studio (not the Gemini app subscription — that has no API use). The CRM stops at your monthly cap.</small>
        </button>
      </div>

      {saved.paid && <form className="aisp-cap" onSubmit={(e) => { e.preventDefault(); if (capOk && typedCap !== saved.monthly) save({ paid: true, monthly: typedCap }, `Monthly cap set to ${usd(typedCap)}`); }}>
        <label htmlFor="aisp-cap-input">Monthly cap</label>
        <span className="money-input"><span>$</span><input id="aisp-cap-input" type="number" min={1} max={10000} step="any" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} aria-invalid={!capOk} /></span>
        <div className="aisp-presets">{PRESETS.map((p) => <button type="button" key={p} className={saved.monthly === p ? "on" : ""} onClick={() => { setCap(String(p)); if (p !== saved.monthly) save({ paid: true, monthly: p }, `Monthly cap set to ${usd(p)}`); }}>${p}</button>)}</div>
        <Button size="sm" type="submit" disabled={!capOk || typedCap === saved.monthly}>Save cap</Button>
        {!capOk && <small className="aisp-err">Between $1 and $10,000.</small>}
      </form>}

      {error && !report ? <div className="lk-load-error" role="alert"><CircleAlert size={15} aria-hidden="true" /><span>{error}</span><Button size="sm" variant="secondary" onClick={() => void load()}><RefreshCw size={13} /> Try again</Button></div>
        : !report ? <div className="aisp-meter lk-skeleton" aria-busy="true"><i /><i /></div>
          : <>
            <div className={`aisp-meter${report.blocked.high ? " stop" : report.blocked.low ? " slow" : ""}`}>
              <div className="aisp-big">
                <span className="aisp-kicker"><Gauge size={13} aria-hidden="true" /> This month{cfg.paid ? "" : " · would cost"}</span>
                <b>{usd(month)}{cfg.paid && <small> of {usd(cfg.monthly)}</small>}</b>
                <em>{report.elapsed ? `${usd(report.today)} today · on pace for ${usd(report.projected)} by month end` : "Nothing yet this month"}</em>
              </div>
              <div className="aisp-bar" role="img" aria-label={cfg.paid ? `${Math.round(pct)}% of the monthly cap used` : `${usd(month)} this month`}>
                {tasks.filter((t) => t.month > 0).map((t) => <i key={t.key} className={TONE[t.key] || "c5"} style={{ width: `${cfg.paid ? (t.month / Math.max(cfg.monthly, month)) * 100 : month ? (t.month / month) * 100 : 0}%` }} title={`${t.label} · ${usd(t.month)}`} />)}
              </div>
              <ul className="aisp-facts">
                {cfg.paid && <li><span>Today's ceiling</span><b>{usd(report.ceiling)}</b><small>what's left ÷ days left × 2</small></li>}
                <li><Search size={12} aria-hidden="true" /><span>Google searches</span><b>{report.searches.toLocaleString("en-US")}</b><small>stops at {(report.searchStop ?? report.freeSearches).toLocaleString("en-US")} — the free {report.freeSearches.toLocaleString("en-US")} are never passed</small></li>
                {report.braveCap ? <li><Search size={12} aria-hidden="true" /><span>Brave searches</span><b>{(report.brave || 0).toLocaleString("en-US")}</b><small>stops at {report.braveCap.toLocaleString("en-US")} — inside Brave's free monthly credit</small></li> : null}
                <li><span>Status</span><b>{!cfg.paid ? "Free tier" : report.blocked.high ? "Paused till tomorrow" : report.blocked.low ? "Background paused" : "Running"}</b><small>{!cfg.paid ? "Google's own daily limits apply" : report.blocked.high ? "the free AIs take over meanwhile" : report.blocked.low ? "what you do by hand still runs" : "inside today's ceiling"}</small></li>
              </ul>
            </div>

            <div className="aisp-tasks" role="table" aria-label="Spending by task">
              <div className="aisp-row head" role="row"><span role="columnheader">Task</span><span role="columnheader">Model</span><span role="columnheader">Calls</span><span role="columnheader">This month</span></div>
              {tasks.map((t) => <div key={t.key} className="aisp-row" role="row">
                <span role="cell" className="aisp-task"><i className={TONE[t.key] || "c5"} aria-hidden="true" /><b>{t.label}</b>{t.priority === "low" && <em title="Stops first when the budget runs low">background</em>}</span>
                <span role="cell" className="aisp-model"><Sparkles size={11} aria-hidden="true" /> {t.model.replace(/^gemini-/, "")}<small>${t.price.in.toFixed(2)} / ${t.price.out.toFixed(2)} per 1M</small></span>
                <span role="cell" className="aisp-num">{t.calls.toLocaleString("en-US")}</span>
                <span role="cell" className="aisp-num"><b>{usd(t.month)}</b>{t.today > 0 && <small>{usd(t.today)} today</small>}</span>
              </div>)}
            </div>
            <p className="aisp-note">Money and files (prices in an email, media kits) use the smarter Flash model; sorting and short checks use Flash-Lite, the cheapest. Background work — listening to sponsor clips, researching what brands sell, checking found brands — stops at half of today's ceiling and at 80% of the month, so what you do by hand always has room. Past the cap, Groq, Cloudflare and OpenRouter (free) take over, or the work waits and nothing is lost. Searches never cost extra: Google Search through Gemini stops before the free 5,000 a month, Brave before its free credit. Sponsor clips are read from captions first (the free helper, transcript services) — Gemini only listens to videos with no captions, 20 a day. Quick yes / no checks use Gemini's decision model only with billing on — Google may use free-tier data to train, the paid tier it doesn't — and stop at $3 a month; otherwise Cloudflare's free decision model answers them.</p>
            <button type="button" className="text-link aisp-reload" onClick={() => void load()} disabled={busy}><RefreshCw size={12} aria-hidden="true" /> {busy ? "Refreshing…" : "Refresh"}</button>
          </>}
    </>}
  </div></section>;
}
