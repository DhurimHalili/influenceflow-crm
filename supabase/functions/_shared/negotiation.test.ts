// Run: node --experimental-strip-types supabase/functions/_shared/negotiation.test.ts
import { applySamePct, awaitingYours, backfillList, dropMailOffers, dropRepeatOffers, negotiate, normalizeRateMeta, offerEvent, openOffers, priceTrail, reanchor, setListPrices, setYourPrice, theirPrices, undoEvent, type RateEvent } from "./negotiation.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const base = { video: 5000, dedicated: 8000, short: 1200, post: 900 };

// 1. Only the integration negotiated → dedicated follows −50 %, the rest untouched.
const a = negotiate(base, {}, { video: 2500 }, { source: "manual" });
eq("integration agreed", a.rates.video, 2500);
eq("dedicated follows -50%", a.rates.dedicated, 4000);
eq("short untouched", a.rates.short, 1200);
eq("dedicated marked auto", a.meta.dedicated?.status, "auto");
eq("integration marked negotiated", [a.meta.video?.status, a.meta.video?.pct, a.meta.video?.list], ["negotiated", -50, 5000]);
eq("summary", a.event?.summary, "Integrated 5,000 → 2,500 · Dedicated followed");

// 2. Both negotiated → both explicit, nothing inferred.
const b = negotiate(base, {}, { video: 3000, dedicated: 6000 }, { source: "email" });
eq("both explicit", [b.rates.video, b.rates.dedicated, b.meta.dedicated?.status], [3000, 6000, "negotiated"]);
eq("others untouched", [b.rates.short, b.rates.post], [1200, 900]);

// 3. Second round keeps the original list price.
const c = negotiate(a.rates, a.meta, { video: 2000 }, { source: "manual" });
eq("list stays 5000", [c.meta.video?.list, c.meta.video?.pct, c.rates.dedicated], [5000, -60, 3200]);

// 4. Undo restores exactly.
const d = undoEvent(a.rates, a.meta, a.event!);
eq("undo rates", [d.rates.video, d.rates.dedicated], [5000, 8000]);
eq("undo meta cleared", [d.meta.video, d.meta.dedicated], [undefined, undefined]);

// 5. Only dedicated negotiated → integration follows.
const e = negotiate(base, {}, { dedicated: 6000 }, { source: "manual" });
eq("integration follows -25%", e.rates.video, 3750);

// 6. Apply the same % to shorts on request.
const f = applySamePct(a.rates, a.meta, "video", ["short", "post"]);
eq("same % to short/post", [f.rates.short, f.rates.post], [600, 450]);

// 7. Sibling without a price is left alone.
const g = negotiate({ video: 5000 }, {}, { video: 4000 }, { source: "manual" });
eq("no dedicated price", g.rates.dedicated, undefined);

// 8. New media kit resets list prices.
const h = setListPrices(a.rates, a.meta, { video: 6000 }, { source: "media_kit" });
eq("media kit list", [h.rates.video, h.meta.video?.status, h.meta.video?.list], [6000, "list", 6000]);

// N. Deal agreed with no asking price on file; the kit (read later) had 4,000 → -25 %, not 0 %.
{
  const kit = setListPrices({}, {}, { dedicated: 6000, short: 800 }, { source: "media_kit", at: "2026-10-15T00:00:00Z" });
  const deal = negotiate(kit.rates, kit.meta, { video: 3000 }, { source: "email", at: "2026-11-03T00:00:00Z" });
  eq("without the kit price the deal reads 0 %", deal.meta.video?.pct, 0);
  const fix = backfillList(deal.rates, deal.meta, { video: 4000, dedicated: 6000 }, { source: "media_kit", at: "2026-11-07T00:00:00Z" });
  eq("kit price fills the list: -25 %", [fix.rates.video, fix.meta.video?.list, fix.meta.video?.pct], [3000, 4000, -25]);
  eq("dedicated follows -25 % from its kit price", [fix.rates.dedicated, fix.meta.dedicated?.status, fix.meta.dedicated?.pct], [4500, "auto", -25]);
  eq("shorts untouched", fix.rates.short, 800);
  eq("the agreed price never changes", fix.rates.video, 3000);
  eq("running it again changes nothing", backfillList(fix.rates, fix.meta, { video: 4000 }, { source: "media_kit" }).event, null);
  const real = negotiate({ video: 5000 }, {}, { video: 4000 }, { source: "email" });
  eq("a deal with a real list price is left alone", backfillList(real.rates, real.meta, { video: 4500 }, { source: "media_kit" }).event, null);
  const u = undoEvent(fix.rates, fix.meta, fix.event!);
  eq("undo puts the 0 % deal back", [u.rates.video, u.meta.video?.pct, u.rates.dedicated], [3000, 0, 6000]);
}

