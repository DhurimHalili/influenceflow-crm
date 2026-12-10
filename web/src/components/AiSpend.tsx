import { ArrowRight, CircleAlert, Gauge, KeyRound, RefreshCw, Search, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { keysCall, usable, useKeyStatus } from "../lib/apiKeys";
import { ClaudeSpend, type ClaudeReport } from "./ClaudeSpend";
import { readAiSpend } from "../lib/prefs";
import { hasSupabase } from "../lib/supabase";
import { Button, Modal } from "./ui";

// Settings → AI spending. Gemini on a paid plan bills per use, so the CRM keeps the bill inside a monthly cap
// you choose (owner, Nov 30 2026: "it has to last a month"). The server enforces it (_shared/aiSpend.ts): every
// Gemini answer's real cost is recorded from Google's own token counts, today's ceiling is what's left ÷ days
// left × 2, background work stops at half of it, and past the cap the free AIs take over or the work waits.

type TaskRow = { month: number; today: number; calls: number; free?: number; freeCalls?: number };
type Report = {
  cfg: { paid: boolean; monthly: number }; month: number; today: number; freeWorth?: number; keys?: { free: number; paid: boolean }; searches: number; freeSearches: number; searchStop?: number; brave?: number; braveCap?: number;
  ceiling: number; days: number; elapsed: number; projected: number; byDay: Record<string, number>;
  tasks: Record<string, TaskRow>;
  models: Record<string, { model: string; ladder?: string[]; label: string; priority: "high" | "low"; price: { in: number; out: number } }>;
  blocked: { high: boolean; low: boolean };
  claude?: ClaudeReport | null;
};

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : n < 10 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString("en-US")}`);
const PRESETS = [5, 10, 20, 50];
// One hue per task family, from the theme's chart colours.
const TONE: Record<string, string> = { guard: "c1", prices: "c1", kits: "c1", replies: "c2", followups: "c2", import: "c2", people: "c3", family: "c3", verify: "c4", brand_research: "c4", site_find: "c4", listen: "c5", decide: "c2" };

export function AiSpendSettings() {
  const data = useData();
  const { toast } = useToast();
  const cloud = hasSupabase && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(data.profile.id || "") && !data.demoSeeded;
  const saved = readAiSpend(data.profile.preferences?.ai_spend);
  const [report, setReport] = useState<Report | null>(null);
  const { status: keys } = useKeyStatus(cloud);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cap, setCap] = useState(String(saved.monthly));
  // Turning on pay-as-you-go always asks first (owner, Dec 1 2026: "not a scary warning, an are-you-sure").
  const [asking, setAsking] = useState(false);
  const [askCap, setAskCap] = useState(saved.monthly);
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
    const paidPlan = !!report.cfg.paid;
    // On "Pay as you go" the money is what the paid key spent; on the free tier, what the free key's work would cost.
    return Object.entries(report.models).map(([key, m]) => { const t = report.tasks[key] || { month: 0, today: 0, calls: 0, free: 0, freeCalls: 0 }; return { key, ...m, ...t, shown: paidPlan ? t.month : t.free || 0, shownCalls: paidPlan ? t.calls : t.freeCalls || 0 }; })
      .sort((a, b) => b.shown - a.shown || a.label.localeCompare(b.label));
  }, [report]);
  const cfg = report?.cfg || saved;
  const month = cfg.paid ? report?.month || 0 : report?.freeWorth ?? report?.month ?? 0;
  const pct = cfg.monthly ? Math.min(100, (month / cfg.monthly) * 100) : 0;

  return <section id="ai-spend" className="settings-section"><div className="settings-heading"><span><Wallet /></span><div><h2>AI spending</h2><p>What Claude and Gemini cost, task by task — each paid key inside a monthly cap, so it lasts the whole month. Rules still read first; the AI only looks when they can't.</p></div></div><div className="settings-body aisp">
    {!cloud ? <p className="lk-note">Sign in to your cloud workspace to see AI spending.</p> : <>
      <ClaudeSpend report={report?.claude} labels={Object.fromEntries(Object.entries(report?.models || {}).map(([k, m]) => [k, m.label]))} cloud={cloud} owner={!!keys?.owner} onSaved={() => void load()} />
      <div className="aisp-sub"><h3>Gemini</h3><p>Second in line — and first for anything Claude can't take right now.</p></div>
      <div className="aisp-plan" role="radiogroup" aria-label="Your Gemini plan">
        <button type="button" role="radio" aria-checked={!saved.paid} className={!saved.paid ? "on" : ""} onClick={() => saved.paid && save({ ...saved, paid: false }, "Free tier — nothing is capped by the CRM")}>
          <b>Free tier</b><small>Google limits how much you can use each day. Nothing costs money; the numbers below show what it would cost with billing on.</small>
        </button>
        <button type="button" role="radio" aria-checked={saved.paid} className={saved.paid ? "on" : ""} onClick={() => { if (!saved.paid) { setAskCap(saved.monthly); setAsking(true); } }}>
          <b>Pay as you go</b><small>Your free key works first. When it's used up, your pay-as-you-go key (a Google project with billing) steps in — never past your monthly cap. The Gemini app subscription has no API use.</small>
        </button>
      </div>

      <KeyFlow report={report} paid={saved.paid} claude={usable(keys?.rows.find((r) => r.service === "anthropic"))} />
      <p className="aisp-own"><KeyRound size={13} aria-hidden="true" /><span>Your own keys only — every member brings theirs in <Link to="/app/settings#keys">Your API keys</Link> (a free Gemini key, and a pay-as-you-go one if you want). Nobody's work runs on someone else's key, and nobody else's bill is ever touched.</span></p>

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
                <em>{cfg.paid ? (report.elapsed ? `${usd(report.today)} today · on pace for ${usd(report.projected)} by month end${report.freeWorth ? ` · your free key did ${usd(report.freeWorth)} of work` : ""}` : "Nothing yet this month") : "Your free key's work this month, priced as if billed — nothing is charged"}</em>
              </div>
              <div className="aisp-bar" role="img" aria-label={cfg.paid ? `${Math.round(pct)}% of the monthly cap used` : `${usd(month)} this month`}>
                {tasks.filter((t) => t.shown > 0).map((t) => <i key={t.key} className={TONE[t.key] || "c5"} style={{ width: `${cfg.paid ? (t.shown / Math.max(cfg.monthly, month)) * 100 : month ? (t.shown / month) * 100 : 0}%` }} title={`${t.label} · ${usd(t.shown)}`} />)}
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
                <span role="cell" className="aisp-model"><Sparkles size={11} aria-hidden="true" /> {t.model.replace(/^gemini-/, "")}<small>${t.price.in.toFixed(2)} / ${t.price.out.toFixed(2)} per 1M{t.ladder && t.ladder.length > 1 ? ` · then ${t.ladder.slice(1).map((m) => m.replace(/^gemini-/, "")).join(", ")}` : ""}</small></span>
                <span role="cell" className="aisp-num">{t.shownCalls.toLocaleString("en-US")}</span>
                <span role="cell" className="aisp-num"><b>{usd(t.shown)}</b>{cfg.paid && t.today > 0 && <small>{usd(t.today)} today</small>}{cfg.paid && (t.free || 0) > 0 && <small>+ {usd(t.free || 0)} free</small>}</span>
              </div>)}
            </div>
            <p className="aisp-note">Money and files use 3.8 Flash; when its daily allowance runs out, 3.7 then 3.6 Flash answer (each model has its own). Sorting uses Flash-Lite. Background work stops at half of today's ceiling, so what you do by hand always has room. Searches never cost extra. Sponsor clips are read from captions first — Gemini only listens to videos with none. Quick yes / no checks use Google's decision model only on your pay-as-you-go key (Google trains on free-tier data) and stop at $3 a month; otherwise Cloudflare's free decision model answers.</p>
            <button type="button" className="text-link aisp-reload" onClick={() => void load()} disabled={busy}><RefreshCw size={12} aria-hidden="true" /> {busy ? "Refreshing…" : "Refresh"}</button>
          </>}
      <Modal open={asking} onClose={() => setAsking(false)} title="Turn on pay as you go?" description="Google will bill your card for what your pay-as-you-go key uses. The CRM keeps it small and inside your cap.">
        <div className="aisp-ask">
          <ul className="aisp-ask-list">
            <li><ShieldCheck size={15} aria-hidden="true" /><span><b>Your free key always goes first.</b> The paid key only answers when the free one is out for the day. To keep Google from training on your data, switch the free Gemini keys off in AI privacy below.</span></li>
            <li><Wallet size={15} aria-hidden="true" /><span><b>Hard stop at your monthly cap.</b> Today's share is what's left ÷ days left × 2; background work stops at half of that. Past the cap, the free AIs take over or the work waits — nothing is lost.</span></li>
            <li><Search size={15} aria-hidden="true" /><span><b>Searches stay free.</b> Google Search through Gemini stops before the free 5,000 a month.</span></li>
            <li><KeyRound size={15} aria-hidden="true" /><span><b>Also set a cap at Google</b> — AI Studio → your billing project → Spend → <b>Edit spend cap</b>. Two locks are safer than one.</span></li>
          </ul>
          <div className="aisp-ask-cap" role="radiogroup" aria-label="Monthly cap">
            <span>Monthly cap</span>
            {PRESETS.map((p) => <button key={p} type="button" role="radio" aria-checked={askCap === p} className={askCap === p ? "on" : ""} onClick={() => setAskCap(p)}>${p}</button>)}
          </div>
          {report?.keys && !report.keys.paid && <p className="aisp-ask-warn"><CircleAlert size={14} aria-hidden="true" /><span>You haven't added a pay-as-you-go key yet — until you do, nothing is billed. <Link to="/app/settings#keys" onClick={() => setAsking(false)}>Add it in Your API keys</Link></span></p>}
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setAsking(false)} autoFocus>Keep the free tier</Button>
            <Button onClick={() => { setAsking(false); save({ paid: true, monthly: askCap }, `Pay as you go — capped at ${usd(askCap)} a month`); }}>Turn on · cap {usd(askCap)}/month</Button>
          </div>
        </div>
      </Modal>
    </>}
  </div></section>;
}

/** How a piece of AI work picks its key: Claude (inside its cap) → Gemini free key model by model → Gemini paid key (Pay as you go only) → free AIs. */
function KeyFlow({ report, paid, claude }: { report: Report | null; paid: boolean; claude: boolean }) {
  const ladder = report?.models?.prices?.ladder || ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash"];
  const free = report?.keys?.free ?? null;
  const hasPaid = !!report?.keys?.paid;
  const short = (m: string) => m.replace(/^gemini-/, "").replace(/-flash/, " Flash").replace(/-lite/, " Lite");
  return <ol className="aisp-flow" aria-label="Which key answers, in order">
    <li className={claude ? "" : "off"}><span className="aisp-flow-n">1</span><div><b>Claude</b><small>{claude ? "Haiku 5.5 · inside its own cap above" : "No Claude key — skipped"}</small></div></li>
    <ArrowRight className="aisp-flow-arrow" size={14} aria-hidden="true" />
    <li className={free === 0 ? "off" : ""}><span className="aisp-flow-n">2</span><div><b>Gemini free key</b><small>{free === null ? "…" : free ? `${ladder.map(short).join(" → ")} · each model has its own daily allowance` : "No free key yet"}</small></div></li>
    <ArrowRight className="aisp-flow-arrow" size={14} aria-hidden="true" />
    <li className={!paid || !hasPaid ? "off" : "paid"}><span className="aisp-flow-n">3</span><div><b>Gemini pay-as-you-go</b><small>{!paid ? "Off — Free tier plan" : hasPaid ? "Only when the free key is out · inside your cap" : "Not added yet — nothing billed"}</small></div></li>
    <ArrowRight className="aisp-flow-arrow" size={14} aria-hidden="true" />
    <li><span className="aisp-flow-n">4</span><div><b>Free AIs</b><small>Groq · Cloudflare · OpenRouter — or the work waits</small></div></li>
  </ol>;
}
