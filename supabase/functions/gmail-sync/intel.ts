import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { aiCan, aiEnabled, aiReadyAt, checkAgreement, hasAudience, QuotaExhausted, readAttachment, readCreatorEmail, storedReading, type AudienceFacts, type FileReading } from "../_shared/ai.ts";
import { decodeEntities } from "../_shared/leadScanner.ts";
import { dropBlocks, mapTags } from "../_shared/htmlText.ts";
import { awaitingYours, backfillList, dropRepeatOffers, isRateCurrency, negotiate, normalizeRateHistory, normalizeRateMeta, offerEvent, openOffers, reanchor, setListPrices, theirPrices, type RateCurrency, type RateEvent, type RateKey, type RateMetaMap, type Rates } from "../_shared/negotiation.ts";
import { isPlainYes, mentionsMoneyOrAudience, moneyMentions, ownText, readAgainstOffer, readMine, readOffer, readPrices, saysAmount, statesAudience, yesToTheirPrice, type PriceHit } from "../_shared/priceReader.ts";
import { listPrice } from "../_shared/negotiation.ts";
import { backsOut, dealHold } from "../_shared/dealWords.ts";
import { joinReadings } from "../../../web/src/lib/audience.ts";
import { cleanSeen, ownerNote, ownerOf, type Owner, type OwnerWhy } from "../../../web/src/lib/fileOwner.ts";

// What a creator's email adds to their CRM profile:
//   • attachments that are a media kit / rate card / stats screenshot: PDF or
//     image, real type checked by its first bytes (not its name — PDFs often
//     arrive as "application/octet-stream"). Up to 10 MB → private storage;
//     10–25 MB → kept in Gmail (no storage used) and fetched when you download;
//   • kit LINKS (Canva, Google Drive / Slides / Docs, Dropbox, OneDrive…): saved
//     as a link; public Drive/Dropbox PDFs are downloaded and stored as files;
//   • AI reading (Claude or Gemini, see _shared/ai.ts) fills the "Verified"
//     audience panel and asking prices; when the AI is out of quota the file
//     waits in a queue and is read on a later run;
//   • prices: AI when available, otherwise strict rules (_shared/priceReader.ts).
//     A creator's plain "sounds good" to the ONE price you offered is an agreement.
//   • Older mail (sent before this existed) is gone through too, oldest first per
//     creator — and it never overwrites a price you typed or changed later.
//   • YOUR emails to a creator are read too: a price of your own is an offer
//     (→ Negotiating); a yes to one of their prices ("the $500 looks good") is an
//     agreement (→ the price is marked negotiated and they move to Roster).
//   • Status only moves forward (Negotiating, then Roster), only from a live
//     stage, and only for mail newer than the status you last set by hand.
//   • The first price they name is the anchor. A lower one while it is fresh is
//     a counter (the anchor stays), your offers are kept in the same history,
//     and a yes to the amount you offered is an agreement even when nobody
//     names the format. What the AI reports must be written in the email.
// Email bodies are read in memory and never stored.

type Admin = SupabaseClient;
type Part = { partId?: string; mimeType?: string; filename?: string; body?: { data?: string; size?: number; attachmentId?: string }; parts?: Part[]; headers?: { name: string; value: string }[] };
export type FullMessage = { id: string; threadId: string; labelIds?: string[]; payload?: Part; snippet?: string; internalDate?: string };
export type Attachment = { filename: string; mime: string; size: number; attachmentId: string; partId: string; inline: boolean };
export type Fetcher = <T>(path: string) => Promise<T>;

const MAX_STORE = 10 * 1024 * 1024;
const MAX_GMAIL = 25 * 1024 * 1024;
const MAX_AI = 14 * 1024 * 1024;
const USER_QUOTA = 300 * 1024 * 1024;
const ALLOWED: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const AI_DAILY_LIMIT = 150;

// Base64url → bytes without an intermediate binary string (edge functions have little memory).
const B64 = new Uint8Array(128).fill(255);
"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789".split("").forEach((c, i) => (B64[c.charCodeAt(0)] = i));
B64[43] = 62; B64[45] = 62; B64[47] = 63; B64[95] = 63; // + - / _
export const b64urlToBytes = (data: string) => {
  let len = data.length;
  while (len && data.charCodeAt(len - 1) === 61) len--; // "="
  const out = new Uint8Array(Math.floor((len * 3) / 4));
  let o = 0, buf = 0, bits = 0;
  for (let i = 0; i < len; i++) {
    const v = B64[data.charCodeAt(i) & 127];
    if (v === 255) continue;
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; }
  }
  return o === out.length ? out : out.subarray(0, o);
};
const bytesToB64 = (bytes: Uint8Array) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
/** Plain text of a sender's HTML — one linear pass (htmlText.ts), so no email can stall the read. Links keep their address. */
const htmlToText = (html: string) =>
  decodeEntities(mapTags(dropBlocks(html, ["script", "style"]), (tag) => {
    if (/^a\s/i.test(tag)) { const href = /href=["']([^"']{1,4000})["']/i.exec(tag)?.[1]; return href ? ` ${href} ` : " "; }
    if (/^br\b/i.test(tag)) return "\n";
    return /^\/(p|div|tr|li|h\d)$/i.test(tag) ? "\n" : " ";
  })).replace(/[^\S\n]+/g, " ").replace(/ ?\n[\s]*/g, "\n").trim();

/** Plain text of a message and its attachment list — read in memory only. */
export function bodyOf(message: FullMessage): { text: string; html: string; attachments: Attachment[] } {
  let plain = "";
  let html = "";
  const attachments: Attachment[] = [];
  const walk = (part?: Part) => {
    if (!part) return;
    const mime = (part.mimeType || "").toLowerCase();
    if (part.filename && part.body?.attachmentId) {
      const h = (n: string) => part.headers?.find((x) => x.name.toLowerCase() === n)?.value || "";
      attachments.push({ filename: part.filename, mime, size: part.body.size || 0, attachmentId: part.body.attachmentId, partId: part.partId || "", inline: !!h("content-id") && !/attachment/i.test(h("content-disposition")) });
    } else if (mime === "text/plain" && part.body?.data && !plain) plain = new TextDecoder().decode(b64urlToBytes(part.body.data));
    else if (mime === "text/html" && part.body?.data && !html) html = new TextDecoder().decode(b64urlToBytes(part.body.data));
    for (const p of part.parts || []) walk(p);
  };
  walk(message.payload);
  return { text: (plain || htmlToText(html)).slice(0, 20000), html: html.slice(0, 200000), attachments };
}

/** The file really is what it says: PDF / PNG / JPEG / WEBP magic bytes. */
export const sniff = (b: Uint8Array): string | null => {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
};
/** Pixel width × height of a PNG / JPEG / WEBP from its first bytes, or null. */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const kind = sniff(b);
  if (kind === "image/png" && b.length >= 24) return { w: u32(16), h: u32(20) };
  if (kind === "image/jpeg") {
    for (let i = 2; i + 9 < b.length && i < 2_000_000;) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { w: u16(i + 7), h: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (kind === "image/webp" && b.length >= 30) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === "VP8X") return { w: le24(24) + 1, h: le24(27) + 1 };
    if (chunk === "VP8 ") return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
    if (chunk === "VP8L") { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
  }
  return null;
}
/**
 * A picture pasted into the email body: a logo or signature banner, or the creator's stats pasted straight in
 * (YouTube Studio screenshots, Ancient Gameplays Dec 8 2026). Logos and banners are small or thin; a screenshot is
 * at least 600 × 300.
 */
export const looksLikeScreenshot = (size: { w: number; h: number } | null) => !!size && size.w >= 600 && size.h >= 300 && size.w / size.h <= 6;

