import { ArrowRight, Hand, PenLine } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { ordinal } from "../lib/followupEngine";
import type { Held } from "../lib/autopilot";

// Autopilot only writes with YOUR templates. A follow-up round with no template
// means nobody due that round can go by Autopilot — e.g. the 1st follow-up has
// templates, the 2nd has none, so everyone whose 1st already went waits here.
// Two ways out, side by side: write that round's template, or follow them up
// yourself from the list (Influencers / Brands → Follow up now).

/** Opens Settings → Follow-up templates on that follow-up, on the right set (influencers / brands). */
export function useOpenRound() {
  const navigate = useNavigate();
  return (round: number, kind: "creator" | "brand") => {
    try {
      sessionStorage.setItem("if.session.followup-templates.round", JSON.stringify(round));
      sessionStorage.setItem("if.session.followup-templates.who", JSON.stringify(kind));
    } catch { /* opens on the last tab */ }
    navigate(kind === "brand" ? "/app/settings#follow-templates-brands" : "/app/settings#follow-templates");
  };
}

export function NoTemplateCard({ held, kind }: { held: Held[]; kind: "creator" | "brand" }) {
  const openRound = useOpenRound();
  const people = held.filter((h) => h.why === "no-template" && h.round >= 1 && h.round <= 4);
  if (!people.length) return null;
  const rounds = [1, 2, 3, 4].map((r) => ({ round: r, names: people.filter((p) => p.round === r) })).filter((g) => g.names.length);
  const href = (id: string) => (kind === "brand" ? `/app/brands/${id.split("|")[0]}` : `/app/influencers/${id}`);
  const list = kind === "brand" ? "/app/brands?follow=due" : "/app/influencers?follow=due";
  const n = people.length;
  return <section className="nt" aria-labelledby={`nt-title-${kind}`}>
    <div className="nt-head">
      <span className="nt-ico" aria-hidden="true"><PenLine size={18} /></span>
      <div>
        <h2 id={`nt-title-${kind}`}>{n === 1 ? "1 follow-up" : `${n} follow-ups`} can't go by Autopilot</h2>
        <p>{rounds.length === 1 ? `You have no ${kind === "brand" ? "brand " : ""}template for the ${ordinal(rounds[0].round)} follow-up` : `Some follow-ups have no ${kind === "brand" ? "brand " : ""}template yet`}, so Autopilot has no words to send. They're still due today — write the template, or follow them up yourself.</p>
      </div>
    </div>
    <ol className="nt-rounds">{rounds.map((g) => <li key={g.round} className="nt-round">
      <span className="nt-badge" aria-hidden="true"><b>{ordinal(g.round)}</b><small>follow-up</small></span>
      <div className="nt-body">
        <strong>No {ordinal(g.round)} follow-up template · {g.names.length} {g.names.length === 1 ? "person" : "people"}</strong>
        <ul className="nt-names" aria-label={`Due a ${ordinal(g.round)} follow-up`}>
          {g.names.slice(0, 8).map((p) => <li key={p.id}><Link to={href(p.id)}>{p.name}</Link></li>)}
          {g.names.length > 8 && <li className="nt-more">and {g.names.length - 8} more</li>}
        </ul>
      </div>
      <div className="nt-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => openRound(g.round, kind)}>Write a {ordinal(g.round)} follow-up <ArrowRight size={14} aria-hidden="true" /></button>
        <Link className="btn btn-secondary btn-sm" to={list}><Hand size={14} aria-hidden="true" /> Follow up yourself</Link>
      </div>
    </li>)}</ol>
  </section>;
}
