import { Brain, Gauge, KeyRound, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { usable, useKeyStatus } from "../lib/apiKeys";
import { readAiClaude } from "../lib/prefs";
import { Button } from "./ui";

// Settings → AI spending → Claude (owner, Dec 10 2026: "Haiku number 1 … stay within $10 a month even with 5 users").
// Claude is paid per use, so it always runs inside a monthly cap (default $10) that the server enforces
// (_shared/aiSpend.ts claudeGate): today's share = what's left ÷ days left × 2, background checks stop at half of it,
// and past the cap Gemini and the free AIs answer. The owner's key is shared with members who have none (on by
// default) and their use counts against the owner's cap; a member with their own key has their own cap.

export type ClaudeReport = {
  cfg: { monthly: number; share: boolean }; shared: boolean; month: number; today: number; days: number; elapsed: number;
  ceiling: number; projected: number; tasks: Record<string, { month: number; today: number; calls: number }>;
  team: Record<string, { month: number; calls: number }>; mine: { month: number; calls: number } | null;
  names?: Record<string, string>; blocked: { high: boolean; low: boolean };
};

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : n < 10 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString("en-US")}`);
const PRESETS = [5, 10, 20, 50];

export function ClaudeSpend({ report, labels, cloud, owner, onSaved }: { report: ClaudeReport | null | undefined; labels: Record<string, string>; cloud: boolean; owner: boolean; onSaved: () => void }) {
  const data = useData();
  const { toast } = useToast();
  const { status } = useKeyStatus(cloud);
  const row = status?.rows.find((r) => r.service === "anthropic");
  const saved = readAiClaude(data.profile.preferences?.ai_claude);
  const [cap, setCap] = useState(String(saved.monthly));
  useEffect(() => setCap(String(saved.monthly)), [saved.monthly]);
  const typed = Math.round(Number(cap) * 100) / 100;
  const capOk = Number.isFinite(typed) && typed >= 1 && typed <= 10_000;

  const save = (next: { monthly: number; share: boolean }, msg: string) => {
    const before = data.profile.preferences?.ai_claude;
    data.updateProfile({ preferences: { ...data.profile.preferences, ai_claude: readAiClaude(next) } });
    toast(msg, "success", { label: "Undo", run: () => data.updateProfile({ preferences: { ...data.profile.preferences, ai_claude: readAiClaude(before) } }) });
    // The server reads the new setting within a minute; refresh the numbers shortly after.
    window.setTimeout(onSaved, 1500);
  };

  const team = !!row && !row.keys.some((k) => k.status !== "refused") && !!row.claude?.team;
  const has = usable(row);
  // On the team key, the cap and the month are the owner's: your own cap setting doesn't apply.
  const cfg = report?.cfg || saved;
  const month = report?.month || 0;
  const pct = cfg.monthly ? Math.min(100, (month / cfg.monthly) * 100) : 0;
  const tasks = Object.entries(report?.tasks || {}).filter(([, t]) => t.calls > 0).sort((a, b) => b[1].month - a[1].month);
  const people = Object.entries(report?.team || {}).sort((a, b) => b[1].month - a[1].month);
  const state = !report ? "" : report.blocked.high ? "stop" : report.blocked.low ? "slow" : "";

  return <div className="clsp" aria-labelledby="clsp-title">
    <div className="clsp-head">
      <span className="clsp-mark" aria-hidden="true"><Brain size={17} /></span>
      <div><h3 id="clsp-title">Claude · the main brain</h3><p>Reads first: prices, replies, media kits, and the double-check before a rule-read price moves a creator to Roster. Haiku 5.5 — about a tenth of a cent per email.</p></div>
    </div>

    {!row ? null : !has ? <p className="aisp-own"><KeyRound size={13} aria-hidden="true" /><span>No Claude key yet — Gemini reads first meanwhile. {owner ? "Add your Anthropic key in " : "Add your own key in "}<Link to="/app/settings#keys">Your API keys</Link>{owner ? "; members without their own use it, inside the cap below." : "."}</span></p>
      : <>
        <div className={`aisp-meter${state ? ` ${state}` : ""}`}>
          <div className="aisp-big">
            <span className="aisp-kicker"><Gauge size={13} aria-hidden="true" /> This month{team ? " · team key" : ""}</span>
            <b>{usd(month)}<small> of {usd(cfg.monthly)}</small></b>
            <em>{!report ? "…" : team ? `The owner's key and cap · you used ${usd(report.mine?.month || 0)} of it (${(report.mine?.calls || 0).toLocaleString("en-US")} answers)` : report.elapsed ? `${usd(report.today)} today · on pace for ${usd(report.projected)} by month end` : "Nothing yet this month"}</em>
          </div>
          <div className="aisp-bar" role="img" aria-label={`${Math.round(pct)}% of the monthly Claude cap used`}><i className="c1" style={{ width: `${pct}%` }} /></div>
          {report && <ul className="aisp-facts">
            <li><span>Today's ceiling</span><b>{usd(report.ceiling)}</b><small>what's left ÷ days left × 2</small></li>
            <li><span>Status</span><b>{report.blocked.high ? "Paused till tomorrow" : report.blocked.low ? "Background paused" : "Running"}</b><small>{report.blocked.high ? (month >= cfg.monthly ? "cap reached — Gemini answers until the 1st" : "today's share used — Gemini answers meanwhile") : report.blocked.low ? "prices and replies still run" : "inside today's share"}</small></li>
            {row?.claude?.health && row.claude.health !== "ok" && <li><span>Key</span><b>{row.claude.health === "credits" ? "Out of credits" : row.claude.health === "rate" ? "Rate limited" : row.claude.health === "model" ? "Model not open" : "Refused"}</b><small>see Your API keys · Gemini answers meanwhile</small></li>}
          </ul>}
        </div>

        {!team && <form className="aisp-cap" onSubmit={(e) => { e.preventDefault(); if (capOk && typed !== saved.monthly) save({ ...saved, monthly: typed }, `Claude cap set to ${usd(typed)} a month`); }}>
          <label htmlFor="clsp-cap">Claude monthly cap</label>
          <span className="money-input"><span>$</span><input id="clsp-cap" type="number" min={1} max={10000} step="any" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} aria-invalid={!capOk} /></span>
          <div className="aisp-presets">{PRESETS.map((p) => <button type="button" key={p} className={saved.monthly === p ? "on" : ""} aria-pressed={saved.monthly === p} onClick={() => { setCap(String(p)); if (p !== saved.monthly) save({ ...saved, monthly: p }, `Claude cap set to ${usd(p)} a month`); }}>${p}/mo</button>)}</div>
          <Button size="sm" type="submit" disabled={!capOk || typed === saved.monthly}>Save Claude cap</Button>
          {!capOk && <small className="aisp-err">Between $1 and $10,000.</small>}
        </form>}

        {tasks.length > 0 && <div className="aisp-tasks" role="table" aria-label="Claude spending by task">
          <div className="aisp-row clsp-row head" role="row"><span role="columnheader">Task</span><span role="columnheader">Answers</span><span role="columnheader">This month</span></div>
          {tasks.map(([key, t]) => <div key={key} className="aisp-row clsp-row" role="row">
            <span role="cell" className="aisp-task"><i className="c1" aria-hidden="true" /><b>{labels[key] || key}</b></span>
            <span role="cell" className="aisp-num">{t.calls.toLocaleString("en-US")}</span>
            <span role="cell" className="aisp-num"><b>{usd(t.month)}</b>{t.today > 0 && <small>{usd(t.today)} today</small>}</span>
          </div>)}
        </div>}
      </>}

    {owner && <label className={`toggle-row clsp-share${saved.share ? "" : " off"}`}>
      <span><strong><Users size={13} aria-hidden="true" /> Share my Claude key with the team</strong>
        <small>{saved.share ? "Members without their own Anthropic key use yours; their use counts toward your cap above. A member who adds their own key pays for it." : "Off — members only use Claude with their own key; everyone else reads with Gemini and the free AIs."}</small></span>
      <input type="checkbox" role="switch" checked={saved.share} onChange={(e) => save({ ...saved, share: e.target.checked }, e.target.checked ? "Your Claude key is shared with the team (within a minute)" : "Claude key no longer shared — members use their own (within a minute)")} aria-label={`Share my Claude key with the team: ${saved.share ? "on" : "off"}`} />
    </label>}
    {owner && people.length > 0 && <p className="clsp-team-head" id="clsp-team-head">Members on your key this month</p>}
    {owner && people.length > 0 && <ul className="clsp-team" aria-labelledby="clsp-team-head">
      {people.map(([id, t]) => <li key={id}><span title={report?.names?.[id] || undefined}>{report?.names?.[id] || "A member"}</span><b>{usd(t.month)}</b><small>{t.calls.toLocaleString("en-US")} answers</small></li>)}
    </ul>}
  </div>;
}
