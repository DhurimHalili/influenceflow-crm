import { ExternalLink, Globe, History, Play, Telescope } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMatch } from "../contexts/MatchContext";
import { supabase } from "../lib/supabase";
import { kindOf, type BrandLink } from "../lib/match";
import { KIND_LABEL } from "../lib/sponsors";
import { checkedLine, lastDealAt, sinceWords, splitDeals, videoUrl, WEB_WHY, webOnly, type CreatorWeb } from "../lib/webDeals";
import type { Creator } from "../types";
import { DealChip } from "./MatchBits";
import { Button } from "./ui";

const monthYear = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "");

/**
 * A creator's brand deals on their profile (owner, Dec 2026):
 *   • Sure deals — the last 12 months first, then "Over a year ago · pitch them back" (when each last ran);
 *   • "Likely sponsored" behind a fold — said once in their own video, or listed by 2+ sponsor sites — each with
 *     exactly where the CRM saw it (the video and its line, or every site's page and sentence);
 *   • "Look deeper": their older videos + sponsor sites on the web (brand-match web_deals).
 */
export function CreatorDeals({ creator, deals, onOpen, emptyNote }: { creator: Creator; deals: BrandLink[]; onOpen: (l: BrandLink) => void; emptyNote: string }) {
  const m = useMatch();
  const [web, setWeb] = useState<CreatorWeb | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("creator_web").select("creator_id, checked_at, deep, searches, web, read, found, deals, likely, single, sites").eq("creator_id", creator.id).maybeSingle();
    setWeb((data as CreatorWeb | null) || null);
  }, [creator.id]);
  useEffect(() => { void load(); }, [load]);

  const { recent, old, likely } = splitDeals(deals);
  const fromWeb = webOnly(web, deals);
  const busy = m.deepening.has(creator.id);
  const look = async () => { const r = await m.deeper(creator.id); if (r.ok) await load(); };
  const likelyCount = likely.length + fromWeb.length;
  const nothing = !recent.length && !old.length;

  return <div className="cd">
    {recent.length > 0 && <div className="cd-group">
      {old.length > 0 && <small className="cd-label">Last 12 months</small>}
      <div className="mx-side-deals">{recent.map((l) => <DealChip key={l.id} link={l} onOpen={() => onOpen(l)} />)}</div>
    </div>}
    {old.length > 0 && <div className="cd-group cd-old">
      <small className="cd-label"><History size={12} aria-hidden="true" /> Over a year ago · pitch them back</small>
      <ul className="cd-old-list">{old.map((l) => <li key={l.id}>
        <DealChip link={l} onOpen={() => onOpen(l)} />
        <span className="cd-when">Last {monthYear(lastDealAt(l))} · {sinceWords(lastDealAt(l))} ago</span>
        {l.brand_id && <Link className="cd-pitch" to={`/app/brands/${l.brand_id}`}>Open brand</Link>}
      </li>)}</ul>
    </div>}
    {nothing && <p className="muted-copy">{emptyNote}</p>}

    {likelyCount > 0 && <details className="cd-likely">
      <summary><span>Likely sponsored</span><b>{likelyCount}</b><small>Not proven yet — where each came from</small></summary>
      <p className="cd-likely-note">Said once in their own video, or listed by two or more sponsor sites. A brand only one site lists is left out.</p>
      <ul>
        {likely.map((l) => { const ev = l.evidence[0]; const url = ev ? videoUrl(ev.video) : ""; return <li key={l.id}>
          <div className="cd-likely-head"><b>{l.brand_name}</b><span>{KIND_LABEL[kindOf(l)]}</span>{lastDealAt(l) && <em>{monthYear(lastDealAt(l))}</em>}</div>
          {ev && <p className="cd-source"><Play size={12} aria-hidden="true" /><span>Their video {url ? <a href={url} target="_blank" rel="noopener noreferrer">“{ev.title || "video"}”</a> : <>“{ev.title || "video"}”</>}{ev.quote ? <> says <q>{ev.quote}</q></> : null}</span></p>}
          <button type="button" className="cd-why" onClick={() => onOpen(l)}>See the proof</button>
        </li>; })}
        {fromWeb.map((w) => <li key={w.key}>
          <div className="cd-likely-head"><b>{w.name}</b><span>Sponsored</span><em>{w.sources.length} sites</em></div>
          {w.sources.map((s) => <p key={s.url} className="cd-source"><Globe size={12} aria-hidden="true" /><span><a href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.site}<ExternalLink size={10} aria-hidden="true" /></a>{s.quote ? <> — <q>{s.quote}</q></> : null}</span></p>)}
        </li>)}
      </ul>
    </details>}

    <div className="cd-deeper">
      <Button size="sm" variant="secondary" type="button" onClick={() => void look()} loading={busy} aria-describedby={`cd-checked-${creator.id}`}><Telescope size={13} aria-hidden="true" /> {web ? "Look deeper again" : "Look deeper"}</Button>
      <small id={`cd-checked-${creator.id}`}>{busy ? "Reading their older videos and searching sponsor sites — about a minute." : web ? checkedLine(web) : "Reads their videos from the last 3 years and searches sponsor sites for deals."}</small>
      {!busy && web?.web && <small className="cd-warn">{WEB_WHY[web.web]}</small>}
    </div>
  </div>;
}