const sha256 = async (b: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>)), (x) => x.toString(16).padStart(2, "0")).join("");
const safeName = (name: string) => name.replace(/[^\w.\- ()]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "file";
const KIT_WORDS = /media[\s_-]?kit|rate[\s_-]?card|\brates\b|press[\s_-]?kit|\bkit\b|\bstats\b|insights|analytics|demographic|audience|\bdeck\b|one[\s_-]?pager|portfolio/i;
const looksLikeKit = (name: string) => KIT_WORDS.test(name);
const declaredOk = (att: Attachment) => !!ALLOWED[att.mime] || (/^(application\/(octet-stream|x-pdf|download|force-download)|binary\/octet-stream)$/.test(att.mime) && /\.(pdf|png|jpe?g|webp)$/i.test(att.filename));

type CreatorRow = { pipeline_status?: string; id: string; name: string; rates: Partial<Rates> | null; rate_meta: unknown; rate_history: unknown; audience: Record<string, unknown> | null; socials: { handle?: string }[] | null };
type FileRow = { id: string; creator_id: string; path: string; filename: string; mime: string; size: number; received_at: string; storage: string; gmail_id: string; part_id: string; mailbox: string; kind: string; ai_attempts: number; source?: string };

export async function aiAllowed(admin: Admin, userId: string) {
  if (!aiEnabled()) return false;
  const { data } = await admin.rpc("ai_take", { p_user: userId, p_limit: AI_DAILY_LIMIT });
  return data === true;
}

const audienceBlock = (facts: AudienceFacts, extra: Record<string, unknown>) => ({
  top_countries: facts.topCountries, age_ranges: facts.ageRanges, gender_female_pct: facts.genderFemalePct, gender_male_pct: facts.genderMalePct, avg_views: facts.avgViews,
  followers: facts.followers, engagement_rate: facts.engagementRate, ...extra,
});

// ---- one creator's profile, changed in memory and saved once -----------------------

class Profile {
  rates: Partial<Rates>;
  meta: RateMetaMap;
  history: RateEvent[];
  audience: Record<string, unknown>;
  activities: string[] = [];
  touched = false;
  /** Audience slots this run changed — only these are written (your own numbers, choices and asks are never touched). */
  private audienceSlots = new Set<"verified" | "claimed">();
  /** The furthest stage this mail proves: Negotiating (prices on the table) or Roster (a price agreed). */
  stage: { status: "negotiating" | "roster"; at: string; why: string } | null = null;
  private manual: Set<RateKey>;
  /** Prices read from their analyzed media kits / rate cards (oldest first). */
  kits: { at: string; rates: { key: RateKey; amount: number; currency: string }[] }[] = [];
  constructor(public c: CreatorRow, private admin: Admin, readonly userId: string, private currency: string) {
    this.rates = { ...(c.rates || {}) };
    this.meta = normalizeRateMeta(c.rate_meta);
    this.history = normalizeRateHistory(c.rate_history);
    this.audience = { ...(c.audience || {}) };
    // A price with no history behind it was typed by hand — older mail never replaces it.
    this.manual = new Set((Object.keys(this.rates) as RateKey[]).filter((k) => Number(this.rates[k]) > 0 && (!this.meta[k] || this.meta[k]!.source === "manual")));
  }
  /** Prices from mail sent at `at` may change these keys (never a hand-typed price from older mail, never anything changed after that email). */
  private allowed(prices: Partial<Record<RateKey, number>>, at: string, historical: boolean) {
    return Object.fromEntries(Object.entries(prices).filter(([k]) => {
      const key = k as RateKey;
      if (historical && this.manual.has(key)) return false;
      const changed = this.meta[key]?.at;
      // The same email read again (rules got better) may correct what it said.
      return !changed || changed <= at;
    })) as Partial<Record<RateKey, number>>;
  }
  /** Prices in your currency (cur = undefined), and in each other currency the card keeps — never mixed. */
  private byCurrency(list: { key: RateKey; amount: number; currency: string }[]) {
    const out = new Map<RateCurrency | undefined, Partial<Record<RateKey, number>>>();
    for (const r of list) {
      const said = (r.currency || this.currency).toUpperCase();
      if (said !== this.currency && !isRateCurrency(said)) continue; // see `unkept`
      const cur = said === this.currency ? undefined : (said as RateCurrency);
      out.set(cur, { ...(out.get(cur) || {}), [r.key]: r.amount });
    }
    return out;
  }
  private money(list: { key: RateKey; amount: number; currency: string }[]) {
    return this.byCurrency(list).get(undefined) || {};
  }
  /**
   * A price in a currency the card doesn't keep (only the big six are read) is never converted or saved: it is
   * said in the activity log instead of vanishing — and the status still moves.
   */
  private unkept(list: { key: RateKey; amount: number; currency: string }[], who: "they" | "you") {
    const other = list.filter((r) => r.currency && r.currency.toUpperCase() !== this.currency && !isRateCurrency(r.currency.toUpperCase()));
    if (!other.length) return;
    const what = other.map((r) => `${r.amount.toLocaleString("en-US")} ${r.currency.toUpperCase().slice(0, 8)} for ${RATE_WORD[r.key] || r.key}`).join(", ");
    this.activities.push(`${who === "they" ? `${this.c.name} asked` : `You offered ${this.c.name}`} ${what} by email — not saved on the rate card: it keeps USD, EUR, GBP, CHF, CAD and AUD`);
  }
  listPrices(list: { key: RateKey; amount: number; currency: string }[], at: string, source: "email" | "media_kit", evidence: string, historical: boolean, label: string) {
    if (source === "email" && !historical) this.unkept(list, "they"); // said once, when the email arrives
    let any = false;
    for (const [cur, all] of this.byCurrency(list)) {
      const prices = this.allowed(all, at, historical);
      if (!Object.keys(prices).length) continue;
      // A kit is a price list. A price in an email is read against the asking
      // price on file: lower while it is fresh = they came down (a counter).
      // In another currency it is kept as they said it, waiting for your own price.
      const done = source === "email" ? theirPrices(this.rates, this.meta, prices, { at, source, evidence, cur }) : setListPrices(this.rates, this.meta, prices, { at, source, evidence, cur });
      if (!done.event) continue;
      this.rates = done.rates; this.meta = done.meta; this.history.unshift(done.event); this.touched = true; any = true;
      const down = done.event.changes.some((c) => c.kind === "counter");
      const yours = cur ? ` — in ${cur}: set your ${this.currency} price on the rate card` : "";
      this.activities.push(`${down ? `${this.c.name} ${done.event.summary.replace(/^They came down/, "came down")}` : `${this.c.name}: ${label}${done.event.summary.replace(/^New asking prices: /, "")}`}${yours}`);
    }
    return any;
  }
  /** A price you put on the table: kept in the history (nothing on the card changes). */
  offered(offer: { key: RateKey; amount: number; currency: string; quote?: string }, at: string, mail?: string, historical = false) {
    const said = (offer.currency || this.currency).toUpperCase();
    if (said !== this.currency && !isRateCurrency(said)) { if (!historical) this.unkept([offer], "you"); return false; }
    const cur = said === this.currency ? undefined : (said as RateCurrency);
    const event = offerEvent(this.rates, this.meta, this.history, { key: offer.key, amount: offer.amount, cur }, { at, evidence: offer.quote ? `“${offer.quote}”` : "", mail });
    if (!event) return false;
    // Newest first — an offer read from older mail goes where it belongs in time.
    const i = this.history.findIndex((e) => e.at <= event.at);
    this.history.splice(i < 0 ? this.history.length : i, 0, event);
    // Read out of order (older mail last), a later email may now repeat this one.
    this.history = dropRepeatOffers(this.history);
    this.touched = true;
    return true;
  }
  /** Your offers still open (at the time of `at` when an older email is read again), and each format's asking price. */
  table(at?: string) {
    const asking: Partial<Record<RateKey, number>> = {};
    const cur: Partial<Record<RateKey, string>> = {};
    for (const k of new Set([...Object.keys(this.rates), ...Object.keys(this.meta)] as RateKey[])) {
      const fx = this.meta[k]?.fx;
      // A price still in their currency is read in it; once you set yours, in yours.
      if (fx && awaitingYours(this.rates, this.meta, k)) { asking[k] = fx.list; cur[k] = fx.cur; }
      else if (Number(this.rates[k]) > 0) asking[k] = listPrice(this.rates, this.meta, k);
    }
    return { offers: openOffers(this.history, at), asking, cur, home: this.currency };
  }
  /** Where each price stands now when they came down (their counter), in the currency it is in. */
  current() {
    const out: Partial<Record<RateKey, number>> = {};
    for (const k of Object.keys(this.meta) as RateKey[]) {
      if (this.meta[k]?.status !== "counter") continue;
      if (awaitingYours(this.rates, this.meta, k)) out[k] = this.meta[k]!.fx!.amount;
      else if (Number(this.rates[k]) > 0) out[k] = Number(this.rates[k]);
    }
    return out;
  }
  /** Their kit's asking price for each key (latest kit sent on or before `at`, else the latest one). */
  kitAsking(at?: string) {
    const out: Partial<Record<RateKey, number>> = {};
    const kits = [...this.kits].sort((a, b) => a.at.localeCompare(b.at));
    const before = at ? kits.filter((k) => k.at <= at) : kits;
    for (const k of (before.length ? before : kits)) Object.assign(out, this.money(k.rates));
    return out;
  }
  /** A deal agreed with no asking price on file gets the kit's price as its list (and its real %). */
  fixFromKits(label = "") {
    const asking = this.kitAsking();
    if (!Object.keys(asking).length) return false;
    const done = backfillList(this.rates, this.meta, asking, { source: "media_kit", evidence: "Asking price from their media kit" });
    if (!done.event) return false;
    this.rates = done.rates; this.meta = done.meta; this.history.unshift(done.event); this.touched = true;
    this.activities.push(`${this.c.name}: ${label}${done.event.summary}`);
    return true;
  }
  agree(list: { key: RateKey; amount: number; currency: string }[], at: string, evidence: string, historical: boolean, label: string) {
    let any = false;
    // A deal in another currency is kept in it (the family follows by the same %), waiting for your own price.
    for (const [cur, all] of this.byCurrency(list)) {
      if (!cur) continue;
      const prices = this.allowed(all, at, historical);
      const done = Object.keys(prices).length ? negotiate(this.rates, this.meta, prices, { at, source: "email", evidence, cur }) : null;
      if (!done?.event) continue;
      this.rates = done.rates; this.meta = done.meta; this.history.unshift(done.event); this.touched = true; any = true;
      this.activities.push(`${label} ${this.c.name}: ${done.event.summary} — in ${cur}: set your ${this.currency} price on the rate card`);
    }
    const prices = this.allowed(this.money(list), at, historical);
    if (!Object.keys(prices).length) return any;
    // No asking price on file for what they agreed, but their media kit has one:
    // that's the price you negotiated from.
    const asking = this.kitAsking(at);
    const missing = Object.fromEntries((Object.keys(prices) as RateKey[]).filter((k) => !listPrice(this.rates, this.meta, k) && asking[k]).map((k) => [k, asking[k]!])) as Partial<Record<RateKey, number>>;
    if (Object.keys(missing).length) {
      const kitAt = [...this.kits].filter((k) => k.at <= at).map((k) => k.at).sort().pop() || at;
      const listed = setListPrices(this.rates, this.meta, missing, { at: kitAt < at ? kitAt : at, source: "media_kit", evidence: "Asking price from their media kit" });
      if (listed.event) { this.rates = listed.rates; this.meta = listed.meta; this.history.unshift(listed.event); this.touched = true; }
    }
    const done = negotiate(this.rates, this.meta, prices, { at, source: "email", evidence });
    if (!done.event) return any;
    this.rates = done.rates; this.meta = done.meta; this.history.unshift(done.event); this.touched = true;
    this.activities.push(`${label} ${this.c.name}: ${done.event.summary}`);
    return true;
  }
  reach(status: "negotiating" | "roster", at: string, why: string) {
    const rank = { negotiating: 1, roster: 2 };
    if (!this.stage || rank[status] > rank[this.stage.status] || (rank[status] === rank[this.stage.status] && at > this.stage.at)) this.stage = { status, at, why };
  }
  /** Prices this same email set before but no longer says (a misread, e.g. a bundle read as a dedicated video): put them back. */
  forget(at: string, keep: RateKey[]) {
    // Only what the rules read from this very email (the AI's readings are left alone).
    const byRules = new Set(this.history.filter((e) => e.at === at && (e.evidence || "").startsWith("Read by rules")).flatMap((e) => e.changes.map((c) => c.key)));
    const wrong = (Object.keys(this.meta) as RateKey[]).filter((k) => byRules.has(k) && this.meta[k]?.at === at && this.meta[k]?.source === "email" && this.meta[k]?.status === "list" && !keep.includes(k));
    if (!wrong.length) return;
    const changes = wrong.map((k) => ({ key: k, from: Number(this.rates[k]) || 0, to: 0, list: Number(this.rates[k]) || 0, kind: "list" as const, note: "Corrected: read wrongly before", prev: this.meta[k] || null }));
    for (const k of wrong) { this.rates[k] = 0; delete this.meta[k]; }
    this.history.unshift({ id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, at: new Date().toISOString(), source: "email", summary: `Corrected after re-reading the email: removed ${wrong.join(", ")}`, changes });
    this.touched = true;
    this.activities.push(`${this.c.name}: corrected prices read wrongly from an older email`);
  }
  setAudience(slot: "verified" | "claimed", block: Record<string, unknown>, at: string) {
    const prev = this.audience[slot] as { at?: string } | undefined;
    if (prev?.at && prev.at > at) return false; // a newer kit/claim already there
    // Stats sent as several screenshots (ages, gender, countries): each adds its part instead of wiping the others.
    this.audience[slot] = slot === "verified" ? joinReadings(prev, block) : block; this.touched = true; this.audienceSlots.add(slot);
    return true;
  }
  async save() {
    if (this.stage) await this.moveStatus(this.stage);
    if (this.touched) {
      // The audience column also holds what the app keeps there (your own numbers, kits you said yes or no to):
      // re-read it right before writing and change only the slots read from this mail, so an edit you made while
      // this run was reading is never overwritten.
      let audience: Record<string, unknown> | undefined;
      if (this.audienceSlots.size) {
        const { data: now } = await this.admin.from("creators").select("audience").eq("id", this.c.id).eq("user_id", this.userId).maybeSingle();
        audience = { ...((now?.audience as Record<string, unknown> | null) || {}) };
        for (const slot of this.audienceSlots) audience[slot] = this.audience[slot];
      }
      await this.admin.from("creators").update({ rates: this.rates, rate_meta: this.meta, rate_history: this.history.slice(0, 60), ...(audience ? { audience } : {}) }).eq("id", this.c.id).eq("user_id", this.userId);
      if (audience) this.audience = audience;
    }
    if (this.activities.length) await this.admin.from("activities").insert(this.activities.slice(0, 8).map((t) => ({ user_id: this.userId, text: t.slice(0, 500), at: new Date().toISOString(), entity_type: "creator", entity_id: this.c.id })));
    this.activities = [];
    this.touched = false;
    this.audienceSlots.clear();
    this.stage = null;
  }
  private async moveStatus(stage: NonNullable<Profile["stage"]>) {
    const { data: row } = await this.admin.from("creators").select("pipeline_status, status_updated_at, archived_at").eq("id", this.c.id).eq("user_id", this.userId).maybeSingle();
    if (!row || row.archived_at) return;
    const RANK: Record<string, number> = { new: 0, contacted: 1, no_reply: 1, inbound: 1, replied: 2, negotiating: 3, roster: 4 };
    const now = RANK[row.pipeline_status as string];
    // Signed and Denied are yours; a status you set by hand wins over older mail.
    if (now === undefined || RANK[stage.status] <= now) return;
    // Compared as times, not text ("…47.000Z" vs "…47+00:00"): the email that moved them to Replied may also carry prices.
    if (row.status_updated_at && Date.parse(stage.at) < Date.parse(row.status_updated_at)) return;
    const at = stage.at > new Date().toISOString() ? new Date().toISOString() : stage.at;
    const patch: Record<string, unknown> = { pipeline_status: stage.status, status_updated_at: at, status_source: "gmail" };
    if (stage.status === "roster") patch.on_roster = true;
    const { error } = await this.admin.from("creators").update(patch).eq("id", this.c.id).eq("user_id", this.userId).eq("pipeline_status", row.pipeline_status);
    if (!error) this.activities.push(`Gmail: ${this.c.name} moved to ${stage.status === "roster" ? "Roster" : "Negotiating"} — ${stage.why}`);
  }
  /**
   * They took back a deal Gmail read (owner, Dec 10 2026 — a manager said "we will have to pass on $1,500" days
   * after Gmail moved them to Roster): back to Negotiating. Only a Roster that Gmail set, from an email newer than
   * that move and within 3 weeks of it; a Roster or Signed you set yourself is never touched.
   */
  async retract(at: string, quote: string) {
    const { data: row } = await this.admin.from("creators").select("pipeline_status, status_updated_at, status_source, archived_at").eq("id", this.c.id).eq("user_id", this.userId).maybeSingle();
    if (!row || row.archived_at || row.pipeline_status !== "roster" || row.status_source !== "gmail" || !row.status_updated_at) return false;
    const since = Date.parse(at) - Date.parse(row.status_updated_at);
    if (!(since > 0 && since <= 21 * 86_400_000)) return false;
    const { error } = await this.admin.from("creators").update({ pipeline_status: "negotiating", on_roster: false, status_updated_at: at, status_source: "gmail" }).eq("id", this.c.id).eq("user_id", this.userId).eq("pipeline_status", "roster").eq("status_source", "gmail");
    if (error) return false;
    this.activities.push(`Gmail: ${this.c.name} moved back to Negotiating — their email takes the deal back (“${quote}”). If the deal still stands, move them to Roster.`);
    return true;
  }
}

async function loadProfile(admin: Admin, userId: string, creatorId: string, currency: string) {
  const [{ data }, { data: kits }] = await Promise.all([
    admin.from("creators").select("id, name, rates, rate_meta, rate_history, audience, socials, pipeline_status").eq("id", creatorId).eq("user_id", userId).maybeSingle(),
    admin.from("creator_files").select("received_at, created_at, analysis").eq("user_id", userId).eq("creator_id", creatorId).eq("status", "analyzed").in("kind", ["media_kit", "rate_card", "stats_screenshot"]).limit(20),
  ]);
  if (!data) return null;
  const p = new Profile(data as CreatorRow, admin, userId, currency);
  p.kits = kitsOf(kits || []);
  return p;
}

type KitRow = { received_at: string | null; created_at: string; analysis: { rates?: unknown } | null };
const kitsOf = (rows: KitRow[]) =>
  rows.map((r) => ({
    at: r.received_at || r.created_at,
    rates: (Array.isArray(r.analysis?.rates) ? r.analysis!.rates : [])
      .map((x) => x as { key?: unknown; amount?: unknown; currency?: unknown })
      .filter((x) => typeof x.key === "string" && Number(x.amount) > 0)
      .map((x) => ({ key: x.key as RateKey, amount: Number(x.amount), currency: String(x.currency || "").toUpperCase() })),
  })).filter((k) => k.rates.length);

/**
 * Deals agreed before their media kit's prices were on file read "0 %". Every
 * read run: any creator with an analyzed kit and a deal with no real asking
 * price gets the kit's price as the list (the agreed price never changes).
 */
export async function repairKitLists(admin: Admin, userId: string, currency: string, max = 20) {
  const { data: files } = await admin.from("creator_files").select("creator_id").eq("user_id", userId).eq("status", "analyzed").in("kind", ["media_kit", "rate_card", "stats_screenshot"]).limit(500);
  const ids = Array.from(new Set((files || []).map((f) => f.creator_id)));
  if (!ids.length) return 0;
  const { data: rows } = await admin.from("creators").select("id, rates, rate_meta").eq("user_id", userId).in("id", ids);
  const needs = (rows || []).filter((r) => {
    const meta = normalizeRateMeta(r.rate_meta);
    const rates = (r.rates || {}) as Partial<Rates>;
    return (Object.keys(meta) as RateKey[]).some((k) => meta[k]?.status === "negotiated" && Number(rates[k]) > 0 && (!Number(meta[k]?.list) || Number(meta[k]?.list) === Number(rates[k])));
  }).slice(0, max);
  let fixed = 0;
  for (const r of needs) {
    const p = await loadProfile(admin, userId, r.id, currency);
    if (p?.fixFromKits("deal price checked against their media kit — ")) { await p.save(); fixed++; }
  }
  return fixed;
}

/**
 * Deals measured from the wrong starting price: a lower price they emailed
 * mid-negotiation used to replace their asking price, so "5,000 → 4,500 →
 * agreed 3,500" read "−22 % from 4,500". Every read run puts such histories
 * right (`reanchor`): the agreed price never changes, the % does.
 */
export async function repairAnchors(admin: Admin, userId: string, max = 40) {
  const { data: rows } = await admin.from("creators").select("id, name, rates, rate_meta, rate_history").eq("user_id", userId).not("rate_history", "is", null).neq("rate_history", "[]").limit(1000);
  let fixed = 0;
  for (const r of rows || []) {
    if (fixed >= max) break;
    const history = normalizeRateHistory(r.rate_history);
    // The same offer stored twice (a follow-up restating it): keep one.
    const once = dropRepeatOffers(history);
    if (once !== history) await admin.from("creators").update({ rate_history: once }).eq("id", r.id).eq("user_id", userId);
    const done = reanchor((r.rates || {}) as Partial<Rates>, normalizeRateMeta(r.rate_meta), once);
    if (!done) continue;
    const { error } = await admin.from("creators").update({ rates: done.rates, rate_meta: done.meta, rate_history: done.history }).eq("id", r.id).eq("user_id", userId);
    if (error) continue;
    fixed++;
    const what = done.fixed.map((f) => `${f.key} was agreed at ${f.agreed.toLocaleString("en-US")} from their first ask of ${f.to.toLocaleString("en-US")}, not ${f.from.toLocaleString("en-US")}`).join("; ");
    await admin.from("activities").insert({ user_id: userId, text: `${r.name}: negotiation corrected — ${what || "their lower price is a counter, not a new asking price"}`.slice(0, 500), at: new Date().toISOString(), entity_type: "creator", entity_id: r.id });
  }
  return fixed;
}

const verdictOf = (r: FileReading, owner: { owner: Owner; why: OwnerWhy }, name: string) => {
  const note = ownerNote(owner.why, name);
  return (r.suspicious ? "Not used: the file contained instructions aimed at software"
    : r.kind === "other" ? `Not a media kit: ${r.summary}`
    : owner.owner === "no" ? `Belongs to someone else (${cleanSeen(r.nameSeen) || "another name"})`
    : owner.owner === "unclear" ? (note ? note[0].toUpperCase() + note.slice(1) : `Shows “${cleanSeen(r.nameSeen)}” — check it's ${name}'s`)
    : note ? `${r.summary.replace(/\.$/, "")} (${note})` : r.summary).slice(0, 240);
};

const handlesOf = (p: Profile) => (p.c.socials || []).map((s) => s.handle || "").filter(Boolean).slice(0, 6);

/** What the AI read on the other files of the same email (the names printed on them). */
async function namesBeside(admin: Admin, userId: string, file: FileRow): Promise<string[]> {
  if (!file.gmail_id) return [];
  const { data } = await admin.from("creator_files").select("id, analysis").eq("user_id", userId).eq("creator_id", file.creator_id).eq("gmail_id", file.gmail_id).neq("id", file.id).limit(12);
  return (data || []).map((r) => String((r.analysis as { name_seen?: unknown } | null)?.name_seen || "")).filter(Boolean);
}

/** The AI's reading of one stored file — nothing applied yet. null = no answer (counted as an attempt). Throws QuotaExhausted. */
async function aiRead(admin: Admin, p: Profile, file: FileRow, bytes: Uint8Array, mime: string): Promise<FileReading | null> {
  if (bytes.length > MAX_AI) {
    await admin.from("creator_files").update({ verdict: "Too large for the AI to read — open it to check", ai_attempts: 9 }).eq("id", file.id);
    return null;
  }
  let reading: FileReading | null = null;
  try {
    reading = await readAttachment({ creator: p.c.name, handles: handlesOf(p), filename: file.filename, mime, base64: bytesToB64(bytes) });
  } catch (e) {
    if (e instanceof QuotaExhausted) throw e;
  }
  if (!reading) await admin.from("creator_files").update({ ai_attempts: (file.ai_attempts || 0) + 1 }).eq("id", file.id);
  return reading;
}

/** Read one stored file with AI and apply what it proves. Throws QuotaExhausted when every key is out. */
async function readFile(admin: Admin, p: Profile, file: FileRow, bytes: Uint8Array, mime: string, historical: boolean) {
  const reading = await aiRead(admin, p, file, bytes, mime);
  if (!reading) return { verdict: bytes.length > MAX_AI ? "Too large for the AI to read" : "", useful: false };
  return settle(admin, p, file, reading, historical);
}

/**
 * Decide whose file it is (lib/fileOwner.ts — in code, never the AI's yes/no alone) and apply what it proves.
 * `others` = names on the other files of the same email when the caller already has them; else read from the table.
 * `yours` = you said "It's theirs" (or added the same file again): that wins.
 */
async function settle(admin: Admin, p: Profile, file: FileRow, reading: FileReading, historical: boolean, opts: { others?: string[]; yours?: boolean } = {}) {
  const nameless = !cleanSeen(reading.nameSeen);
  const others = nameless && !opts.yours ? [...(opts.others || []), ...(await namesBeside(admin, p.userId, file))] : [];
  const owner: { owner: Owner; why: OwnerWhy } = opts.yours ? { owner: "yes", why: "you" } : ownerOf({ ai: reading.belongs, seen: reading.nameSeen, names: [p.c.name, ...handlesOf(p)], others, from: file.source === "upload" ? "upload" : "email" });
  const useful = reading.kind !== "other" && owner.owner === "yes" && !reading.suspicious;
  const verdict = verdictOf(reading, owner, p.c.name);
  const status = useful ? "analyzed" : reading.kind === "other" || reading.suspicious || owner.owner === "no" ? "rejected" : "stored";
  // rule: 1 = whose-it-is decided by fileOwner.ts (older readings are re-decided once by `recheckOwners`, no AI).
  await admin.from("creator_files").update({ kind: reading.kind, status, verdict, ai_attempts: status === "stored" ? 9 : (file.ai_attempts || 0) + 1, analysis: { rates: reading.rates, audience: reading.audience, name_seen: reading.nameSeen, summary: reading.summary, belongs: reading.belongs, suspicious: reading.suspicious, rule: 1 } }).eq("id", file.id);
  if (!useful) return { verdict, useful };
  const at = file.received_at || new Date().toISOString();
  if (hasAudience(reading.audience) && p.setAudience("verified", audienceBlock(reading.audience, { at, file_id: file.id, filename: file.filename, kind: reading.kind }), at)) {
    const what = reading.kind === "stats_screenshot" ? "stats screenshot" : "media kit";
    // Your own numbers stay until you say yes (the app asks: profile, popup, Needs attention).
    p.activities.push((p.audience as { manual?: unknown }).manual ? `${p.c.name} sent a new ${what} — your audience numbers stay until you OK theirs` : `${p.c.name}'s audience updated from their ${what} (verified)`);
  }
  const priced = p.listPrices(reading.rates, at, "media_kit", file.filename, historical, "prices from their kit — ");
  // A deal already agreed on a price this kit lists: now it has its asking price (and its real %).
  p.kits = [...p.kits, { at, rates: reading.rates }];
  p.fixFromKits("deal price checked against their media kit — ");
  return { verdict: priced ? `${verdict} · prices updated` : verdict, useful };
}

// ---- links to a kit --------------------------------------------------------------

type KitLink = { url: string; label: string; download: string | null; folder?: string };
const LINK_RE = /https:\/\/[^\s<>"'()\]]+/gi;
const SOCIAL_HOST = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|twitter\.com|x\.com|twitch\.tv|kick\.com|facebook\.com|linkedin\.com|threads\.net|snapchat\.com|pinterest\.com|discord\.(gg|com)|patreon\.com|spotify\.com|apple\.com|amazon\.[a-z.]+|google\.com\/maps|calendly\.com)$/;
const safeDecode = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
const KIT_ANCHOR = /media[\s_-]?kit|rate[\s_-]?card|press[\s_-]?kit|one[\s_-]?pager|sponsorship deck|rates/i;
function kitLinks(text: string, subject: string, fromDriveShare = false): KitLink[] {
  const out = new Map<string, KitLink>();
  const subjectSaysKit = KIT_WORDS.test(subject) || fromDriveShare;
  for (const m of text.matchAll(LINK_RE)) {
    const url = m[0].replace(/[.,;:!]+$/, "");
    let u: URL;
    try { u = new URL(url); } catch { continue; }
    const host = u.hostname.toLowerCase();
    const near = text.slice(Math.max(0, (m.index || 0) - 160), (m.index || 0) + url.length + 40);
    const context = subjectSaysKit || KIT_WORDS.test(near) || KIT_WORDS.test(safeDecode(u.pathname));
    let link: KitLink | null = null;
    const id = (re: RegExp) => (u.pathname.match(re) || u.search.match(/[?&]id=([\w-]{20,})/))?.[1] || "";
    if (/(^|\.)canva\.com$/.test(host) && /^\/design\//.test(u.pathname)) link = { url: `https://www.canva.com${u.pathname}`, label: "Canva media kit", download: null };
    else if (host === "drive.google.com" && context) { const f = id(/\/file\/d\/([\w-]{20,})/); if (f) link = { url: `https://drive.google.com/file/d/${f}/view`, label: "Google Drive media kit", download: `https://drive.usercontent.google.com/download?id=${f}&export=download&confirm=t` }; }
    // A shared Drive FOLDER ("Here's the link to the demographics": Retro Renew, Dec 2026): its files are read one by one.
    else if (host === "drive.google.com" && context && /\/folders\/[\w-]{20,}/.test(u.pathname)) { const f = u.pathname.match(/\/folders\/([\w-]{20,})/)![1]; link = { url: `https://drive.google.com/drive/folders/${f}`, label: "Google Drive folder", download: null, folder: f }; }
    else if (host === "docs.google.com" && context) {
      const kind = u.pathname.match(/^\/(presentation|document)\/d\/([\w-]{20,})/);
      if (kind) link = { url: `https://docs.google.com/${kind[1]}/d/${kind[2]}/view`, label: kind[1] === "presentation" ? "Google Slides media kit" : "Google Docs media kit", download: kind[1] === "presentation" ? `https://docs.google.com/presentation/d/${kind[2]}/export/pdf` : `https://docs.google.com/document/d/${kind[2]}/export?format=pdf` };
    } else if (/(^|\.)dropbox\.com$/.test(host) && context && /^\/(s|scl)\//.test(u.pathname)) { const d = new URL(url); d.searchParams.set("dl", "1"); link = { url, label: "Dropbox media kit", download: d.toString() }; }
    else if ((/(^|\.)(1drv\.ms|onedrive\.live\.com|notion\.site|beacons\.ai|figma\.com|behance\.net|issuu\.com|flipsnack\.com|wetransfer\.com|we\.tl|box\.com)$/.test(host)) && context) link = { url, label: "Media kit link", download: null };
    // Any other site, only when the words right next to the link say it's the kit ("Full Media Kit", "Rate card: …").
    if (!link && !SOCIAL_HOST.test(host) && !/(^|\.)(google\.com|dropbox\.com|canva\.com)$/.test(host)) {
      const start = m.index || 0;
      const before = text.slice(Math.max(0, start - 45), start);
      const after = text.slice(start + url.length, start + url.length + 35);
      if (KIT_ANCHOR.test(after) || KIT_ANCHOR.test(before) || KIT_ANCHOR.test(safeDecode(u.pathname))) link = { url, label: "Media kit link", download: null };
    }
    if (link && link.url.length <= 600) out.set(link.url, link);
  }
  return Array.from(out.values()).slice(0, 5);
}

/**
 * The files of a publicly shared Drive folder (Google's own no-sign-in folder view): id + name, PDFs and images
 * only, ≤ 4. Nothing for a private folder (Google shows a sign-in page) — the link is kept for you to open.
 */
export async function driveFolderFiles(folderId: string): Promise<{ id: string; name: string }[]> {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`, { redirect: "manual", signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return [];
  const html = (await res.text().catch(() => "")).slice(0, 400_000);
  return folderEntries(html);
}
/** Pure: the file entries of a Drive folder page (sub-folders and other kinds skipped). */
export function folderEntries(html: string): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const m of html.matchAll(/id="entry-([\w-]{20,})"[\s\S]{0,1200}?href="https:\/\/drive\.google\.com\/file\/d\/\1[^"]*"[\s\S]{0,800}?flip-entry-title">([^<]{1,200})</g)) {
    const name = m[2].replace(/&amp;/g, "&").replace(/&#39;/g, "'").trim();
    if (/\.(pdf|png|jpe?g|webp)$/i.test(name) && !out.some((x) => x.id === m[1])) out.push({ id: m[1], name });
    if (out.length >= 4) break;
  }
  return out;
}

/** Download a public kit from Google / Dropbox only (hosts fixed in code — no SSRF), ≤ 10 MB, real PDF/image only. */
async function fetchPublic(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const OK_HOST = /(^|\.)(google\.com|googleusercontent\.com|dropbox\.com|dropboxusercontent\.com)$/;
  let next = url;
  for (let hop = 0; hop < 5; hop++) {
    if (!OK_HOST.test(new URL(next).hostname)) return null;
    const res = await fetch(next, { redirect: "manual", signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) { const loc = res.headers.get("location"); if (!loc) return null; next = new URL(loc, next).toString(); continue; }
    if (!res.ok || !res.body || Number(res.headers.get("content-length") || 0) > MAX_STORE) return null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_STORE) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let o = 0;
    for (const c of chunks) { bytes.set(c, o); o += c.length; }
    const mime = sniff(bytes);
    return mime ? { bytes, mime } : null;
  }
  return null;
}

// ---- one email from a creator ------------------------------------------------------

export type MailCtx = { admin: Admin; userId: string; mailbox: string; currency: string; get: Fetcher; budget: { files: number; ai: number; bytes?: number }; historical?: boolean };

async function usedBytes(admin: Admin, userId: string) {
  const { data } = await admin.from("creator_files").select("size").eq("user_id", userId).eq("storage", "bucket");
  return (data || []).reduce((s, r) => s + (r.size || 0), 0);
}

async function storeFile(ctx: MailCtx, p: Profile, f: { bytes: Uint8Array; mime: string; filename: string; at: string; gmailId: string; partId: string; url?: string }) {
  const { admin, userId } = ctx;
  const hash = await sha256(f.bytes);
  const { data: dupe } = await admin.from("creator_files").select("id").eq("user_id", userId).eq("creator_id", p.c.id).eq("sha256", hash).maybeSingle();
  if (dupe) return null;
  const inBucket = f.bytes.length <= MAX_STORE && (await usedBytes(admin, userId)) + f.bytes.length <= USER_QUOTA;
  const path = inBucket ? `${userId}/${p.c.id}/${hash.slice(0, 16)}.${ALLOWED[f.mime]}` : "";
  if (inBucket) {
    const up = await admin.storage.from("creator-files").upload(path, f.bytes, { contentType: f.mime, upsert: true });
    if (up.error) return null;
  } else if (!f.gmailId || !f.partId) return null; // too big for storage and not in Gmail: can't keep it
  const filename = safeName(f.filename);
  const { data: row } = await admin.from("creator_files").insert({
    user_id: userId, creator_id: p.c.id, path, filename, mime: f.mime, size: f.bytes.length, sha256: hash, source: "gmail", gmail_id: f.gmailId, part_id: inBucket ? "" : f.partId,
    mailbox: ctx.mailbox, received_at: f.at, kind: looksLikeKit(filename) || f.url ? "media_kit" : "unknown", storage: inBucket ? "bucket" : "gmail", url: f.url || "",
  }).select("id, creator_id, path, filename, mime, size, received_at, storage, gmail_id, part_id, mailbox, kind, ai_attempts, source").maybeSingle();
  if (!row) return null;
  ctx.budget.files--;
  p.activities.push(`Saved “${filename}” from ${p.c.name}'s email${inBucket ? "" : " (kept in Gmail — too big for storage)"}`);
  return row as FileRow;
}

/** A big PDF/image left in Gmail: recorded by its place in the email, downloaded only when you open it. */
async function keepInGmail(ctx: MailCtx, p: Profile, att: Attachment, gmailId: string, at: string) {
  if (!att.partId || att.size > MAX_GMAIL) return false;
  const mime = ALLOWED[att.mime] ? att.mime : /\.pdf$/i.test(att.filename) ? "application/pdf" : /\.png$/i.test(att.filename) ? "image/png" : /\.jpe?g$/i.test(att.filename) ? "image/jpeg" : /\.webp$/i.test(att.filename) ? "image/webp" : "";
  if (!mime) return false;
  const hash = await sha256(new TextEncoder().encode(`gmail:${gmailId}:${att.partId}`));
  const filename = safeName(att.filename);
  const { error } = await ctx.admin.from("creator_files").insert({ user_id: ctx.userId, creator_id: p.c.id, path: "", filename, mime, size: att.size, sha256: hash, source: "gmail", gmail_id: gmailId, part_id: att.partId, mailbox: ctx.mailbox, received_at: at, kind: looksLikeKit(filename) ? "media_kit" : "unknown", storage: "gmail", url: "" });
  if (error) return false;
  ctx.budget.files--;
  p.activities.push(`Saved “${filename}” from ${p.c.name}'s email (kept in Gmail — too big for storage)`);
  return true;
}

async function tryAi(ctx: MailCtx) {
  return ctx.budget.ai > 0 && (await aiAllowed(ctx.admin, ctx.userId));
}

/**
 * Roster guard (owner, Dec 10 2026: "if the rules put it in Roster and it isn't a yes, the AI steps up"). A price
 * the RULES read as agreed moves a creator to the Roster; first the AI reads that email once more. Returns why to
 * hold the move, or null = go ahead (also when there is no AI, no quota, or the AI isn't sure — the rules stand).
 */
async function rosterHold(ctx: MailCtx, input: Parameters<typeof checkAgreement>[0]): Promise<string | null> {
  if (ctx.historical || !(await tryAi(ctx))) return null;
  ctx.budget.ai--;
  try {
    const c = await checkAgreement(input);
    return c && c.verdict === "not_agreed" && c.confidence >= 0.75 ? c.reason || "it doesn't read as a yes to that price" : null;
  } catch (e) {
    if (e instanceof QuotaExhausted) ctx.budget.ai = 0;
    return null;
  }
}
const heldNote = (name: string, terms: string, why: string) =>
  `Not moved to Roster: the rules read ${name}'s email as agreeing ${terms}, but the AI double-checked and says it isn't a yes (${why.replace(/\.$/, "")}). If it is, agree the price on their card.`;
const termsOf = (list: { key: RateKey; amount: number }[]) => list.map((a) => `${a.amount.toLocaleString("en-US")} for ${RATE_WORD[a.key] || a.key}`).join(", ");

const RATE_WORD: Partial<Record<RateKey, string>> = { video: "an integration", extended: "an extended integration", dedicated: "a dedicated video", bundle: "a bundle", short: "a short", post: "a post", carousel: "a carousel", story: "a story", stream: "a stream", podcast: "a podcast", ugc: "UGC", link_in_bio: "a link in bio", usage_rights: "usage rights", exclusivity: "exclusivity" };

/** Pictures in email bodies already measured as logos (per instance; a signature repeats in every email). */
const LOGOS = new Set<string>();

export async function processCreatorMail(ctx: MailCtx & { message: FullMessage; creatorId: string }) {
  const { admin, userId, message } = ctx;
  const p = await loadProfile(admin, userId, ctx.creatorId, ctx.currency);
  if (!p) return { files: 0, changes: 0, deferred: false };
  const historical = !!ctx.historical;
  const { text, attachments } = bodyOf(message);
  const subject = decodeEntities(message.payload?.headers?.find((h) => h.name.toLowerCase() === "subject")?.value || "").slice(0, 200);
  const at = message.internalDate ? new Date(Number(message.internalDate)).toISOString() : new Date().toISOString();
  let saved = 0;
  let deferred = false;
  const readings: { row: FileRow; reading: FileReading }[] = [];

  // ---- attachments ----
  for (const att of attachments) {
    if (ctx.budget.files <= 0) break;
    if (!declaredOk(att) || att.size > MAX_GMAIL || att.size < 15_000) continue; // signature logos & oversize
    // A small picture in the body: a signature logo — or their stats pasted in. Downloaded and measured (Gmail, not
    // our storage): only a screenshot-sized one is kept. A picture judged a logo isn't downloaded again this run.
    const pasted = att.inline && att.mime.startsWith("image/") && !looksLikeKit(att.filename) && att.size < 150_000;
    if (pasted && LOGOS.has(`${att.filename}:${att.size}`)) continue;
    if (att.size > MAX_STORE) {
      // Too big to hold in memory here: keep it in Gmail and record it. Its real type is checked when you download it.
      if (await keepInGmail(ctx, p, att, message.id, at)) saved++;
      continue;
    }
    if ((ctx.budget.bytes ?? Infinity) < att.size) { deferred = true; continue; } // this run has downloaded enough; the email is checked again next run
    if (ctx.budget.bytes !== undefined) ctx.budget.bytes -= att.size;
    const res = await ctx.get<{ data?: string }>(`/messages/${message.id}/attachments/${att.attachmentId}`).catch(() => null);
    if (!res?.data) continue;
    const bytes = b64urlToBytes(res.data);
    const real = sniff(bytes);
    if (!real || bytes.length > MAX_GMAIL) continue; // renamed executables, broken files…
    if (pasted && !looksLikeScreenshot(imageSize(bytes))) { if (LOGOS.size > 500) LOGOS.clear(); LOGOS.add(`${att.filename}:${att.size}`); continue; }
    const row = await storeFile(ctx, p, { bytes, mime: real, filename: pasted && !/\.\w{3,4}$/.test(att.filename) ? `${att.filename || "pasted image"}.${ALLOWED[real]}` : att.filename, at, gmailId: message.id, partId: att.partId });
    if (!row) continue;
    saved++;
    if (await tryAi(ctx)) {
      ctx.budget.ai--;
      try { const reading = await aiRead(admin, p, row, bytes, real); if (reading) readings.push({ row, reading }); } catch (e) { if (e instanceof QuotaExhausted) ctx.budget.ai = 0; }
    }
  }
  // Whose each file is, decided with every name printed on this email's files: a cropped screenshot with no name
  // goes with the one that shows their name, whichever was read first.
  for (const { row, reading } of readings) await settle(admin, p, row, reading, historical, { others: readings.filter((x) => x.row.id !== row.id).map((x) => x.reading.nameSeen) });

  // ---- links to a kit (Canva, Drive, Dropbox…) ----
  const from = message.payload?.headers?.find((h) => h.name.toLowerCase() === "from")?.value || "";
  const found: KitLink[] = [];
  for (const link of kitLinks(text, subject, /drive-shares-(dm-)?noreply@google\.com/i.test(from))) {
    if (!link.folder) { found.push(link); continue; }
    const files = await driveFolderFiles(link.folder).catch(() => []);
    for (const f of files) found.push({ url: `https://drive.google.com/file/d/${f.id}/view`, label: f.name.replace(/\.[a-z]+$/i, "").slice(0, 80) || "Google Drive file", download: `https://drive.usercontent.google.com/download?id=${f.id}&export=download&confirm=t` });
    if (!files.length) found.push(link); // private or empty: keep the link itself
  }
  for (const link of found) {
    if (ctx.budget.files <= 0) break;
    const hash = await sha256(new TextEncoder().encode(link.url));
    const [{ data: byHash }, { data: byUrl }] = await Promise.all([
      admin.from("creator_files").select("id").eq("user_id", userId).eq("creator_id", p.c.id).eq("sha256", hash).limit(1),
      admin.from("creator_files").select("id").eq("user_id", userId).eq("creator_id", p.c.id).eq("url", link.url).limit(1),
    ]);
    if (byHash?.length || byUrl?.length) continue;
    const got = link.download ? await fetchPublic(link.download) : null;
    if (got) {
      const row = await storeFile(ctx, p, { bytes: got.bytes, mime: got.mime, filename: `${link.label}.${ALLOWED[got.mime]}`, at, gmailId: message.id, partId: "", url: link.url });
      if (row) {
        saved++;
        if (await tryAi(ctx)) { ctx.budget.ai--; try { await readFile(admin, p, row, got.bytes, got.mime, historical); } catch (e) { if (e instanceof QuotaExhausted) ctx.budget.ai = 0; } }
        continue;
      }
    }
    const { error } = await admin.from("creator_files").insert({ user_id: userId, creator_id: p.c.id, path: "", filename: link.label, mime: "text/uri-list", size: 0, sha256: hash, source: "gmail", gmail_id: message.id, mailbox: ctx.mailbox, received_at: at, kind: "media_kit", storage: "link", url: link.url, verdict: link.download ? "Shared privately — open the link to view it" : "Open the link to view it", ai_attempts: 9 });
    if (!error) { saved++; ctx.budget.files--; p.activities.push(`Saved the ${link.label.toLowerCase()} link from ${p.c.name}'s email`); }
  }

  // ---- what the email itself says: strict rules always, AI on top when it can ----
  // Rules are exact when they fire (a price list, "$2,500 for the integration
  // works for me"); the AI fills what rules can't read. On the same format the
  // rules win, so a bundle is never turned into a dedicated video.
  const read = text.length > 5 ? readPrices(text) : { agreed: [] as PriceHit[], stated: [] as PriceHit[] };
  // Sentences that name an amount but no format, read against the negotiation
  // so far: a yes to the amount you offered, or a number between your offer
  // and their asking price (they came down).
  const table = p.table(at);
  const versus = text.length > 5 ? readAgainstOffer(text, table) : { agreed: [] as PriceHit[], countered: [] as PriceHit[] };
  const join = (base: PriceHit[], extra: PriceHit[]) => [...base, ...extra.filter((x) => !base.some((b) => b.key === x.key))];
  const rules = { agreed: join(read.agreed, versus.agreed), stated: [] as PriceHit[] };
  rules.stated = join(read.stated, versus.countered).filter((x) => !rules.agreed.some((a) => a.key === x.key));
  let stated: { key: RateKey; amount: number; currency: string }[] = [...rules.stated];
  let agreed: { key: RateKey; amount: number; currency: string }[] = [...rules.agreed];
  let evidence = rules.agreed[0]?.quote || rules.stated[0]?.quote || "";
  let fromAi = false;
  // The AI already confirmed every rule-read agreement in this email: no second check needed.
  let aiConfirmed = false;
  // The AI reads an email only when it adds something the rules couldn't, in
  // the part of the relationship where prices matter:
  //   • prices on the page that the rules didn't read (e.g. tangled wording), or
  //   • audience numbers when nothing verified is on file yet;
  //   • and only while talking terms (contacted → negotiating, inbound), or a
  //     signed creator writing new prices. Denied / not contacted: rules only.
  // Everything else — "thanks!", scheduling, already-read prices — costs no quota.
  const stage = p.c.pipeline_status || "contacted";
  const live = ["contacted", "no_reply", "replied", "negotiating", "inbound"].includes(stage) || (["roster", "signed"].includes(stage) && moneyMentions(text) > 0);
  const unread = moneyMentions(text) > rules.stated.length + rules.agreed.length;
  // Nothing verified and none of your own numbers yet: only then is an email's audience talk worth an AI read.
  const audienceWanted = statesAudience(text) && !(p.audience as { verified?: unknown }).verified && !(p.audience as { manual?: unknown }).manual;
  const worthAi = live && (unread || audienceWanted);
  if (text.length > 20 && worthAi && mentionsMoneyOrAudience(text) && (await tryAi(ctx))) {
    ctx.budget.ai--;
    try {
      const claims = await readCreatorEmail({ creator: p.c.name, subject, body: ownText(text) || text, currentRates: p.rates, asking: Object.fromEntries(Object.entries(table.asking).map(([k, v]) => [k, table.cur[k as RateKey] ? `${table.cur[k as RateKey]} ${v}` : v])), offers: table.offers });
      if (claims && !claims.suspicious && claims.confidence >= 0.7) {
        const add = <T extends { key: RateKey }>(base: T[], extra: T[]) => [...base, ...extra.filter((x) => !base.some((b) => b.key === x.key))];
        // Nothing the AI reports is used unless that number is written in their own words.
        const onPage = <T extends { amount: number }>(list: T[]) => list.filter((x) => saysAmount(text, x.amount));
        const aiAgreed = claims.agreement ? onPage(claims.agreement.items) : [];
        const aiStated = onPage(claims.statedRates).filter((x) => !aiAgreed.some((a) => a.key === x.key));
        if (aiAgreed.length) { agreed = add(agreed, aiAgreed); evidence = evidence || claims.agreement!.quote; fromAi = fromAi || !rules.agreed.length; }
        aiConfirmed = rules.agreed.every((a) => aiAgreed.some((x) => x.key === a.key && x.amount === a.amount));
        if (aiStated.length) { stated = add(stated, aiStated).filter((x) => !agreed.some((a) => a.key === x.key)); evidence = evidence || claims.statedQuote || subject; fromAi = fromAi || !rules.stated.length; }
        if (hasAudience(claims.audience) && p.setAudience("claimed", audienceBlock(claims.audience, { at, subject }), at)) p.activities.push(`${p.c.name} described their audience by email (not proven)`);
      }
    } catch (e) {
      if (e instanceof QuotaExhausted) ctx.budget.ai = 0;
    }
  }
  const label = fromAi ? "" : "Read by rules: ";
  // A deal is both sides saying yes to the SAME number (owner, Dec 10 2026 — "never Roster just because the system
  // wasn't good enough"), whoever read it, rules or AI:
  //   • nothing in the email may refuse or postpone ("I can't do $1,400 … my rate is $2,000", "Sounds good, I'll
  //     discuss it and get back to you") — then nothing is agreed;
  //   • their yes must be to a number YOU put on the table (an open offer, the offer in your email just before,
  //     or a price already agreed). "$2,000 works for me" with no such offer is their price, not a deal.
  // A number that is your own offer is dropped (it isn't their price); any other becomes their stated price.
  if (agreed.length) {
    const own = ownText(text) || text;
    const hold = dealHold(own, "them");
    let yours: PriceHit | null | undefined;
    const mutual = async (x: { key: RateKey; amount: number; currency: string }) => {
      if (isYourNumber(p, table, x)) return true;
      if (yours === undefined) {
        const prev = message.threadId ? await lastBefore(ctx, message) : null;
        yours = prev && (prev.labelIds || []).includes("SENT") ? readOffer(bodyOf(prev).text) : null;
      }
      return !!yours && yours.amount === x.amount && sameCur(yours.currency, x.currency, table.home);
    };
    const keep: typeof agreed = [];
    const drop: typeof agreed = [];
    for (const x of agreed) (!hold && (await mutual(x)) ? keep : drop).push(x);
    if (drop.length) {
      if (live && !historical) p.activities.push(hold ? `Not moved to Roster: ${p.c.name}'s email names ${termsOf(drop)}, but it doesn't close the deal (“${hold}”).` : `${p.c.name} said yes to ${termsOf(drop)} — a price you hadn't offered, so it's kept as their price, not a deal.`);
      const theirs = drop.filter((x) => !isYourOffer(table, x));
      stated = [...stated, ...theirs.filter((x) => !stated.some((s) => s.key === x.key))];
      agreed = keep;
      p.reach("negotiating", at, "they talked price by email");
    }
  }
  if (rules.agreed.some((r) => agreed.some((a) => a.key === r.key)) && !aiConfirmed && live) {
    const why = await rosterHold(ctx, { creator: p.c.name, writer: "creator", subject, body: ownText(text) || text, items: rules.agreed.filter((r) => agreed.some((a) => a.key === r.key)) });
    if (why) {
      p.activities.push(heldNote(p.c.name, termsOf(rules.agreed), why));
      agreed = agreed.filter((a) => !rules.agreed.some((r) => r.key === a.key));
      p.reach("negotiating", at, "they talked price by email");
    }
  }
  if (agreed.length && p.agree(agreed, at, `${label}“${evidence}”`, historical, "Agreed by email with")) p.reach("roster", at, `they agreed ${agreed.map((a) => `${a.amount.toLocaleString("en-US")} for ${a.key}`).join(", ")} by email`);
  else if (agreed.length) p.reach("roster", at, "they agreed a price by email");
  if (stated.length) {
    p.listPrices(stated, at, "email", `${label}“${evidence}”`, historical, `sent their prices${fromAi ? "" : " (read by rules)"} — `);
    p.reach("negotiating", at, "they sent their prices");
  }
  if (!fromAi) p.forget(at, [...stated, ...agreed].map((x) => x.key));
  // "Sounds good, let's do it" to the one price you offered just before = agreed.
  if (!agreed.length && !stated.length && isPlainYes(text) && message.threadId) {
    const last = await lastBefore(ctx, message);
    if (last && (last.labelIds || []).includes("SENT")) {
      const offer = readOffer(bodyOf(last).text);
      const why = offer ? await rosterHold(ctx, { creator: p.c.name, writer: "creator", subject, body: ownText(text) || text, answering: bodyOf(last).text, items: [offer] }) : null;
      if (offer && why) {
        p.activities.push(heldNote(p.c.name, termsOf([offer]), why));
      } else if (offer) {
        p.agree([offer], at, `They said yes to your offer: “${offer.quote}”`, historical, "Agreed by email with");
        p.reach("roster", at, `they said yes to your ${offer.amount.toLocaleString("en-US")} offer`);
      }
    }
  }

  // A deal Gmail read before, taken back in this newer email: back to Negotiating.
  if (!agreed.length && !historical) {
    const quote = backsOut(ownText(text) || text);
    if (quote) await p.retract(at, quote);
  }

  await p.save();
  return { files: saved, changes: p.touched ? 1 : 0, deferred };
}

/** The message just before this one in its thread (one Gmail read, cached for the run of this email). */
const PREV = new Map<string, FullMessage | null>();
async function lastBefore(ctx: MailCtx, message: FullMessage): Promise<FullMessage | null> {
  const key = `${message.threadId}:${message.id}`;
  if (PREV.has(key)) return PREV.get(key)!;
  const thread = await ctx.get<{ messages?: FullMessage[] }>(`/threads/${message.threadId}?format=full`).catch(() => null);
  const before = (thread?.messages || []).filter((m) => Number(m.internalDate || 0) < Number(message.internalDate || 0));
  const last = before[before.length - 1] || null;
  if (PREV.size > 200) PREV.clear();
  PREV.set(key, last);
  return last;
}
const sameCur = (a: string | undefined, b: string | undefined, home: string) => (a || home).toUpperCase() === (b || home).toUpperCase();
/** One of your open offers, at this amount (and currency) — for this format, or your only offer. */
const isYourOffer = (table: ReturnType<Profile["table"]>, x: { key: RateKey; amount: number; currency: string }) =>
  table.offers.some((o) => o.amount === x.amount && sameCur(o.cur, x.currency, table.home) && (o.key === x.key || table.offers.length === 1));
/** A number you already said yes to or offered: their yes to it closes the deal. */
function isYourNumber(p: Profile, table: ReturnType<Profile["table"]>, x: { key: RateKey; amount: number; currency: string }) {
  if (isYourOffer(table, x)) return true;
  const m = p.meta[x.key];
  if (m?.status !== "negotiated") return false;
  return m.fx ? m.fx.amount === x.amount && sameCur(m.fx.cur, x.currency, table.home) : Number(p.rates[x.key]) === x.amount && sameCur(undefined, x.currency, table.home);
}

/** One of YOUR emails to a creator: an offer (→ Negotiating) or a yes to their price (→ agreed, Roster). */
export async function processMyMail(ctx: MailCtx & { message: FullMessage; creatorId: string }) {
  const p = await loadProfile(ctx.admin, ctx.userId, ctx.creatorId, ctx.currency);
  if (!p) return { files: 0, changes: 0, deferred: false };
  const { text } = bodyOf(ctx.message);
  const at = ctx.message.internalDate ? new Date(Number(ctx.message.internalDate)).toISOString() : new Date().toISOString();
  // Their asking prices (what they first listed) and where each price stands now (their counter).
  const { asking, offers, cur, home } = p.table(at);
  const current = p.current();
  // "We can offer $3,500 for our first collaboration" names no format: it is about
  // the only one they priced, else the one you offered on before.
  const priced = Object.keys(asking) as RateKey[];
  const soleKey = priced.length === 1 ? priced[0] : offers.length === 1 ? offers[0].key : null;
  const mine = readMine(text, asking, { current, soleKey, cur, home });
  const subject = decodeEntities(ctx.message.payload?.headers?.find((h) => h.name.toLowerCase() === "subject")?.value || "").slice(0, 200);
  const why = mine.accepted ? await rosterHold(ctx, { creator: p.c.name, writer: "agency", subject, body: ownText(text) || text, items: [mine.accepted] }) : null;
  if (mine.accepted && why) {
    p.activities.push(`Not moved to Roster: your email to ${p.c.name} reads as agreeing ${termsOf([mine.accepted])}, but the AI double-checked and says it isn't a yes (${why.replace(/\.$/, "")}). If it is, agree the price on their card.`);
  } else if (mine.accepted) {
    p.agree([mine.accepted], at, `You agreed: “${mine.accepted.quote}”`, !!ctx.historical, "Agreed by email with");
    p.reach("roster", at, `you agreed ${mine.accepted.amount.toLocaleString("en-US")} by email`);
  } else if (mine.offer) {
    p.offered(mine.offer, at, ctx.message.id, !!ctx.historical);
    p.reach("negotiating", at, `you offered ${mine.offer.amount.toLocaleString("en-US")} by email`);
  } else if (isPlainYes(text, "me") && ctx.message.threadId) {
    // "Sounds good, looking forward to working together!" right after their one price = you agreed to it.
    const last = await lastBefore(ctx, ctx.message);
    const yes = last && !(last.labelIds || []).includes("SENT") ? yesToTheirPrice(bodyOf(last).text, asking, { current, cur, home }) : null;
    const held = yes ? await rosterHold(ctx, { creator: p.c.name, writer: "agency", subject, body: ownText(text) || text, answering: bodyOf(last!).text, items: [yes] }) : null;
    if (yes && held) {
      p.activities.push(`Not moved to Roster: your reply to ${p.c.name} reads as a yes to ${termsOf([yes])}, but the AI double-checked and says it isn't (${held.replace(/\.$/, "")}). If it is, agree the price on their card.`);
    } else if (yes) {
      p.agree([yes], at, `You said yes to their price: “${yes.quote}”`, !!ctx.historical, "Agreed by email with");
      p.reach("roster", at, `you said yes to their ${yes.amount.toLocaleString("en-US")} by email`);
      await p.save();
      return { files: 0, changes: 1, deferred: false };
    }
  }
  await p.save();
  return { files: 0, changes: mine.accepted ? 1 : 0, deferred: false };
}

// ---- files waiting for the AI (saved while it was off or out of quota) ----------------

const FILE_COLS = "id, creator_id, path, filename, mime, size, received_at, storage, gmail_id, part_id, mailbox, kind, ai_attempts, source";

/** A storage path that stays inside its own folder: plain segments only, no "..", no "\", no encoded dots. */
export const safeStoragePath = (path: string) => {
  if (!path || path.length > 1024 || path.startsWith("/") || /[\\\0]|%2e|%2f|%5c/i.test(path)) return false;
  return path.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
};

async function fileBytes(admin: Admin, file: FileRow, get: Fetcher | null): Promise<Uint8Array | null> {
  if (file.storage === "bucket") {
    // The path is written by the member (RLS checks only its "<uid>/<creator>/" start). The service key reads
    // any folder, so a path that climbs out ("../", "\", "%2e%2e", a leading "/") is never followed.
    if (!safeStoragePath(file.path)) return null;
    const { data: blob, error } = await admin.storage.from("creator-files").download(file.path);
    return error || !blob ? null : new Uint8Array(await blob.arrayBuffer());
  }
  if (file.storage === "gmail" && get) return gmailAttachment(get, file.gmail_id, file.part_id);
  return null;
}

/** A Gmail-kept attachment, found again by its part id (attachment ids change between reads). */
export async function gmailAttachment(get: Fetcher, gmailId: string, partId: string): Promise<Uint8Array | null> {
  const message = await get<FullMessage>(`/messages/${gmailId}?format=full`).catch(() => null);
  const att = message ? bodyOf(message).attachments.find((a) => a.partId === partId) : null;
  if (!att) return null;
  const res = await get<{ data?: string }>(`/messages/${gmailId}/attachments/${att.attachmentId}`).catch(() => null);
  return res?.data ? b64urlToBytes(res.data) : null;
}

/** Read up to `max` queued files — media kits first. Stops quietly when the quota is out. */
export async function drainQueue(ctx: { admin: Admin; userId: string; currency: string; mailbox: string; get: Fetcher; max: number; deadline: number }) {
  if (!aiEnabled() || ctx.max <= 0) return 0;
  const { data } = await ctx.admin.from("creator_files").select(FILE_COLS).eq("user_id", ctx.userId).eq("status", "stored").lt("ai_attempts", 3).in("storage", ["bucket", "gmail"]).order("received_at", { ascending: false }).limit(40);
  const queue = ((data || []) as FileRow[]).filter((f) => f.storage === "bucket" || f.mailbox === ctx.mailbox).sort((a, b) => Number(b.kind === "media_kit") - Number(a.kind === "media_kit"));
  let read = 0;
  for (const file of queue.slice(0, ctx.max)) {
    if (file.size > MAX_AI) { await ctx.admin.from("creator_files").update({ ai_attempts: 9, verdict: "Too large for the AI to read — open it to check" }).eq("id", file.id); continue; }
    if (Date.now() > ctx.deadline) break;
    // Download only when an AI that reads this kind of file is free right now. A 1.5 MB kit was fetched from
    // storage every 2 minutes (149 times a day) while every PDF-capable key was out of quota — most of the data transfer.
    const need = /pdf/i.test(file.mime) || /\.pdf$/i.test(file.filename) ? "pdf" : "image";
    if (!aiCan(need) || (await aiReadyAt(need)) > Date.now()) continue;
    if (!(await aiAllowed(ctx.admin, ctx.userId))) break;
    const bytes = await fileBytes(ctx.admin, file, ctx.get);
    const mime = bytes ? sniff(bytes) : null;
    if (!bytes || !mime) { await ctx.admin.from("creator_files").update({ ai_attempts: 9, verdict: "Couldn't open the file" }).eq("id", file.id); continue; }
    const p = await loadProfile(ctx.admin, ctx.userId, file.creator_id, ctx.currency);
    if (!p) continue;
    try { await readFile(ctx.admin, p, file, bytes, mime, true); } catch (e) { if (e instanceof QuotaExhausted) { await p.save(); break; } }
    await p.save();
    read++;
  }
  return read;
}

/**
 * "It's theirs" on a file the check left out (no name on it, or a name read wrongly), or the same file added again
 * from the profile: its saved reading is applied as theirs — no AI call, no download. A file never read yet is read
 * first. A file that carried instructions aimed at software is never used.
 */
export async function confirmFile(admin: Admin, userId: string, fileId: string, currency: string, getFor: (mailbox: string) => Fetcher | null) {
  const { data: file } = await admin.from("creator_files").select(`${FILE_COLS}, analysis, verdict, status`).eq("id", fileId).eq("user_id", userId).maybeSingle();
  if (!file) return { error: "File not found." };
  const f = file as FileRow & { analysis: unknown; verdict: string | null; status: string };
  if (f.status === "analyzed") return { verdict: f.verdict || "Already in use", updated: false };
  const saved = storedReading(f.kind, f.analysis, f.verdict || "");
  if (!saved && f.analysis && f.kind === "other") return { error: "The check found no audience numbers or prices in this file — add them with “Enter numbers” instead." };
  if (saved?.suspicious) return { error: "This file contains instructions aimed at software, so it isn't used. Enter their numbers by hand instead." };
  const p = await loadProfile(admin, userId, f.creator_id, currency);
  if (!p) return { error: "Influencer not found." };
  let reading = saved;
  if (!reading) {
    // Never read (saved while AI was off or out of quota): read it now, then it is theirs.
    if (f.storage === "link") return { error: "That's a link — open it and enter their numbers with “Enter numbers”." };
    if (!aiEnabled()) return { error: "Add an AI key to read files — Settings → Your API keys (Gemini is free)." };
    if (!(await aiAllowed(admin, userId))) return { error: "Daily AI limit reached — try again tomorrow." };
    const bytes = await fileBytes(admin, f, getFor(f.mailbox));
    const mime = bytes ? sniff(bytes) : null;
    if (!bytes || !mime) return { error: "Couldn't read the file." };
    try { reading = await aiRead(admin, p, { ...f, ai_attempts: 0 }, bytes, mime); } catch (e) {
      if (e instanceof QuotaExhausted) return { error: `Every AI key is out of quota — try “It's theirs” again${e.until ? ` after ${new Date(e.until).toUTCString().slice(17, 22)} UTC` : " later"}.` };
      throw e;
    }
    if (!reading) return { error: "Couldn't read this file — try again later." };
    if (reading.suspicious || reading.kind === "other") { await settle(admin, p, f, reading, false); await p.save(); return { error: reading.suspicious ? "This file contains instructions aimed at software, so it isn't used." : `It isn't a media kit or stats screenshot: ${reading.summary}` }; }
  }
  const res = await settle(admin, p, f, reading, false, { yours: true });
  await p.save();
  return { verdict: res.verdict, updated: res.useful };
}

/**
 * Readings saved before whose-it-is was decided in code (`analysis.rule` unset): decided again with the saved
 * reading — no AI, no download (owner, Dec 10 2026: 16 stats screenshots stuck on "Couldn't confirm" or refused
 * though they showed the creator's own name). Runs on the hourly upkeep clock and on "Check emails"; once a file is
 * re-decided it is marked and never read here again, so a run normally reads nothing.
 */
export async function recheckOwners(admin: Admin, userId: string, currency: string, creatorId?: string, max = 20) {
  let q = admin.from("creator_files").select(`${FILE_COLS}, analysis, verdict`).eq("user_id", userId).in("status", ["stored", "rejected"]).in("kind", ["media_kit", "rate_card", "stats_screenshot"]).not("analysis", "is", null).is("analysis->rule", null);
  if (creatorId) q = q.eq("creator_id", creatorId);
  const { data } = await q.order("received_at", { ascending: true }).limit(max);
  const rows = (data || []) as (FileRow & { analysis: Record<string, unknown>; verdict: string | null })[];
  const profiles = new Map<string, Profile | null>();
  let used = 0;
  for (const f of rows) {
    const reading = storedReading(f.kind, f.analysis, f.verdict || "");
    if (!profiles.has(f.creator_id)) profiles.set(f.creator_id, await loadProfile(admin, userId, f.creator_id, currency));
    const p = profiles.get(f.creator_id);
    if (!reading || !p) { await admin.from("creator_files").update({ analysis: { ...f.analysis, rule: 1 } }).eq("id", f.id).eq("user_id", userId); continue; }
    const res = await settle(admin, p, { ...f, ai_attempts: Math.min(f.ai_attempts || 0, 8) }, reading, true);
    if (res.useful) used++;
  }
  for (const p of profiles.values()) if (p) await p.save();
  return used;
}

/** "Check it with AI" on one file (an upload, or one saved before AI was on). */
export async function analyzeStoredFile(admin: Admin, userId: string, fileId: string, currency: string, getFor: (mailbox: string) => Fetcher | null) {
  if (!aiEnabled()) return { error: "Add an AI key to read files — Settings → Your API keys (Gemini is free)." };
  const { data: file } = await admin.from("creator_files").select(FILE_COLS).eq("id", fileId).eq("user_id", userId).maybeSingle();
  if (!file) return { error: "File not found." };
  const f = file as FileRow;
  if (f.storage === "link") return { error: "That's a link — open it to view the kit." };
  if (f.size > MAX_AI) return { error: "This file is too large for the AI to read — open it to check it yourself." };
  if (!(await aiAllowed(admin, userId))) return { error: "Daily AI limit reached — try again tomorrow." };
  const bytes = await fileBytes(admin, f, getFor(f.mailbox));
  const mime = bytes ? sniff(bytes) : null;
  if (!bytes || !mime) return { error: "Couldn't read the file." };
  const p = await loadProfile(admin, userId, f.creator_id, currency);
  if (!p) return { error: "Influencer not found." };
  try {
    const res = await readFile(admin, p, { ...f, ai_attempts: 0 }, bytes, mime, false);
    await p.save();
    if (!res.verdict) return { error: "Couldn't read this file — try again later." };
    return { verdict: res.verdict, updated: res.useful };
  } catch (e) {
    if (e instanceof QuotaExhausted) return { error: `Every AI key is out of quota — it's queued and will be read automatically${e.until ? ` after ${new Date(e.until).toUTCString().slice(17, 22)} UTC` : ""}.`, queued: true };
    throw e;
  }
}
