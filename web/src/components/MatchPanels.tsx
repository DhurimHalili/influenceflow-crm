import { ArrowRight, BadgeCheck, CircleAlert, Handshake, History, Loader2, Plus, RefreshCw, Send, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useMatch } from "../contexts/MatchContext";
import { useToast } from "../contexts/ToastContext";
import { blankBrand, brandValue } from "./BrandForm";
import { BrandPicker } from "./BrandPicker";
import { brandDomain, budgetOf, isDeal, matchOf, sellsOf, sellsSource, type BrandLink } from "../lib/match";
import { KIND_LABEL, type DealKind } from "../lib/sponsors";
import { compact, money } from "../lib/utils";
import { STATUS_LABELS, type Brand, type Creator } from "../types";
import { ContentBar, CreatorChip, DealChip, EditTopicsButton, EvidenceModal, ReadState, ScoreRing, TopicChips, TopicPicker, useBrandDeals, useCreatorDeals } from "./MatchBits";
import { Avatar, Button } from "./ui";
import { CreatorDeals } from "./CreatorDeals";
import { lastDealAt, PITCH_BACK_DAYS, sinceWords } from "../lib/webDeals";

// The Match engine on profiles: a brand's page shows what it sells, who
// already works with it and the creators that fit best; a creator's page
// shows who they work with (with the proof) and the brands that fit them.

