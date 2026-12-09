import { ArrowDownRight, ArrowLeftRight, ArrowRight, ArrowUpRight, ChevronRight, FileText, Handshake, History, Mail, PenLine, Send, Undo2, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { applySamePct, awaitingYours, negotiate, normalizeRateHistory, normalizeRateMeta, openOffers, priceTrail, RATE_FAMILIES, RATE_SHORT, setListPrices, setYourPrice, undoEvent, type RateCurrency, type RateEvent, type RateKey, type Rates } from "../lib/negotiation";
import { EMPTY_RATES, RATE_FIELDS, RATE_GROUPS } from "../lib/prefs";
import { activeCurrencyCode, currencySymbol, dateLabel, money, moneyIn, relativeTime } from "../lib/utils";
import type { Creator, RateCard as RateCardT } from "../types";
import { Button, Input } from "./ui";

// The rate card: what the creator asks (list price) and what you actually
// negotiated. Negotiate one format and its sibling follows by the same % —
// clearly labelled — while everything else stays as the creator set it.
// The asking price is the anchor: when they come down by email the card shows
// their counter with the first ask struck through, and "How you got here"
// lays the whole path out — asked, your offers, their counter, agreed.

const cpm = (price: number, views: number) => (views > 0 ? (price / views) * 1000 : 0);
const cpmTone = (c: number) => (c > 60 ? "cpm-high" : c > 25 ? "cpm-mid" : "cpm-low");
const SOURCE_ICON = { email: Mail, manual: PenLine, media_kit: FileText } as const;
const SOURCE_LABEL = { email: "from email", manual: "by you", media_kit: "from media kit" } as const;
const pct = (p: number) => `${p > 0 ? "+" : ""}${p}%`;
/** Evidence is stored with its own quote marks ("Read by rules: “…”"): never wrap it twice. */
const quoted = (evidence: string) => (/[“"]/.test(evidence) ? evidence : `“${evidence}”`);
const STATUS_WORD = { list: "Their asking price", counter: "Their counter", negotiated: "Agreed", auto: "Followed the deal" } as const;
/** "1 EUR = 1.0824 USD" — the rate a price you typed implies (shown, never applied by itself). */
const rateLine = (theirs: number, yours: number, cur: string, home: string) => (theirs > 0 && yours > 0 ? `1 ${cur} = ${(Math.round((yours / theirs) * 10000) / 10000).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${home}` : "");

export function RateCardSection({ creator, avgViews }: { creator: Creator; avgViews: number }) {
  const data = useData();
  const { toast } = useToast();
  const [mode, setMode] = useState<"" | "edit" | "negotiate" | "fx">("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [deal, setDeal] = useState<Partial<Record<RateKey, string>>>({});
  const [showHistory, setShowHistory] = useState(false);
  const [fxDraft, setFxDraft] = useState<Partial<Record<RateKey, string>>>({});
  const rates = { ...EMPTY_RATES, ...(creator.rates || {}) } as unknown as Rates;
  const meta = useMemo(() => normalizeRateMeta(creator.rate_meta), [creator.rate_meta]);
  const history = useMemo(() => normalizeRateHistory(creator.rate_history), [creator.rate_history]);
  const filled = RATE_FIELDS.filter((f) => rates[f.key as RateKey] > 0);
  // Prices they named in another currency (owner, Dec 2026). Waiting = no price of yours yet: shown in amber,
  // counted nowhere (totals, pitches and matches only add your currency) until you enter yours.
  const home = activeCurrencyCode();
  const foreign = RATE_FIELDS.map((f) => f.key as RateKey).filter((k) => meta[k]?.fx);
  const waiting = foreign.filter((k) => awaitingYours(rates, meta, k));
  const shown = RATE_FIELDS.filter((f) => rates[f.key as RateKey] > 0 || waiting.includes(f.key as RateKey));
  // Newest first by date (an offer read from older mail lands where it happened).
  const timeline = useMemo(() => [...history].sort((a, b) => b.at.localeCompare(a.at)), [history]);
  // What "Undo" puts back: the latest change to a price (your own offers change nothing).
  const last = history.find((e) => !e.undone && e.changes.length > 0);
  // The path to each price that has a story: asked → offers → counter → agreed.
  const trails = useMemo(() => RATE_FIELDS.map((f) => ({ field: f, key: f.key as RateKey, steps: priceTrail(history, f.key as RateKey) })).filter((t) => t.steps.length > 1 && (rates[t.key] > 0 || awaitingYours(rates, meta, t.key)) && (t.steps.some((x) => x.who === "you") || meta[t.key]?.status === "counter" || meta[t.key]?.status === "negotiated")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, creator.rates, meta]);

  // A deal with no price: they're on the roster / signed, but the price you
  // last offered on a format was never confirmed (the email said "400usd", or
  // you moved them by hand). One tap saves it as the deal.
  const won = creator.pipeline_status === "roster" || creator.pipeline_status === "signed";
  // An offer in their currency is compared with their price in it, never with yours.
  const priceNow = (o: { key: RateKey; cur?: RateCurrency }) => (o.cur ? (meta[o.key]?.fx?.cur === o.cur ? meta[o.key]!.fx!.amount : 0) : rates[o.key]);
  const unpriced = useMemo(() => (won ? openOffers(history).filter((o) => !(meta[o.key]?.status === "negotiated") && (!priceNow(o) || priceNow(o) !== o.amount)).sort((a, b) => b.at.localeCompare(a.at)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [won, history, meta, creator.rates]);
  // One obvious next step: while your offer on a format still waits to be saved as the deal, that comes first.
  const note = waiting.filter((k) => !unpriced.some((o) => o.key === k));
  const saveOfferAsDeal = (o: { key: RateKey; amount: number; cur?: RateCurrency; at: string }) => {
    const said = moneyIn(o.amount, o.cur);
    // They had an asking price → a negotiated price measured from it; none on file → your offer is the price.
    // In their currency the deal stays in it (measured from their ask in it), waiting for your own price.
    const next = o.cur && o.cur !== home ? negotiate(rates, meta, { [o.key]: o.amount }, { source: "manual", cur: o.cur }) : rates[o.key] > 0 ? negotiate(rates, meta, { [o.key]: o.amount }, { source: "manual" }) : setListPrices(rates, meta, { [o.key]: o.amount }, { source: "manual", evidence: `Your offer of ${said}, saved as the deal` });
    if (!next.event) return toast("Nothing changed", "info");
    const event = { ...next.event, summary: `Deal price saved: ${said} for ${RATE_SHORT[o.key]}` };
    data.updateCreator(creator.id, { rates: next.rates as unknown as RateCardT, rate_meta: next.meta, rate_history: [event, ...history].slice(0, 60) }, { activity: `${creator.name}: deal price saved — ${said} for ${RATE_SHORT[o.key]}` });
    toast(`Saved ${said} for ${RATE_SHORT[o.key]} — Undo is on the card`);
  };

  // ---- your price for theirs (another currency) ----
  // Prefilled with the price you already set, else at the rate you used last time for this format — never a guessed rate.
  const startFx = () => {
    setFxDraft(Object.fromEntries(foreign.map((k) => { const fx = meta[k]!.fx!; const v = rates[k] > 0 ? rates[k] : fx.cur === home ? fx.amount : fx.rate ? Math.round(fx.amount * fx.rate) : 0; return [k, v ? String(v) : ""]; })));
    setMode("fx");
  };
  const fxTyped = (k: RateKey) => Math.max(0, Math.round(Number(fxDraft[k]) || 0));
  // The rate of the first price you typed, per currency: one tap fills the rest at it.
  const fxRates = new Map<string, number>();
  for (const k of foreign) { const fx = meta[k]!.fx!; if (!fxRates.has(fx.cur) && fxTyped(k) > 0) fxRates.set(fx.cur, fxTyped(k) / fx.amount); }
  const fxEmpty = foreign.filter((k) => !fxTyped(k) && fxRates.has(meta[k]!.fx!.cur));
  const fillFx = () => setFxDraft({ ...fxDraft, ...Object.fromEntries(fxEmpty.map((k) => [k, String(Math.round(meta[k]!.fx!.amount * fxRates.get(meta[k]!.fx!.cur)!))])) });
  const saveFx = () => {
    let r: Partial<Rates> = rates;
    let m = meta;
    const events: RateEvent[] = [];
    for (const k of foreign) {
      const v = fxTyped(k);
      if (!v || v === rates[k]) continue;
      const next = setYourPrice(r, m, k, v, { home });
      if (next.event) { r = next.rates; m = next.meta; events.push(next.event); }
    }
    if (!events.length) { setMode(""); return; }
    const event: RateEvent = events.length === 1 ? events[0] : { ...events[0], changes: events.flatMap((e) => e.changes), summary: `Your prices for theirs: ${events.map((e) => e.summary.replace(/ \(your price\)$/, "")).join(" · ")}` };
    commit({ rates: r, meta: m, event }, event.summary, events.length === 1 ? `${RATE_SHORT[events[0].changes[0].key]} now counts at ${money(events[0].changes[0].to)}` : `${events.length} prices now count in ${home}`);
    setMode("");
  };

  const commit = (next: { rates: Partial<Rates>; meta: typeof meta; event: RateEvent | null }, activity: string, done: string) => {
    if (!next.event) return toast("Nothing changed", "info");
    data.updateCreator(creator.id, { rates: next.rates as unknown as RateCardT, rate_meta: next.meta, rate_history: [next.event, ...history].slice(0, 60) }, { activity: `${creator.name}: ${activity}` });
    toast(done);
  };

  // ---- edit list prices ----
  const startEdit = () => { setDraft(Object.fromEntries(RATE_FIELDS.map((f) => [f.key, rates[f.key as RateKey] ? String(meta[f.key as RateKey]?.list || rates[f.key as RateKey]) : ""]))); setMode("edit"); };
  const saveEdit = () => {
    const typed = Object.fromEntries(RATE_FIELDS.map((f) => [f.key, Math.max(0, Number(draft[f.key]) || 0)])) as Partial<Record<RateKey, number>>;
    const cleared = RATE_FIELDS.filter((f) => !typed[f.key as RateKey] && rates[f.key as RateKey] > 0).map((f) => f.key as RateKey);
    // Only the asking prices you actually changed: saving the form untouched
    // must never wipe a negotiated price or a counter back to the list price.
    const prices = Object.fromEntries(Object.entries(typed).filter(([k, v]) => v !== (meta[k as RateKey]?.list || rates[k as RateKey] || 0))) as Partial<Record<RateKey, number>>;
    const next = setListPrices(rates, meta, prices, { source: "manual" });
    for (const key of cleared) { next.rates[key] = 0; delete next.meta[key]; }
    if (!next.event && !cleared.length) { setMode(""); return; }
    data.updateCreator(creator.id, { rates: next.rates as unknown as RateCardT, rate_meta: next.meta, rate_history: next.event ? [next.event, ...history].slice(0, 60) : history }, { activity: `Rate card updated for ${creator.name}` });
    setMode("");
    toast("Rate card saved");
  };

  // ---- negotiate ----
  const agreed = Object.fromEntries(Object.entries(deal).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => (v as number) > 0)) as Partial<Record<RateKey, number>>;
  const preview = negotiate(rates, meta, agreed, { source: "manual" });
  const startNegotiate = () => { setDeal({}); setMode("negotiate"); };
  const applyDeal = () => {
    commit(preview, preview.event?.summary || "negotiated", "Negotiated rates saved");
    setMode("");
  };
  const lastAgreed = last?.changes.find((c) => c.kind === "negotiated" && !c.cur && !c.conv);
  const sameTargets = lastAgreed ? RATE_FIELDS.map((f) => f.key as RateKey).filter((k) => k !== lastAgreed.key && rates[k] > 0 && !last?.changes.some((c) => c.key === k) && !RATE_FAMILIES.some((fam) => fam.includes(k) && fam.includes(lastAgreed.key))) : [];

  return <section className="detail-section rate-card"><div className="detail-section-head"><div><span>Pricing</span><h2>Rate card</h2></div>{!mode && <div className="rate-actions">{filled.length > 0 && <Button size="sm" onClick={startNegotiate}><Handshake size={14} /> Negotiate</Button>}<Button size="sm" variant="secondary" onClick={startEdit}>{shown.length ? "Edit prices" : "Add rates"}</Button></div>}</div>


    {!mode && unpriced.length > 0 && <div className="rate-unpriced" role="status">
      <Handshake size={16} aria-hidden="true" />
      <div><strong>{creator.name.split(" ")[0]} is {creator.pipeline_status === "signed" ? "signed" : "on your roster"}, but no deal price is saved</strong><small>{unpriced.map((o) => `You offered ${moneyIn(o.amount, o.cur)} for ${RATE_SHORT[o.key]} · ${dateLabel(o.at)}`).join(" · ")}</small></div>
      <div className="ru-actions">{unpriced.slice(0, 2).map((o) => <Button key={o.key} size="sm" onClick={() => saveOfferAsDeal(o)}>Save {moneyIn(o.amount, o.cur)} as the deal</Button>)}<Button size="sm" variant="ghost" onClick={filled.length ? startNegotiate : startEdit}>Other price</Button></div>
    </div>}

    {!mode && note.length > 0 && <div className="rate-fx-note" role="status">
      <ArrowLeftRight size={16} aria-hidden="true" />
      <div><strong>{note.length === 1 ? `${RATE_SHORT[note[0]]} is priced in ${meta[note[0]]!.fx!.cur}` : `${note.length} prices are in ${[...new Set(note.map((k) => meta[k]!.fx!.cur))].join(" and ")}`} — your card is in {home}</strong><small>{note.slice(0, 3).map((k) => `${moneyIn(meta[k]!.fx!.amount, meta[k]!.fx!.cur)} for ${RATE_SHORT[k]}`).join(" · ")}{note.length > 3 ? ` · ${note.length - 3} more` : ""}. Not counted in totals, pitches or matches until you enter your {home} price — you choose the rate, the app never converts money.</small></div>
      <div className="ru-actions"><Button size="sm" onClick={startFx}>Set {home} price{note.length > 1 ? "s" : ""}</Button></div>
    </div>}

    {mode === "edit" && <div className="rate-edit"><p className="field-hint">These are {creator.name.split(" ")[0]}'s asking prices (list prices). Negotiated prices are set with “Negotiate”.</p>{RATE_GROUPS.map((group) => <fieldset key={group.id} className="rate-group"><legend>{group.label}</legend><div className="rate-edit-grid">{RATE_FIELDS.filter((f) => f.group === group.id).map((f) => <Input key={f.key} label={`${f.label} (${currencySymbol()})`} type="number" min={0} value={draft[f.key] || ""} onChange={(event) => setDraft({ ...draft, [f.key]: event.target.value })} hint={meta[f.key as RateKey]?.fx && !draft[f.key] ? `They asked ${moneyIn(meta[f.key as RateKey]!.fx!.amount, meta[f.key as RateKey]!.fx!.cur)}` : group.id !== "addon" && Number(draft[f.key]) > 0 && avgViews > 0 ? `CPM ${money(cpm(Number(draft[f.key]), avgViews))}` : f.hint} placeholder="—" />)}</div></fieldset>)}<div className="modal-actions"><Button variant="ghost" onClick={() => setMode("")}>Cancel</Button><Button onClick={saveEdit}>Save prices</Button></div></div>}

    {mode === "fx" && <div className="negotiate-panel fx-panel">
      <p className="negotiate-lead fx-lead"><ArrowLeftRight size={15} /> {creator.name.split(" ")[0]} named these in another currency. Enter what each is in {home} at the rate you agreed or use — only your {home} price counts in totals, pitches and matches. Their price stays on the card next to it.</p>
      <div className="fx-rows">{foreign.map((k) => { const fx = meta[k]!.fx!; const typed = fxTyped(k); const st = meta[k]!.status; return <label key={k} className={`fx-row${typed ? " on" : ""}`}>
        <span className="fx-what"><strong>{RATE_SHORT[k]}</strong><small>{STATUS_WORD[st]}{st !== "list" && fx.list !== fx.amount ? ` · asked ${moneyIn(fx.list, fx.cur)}` : ""}</small></span>
        <span className="fx-theirs"><b>{moneyIn(fx.amount, fx.cur)}</b><em>{fx.cur}</em></span>
        <ArrowRight size={14} className="fx-arrow" aria-hidden="true" />
        <span className="money-input"><span>{currencySymbol()}</span><input type="number" min={0} inputMode="numeric" value={fxDraft[k] || ""} onChange={(event) => setFxDraft({ ...fxDraft, [k]: event.target.value })} placeholder={home} aria-label={`Your price in ${home} for ${RATE_SHORT[k]} (they asked ${moneyIn(fx.amount, fx.cur)})`} /></span>
        <small className="fx-rate">{typed ? rateLine(fx.amount, typed, fx.cur, home) : fx.rate ? `Last time: ${rateLine(1, fx.rate, fx.cur, home)}` : "Not counted yet"}</small>
      </label>; })}</div>
      {fxEmpty.length > 0 && <button type="button" className="text-link fx-fill" onClick={fillFx}><Wand2 size={12} /> Fill {fxEmpty.length === 1 ? RATE_SHORT[fxEmpty[0]] : `the other ${fxEmpty.length}`} at the same rate{new Set(fxEmpty.map((k) => meta[k]!.fx!.cur)).size === 1 ? ` (${rateLine(1, fxRates.get(meta[fxEmpty[0]]!.fx!.cur)!, meta[fxEmpty[0]]!.fx!.cur, home)})` : ""}</button>}
      <div className="modal-actions"><Button variant="ghost" onClick={() => setMode("")}>Cancel</Button><Button onClick={saveFx} disabled={!foreign.some((k) => fxTyped(k) > 0 && fxTyped(k) !== rates[k])}>Save {home} prices</Button></div>
    </div>}

    {mode === "negotiate" && <div className="negotiate-panel">
      <p className="negotiate-lead"><Handshake size={15} /> Enter only what you agreed. Integrated, extended and dedicated move together: negotiate one and the others follow by the same %. Everything else stays as {creator.name.split(" ")[0]} priced it.</p>
      <div className="negotiate-grid">{filled.map((f) => { const key = f.key as RateKey; const list = meta[key]?.list || rates[key]; return <label key={key} className={`negotiate-row${deal[key] ? " on" : ""}`}><span><strong>{f.short}</strong><small>list {money(list)}{rates[key] !== list ? ` · now ${money(rates[key])}` : ""}</small></span><span className="money-input"><span>{currencySymbol()}</span><input type="number" min={0} inputMode="numeric" value={deal[key] || ""} onChange={(event) => setDeal({ ...deal, [key]: event.target.value })} placeholder="agreed" aria-label={`Agreed price for ${f.short}`} /></span></label>; })}</div>
      {preview.event ? <div className="negotiate-preview"><span>What changes</span>{preview.event.changes.map((c) => <div key={c.key} className={`np-row kind-${c.kind}`}><b>{RATE_SHORT[c.key]}</b><s>{money(c.from)}</s><ArrowDownRight size={13} /><strong>{money(c.to)}</strong><em>{c.kind === "auto" ? c.note : pct(Math.round(((c.to - c.list) / (c.list || c.to)) * 1000) / 10)}</em></div>)}</div> : <p className="muted-copy">Type an agreed price to see the effect.</p>}
      <div className="modal-actions"><Button variant="ghost" onClick={() => setMode("")}>Cancel</Button><Button onClick={applyDeal} disabled={!preview.event}>Save negotiated rates</Button></div>
    </div>}

    {!mode && (shown.length ? <div className="rate-board">{RATE_GROUPS.map((group) => { const items = shown.filter((f) => f.group === group.id); if (!items.length) return null; return <div className="rate-board-group" key={group.id}><span>{group.label}</span><div className="rate-grid">{items.map((f) => { const key = f.key as RateKey; const value = rates[key]; const m = meta[key];
          const fx = m?.fx;
          // Waiting for your price: their amount in amber, in their currency, one tap to set yours.
          if (fx && !value) return <div key={key} className={`is-fx${group.id === "addon" ? " is-addon" : ""}`}><small>{f.label}</small><strong>{group.id === "addon" ? "+" : ""}{moneyIn(fx.amount, fx.cur)}{fx.list !== fx.amount && <s>{moneyIn(fx.list, fx.cur)}</s>}</strong><em className="rate-tag tag-fx" title={`${m!.note} · ${SOURCE_LABEL[m!.source]}${m!.at ? ` · ${dateLabel(m!.at)}` : ""} — in ${fx.cur}, not counted until you set your ${home} price`}><ArrowLeftRight size={11} aria-hidden="true" /> In {fx.cur} · not counted</em>{m!.status !== "list" && <span className="rate-src">{m!.status === "negotiated" ? `Agreed ${m!.pct ? pct(m!.pct) : ""}`.trim() : m!.status === "counter" ? `Their counter ${pct(m!.pct)}` : `Auto ${pct(m!.pct)}`}</span>}</div>; const c = group.id === "addon" ? 0 : cpm(value, avgViews); const moved = m && m.status !== "list" && m.list && m.list !== value; const Icon = m ? SOURCE_ICON[m.source] : null; return <div key={key} className={`${group.id === "addon" ? "is-addon" : ""}${m?.status === "negotiated" ? " is-negotiated" : m?.status === "auto" ? " is-auto" : m?.status === "counter" ? " is-counter" : ""}`}><small>{f.label}</small><strong>{group.id === "addon" ? "+" : ""}{money(value)}{moved && <s>{money(m!.list)}</s>}</strong>{m && m.status !== "list" ? <em className={`rate-tag tag-${m.status}`} title={`${m.note} · ${SOURCE_LABEL[m.source]}${m.at ? ` · ${dateLabel(m.at)}` : ""}`}>{m.status === "negotiated" ? <>{m.pct < 0 ? <ArrowDownRight size={11} /> : <ArrowUpRight size={11} />} Negotiated {pct(m.pct)}</> : m.status === "counter" ? <><ArrowDownRight size={11} /> Their counter {pct(m.pct)}</> : <><Wand2 size={11} /> Auto {pct(m.pct)} · {m.note.split("· ")[1] || "followed"}</>}</em> : c > 0 ? <em className={cpmTone(c)} title="Cost per 1,000 views at their average views">CPM {money(c)}</em> : <em className="rate-hint">{f.hint.replace(/^Add-on · /, "")}</em>}{m && m.status === "list" && m.source === "media_kit" && Icon && !fx && <span className="rate-src"><Icon size={10} /> media kit</span>}{fx && <button type="button" className="rate-src rate-theirs" onClick={startFx} title={`They named it in ${fx.cur}; your price ${money(value)}${fx.rate ? ` (${rateLine(1, fx.rate, fx.cur, home)})` : ""}. Change your price`}>Theirs: {moneyIn(fx.amount, fx.cur)}</button>}</div>; })}</div></div>; })}
      {trails.length > 0 && <div className="rate-trails" aria-label="How each price was reached">{trails.map((t) => { const first = t.steps[0].amount; const end = t.steps[t.steps.length - 1]; const agreedAt = end.who === "deal" && end.cur === t.steps[0].cur ? end.amount : 0; const saved = agreedAt && first > agreedAt ? first - agreedAt : 0; return <div className="rate-trail" key={t.key}>
        <span className="rt-head"><b>{t.field.short}</b>{saved > 0 ? <em className="rt-saved">{moneyIn(saved, end.cur)} under their first ask · {pct(Math.round(((agreedAt - first) / first) * 1000) / 10)}</em> : end.who !== "deal" ? <em className="rt-open">Still open</em> : null}</span>
        <ol>{t.steps.map((step, i) => <li key={`${step.at}-${i}`} className={`rt-${step.who}${step.latest ? " rt-latest" : ""}`} title={step.latest ? `${dateLabel(step.at)} — still on the table; a newer offer replaces it` : dateLabel(step.at)}>{i > 0 && <ChevronRight size={12} aria-hidden="true" />}<span><small>{step.label}</small><strong>{moneyIn(step.amount, step.cur)}</strong></span></li>)}</ol>
      </div>; })}</div>}
      {last && <div className="rate-last"><History size={13} /><span><strong>{last.summary}</strong><small>{SOURCE_LABEL[last.source]} · {relativeTime(last.at)}{last.evidence ? ` · ${quoted(last.evidence)}` : ""}</small></span><button type="button" className="text-link" onClick={() => { const next = undoEvent(rates, meta, last); data.updateCreator(creator.id, { rates: next.rates as unknown as RateCardT, rate_meta: next.meta, rate_history: history.map((e) => (e.id === last.id ? { ...e, undone: true } : e)) }, { activity: `Undid: ${last.summary}` }); toast("Undone — previous prices restored"); }}><Undo2 size={12} /> Undo</button></div>}
      {sameTargets.length > 0 && lastAgreed && <div className="rate-same"><span>Apply the same {pct(Math.round(((lastAgreed.to - lastAgreed.list) / lastAgreed.list) * 1000) / 10)} to</span>{sameTargets.map((k) => <button type="button" key={k} onClick={() => commit(applySamePct(rates, meta, lastAgreed.key, [k]), `${RATE_SHORT[k]} set like ${RATE_SHORT[lastAgreed.key]}`, `${RATE_SHORT[k]} updated`)}>{RATE_SHORT[k]}</button>)}{sameTargets.length > 1 && <button type="button" className="all" onClick={() => commit(applySamePct(rates, meta, lastAgreed.key, sameTargets), `all rates set like ${RATE_SHORT[lastAgreed.key]}`, "All rates updated")}>All of them</button>}</div>}
      {rates.video > 0 && rates.dedicated > 0 && <p className="rate-foot">Dedicated is {(rates.dedicated / rates.video).toFixed(1)}× the integration price{avgViews > 0 ? ` · ${money(cpm(rates.dedicated, avgViews))} vs ${money(cpm(rates.video, avgViews))} CPM` : ""}</p>}
      {history.length > 0 && <button type="button" className="text-link rate-history-toggle" onClick={() => setShowHistory((v) => !v)}><History size={12} /> {showHistory ? "Hide" : "Show"} price history ({history.length})</button>}
      {showHistory && <ol className="rate-history">{timeline.map((e) => { const Icon = e.offer ? Send : SOURCE_ICON[e.source]; return <li key={e.id} className={e.undone ? "undone" : ""}><Icon size={12} /><span><strong>{e.summary}</strong><small>{e.offer ? "your email" : SOURCE_LABEL[e.source]} · {dateLabel(e.at)}{e.undone ? " · undone" : ""}{e.evidence ? ` · ${quoted(e.evidence)}` : ""}</small></span></li>; })}</ol>}
    </div>
      : <p className="muted-copy">No rates yet. Add what {creator.name.split(" ")[0]} charges for an integration, a dedicated video, shorts, posts, stories, streams, podcasts or UGC — plus add-ons like usage rights. When Gmail is connected and AI reading is on, prices they email or put in a media kit fill in by themselves.</p>)}
  </section>;
}