// ---- the asking price is the anchor: a lower price mid-negotiation is a counter ----
{
  const t0 = "2026-11-08T09:47:46.000Z", t1 = "2026-11-08T14:19:15.000Z", t2 = "2026-11-08T16:56:12.000Z", t3 = "2026-11-08T18:57:59.000Z", t4 = "2026-11-09T10:27:42.000Z";
  const ask = theirPrices({}, {}, { video: 5000 }, { at: t0, source: "email" });
  eq("first price = asking price", [ask.rates.video, ask.meta.video?.status, ask.meta.video?.list, ask.event?.summary], [5000, "list", 5000, "New asking prices: Integrated 5,000"]);
  const hist: RateEvent[] = [ask.event!];
  const o1 = offerEvent(ask.rates, ask.meta, hist, { key: "video", amount: 3200 }, { at: t1 });
  eq("your offer is kept, changes nothing", [o1?.summary, o1?.changes.length], ["You offered 3,200 for Integrated (-36% from 5,000)", 0]);
  hist.unshift(o1!);
  eq("same offer from the same email is not added twice", offerEvent(ask.rates, ask.meta, hist, { key: "video", amount: 3200 }, { at: t1 }), null);
  const down = theirPrices(ask.rates, ask.meta, { video: 4500 }, { at: t2, source: "email" });
  eq("they came down: counter, anchor stays", [down.rates.video, down.meta.video?.status, down.meta.video?.list, down.meta.video?.pct], [4500, "counter", 5000, -10]);
  eq("counter summary", down.event?.summary, "They came down: Integrated 5,000 → 4,500 (-10%)");
  hist.unshift(down.event!);
  hist.unshift(offerEvent(down.rates, down.meta, hist, { key: "video", amount: 3500 }, { at: t3 })!);
  eq("open offer = your latest", openOffers(hist).map((o) => [o.key, o.amount]), [["video", 3500]]);
  const deal = negotiate(down.rates, down.meta, { video: 3500 }, { at: t4, source: "email" });
  eq("deal measured from the first ask", [deal.rates.video, deal.meta.video?.list, deal.meta.video?.pct, deal.meta.video?.note, deal.event?.summary], [3500, 5000, -30, "Negotiated -30% from 5,000", "Integrated 5,000 → 3,500"]);
  hist.unshift(deal.event!);
  eq("no open offer once agreed", openOffers(hist), []);
  eq("the whole path", priceTrail(hist, "video").map((s) => [s.who, s.amount]), [["them", 5000], ["you", 3200], ["them", 4500], ["you", 3500], ["deal", 3500]]);
  const back = undoEvent(deal.rates, deal.meta, deal.event!);
  eq("undo the deal → back to their counter", [back.rates.video, back.meta.video?.status, back.meta.video?.list], [4500, "counter", 5000]);
  eq("agreed price restated later changes nothing", theirPrices(deal.rates, deal.meta, { video: 3500 }, { at: "2026-11-12T10:00:00.000Z", source: "email" }).event, null);
  const raised = theirPrices(ask.rates, ask.meta, { video: 6000 }, { at: t2, source: "email" });
  eq("a higher price is a new asking price", [raised.rates.video, raised.meta.video?.status, raised.meta.video?.list], [6000, "list", 6000]);
  const later = theirPrices(ask.rates, ask.meta, { video: 4000 }, { at: "2027-06-01T10:00:00.000Z", source: "email" });
  eq("a lower price months later is a new price list", [later.rates.video, later.meta.video?.status, later.meta.video?.list], [4000, "list", 4000]);
  const typed = theirPrices({ video: 5000 }, {}, { video: 4500 }, { at: t2, source: "email" });
  eq("a hand-typed price with no date is simply replaced", [typed.rates.video, typed.meta.video?.status], [4500, "list"]);
  const up = theirPrices(down.rates, down.meta, { video: 5000 }, { at: t3, source: "email" });
  eq("back up to the first ask: counter is off", [up.rates.video, up.meta.video?.status, up.meta.video?.pct], [5000, "list", 0]);
  const other = theirPrices(down.rates, down.meta, { short: 800 }, { at: t3, source: "email" });
  eq("another format's first price is a list price", [other.meta.short?.status, other.meta.video?.status], ["list", "counter"]);
}

