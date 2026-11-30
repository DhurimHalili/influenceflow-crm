// A brand's road, drawn twice (owner's rule, Nov 30 2026 — "for brands there is no roster"):
//  - RoadStrip: the Brands list's pipeline at a glance, each stage a tap-to-filter tile, the deal stages
//    (Interested → Deal signed) inside a "deal zone", and the exits (No reply, Not interested, Lost, Stalled).
//  - BrandJourney: on the brand's profile, where they are, when they got to each stage, how long
//    they've sat in this one, and the one move that takes them forward.
import { ArrowRight, CircleDashed, Clock3, HandCoins, Handshake, Inbox, Mail, MailX, Reply, RotateCcw, Send, Sparkles, ThumbsDown, Users, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useMatch } from "../contexts/MatchContext";
import { useToast } from "../contexts/ToastContext";
import { BRAND_ROAD, BRAND_STAGE, brandRank, closedLabel, daysBetween, inDeal, journeys, stalled, type BrandJourney } from "../lib/brandStages";
import { shared } from "../lib/shared";
import { dateLabel, lossReasonLabel } from "../lib/utils";
import { BRAND_LABELS, type Brand, type EntityStatus } from "../types";

const journeysOf = shared(journeys);
/** Every brand's journey, worked out once for the whole app (not per row). */
export function useBrandJourneys() {
  const data = useData();
  return journeysOf(data.brands, data.activities);
}

const ICON: Record<string, LucideIcon> = { new: CircleDashed, contacted: Send, replied: Reply, interested: Sparkles, pitched: Users, negotiating: HandCoins, signed: Handshake };
const SHORT: Record<string, string> = { new: "New", contacted: "Contacted", replied: "Replied", interested: "Interested", pitched: "Creators sent", negotiating: "Negotiating", signed: "Deal signed" };

/** The status filter values the strip sets beyond plain statuses. */
export type RoadPick = EntityStatus | "all" | "lost" | "not_interested" | "stalled";

/** Does a brand pass the strip's pick? */
export function roadMatches(pick: string, brand: Pick<Brand, "pipeline_status">, j: BrandJourney | undefined, now: number) {
  if (pick === "all") return true;
  if (pick === "lost") return brand.pipeline_status === "denied" && j?.closed?.kind === "lost";
  if (pick === "not_interested") return brand.pipeline_status === "denied" && j?.closed?.kind !== "lost";
  if (pick === "stalled") return !!j && stalled(brand.pipeline_status, j.since, now);
  return brand.pipeline_status === pick;
}

/** The Brands list's road: counts per stage, tap a stage to see those brands, tap again to see all. */
export function RoadStrip({ brands, pick, onPick }: { brands: Brand[]; pick: string; onPick: (p: RoadPick) => void }) {
  const all = useBrandJourneys();
  const now = Date.now();
  const count = (p: RoadPick) => brands.filter((b) => roadMatches(p, b, all.get(b.id), now)).length;
  const counts = new Map(BRAND_ROAD.map((s) => [s, count(s)]));
  const max = Math.max(1, ...counts.values());
  const exits: { key: RoadPick; label: string; icon: LucideIcon; tone: string; title: string }[] = [
    { key: "inbound", label: "Came to you", icon: Inbox, tone: "inbound", title: "Inbound: they reached out to you first" },
    { key: "no_reply", label: "No reply", icon: MailX, tone: "quiet", title: "No answer after your follow-ups" },
    { key: "stalled", label: "Stalled", icon: Clock3, tone: "stall", title: "Interested, creators sent or negotiating, and nothing moved for 10+ days" },
    { key: "not_interested", label: "Not interested", icon: ThumbsDown, tone: "no", title: "Said no before they were ever interested" },
    { key: "lost", label: "Lost", icon: RotateCcw, tone: "lost", title: "Were interested, then it fell through" },
  ];
  const tap = (p: RoadPick) => onPick(pick === p ? "all" : p);
  return <nav className="road-strip" aria-label="Brand pipeline">
    <ol className="road-lane">
      {BRAND_ROAD.map((s, i) => {
        const Icon = ICON[s];
        const n = counts.get(s) || 0;
        const deal = brandRank(s) >= 3;
        return <li key={s} className={`road-stop road-${s}${deal ? " in-deal" : ""}${i === 3 ? " deal-start" : ""}${i === BRAND_ROAD.length - 1 ? " deal-end" : ""}`}>
          <button type="button" className={pick === s ? "on" : ""} onClick={() => tap(s)} aria-pressed={pick === s} title={BRAND_STAGE[s].what}>
            <span className="rs-top"><Icon size={13} aria-hidden="true" /><em>{SHORT[s]}</em></span>
            <b>{n}</b>
            <i className="rs-bar" style={{ "--w": `${n ? Math.max(6, Math.sqrt(n / max) * 100) : 0}%` } as CSSProperties} />
          </button>
        </li>;
      })}
    </ol>
    <div className="road-exits" role="group" aria-label="Off the road">
      {exits.map((e) => { const n = count(e.key); if (!n && pick !== e.key) return null; const Icon = e.icon; return <button key={e.key} type="button" className={`road-exit tone-${e.tone}${pick === e.key ? " on" : ""}`} onClick={() => tap(e.key)} aria-pressed={pick === e.key} title={e.title}><Icon size={13} aria-hidden="true" />{e.label}<b>{n}</b></button>; })}
    </div>
  </nav>;
}