export function BrandMatchPanel({ brand }: { brand: Brand }) {
  const data = useData();
  const m = useMatch();
  const { toast } = useToast();
  const [picker, setPicker] = useState(false);
  const [proof, setProof] = useState<{ link: BrandLink; creator?: Creator } | null>(null);
  const row = m.intel.get(brand.id);
  const intel = row?.intel || null;
  const sells = sellsOf(brand, intel);
  const works = useBrandDeals(brand);
  const creators = m.world.creators;
  const ranked = useMemo(() => creators.map((c) => ({ c, x: matchOf(brand, c, m.world) })).filter((r) => !r.x.missing && !r.x.flags.works && !r.x.flags.pitched).sort((a, b) => b.x.score - a.x.score), [brand, creators, m.world]);
  const top = ranked.filter((r) => r.x.score >= 45).slice(0, 5);
  const budget = budgetOf(brand, m.world);
  const program = intel?.programs.find((p) => p.kind === "affiliate") || intel?.programs.find((p) => p.kind !== "partner");
  const domain = brandDomain(brand);
  const byId = new Map(creators.map((c) => [c.id, c]));
  const workersAll = Array.from(new Map(works.filter(isDeal).map((l) => [l.creator_id, l])).values());
  // A deal whose newest video is over a year old is a chance to pitch them back, not "already working together".
  const isOld = (l: BrandLink) => { const at = lastDealAt(l); return !!at && Date.now() - new Date(at).getTime() > PITCH_BACK_DAYS * 86400_000; };
  const workers = workersAll.filter((l) => !isOld(l));
  const formers = workersAll.filter(isOld);
  const affiliates = Array.from(new Map(works.filter((l) => !isDeal(l) && !workers.some((w) => w.creator_id === l.creator_id)).map((l) => [l.creator_id, l])).values());
  // Add an influencer you know works with them (from the brand's side — the same deal as on the creator's profile).
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState({ creator: "", kind: "sponsored" as DealKind });
  const [saving, setSaving] = useState(false);
  const linkedCreators = useMemo(() => new Set(works.filter(isDeal).map((l) => l.creator_id)), [works]);
  const creatorOptions = useMemo(() => data.creators.filter((c) => !c.archived_at).map((c) => ({ id: c.id, name: c.name, domain: [c.niche, c.avg_views ? `${compact(c.avg_views)} views` : ""].filter(Boolean).join(" · "), avatar_path: c.avatar_path, pipeline_status: c.pipeline_status })), [data.creators]);
  const affiliateIds = affiliates.map((l) => l.creator_id);
  const saveDeal = async () => {
    if (!pick.creator || saving) return;
    setSaving(true);
    const ok = await m.addLink(pick.creator, brand.id, pick.kind);
    setSaving(false);
    if (ok) { setAdding(false); setPick({ creator: "", kind: "sponsored" }); }
  };

  return <section className="detail-section mx-panel" id="match">
    <div className="detail-section-head"><div><span>Match</span><h2>Who fits {brand.name}</h2></div><Link to={`/app/match?id=${brand.id}`} className="btn btn-secondary btn-sm">All matches <ArrowRight size={13} /></Link></div>
    <div className="mx-panel-intel">
      <div className="mx-fact wide"><small>Sells {sellsSource(brand, intel) === "you" ? <em>· set by you</em> : intel?.sells?.length ? <em>· from their site</em> : null}{intel?.verified && <BadgeCheck size={12} className="mx-verified" aria-label="Website checked" />}</small>
        <div className="mx-fact-row">{sells.length ? <TopicChips items={sells} max={4} /> : <span className="muted-copy">{!domain ? "Add their website — or pick what they sell." : !row ? <><Loader2 size={12} className="spin" /> Reading their site…</> : "Their site didn't say — pick what they sell."}</span>}<EditTopicsButton onClick={() => setPicker(true)} />{domain && <button type="button" className="mx-icon-btn" onClick={() => void m.research(brand.id)} aria-label="Read their site again" title="Read their site again" disabled={m.researching.has(brand.id)}>{m.researching.has(brand.id) ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}</button>}</div>
      </div>
      {intel?.price && <div className="mx-fact"><small>Price range</small><b>{money(intel.price.min)}–{money(intel.price.max)}</b><span>typical {money(intel.price.median)}</span></div>}
      <div className="mx-fact"><small>Budget</small>{budget ? <><b>{budget.low === budget.high ? money(budget.high) : `${money(budget.low)}–${money(budget.high)}`}</b><span>{budget.kind === "estimate" ? "estimate · " : ""}{budget.from}</span></> : <><b className="dim">Unknown</b><span>Brief or deals fill it in</span></>}</div>
      {program && <div className="mx-fact"><small>Creator program</small><b><a href={program.url} target="_blank" rel="noopener noreferrer">{program.kind === "affiliate" ? "Affiliate" : "Creators"}{program.commission ? ` · ${program.commission}` : ""}</a></b><span>{program.network || "on their site"}</span></div>}
    </div>
    {intel?.summary && <p className="mx-words small">“{intel.summary}”</p>}
    {workers.length > 0 && <div className="mx-works"><p><Handshake size={14} /> <b>Already work with them</b> — don't pitch as new</p><div className="mx-works-list">{workers.map((l) => { const c = byId.get(l.creator_id); return c ? <CreatorChip key={l.id} creator={c} onClick={() => setProof({ link: l, creator: c })}><DealChip link={l} showName={false} /></CreatorChip> : null; })}</div></div>}
    {formers.length > 0 && <div className="mx-works old"><p><History size={14} aria-hidden="true" /> <b>Worked with them over a year ago</b> — pitch them back</p><div className="mx-works-list">{formers.map((l) => { const c = byId.get(l.creator_id); return c ? <CreatorChip key={l.id} creator={c} onClick={() => setProof({ link: l, creator: c })}><small className="mx-works-when">{sinceWords(lastDealAt(l))} ago</small></CreatorChip> : null; })}</div></div>}
    {affiliates.length > 0 && <div className="mx-works aff"><p><b>Affiliate links only</b> — not a brand deal, fine to pitch</p><div className="mx-works-list">{affiliates.map((l) => { const c = byId.get(l.creator_id); return c ? <CreatorChip key={l.id} creator={c} onClick={() => setProof({ link: l, creator: c })}><DealChip link={l} showName={false} compact /></CreatorChip> : null; })}</div></div>}
    {adding ? <form className="mx-add-deal" onSubmit={(e) => { e.preventDefault(); void saveDeal(); }}>
      <p className="mx-add-title"><Handshake size={14} aria-hidden="true" /> An influencer who works with {brand.name}</p>
      <BrandPicker noun="influencer" brands={creatorOptions} value={pick.creator} onChange={(id) => setPick({ ...pick, creator: id })} taken={linkedCreators} autoFocus
        suggested={affiliateIds.length ? { ids: affiliateIds, label: "Their affiliate links are in these videos" } : undefined} />
      <div className="mx-kind-seg" role="radiogroup" aria-label="Kind of deal">{(Object.keys(KIND_LABEL) as DealKind[]).map((k) => <button key={k} type="button" role="radio" aria-checked={pick.kind === k} className={`k-${k}${pick.kind === k ? " on" : ""}`} onClick={() => setPick({ ...pick, kind: k })}><strong>{KIND_LABEL[k]}</strong><small>{BRAND_KIND_HINT[k]}</small></button>)}</div>
      <div className="mx-add-actions"><Button size="sm" type="submit" disabled={!pick.creator} loading={saving}>Save deal</Button><Button size="sm" variant="ghost" type="button" onClick={() => { setAdding(false); setPick({ creator: "", kind: "sponsored" }); }}>Cancel</Button><small>Saved as yours — the videos never change it. They're left out of “who fits” so you don't pitch them as new.</small></div>
    </form> : <button type="button" className="mx-add-link" onClick={() => setAdding(true)}><Plus size={13} /> Add an influencer who works with them</button>}
    {!sells.length ? null : top.length ? <ol className="mx-rows compact">{top.map(({ c, x }) => <li key={c.id} className={`mx-row tone-${x.tone}`}>
      <ScoreRing match={x} size="sm" />
      <Link to={`/app/influencers/${c.id}`} className="mx-row-main"><span className="mx-row-who"><Avatar name={c.name} path={c.avatar_path} size="sm" /><span><strong>{c.name}</strong><small>{[STATUS_LABELS[c.pipeline_status], c.avg_views ? `${compact(c.avg_views)} views` : ""].filter(Boolean).join(" · ")}</small></span></span>
        <span className="mx-reasons">{x.reasons.slice(0, 2).map((r) => <span key={r.text} className={`reason ${r.tone === "good" ? "ok" : r.tone === "info" ? "no" : "near"}`}>{r.text}</span>)}</span></Link>
      <button type="button" className="mx-icon-btn" title={`Mark ${c.name} as pitched to ${brand.name}`} aria-label={`Mark ${c.name} as pitched to ${brand.name}`} onClick={() => { void m.pitch(brand.id, [c.id]); toast(`${c.name} marked as pitched.`, "success", { label: "Undo", run: () => void m.unpitch(brand.id, c.id) }); }}><Send size={13} /></button>
    </li>)}</ol> : <p className="mx-none">{ranked.length ? "No strong fits yet — see every creator in Match." : "Creators are ranked as their videos are read."}</p>}
    {picker && <TopicPicker open brand={brand.name} value={brand.match_topics || []} suggested={(intel?.sells || []).map((s) => s.key)} onClose={() => setPicker(false)} onSave={(keys) => data.updateBrand(brand.id, { match_topics: keys })} />}
    {proof && <EvidenceModal link={proof.link} creator={proof.creator} onClose={() => setProof(null)} />}
  </section>;
}

// The same three kinds, said from the brand's side.
const BRAND_KIND_HINT: Record<DealKind, string> = { sponsored: "They paid them", seeded: "They sent product", affiliate: "Link or code only" };
// What each kind means, in a few words, under the choice.
const KIND_HINT: Record<DealKind, string> = { sponsored: "They were paid", seeded: "Product sent", affiliate: "Link or code only" };

export function CreatorMatchPanel({ creator }: { creator: Creator }) {
  const data = useData();
  const m = useMatch();
  const row = m.content.get(creator.id);
  const content = row?.content || null;
  const deals = useCreatorDeals(creator.id);
  const [proof, setProof] = useState<BrandLink | null>(null);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState({ brand: "", kind: "sponsored" as DealKind, fresh: false });
  const [saving, setSaving] = useState(false);
  const toast = useToast().toast;
  const navigate = useNavigate();
  const brands = m.world.brands;
  const activeBrands = useMemo(() => data.brands.filter((b) => !b.archived_at), [data.brands]);
  // Already a deal here: shown with a tick, never linked twice.
  const linked = useMemo(() => new Set(deals.filter(isDeal).map((l) => l.brand_id).filter((x): x is string => !!x)), [deals]);
  // In their videos with a link or code only (no deal on file): the likeliest next deal you'd log.
  const seenHere = useMemo(() => Array.from(new Set(deals.filter((l) => !isDeal(l) && !l.store && l.brand_id && !linked.has(l.brand_id)).map((l) => l.brand_id as string))), [deals, linked]);
  const fits = useMemo(() => brands.map((b) => ({ b, x: matchOf(b, creator, m.world) })).filter((r) => !r.x.missing && !r.x.flags.works && r.x.score >= 55).sort((a, b) => b.x.score - a.x.score).slice(0, 4), [brands, creator, m.world]);
  const hasYouTube = (creator.socials || []).some((s) => s.platform === "YouTube" && (s.url || s.handle));
  // Brand deals (paid / product sent) first; affiliate links are listed apart — they are not deals.
  const brandDeals = deals.filter(isDeal);
  const affiliates = deals.filter((l) => !l.store && !isDeal(l));
  const stores = deals.filter((l) => l.store);

  return <section className="detail-side-section mx-side">
    <span>Brand deals</span><h2>Who they work with</h2>
    {hasYouTube && <p className="mx-side-state"><ReadState status={row?.status} note={row?.note} scanning={m.scanning.has(creator.id)} when={row?.scanned_at} every={m.status?.rescanDays} onScan={() => void m.scan(creator.id)} /></p>}
    {hasYouTube ? <CreatorDeals creator={creator} deals={brandDeals} onOpen={setProof}
      emptyNote={row?.status === "ok" ? `No sure paid deals or seeded products in their last ${content?.videos || ""} videos yet.` : "Their videos are read for brand deals soon."} />
      : <p className="muted-copy">Add their YouTube channel — the CRM reads their videos for brand deals.</p>}
    {affiliates.length > 0 && <div className="mx-side-aff"><small>Affiliate links only — not a deal</small><div className="mx-side-deals">{affiliates.map((l) => <DealChip key={l.id} link={l} onOpen={() => setProof(l)} />)}</div></div>}
    {stores.length > 0 && <p className="mx-side-stores">Store affiliate: {stores.map((l) => l.brand_name).join(", ")}</p>}
    {adding ? <form className="mx-add-deal" onSubmit={async (e) => { e.preventDefault(); if (!pick.brand || saving) return; setSaving(true); const ok = await m.addLink(creator.id, pick.brand, pick.kind, { retries: pick.fresh ? 6 : 0 }); setSaving(false); if (ok) { setAdding(false); setPick({ brand: "", kind: "sponsored", fresh: false }); } }}>
      <p className="mx-add-title">Add a deal you know about</p>
      <BrandPicker brands={activeBrands} value={pick.brand} onChange={(id) => setPick({ ...pick, brand: id, fresh: false })} taken={linked} autoFocus
        suggested={seenHere.length ? { ids: seenHere, label: "Linked in their videos — no deal on file" } : undefined}
        onCreate={(name) => { const b = data.addBrand({ ...brandValue({ ...blankBrand, name }) }); setPick({ ...pick, brand: b.id, fresh: true }); toast(`${b.name} added to your brands.`, "success", { label: "Open", run: () => navigate(`/app/brands/${b.id}`) }); }} />
      <div className="mx-kind-seg" role="radiogroup" aria-label="Kind of deal">{(Object.keys(KIND_LABEL) as DealKind[]).map((k) => <button key={k} type="button" role="radio" aria-checked={pick.kind === k} className={`k-${k}${pick.kind === k ? " on" : ""}`} onClick={() => setPick({ ...pick, kind: k })}><strong>{KIND_LABEL[k]}</strong><small>{KIND_HINT[k]}</small></button>)}</div>
      <div className="mx-add-actions"><Button size="sm" type="submit" disabled={!pick.brand} loading={saving}>Save deal</Button><Button size="sm" variant="ghost" type="button" onClick={() => { setAdding(false); setPick({ brand: "", kind: "sponsored", fresh: false }); }}>Cancel</Button><small>Saved as yours — it's never changed by what the videos say.</small></div>
    </form> : <button type="button" className="mx-add-link" onClick={() => setAdding(true)}><Plus size={13} /> Add a deal you know about</button>}
    {content?.topics.length ? <div className="mx-side-mix"><small>Their content · last {content.videos} videos</small><ContentBar topics={content.topics} height={8} /><TopicChips items={content.topics} max={4} /></div> : null}
    {fits.length > 0 && <div className="mx-side-fits"><small><Sparkles size={12} /> Brands that fit</small>{fits.map(({ b, x }) => <Link key={b.id} to={`/app/match?id=${b.id}`} className={`mx-side-fit tone-${x.tone}`}><ScoreRing match={x} size="sm" /><span><strong>{b.name}</strong><small>{x.flags.pitched ? `Pitched` : x.reasons[0]?.text || ""}</small></span>{x.flags.rival && <CircleAlert size={13} className="mx-rival-ico" aria-label={`Recent deal with ${x.flags.rival.name}`} />}</Link>)}<Link to={`/app/match?by=creator&id=${creator.id}`} className="mx-more">All brands for {creator.name.split(" ")[0]} <ArrowRight size={13} /></Link></div>}
    {proof && <EvidenceModal link={proof} creator={creator} onClose={() => setProof(null)} />}
  </section>;
}