// ---- reanchor: the real record that read "4,500 → 3,500 (−22.2 %)" ----
{
  const rates = { video: 3500 };
  const meta = { video: { at: "2026-11-09T10:27:42.000Z", pct: -22.2, list: 4500, note: "Negotiated -22.2% from 4,500", source: "email" as const, status: "negotiated" as const } };
  const history: RateEvent[] = [
    { at: "2026-11-09T10:27:42.000Z", id: "r3", source: "email", summary: "Integrated 4,500 → 3,500", evidence: "“I think $3,500 is a reasonable offer”", changes: [{ to: 3500, key: "video", from: 4500, kind: "negotiated", list: 4500, note: "Negotiated -22.2% from 4,500", prev: { at: "2026-11-08T16:56:12.000Z", pct: 0, list: 4500, note: "Their asking price", source: "email", status: "list" } }] },
    { at: "2026-11-08T16:56:12.000Z", id: "r2", source: "email", summary: "New asking prices: Integrated 4,500", changes: [{ to: 4500, key: "video", from: 5000, kind: "list", list: 4500, note: "Their asking price", prev: { at: "2026-11-08T09:47:46.000Z", pct: 0, list: 5000, note: "Their asking price", source: "email", status: "list" } }] },
    { at: "2026-11-08T09:47:46.000Z", id: "r1", source: "email", summary: "New asking prices: Integrated 5,000", changes: [{ to: 5000, key: "video", from: 0, kind: "list", list: 5000, note: "Their asking price", prev: null }] },
  ];
  const fix = reanchor(rates, meta, history)!;
  eq("agreed price untouched", fix.rates.video, 3500);
  eq("deal now measured from 5,000", [fix.meta.video?.list, fix.meta.video?.pct, fix.meta.video?.note], [5000, -30, "Negotiated -30% from 5,000"]);
  eq("history rewritten", fix.history.map((e) => e.summary), ["Integrated 5,000 → 3,500", "They came down: Integrated 5,000 → 4,500 (-10%)", "New asking prices: Integrated 5,000"]);
  eq("what was fixed", fix.fixed, [{ key: "video", from: 4500, to: 5000, agreed: 3500 }]);
  eq("the input is not mutated", [history[0].summary, history[1].changes[0].kind, meta.video.list], ["Integrated 4,500 → 3,500", "list", 4500]);
  eq("already right → nothing to do", reanchor(fix.rates, fix.meta, fix.history), null);
  const undone = undoEvent(fix.rates, fix.meta, fix.history[0]);
  eq("undo after the repair lands on the counter", [undone.rates.video, undone.meta.video?.status, undone.meta.video?.list], [4500, "counter", 5000]);
  eq("trail after the repair", priceTrail(fix.history, "video").map((s) => [s.label, s.amount]), [["Asked", 5000], ["They came down to", 4500], ["Agreed", 3500]]);

  // A sibling that followed the deal by the old % follows the real one — unless it was changed since.
  const a = theirPrices({}, {}, { video: 5000, dedicated: 10000 }, { at: "2026-11-01T10:00:00.000Z", source: "email" });
  const b = setListPrices(a.rates, a.meta, { video: 4500 }, { at: "2026-11-02T10:00:00.000Z", source: "email" });
  const c = negotiate(b.rates, b.meta, { video: 3600 }, { at: "2026-11-03T10:00:00.000Z", source: "email" });
  eq("before: dedicated followed -20%", [c.rates.dedicated, c.meta.video?.list], [8000, 4500]);
  const f2 = reanchor(c.rates, c.meta, [c.event!, b.event!, a.event!])!;
  eq("after: dedicated follows the real -28%", [f2.rates.video, f2.meta.video?.pct, f2.rates.dedicated, f2.meta.dedicated?.pct], [3600, -28, 7200, -28]);
  const manual = { ...c.rates, dedicated: 9000 };
  const f3 = reanchor(manual, { ...c.meta, dedicated: { list: 10000, status: "negotiated", pct: -10, at: "2026-11-05T10:00:00.000Z", source: "manual", note: "x" } }, [c.event!, b.event!, a.event!])!;
  eq("a sibling you changed since is left alone", [f3.rates.dedicated, f3.meta.video?.list], [9000, 5000]);
  // A genuinely new, lower list price long after is not a counter.
  const b2 = setListPrices(a.rates, a.meta, { video: 4500 }, { at: "2027-08-02T10:00:00.000Z", source: "email" });
  const c2 = negotiate(b2.rates, b2.meta, { video: 3600 }, { at: "2027-08-03T10:00:00.000Z", source: "email" });
  eq("old asking price is not an anchor", reanchor(c2.rates, c2.meta, [c2.event!, b2.event!, a.event!]), null);
  // A kit's price list replacing an email price is a list, not a counter.
  const kit = setListPrices(a.rates, a.meta, { video: 4500 }, { at: "2026-11-02T10:00:00.000Z", source: "media_kit" });
  const c3 = negotiate(kit.rates, kit.meta, { video: 3600 }, { at: "2026-11-03T10:00:00.000Z", source: "email" });
  eq("media kit price stays a list price", reanchor(c3.rates, c3.meta, [c3.event!, kit.event!, a.event!]), null);
}