/** Where a status sits on the drawn road (Inbound and No reply sit on Contacted). */
const spot = (s: EntityStatus) => (s === "inbound" || s === "no_reply" ? "contacted" : s === "roster" ? "signed" : s);

/** The brand's journey on its profile: the road, the dates, the time in this stage, and the next move. */
export function BrandJourney({ brand }: { brand: Brand }) {
  const data = useData();
  const { toast } = useToast();
  const match = useMatch();
  const j = useBrandJourneys().get(brand.id);
  if (!j) return null;
  const now = Date.now();
  const status = brand.pipeline_status;
  const closed = status === "denied";
  const here = closed ? spot(j.closed?.after || "new") : spot(status);
  const hereRank = brandRank(here);
  const days = daysBetween(j.since, now);
  const late = stalled(status, j.since, now);
  const pitched = match.pitches.filter((p) => p.brand_id === brand.id);
  const pitchedNames = pitched.map((p) => data.creators.find((c) => c.id === p.creator_id)?.name).filter(Boolean) as string[];
  const campaign = data.campaigns.find((c) => c.brand_id === brand.id && !c.archived_at);
  const move = (to: EntityStatus, how = "") => {
    if (to === status) return;
    const from = status;
    data.updateBrand(brand.id, { pipeline_status: to });
    toast(`${brand.name}: ${how || BRAND_LABELS[to]}`, "success", { label: "Undo", run: () => data.updateBrand(brand.id, { pipeline_status: from }) });
  };
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const title = closed ? closedLabel(j) : status === "inbound" ? "Came to you" : BRAND_LABELS[status];
  const what = closed ? (j.closed?.kind === "lost" ? `Fell through after ${BRAND_LABELS[j.closed.after]}` : j.closed?.after && j.closed.after !== "new" ? `Said no after ${BRAND_LABELS[j.closed.after]}` : "Closed before it started") : BRAND_STAGE[status]?.what || "";
  // The one move that takes them forward, and a second when there's a real choice.
  const btn = (children: ReactNode, onClick: () => void, ghost = false) => <button type="button" className={`btn btn-sm ${ghost ? "btn-ghost" : "btn-primary"}`} onClick={onClick}>{children}</button>;
  const next = (() => {
    switch (status) {
      case "new": return btn(<><Mail size={14} /> Write the first email</>, () => goTo("people"));
      case "inbound": return btn(<><Reply size={14} /> Answer them</>, () => goTo("people"));
      case "contacted": case "no_reply": return <>{btn(<><Send size={14} /> See who to follow up</>, () => goTo("people"))}{btn(<>They replied</>, () => move("replied", "they replied"), true)}</>;
      case "replied": return <>{btn(<><Sparkles size={14} /> They're interested</>, () => move("interested", "interested — send them creators"))}{btn(<>Not interested</>, () => move("denied"), true)}</>;
      case "interested": return <>{btn(<><Users size={14} /> Pick creators to send</>, () => goTo("match"))}{btn(<>I sent creators</>, () => move("pitched", "creators sent"), true)}</>;
      case "pitched": return <>{btn(<><HandCoins size={14} /> They're talking price</>, () => move("negotiating", "talking price"))}{btn(<>Send more creators</>, () => goTo("match"), true)}</>;
      case "negotiating": return <>{btn(<><Handshake size={14} /> Deal signed</>, () => move("signed", "deal signed"))}<Link className="btn btn-sm btn-ghost" to={`/app/campaigns?new=1&brand=${brand.id}`}>Draft the campaign</Link></>;
      case "signed": return campaign ? <Link className="btn btn-sm btn-primary" to={`/app/campaigns?id=${campaign.id}`}><ArrowRight size={14} /> Open the campaign</Link> : <Link className="btn btn-sm btn-primary" to={`/app/campaigns?new=1&brand=${brand.id}`}><ArrowRight size={14} /> Start the campaign</Link>;
      case "denied": return <>{btn(<><RotateCcw size={14} /> Reopen{j.closed?.after && j.closed.after !== "new" ? ` at ${BRAND_LABELS[j.closed.after]}` : ""}</>, () => move(j.closed?.after && j.closed.after !== "new" ? j.closed.after : "contacted", "reopened"))}{brand.lost_at && btn(<>{brand.lost_reason ? `Why: ${lossReasonLabel(brand.lost_reason)}` : "Add why"}</>, () => data.reviewLoss("brand", brand.id), true)}</>;
      default: return null;
    }
  })();
  return <section className={`detail-section brand-journey${closed ? " is-closed" : ""}${j.closed?.kind === "lost" ? " is-lost" : ""}`} aria-label="Deal road">
    <div className="bj-head">
      <div><span>Deal road</span><h2><i className={`bj-dot status-${closed && j.closed?.kind === "lost" ? "lost" : status}`} aria-hidden="true" />{title}</h2><p>{what}{!closed && status !== "new" && <> · <b>{days === 0 ? "since today" : `${days} day${days === 1 ? "" : "s"} here`}</b></>}</p></div>
      {late && <p className="bj-stall" role="status"><Clock3 size={14} /> Nothing moved for {days} days — nudge them</p>}
    </div>
    <ol className="bj-track" style={{ "--done-n": Math.max(0, hereRank / (BRAND_ROAD.length - 1)) } as CSSProperties}>
      {BRAND_ROAD.map((s) => {
        const r = brandRank(s);
        const state = s === here ? (closed ? "ended" : "current") : r < hereRank ? "passed" : "ahead";
        const Icon = ICON[s];
        const at = j.reached.get(s) || (s === "contacted" ? j.reached.get("inbound") || j.reached.get("no_reply") : undefined);
        const label = s === "contacted" && status === "inbound" ? "Came to you" : s === "contacted" && status === "no_reply" ? "No reply" : SHORT[s];
        return <li key={s} className={`bj-stop ${state}${s === "contacted" && status === "no_reply" ? " quiet" : ""}`}>
          <button type="button" onClick={() => move(s)} disabled={s === status} aria-current={s === here && !closed ? "step" : undefined} title={s === status ? BRAND_STAGE[s].what : `Move to ${SHORT[s]} — ${BRAND_STAGE[s].what.toLowerCase()}`}>
            <span className="bj-node"><Icon size={14} aria-hidden="true" /></span>
            <strong>{label}</strong>
            <small>{at && state !== "ahead" ? dateLabel(at) : state === "ahead" ? BRAND_STAGE[s].next : ""}</small>
          </button>
        </li>;
      })}
    </ol>
    <div className="bj-foot">
      <div className="bj-next"><span>{closed ? "Ended" : "Next move"}</span><strong>{closed ? (j.closed?.kind === "lost" ? "A deal that fell through — worth another try later" : "They passed — the reach-back reminder brings them back") : BRAND_STAGE[status]?.next}</strong>{status === "pitched" && pitchedNames.length > 0 && <small className="bj-sent">Sent: {pitchedNames.slice(0, 4).join(", ")}{pitchedNames.length > 4 ? ` +${pitchedNames.length - 4}` : ""}</small>}</div>
      <div className="bj-actions">{next}{!closed && status !== "new" && <button type="button" className="bj-exit" onClick={() => move("denied", inDeal(status) ? "lost" : "not interested")}><ThumbsDown size={13} /> {inDeal(status) ? "Lost it" : "Not interested"}</button>}</div>
    </div>
  </section>;
}
