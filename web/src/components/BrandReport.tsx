// Brand deals, read like an agency reads them (owner, Nov 30 2026): how many got interested, how fast each
// stage moves, why deals die (in their words), what the won ones had in common, who at a brand answers,
// and the deals going cold. Reports → Brands shows it all; the Dashboard shows the pulse.
import { ArrowRight, CircleCheck, Clock3, Flame, HandCoins, Handshake, Inbox, Reply, Send, Sparkles, ThumbsDown, TrendingDown, Trophy, Users } from "lucide-react";
import { Fragment, useMemo, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { brandInsights, type BrandInsights, type Named, type ReasonLine, type Traits } from "../lib/brandInsights";
import { BRAND_LABELS } from "../types";
import { money } from "../lib/utils";
import { useStatsData } from "../hooks/useStatsData";

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const days = (d: number | null) => (d === null ? "—" : d < 1 ? "same day" : `${d} day${d === 1 ? "" : "s"}`);
const names = (list: Named[], max = 3) => (list.length ? `${list.slice(0, max).map((n) => n.name).join(", ")}${list.length > max ? ` +${list.length - max}` : ""}` : "");
/** Brands list link that opens on one stage (BrandsPage reads ?stage=). */
const stageLink = (stage: string) => `/app/brands?stage=${stage}`;

function useInsights(from: number, to = Date.now()) {
  const data = useData();
  // History counts archived brands and the ghosts of deleted ones (lib/ghosts.ts); "now" stays live-only.
  const hist = useStatsData();
  return useMemo(() => brandInsights({ brands: hist.brands, contacts: data.contacts, events: data.emailEvents || [], activities: hist.activities, campaigns: hist.campaigns, from, to }),
    // `to` moves every render; the day is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hist, data.contacts, data.emailEvents, from, Math.floor(to / 3600000)]);
}

/** A brand you deleted still counts, but has no page: its name without a link. */
function BrandName({ id, name, bold }: { id: string; name: string; bold?: boolean }) {
  const hist = useStatsData();
  if (hist.gone.has(id)) return <span className="gone-name" title="Deleted — still counted in your numbers">{bold ? <b>{name}</b> : name}</span>;
  return <Link to={`/app/brands/${id}`}>{bold ? <b>{name}</b> : name}</Link>;
}

function Reasons({ lines, total, tone }: { lines: ReasonLine[]; total: number; tone: "no" | "lost" }) {
  if (!lines.length) return <p className="br-empty">{tone === "no" ? "Nobody said no in this period." : "No deal was lost in this period."}</p>;
  return <ul className="br-reasons">{lines.map((l) => <li key={l.key}>
    <span className="br-r-top"><b>{l.label}</b><em>{l.count}</em></span>
    <i className={`br-bar tone-${tone}`}><span style={{ width: `${Math.max(6, pct(l.count, total))}%` }} /></i>
    <small>{l.brands.slice(0, 4).map((b, i) => <span key={b.id}>{i ? ", " : ""}<BrandName id={b.id} name={b.name} /></span>)}{l.brands.length > 4 ? ` +${l.brands.length - 4}` : ""}</small>
  </li>)}</ul>;
}

function TraitRow({ label, won, lost, open, unit, better }: { label: string; won: number | null; lost: number | null; open: number | null; unit: string; better: "more" | "less" }) {
  const show = (v: number | null) => (v === null ? "—" : `${v}${unit}`);
  const edge = won !== null && lost !== null && won !== lost ? (better === "more" ? won > lost : won < lost) : null;
  return <tr><th scope="row">{label}</th><td className={edge === true ? "win" : ""}>{show(won)}</td><td>{show(lost)}</td><td>{show(open)}</td></tr>;
}

/** Reports → Brands: the whole brand story for the chosen period. */
export function BrandDealsReport({ from, scoped }: { from: number; scoped?: boolean }) {
  const r = useInsights(from);
  const p = r.period;
  const road: { key: string; label: string; icon: typeof Send; n: number; list: Named[]; speed: number | null }[] = [
    { key: "contacted", label: "Contacted", icon: Send, n: p.contacted.length, list: p.contacted, speed: null },
    { key: "replied", label: "Replied", icon: Reply, n: p.replied.length, list: p.replied, speed: r.speed.toReply },
    { key: "interested", label: "Interested", icon: Sparkles, n: p.interested.length, list: p.interested, speed: r.speed.toInterest },
    { key: "negotiating", label: "Negotiating", icon: HandCoins, n: p.negotiating.length, list: p.negotiating, speed: r.speed.toNegotiate },
    { key: "signed", label: "Deal signed", icon: Handshake, n: p.signed.length, list: p.signed, speed: r.speed.toSign },
  ];
  const won = r.wins.reduce((s, w) => s + w.value, 0);
  const answers = r.answers;
  const answerTotal = answers.interested + answers.redirect + answers.away + answers.noBrand + answers.noPerson + answers.plain;
  const answerParts = [
    { key: "interested", label: "Interested", n: answers.interested },
    { key: "plain", label: "Plain reply", n: answers.plain },
    { key: "redirect", label: "Pointed you elsewhere", n: answers.redirect },
    { key: "away", label: "Out of office", n: answers.away },
    { key: "noPerson", label: "One person said no", n: answers.noPerson },
    { key: "noBrand", label: "The brand said no", n: answers.noBrand },
  ].filter((a) => a.n > 0);
  const bestRole = r.whoAnswers.filter((w) => w.replies >= 2).sort((a, b) => pct(b.interested, b.replies) - pct(a.interested, a.replies))[0];
  const lostTotal = r.lostWhy.reduce((s, l) => s + l.count, 0), noTotal = r.notInterestedWhy.reduce((s, l) => s + l.count, 0);
  const t = r.traits;
  const tip = traitTip(t);

  return <section className="brand-report" aria-label="Brand deals">
    {scoped && <p className="br-scope">Brand deals below count every mailbox.</p>}
    <div className="br-pulse">
      <Link to={stageLink("interested")} className="br-tile tone-int"><Sparkles size={16} aria-hidden="true" /><b>{p.interested.length}</b><span>Got interested</span><small>{names(p.interested) || "none in this period"}</small></Link>
      <Link to={stageLink("negotiating")} className="br-tile tone-neg"><HandCoins size={16} aria-hidden="true" /><b>{r.now.negotiating}</b><span>Negotiating now</span><small>{r.now.interested} more interested</small></Link>
      <Link to={stageLink("signed")} className="br-tile tone-won"><Trophy size={16} aria-hidden="true" /><b>{p.signed.length}</b><span>Deals signed</span><small>{won ? `${money(won)} agreed` : names(p.signed) || "none in this period"}</small></Link>
      <Link to={stageLink("interested")} className="br-tile tone-zone"><Flame size={16} aria-hidden="true" /><b>{r.now.dealValue ? money(r.now.dealValue) : r.now.interested + r.now.negotiating}</b><span>In the deal zone</span><small>{r.now.dealValue ? `budget or deal value of ${r.now.dealValued} of ${r.now.interested + r.now.negotiating} brands` : "brands interested or negotiating — add budgets to see the value"}</small></Link>
    </div>

    <div className="dash-panel br-road-panel">
      <div className="panel-heading"><div><span>Brand road · this period</span><h2>How far they got, and how fast</h2></div></div>
      <ol className="br-road">{road.map((s, i) => {
        const prev = road[i - 1];
        const share = prev && prev.n > 0 && s.n <= prev.n ? `${pct(s.n, prev.n)}% of ${prev.label.toLowerCase()}` : "";
        const speed = s.speed === null ? "" : s.speed < 1 ? "same day" : `~${days(s.speed)}`;
        return <Fragment key={s.key}>
          {prev && <li className={`br-link${speed ? "" : " none"}`} aria-hidden="true" title={speed ? `Median time from ${prev.label} to ${s.label}, over every brand that made that step` : `Not enough brands made this step yet`}><span>{speed || "—"}</span><i /></li>}
          <li className={`br-stop stop-${s.key}`} title={names(s.list, 8) || undefined}>
            <span className="br-stop-top"><s.icon size={14} aria-hidden="true" /><small>{s.label}</small></span>
            <b>{s.n}</b>
            <em>{i === 0 ? "first emails in this period" : share || (prev && prev.n === 0 ? "none before it yet" : "reached in this period")}</em>
            {prev && speed && <span className="sr-only">Typical time from {prev.label}: {speed}.</span>}
          </li>
        </Fragment>;
      })}</ol>
      <p className="br-note">Counted by the day each brand reached the stage. The days between stages are the median over every brand that made that step.</p>
    </div>

    <div className="br-grid">
      <div className="dash-panel"><div className="panel-heading"><div><span>Before any interest</span><h2>Why brands said no</h2></div><ThumbsDown size={16} aria-hidden="true" /></div>
        <Reasons lines={r.notInterestedWhy} total={noTotal} tone="no" />
        <p className="br-note">Read from their own words. A brand you closed by hand counts with the reason you picked.</p>
      </div>
      <div className="dash-panel"><div className="panel-heading"><div><span>After they were interested</span><h2>Why deals were lost</h2></div><TrendingDown size={16} aria-hidden="true" /></div>
        <Reasons lines={r.lostWhy} total={lostTotal} tone="lost" />
        {r.droppedAfter.length > 0 && <div className="br-chips" aria-label="Where lost deals stopped">{r.droppedAfter.map((d) => <span key={d.stage}>Stopped at {BRAND_LABELS[d.stage as never] || d.stage} <b>{d.count}</b></span>)}</div>}
      </div>
    </div>

    <div className="br-grid">
      <div className="dash-panel"><div className="panel-heading"><div><span>What wins</span><h2>Won vs lost vs still open</h2></div><Trophy size={16} aria-hidden="true" /></div>
        <table className="br-traits"><thead><tr><th /><th>Won ({t.won.brands})</th><th>Lost ({t.lost.brands})</th><th>Open ({t.open.brands})</th></tr></thead><tbody>
          <TraitRow label="People emailed at the brand" won={t.won.people} lost={t.lost.people} open={t.open.people} unit="" better="more" />
          <TraitRow label="Follow-ups before the first answer" won={t.won.nudges} lost={t.lost.nudges} open={t.open.nudges} unit="" better="less" />
          <TraitRow label="Days from first email to the end" won={t.won.days} lost={t.lost.days} open={t.open.days} unit="d" better="less" />
        </tbody></table>
        <p className="br-note">{tip}</p>
        {r.wins.length > 0 && <ul className="br-wins">{r.wins.map((w) => <li key={w.id}><CircleCheck size={15} aria-hidden="true" /><span><BrandName id={w.id} name={w.name} bold /><small>{[w.value ? money(w.value) : "", w.days !== null ? `${days(w.days)} to sign` : "", w.people ? `${w.people} ${w.people === 1 ? "person" : "people"} emailed` : "", w.firstFrom ? `first answer from ${w.firstFrom}` : ""].filter(Boolean).join(" · ")}</small></span></li>)}</ul>}
      </div>
      <div className="dash-panel"><div className="panel-heading"><div><span>Who answers</span><h2>The people behind the replies</h2></div><Users size={16} aria-hidden="true" /></div>
        {r.whoAnswers.length ? <ul className="br-roles">{r.whoAnswers.map((w) => <li key={w.role}>
          <span className="br-r-top"><b>{w.role}</b><em>{w.replies} {w.replies === 1 ? "reply" : "replies"}</em></span>
          <i className="br-split" style={{ "--yes": `${pct(w.interested, w.replies)}%`, "--no": `${pct(w.said_no, w.replies)}%` } as CSSProperties}><span className="yes" /><span className="no" /></i>
          <small>{pct(w.interested, w.replies)}% interested · {pct(w.said_no, w.replies)}% said no</small>
        </li>)}</ul> : <p className="br-empty">No brand answered in this period yet.</p>}
        {bestRole && <p className="br-note"><b>{bestRole.role}</b> say yes most often ({pct(bestRole.interested, bestRole.replies)}% of their replies). Write to them first.</p>}
      </div>
    </div>

    <div className="br-grid">
      <div className="dash-panel"><div className="panel-heading"><div><span>Their answers</span><h2>How brands answer</h2></div><Inbox size={16} aria-hidden="true" /></div>
        {answerTotal ? <>
          <div className="br-stack" role="img" aria-label={answerParts.map((a) => `${a.label} ${a.n}`).join(", ")}>{answerParts.map((a) => <span key={a.key} className={`k-${a.key}`} style={{ flexGrow: a.n }} />)}</div>
          <ul className="br-legend">{answerParts.map((a) => <li key={a.key}><i className={`k-${a.key}`} aria-hidden="true" />{a.label}<b>{a.n}</b><em>{pct(a.n, answerTotal)}%</em></li>)}</ul>
        </> : <p className="br-empty">No brand answers in this period yet.</p>}
      </div>
      <div className="dash-panel"><div className="panel-heading"><div><span>Going cold</span><h2>Stalled deals</h2></div><Clock3 size={16} aria-hidden="true" /></div>
        {r.now.stalled.length ? <ul className="br-stalled">{r.now.stalled.slice(0, 8).map((s) => <li key={s.id}><Link to={`/app/brands/${s.id}`}><b>{s.name}</b><small>{BRAND_LABELS[s.status as never]} for {s.days} days</small><ArrowRight size={14} aria-hidden="true" /></Link></li>)}</ul> : <p className="br-empty">No deal has been sitting for 10+ days. Good.</p>}
        {r.now.stalled.length > 8 && <Link className="br-more" to={stageLink("stalled")}>See all {r.now.stalled.length}</Link>}
      </div>
    </div>
  </section>;
}

/** One line on what the won brands did differently — only when there's something to say. */
function traitTip(t: { won: Traits; lost: Traits }) {
  if (!t.won.brands) return "Once a brand signs, this shows what the won ones had in common.";
  if ([t.won.people, t.won.nudges, t.won.days].every((v) => v === null)) return "Not enough Gmail history on the won brands yet to compare them.";
  const bits: string[] = [];
  if (t.won.people !== null && t.lost.people !== null && t.won.people > t.lost.people) bits.push(`you wrote to more people there (${t.won.people} vs ${t.lost.people})`);
  if (t.won.nudges !== null && t.lost.nudges !== null && t.won.nudges !== t.lost.nudges) bits.push(t.won.nudges > t.lost.nudges ? `they needed more follow-ups (${t.won.nudges} vs ${t.lost.nudges}) — keep following up` : `they answered sooner (${t.won.nudges} vs ${t.lost.nudges} follow-ups)`);
  if (t.won.days !== null && t.lost.days !== null && t.won.days !== t.lost.days) bits.push(`${t.won.days < t.lost.days ? "they moved faster" : "they took longer"} (${t.won.days} vs ${t.lost.days} days)`);
  return bits.length ? `With the brands you won, ${bits.join("; ")}.` : "Won and lost brands look alike so far — more deals will tell them apart.";
}

/** Dashboard: the brand deals at a glance (last 30 days + right now). */
export function BrandPulse() {
  const data = useData();
  const from = useMemo(() => Date.now() - 30 * 86400000, []);
  const r: BrandInsights = useInsights(from);
  if (!data.brands.some((b) => !b.archived_at && b.pipeline_status !== "new")) return null;
  const topLost = [...r.lostWhy, ...r.notInterestedWhy].sort((a, b) => b.count - a.count)[0];
  const closed = r.period.lost.length + r.period.notInterested.length;
  const won = r.wins.reduce((s, w) => s + w.value, 0);
  return <section className="dash-panel brand-pulse" aria-label="Brand deals">
    <div className="panel-heading"><div><span>Brands · last 30 days</span><h2>Brand deals</h2></div><Link to="/app/reports?who=brand">Full report <ArrowRight size={14} /></Link></div>
    <div className="bp-row">
      <Link to={stageLink("interested")}><Sparkles size={15} aria-hidden="true" /><b>{r.period.interested.length}</b><span>got interested</span></Link>
      <Link to={stageLink("negotiating")}><HandCoins size={15} aria-hidden="true" /><b>{r.now.negotiating}</b><span>negotiating now</span></Link>
      <Link to={stageLink("signed")}><Trophy size={15} aria-hidden="true" /><b>{r.period.signed.length}</b><span>{won ? `signed · ${money(won)}` : "signed"}</span></Link>
      <Link to={stageLink("stalled")} className={r.now.stalled.length ? "warn" : ""}><Clock3 size={15} aria-hidden="true" /><b>{r.now.stalled.length}</b><span>stalled 10+ days</span></Link>
      <Link to={stageLink("denied")} className={closed ? "bad" : ""}><TrendingDown size={15} aria-hidden="true" /><b>{closed}</b><span>{topLost && !["unknown", "said_no"].includes(topLost.key) ? `closed · mostly ${topLost.label.toLowerCase()}` : "closed"}</span></Link>
    </div>
  </section>;
}