// ---- the same offer said twice is one offer ----
{
  const ask = theirPrices({}, {}, { video: 2000 }, { at: "2026-10-01T10:00:00.000Z", source: "email" });
  const o1 = offerEvent(ask.rates, ask.meta, [ask.event!], { key: "video", amount: 1200 }, { at: "2026-10-02T10:00:00.000Z" })!;
  const h = [o1, ask.event!];
  eq("a follow-up repeating your offer adds nothing", offerEvent(ask.rates, ask.meta, h, { key: "video", amount: 1200 }, { at: "2026-10-06T10:00:00.000Z" }), null);
  eq("a new number is a new offer", offerEvent(ask.rates, ask.meta, h, { key: "video", amount: 1400 }, { at: "2026-10-06T10:00:00.000Z" })?.offer, { key: "video", amount: 1400 });
  const down = theirPrices(ask.rates, ask.meta, { video: 1800 }, { at: "2026-10-04T10:00:00.000Z", source: "email" });
  eq("same number again after they countered is a real step", offerEvent(down.rates, down.meta, [down.event!, ...h], { key: "video", amount: 1200 }, { at: "2026-10-06T10:00:00.000Z" })?.offer?.amount, 1200);
  // Stored twice by an older run (the real records): one is dropped, the trail shows it once.
  const twice: RateEvent[] = [{ ...o1, id: "dup", at: "2026-10-06T10:00:00.000Z" }, o1, ask.event!];
  eq("repeat dropped", dropRepeatOffers(twice).map((e) => e.id), [o1.id, ask.event!.id]);
  eq("nothing to drop → same array", dropRepeatOffers(h) === h, true);
  eq("trail shows the offer once", priceTrail(twice, "video").map((s) => [s.who, s.amount]), [["them", 2000], ["you", 1200]]);
}


// ---- Retro Renew (owner, Dec 2026): only the offer that moved them, then your latest offer on its own ----
{
  const ev = (at: string, e: Partial<RateEvent>): RateEvent => ({ id: at, at, source: "email", summary: "", changes: [], ...e } as RateEvent);
  const off = (at: string, amount: number) => ev(at, { offer: { key: "video", amount } });
  const ch = (from: number, to: number, kind: string) => [{ key: "video", from, to, kind, list: 4500, note: "", prev: null }] as unknown as RateEvent["changes"];
  const h: RateEvent[] = [
    ev("2026-11-09T17:23:51Z", { changes: ch(0, 4500, "list") }),
    off("2026-11-09T20:53:28Z", 2500), off("2026-11-17T22:59:29Z", 3450),
    ev("2026-11-19T01:57:22Z", { changes: ch(4500, 4200, "counter") }),
    off("2026-11-19T07:40:30Z", 3800), off("2026-11-24T22:45:00Z", 3200),
    ev("2026-12-01T16:05:29Z", { changes: ch(4200, 4200, "counter") }),
  ];
  eq("Retro Renew: asked → the offer that moved them → their counter → your latest offer", priceTrail(h, "video").map((s) => `${s.label} ${s.amount}`), ["Asked 4500", "You offered 3450", "They came down to 4200", "Your latest offer 3200"]);
  eq("a newer offer replaces the latest one", priceTrail([...h, off("2026-12-02T10:00:00Z", 1000)], "video").slice(-1).map((s) => `${s.label} ${s.amount}`), ["Your latest offer 1000"]);
  eq("when they move again, that offer shows as what moved them", priceTrail([...h, ev("2026-12-03T10:00:00Z", { changes: ch(4200, 3900, "counter") })], "video").map((s) => `${s.label} ${s.amount}`), ["Asked 4500", "You offered 3450", "They came down to 4200", "You offered 3200", "They came down to 3900"]);
  eq("an offer from an email you unsent is dropped", dropMailOffers([{ ...off("2026-11-24T20:56:50Z", 4000), mail: "m1" }, ...h], ["m1"]).length, h.length);
  eq("offers open before a date", openOffers(h, "2026-11-19T01:57:22Z").map((o) => o.amount), [3450]);
}

// Prices in their currency (owner, Dec 2026 — Ancient Gameplays asked €850, you offered €700; your prices are in USD).
{
  const at0 = "2026-12-01T10:00:00Z";
  const ask = theirPrices({ video: 0, short: 300 }, {}, { video: 850 }, { source: "email", at: at0, cur: "EUR" });
  eq("their € price is kept as they said it", ask.meta.video?.fx, { cur: "EUR", amount: 850, list: 850 });
  eq("…and counts nowhere until you set yours", [ask.rates.video, awaitingYours(ask.rates, ask.meta, "video"), ask.rates.short], [0, true, 300]);
  eq("summary in their currency", ask.event?.summary, "New asking prices: Integrated €850");
  eq("the change carries the currency", [ask.event?.changes[0].cur, ask.event?.changes[0].to], ["EUR", 850]);
  const again = theirPrices(ask.rates, ask.meta, { video: 850 }, { source: "email", at: "2026-12-02T10:00:00Z", cur: "EUR" });
  eq("the same € price said again changes nothing", again.event, null);
  const offer = offerEvent(ask.rates, ask.meta, [ask.event!], { key: "video", amount: 700, cur: "EUR" }, { at: "2026-12-02T14:23:47Z" });
  eq("your € offer, measured from their € ask", [offer?.summary, offer?.offer], ["You offered €700 for Integrated (-17.6% from €850)", { key: "video", amount: 700, cur: "EUR" }]);
  const usd = offerEvent(ask.rates, ask.meta, [ask.event!, offer!], { key: "video", amount: 700 }, { at: "2026-12-03T10:00:00Z" });
  eq("$700 after €700 is a different offer, never measured from euros", usd?.summary, "You offered 700 for Integrated");
  const down = theirPrices(ask.rates, ask.meta, { video: 800 }, { source: "email", at: "2026-12-04T10:00:00Z", cur: "EUR" });
  eq("a lower € price while fresh = their counter", [down.meta.video?.status, down.meta.video?.fx, down.meta.video?.pct], ["counter", { cur: "EUR", amount: 800, list: 850 }, -5.9]);
  eq("counter summary", down.event?.summary, "They came down: Integrated €850 → €800 (-5.9%)");
  const deal = negotiate(down.rates, down.meta, { video: 750 }, { source: "email", at: "2026-12-05T10:00:00Z", cur: "EUR" });
  eq("a € deal, measured from their first € ask", [deal.meta.video?.status, deal.meta.video?.pct, deal.meta.video?.note, deal.rates.video], ["negotiated", -11.8, "Negotiated -11.8% from €850", 0]);
  const hist = [deal.event!, down.event!, offer!, ask.event!];
  eq("the trail stays in their currency", priceTrail(hist, "video").map((x) => `${x.label} ${x.amount} ${x.cur}`), ["Asked 850 EUR", "You offered 700 EUR", "They came down to 800 EUR", "Agreed 750 EUR"]);
  // You enter your own price: $815 for their €750.
  const mine = setYourPrice(deal.rates, deal.meta, "video", 815, { home: "USD", at: "2026-12-05T11:00:00Z" });
  eq("your price goes on the card", [mine.rates.video, awaitingYours(mine.rates, mine.meta, "video")], [815, false]);
  eq("their ask follows by your rate; the % stays", [mine.meta.video?.list, mine.meta.video?.pct, mine.meta.video?.fx?.rate], [924, -11.8, 1.0867]);
  eq("conversion summary", mine.event?.summary, "Integrated: their €750 = $815 (your price)");
  eq("your price isn't a step of the negotiation", priceTrail([mine.event!, ...hist], "video").length, 4);
  const back = undoEvent(mine.rates, mine.meta, mine.event!);
  eq("undo puts it back to waiting", [back.rates.video, awaitingYours(back.rates, back.meta, "video")], [0, true]);
  const next = theirPrices(mine.rates, mine.meta, { video: 900 }, { source: "email", at: "2027-06-01T10:00:00Z", cur: "EUR" });
  eq("a new € price waits for yours again, your last rate kept for the prefill", [next.rates.video, next.meta.video?.fx], [0, { cur: "EUR", amount: 900, list: 900, rate: 1.0867 }]);
  const inUsd = theirPrices(ask.rates, ask.meta, { video: 950 }, { source: "email", at: "2026-12-06T10:00:00Z" });
  eq("a price in your currency replaces the € one", [inUsd.rates.video, inUsd.meta.video?.fx, inUsd.meta.video?.status], [950, undefined, "list"]);
  // Family: the integration agreed in € → a dedicated priced in $ follows by the same %.
  const fam = negotiate({ video: 0, dedicated: 2000 }, { video: { list: 0, status: "list", pct: 0, at: at0, source: "email", note: "", fx: { cur: "EUR", amount: 1000, list: 1000 } } }, { video: 800 }, { source: "email", cur: "EUR", at: "2026-12-02T10:00:00Z" });
  eq("the $ dedicated follows the € deal by its %", [fam.rates.dedicated, fam.meta.dedicated?.status, fam.meta.dedicated?.pct], [1600, "auto", -20]);
  const kit = setListPrices({}, {}, { video: 1200, short: 400 }, { source: "media_kit", cur: "CHF" });
  eq("a kit in CHF", [kit.event?.summary, kit.meta.short?.fx?.cur], ["New asking prices: Integrated CHF\u00a01,200, Short CHF\u00a0400", "CHF"]);
  eq("the stored record is checked on read", normalizeRateMeta({ video: { list: 0, status: "list", fx: { cur: "ZWL", amount: 5 } }, short: { list: 0, status: "list", fx: { cur: "GBP", amount: 300, rate: "x" } } }), { video: { list: 0, status: "list", pct: 0, at: "", source: "manual", note: "" }, short: { list: 0, status: "list", pct: 0, at: "", source: "manual", note: "", fx: { cur: "GBP", amount: 300, list: 300 } } });
  eq("reanchor leaves € histories alone", reanchor(down.rates, down.meta, [down.event!, ask.event!]), null);
}

console.log(fail ? `${fail} failed` : "all passed");
if (typeof process !== "undefined") process.exit(fail ? 1 : 0);
