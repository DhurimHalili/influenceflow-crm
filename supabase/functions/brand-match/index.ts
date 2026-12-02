import { braveOk, noteBrave, spendReport, useSpendStore } from "../_shared/aiSpend.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { channelIdOf, flushYoutubeMeter, uploadsPage, useYoutubeMeter, videoDetails, youtubeBackgroundOk, youtubeConfigured, youtubeUsage, YouTubeQuota, type FullVideo } from "../_shared/youtube.ts";
import { everyday } from "../_shared/commonWords.ts";
import { brandish, cleanName, combine, dealProof, DIRECTORY, domainFits, nameAsDomain, shortLinkDomain, hostKind, hostOf, knownIndex, linksToFollow, nameKey, namesIn, normalizeDomain, prettyName, readTranscript, readVideo, type Caption, type DealKind, type Known, type Mention, type Segment, type TranscriptRead } from "../_shared/sponsors.ts";
import { brandTopics, contentProfile, TOPIC, TOPICS, topicLabel, videoTopics, type ContentVideo } from "../_shared/taxonomy.ts";
import { marketsOf, parseHtml, parseShopify, parseShopifyCollections, parseWoo, priceStats, readProgram, siteIsBrand, siteName, type Product, type SiteFacts } from "../_shared/brandSite.ts";
import { clefStatus, decide, useClefBudget, type ClefQuestion } from "../_shared/clef.ts";
import { listenConfigured, listenLeft, listenPaid, listenTo, useListenBudget } from "../_shared/listen.ts";
import { fetchTranscript, txConfigured, txLeft, txOut, txProviders } from "../_shared/transcriptApis.ts";
import { askBrand, askFamily, brandAskConfigured, searchSite, useBrandAskBudget } from "../_shared/brandAsk.ts";
import { asMember, cred, forgetRing, ringFor, runInRing, scoped, type Ring } from "../_shared/keyring.ts";
import { companyCountry, duckSite, officialSite } from "../_shared/officialSite.ts";
import { publicUrl, readCapped, resolvesPrivate, safeFetch } from "../_shared/safeUrl.ts";
import { aboutCreator, braveWeb, claimsFrom, countsAsSource, judgeClaims, plain, queriesFor, siteOf, videoIdsIn, worthReading, type WebClaim, type WebResult } from "../_shared/webDeals.ts";
import { dropBlocks, mapTags } from "../_shared/htmlText.ts";
import { clayCompany, clayPeople, hunterCompany, hunterEmail, hunterPeople, hunterVerify, mergePeople, siteLinkedin, wikidataFacts, wikidataLinkedin, type CompanyFacts, type People, type Person } from "../_shared/companyInfo.ts";
import { withSite, type SiteOrg } from "../../../web/src/lib/companyFacts.ts";
import { apolloCompany, apolloPeople, apolloUnlock, type FoundPerson } from "../_shared/apollo.ts";
import { emailGuesses, mergeVet, powerOf, readFinder, seniorityOf, splitName, foldName } from "../../../web/src/lib/peopleFinder.ts";
import { bravePeople, braveSite, braveVet, geminiPeople, profileUrl, type Vetting } from "../_shared/webPeople.ts";
import { planReach, useKeyStore, vetPeople } from "../_shared/ai.ts";
import { mergePlan, planPeople, type Role } from "../../../web/src/lib/reachPlan.ts";
import { checkKey, cleanAccount, cleanKey, hintOf, keyFor, openKey, sealKey, SERVICE_NAME, SERVICES, SLOTS, vaultKey, type KeyChoice, type Lookup, type Service } from "../_shared/memberKeys.ts";

// Brand ⇄ creator matching and "who works with whom" (see the migration
// 20261122000000_brand_match.sql for the tables).
//
// Actions (POST JSON):
//   cron            every 3 min, server only (x-cron-secret). In order, until
//                   the time runs out: creators never read → brands never
//                   researched → brands found in videos not checked yet →
//                   creators not read for a week → brands not researched for
//                   two weeks → listening to promoted clips nothing names.
//   scan_creator    {id}  read one of YOUR creators now (Scan button / just added)
//   research_brand  {id}  research one of YOUR brands now
//   status                what's queued, and today's AI allowance
//
// Reading a creator (YouTube ≈ 2–8 units, first read up to a year back, 150 videos):
//   uploads → full details of new videos (description, tags, YouTube's paid
//   label) → SponsorBlock segments (free, by hash prefix — the video id never
//   leaves in full) → short links followed to the real shop → rules
//   (_shared/sponsors.ts, _shared/taxonomy.ts) → Clef re-judges only what the
//   rules are unsure of → one row per brand with the evidence → their content mix.
// Researching a brand: their own site (plus the public Shopify / WooCommerce
// catalog), the affiliate / creator program page, Wikipedia when the site
// blocks robots — then what they sell, by topic (rules, Clef refines).
// Nothing here is a guess shown as fact: every finding keeps its source and a
// confidence, and your verdicts are never overwritten.

const APP_URL = (Deno.env.get("APP_URL") || "https://dhurimhalili.github.io/influenceflow-crm").replace(/\/$/, "");
const ALLOWED_ORIGINS = new Set([new URL(APP_URL).origin, "http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://localhost:5199"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const READER_V = 8;
/** Rules for what was heard in a video (readTranscript). Rows read by older rules are judged again from the
 *  matching lines kept in transcript_hits (cron step 3c) — v2: everyday-word brands, sponsor binding (Nov 2026); v3: an everyday word must BE the cue's object ("a beta build he sent me" is no brand). Dec 2026: an imagined or taken-back cue ("people will think it's sponsored by X, but no") is no deal — only the
 *  ~250 rows whose stored lines could match were set back to tx_v 2 by SQL (a version bump would re-read all 21k). */
const TX_V = 3;
// Brand research version: 2 = Gemini reads sites that block robots or say too little.
const INTEL_V = 2;
const DAY = 86400_000;
const BACK_DAYS = 400;
// Full-year read: pages of 50 uploads per run (1 YouTube unit each), and a ceiling per creator.
const BACKFILL_PAGES = 4;
const MAX_VIDEOS = 1500;
type Backfill = { token?: string; done?: boolean; at?: string };
const RESCAN_DAYS = 7;
const BRAND_DAYS = 14;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

type Social = { platform: string; url: string; handle?: string };
type CreatorRow = { id: string; user_id: string; name: string; socials: Social[] | null; youtube: Record<string, unknown> | null; created_at: string; archived_at: string | null };
type BrandRow = { id: string; user_id: string; name: string; domain: string | null; archived_at: string | null };
type VideoRow = {
  user_id: string; creator_id: string; video_id: string; title: string; published_at: string | null; secs: number; views: number; paid: boolean; tags: string[];
  description: string; topics: { key: string; share: number }[]; topics_by: string; mentions: Mention[]; segments: Segment[]; listen: { start: number; end: number; why: string } | null;
  listened_at: string | null; sb_at: string | null; reader_v: number; judged_at: string | null; updated_at?: string;
  transcript_status?: string; transcript_lang?: string; transcript_kind?: string; transcript_at?: string | null; transcript_hits?: { t: number; text: string }[]; transcript_tries?: number; tx_v?: number;
};

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
// Video text can hold broken characters (a lone half of an emoji, a NUL byte) that Postgres refuses as
// JSON — one such title used to make a creator's whole save fail. Every string is made well-formed first.
// One save may mix rows read back from the table (every column) with new ones built here: the database
// refuses a batch whose rows don't all have the same fields, so every video row gets every field.
const videoRow = (r: VideoRow) => ({
  transcript_status: "", transcript_lang: "", transcript_kind: "", transcript_at: null, transcript_hits: [], transcript_tries: 0,
  ...r,
});

// creator_videos without the two big text columns (description, tags): what every read needs.
const VIDEO_LIGHT = "user_id,creator_id,video_id,title,published_at,secs,views,paid,topics,topics_by,mentions,segments,listen,listened_at,sb_at,reader_v,judged_at,updated_at,transcript_status,transcript_lang,transcript_kind,transcript_at,transcript_hits,transcript_tries,tx_v";
// What rebuilding who-works-with-whom reads.
const LINK_COLS = "user_id,creator_id,video_id,title,published_at,paid,mentions";

/** Description + tags for the rows that don't have them loaded yet (only those). */
async function fillText(admin: SupabaseClient, c: { id: string; user_id: string }, rows: VideoRow[]) {
  const want = rows.filter((r) => r.description === undefined);
  for (let i = 0; i < want.length; i += 150) {
    const part = want.slice(i, i + 150);
    const { data } = await admin.from("creator_videos").select("video_id,description,tags").eq("user_id", c.user_id).eq("creator_id", c.id).in("video_id", part.map((r) => r.video_id));
    const got = new Map(((data || []) as { video_id: string; description: string; tags: string[] }[]).map((d) => [d.video_id, d]));
    for (const r of part) { const d = got.get(r.video_id); r.description = d?.description || ""; r.tags = d?.tags || []; }
  }
}

/** Every video of a creator, just what the deal rebuild reads. */
async function linkRows(admin: SupabaseClient, userId: string, creatorId: string): Promise<VideoRow[]> {
  const all: VideoRow[] = [];
  for (let from = 0; from < MAX_VIDEOS; from += 1000) {
    const { data } = await admin.from("creator_videos").select(LINK_COLS).eq("user_id", userId).eq("creator_id", creatorId).range(from, from + 999);
    all.push(...((data || []) as unknown as VideoRow[]));
    if (!data || data.length < 1000) break;
  }
  return all;
}

/**
 * Upsert videos in batches whose rows carry the SAME columns (PostgREST refuses mixed batches, PGRST102).
 * A row loaded without its text has no description/tags keys, so the stored text is left as it is.
 */
async function saveVideos(admin: SupabaseClient, rows: VideoRow[], at: string) {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const row = wellFormed({ ...videoRow(r), updated_at: at }) as Record<string, unknown>;
    for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k];
    const sig = Object.keys(row).sort().join(",");
    (groups.get(sig) || groups.set(sig, []).get(sig)!).push(row);
  }
  for (const batch of groups.values()) for (let i = 0; i < batch.length; i += 80) {
    const { error } = await admin.from("creator_videos").upsert(batch.slice(i, i + 80));
    if (error) throw new Error(`save videos: ${error.message}`);
  }
}
function wellFormed<T>(v: T): T {
  if (typeof v === "string") return (((v as string).toWellFormed?.() ?? (v as string).replace(/[\uD800-\uDFFF]/g, "")).replace(/\u0000/g, "")) as T;
  if (Array.isArray(v)) return v.map(wellFormed) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, wellFormed(x)])) as T;
  return v;
}
const sha = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), (x) => x.toString(16).padStart(2, "0")).join("");
async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}
const youtubeOf = (socials: Social[] | null | undefined) => {
  const s = (socials || []).find((x) => x && x.platform === "YouTube" && (x.url || x.handle));
  return s ? s.url || `@${s.handle}` : "";
};

// ---- the web ------------------------------------------------------------------------

/** GET a page as text (size-capped). Null on network errors — and for anything that isn't the public web
 * (private / internal hosts, odd ports, non-http schemes), checked again on every redirect (safeFetch). */
async function getText(url: string, opts: { timeout?: number; max?: number; accept?: string } = {}): Promise<{ status: number; url: string; text: string; type: string } | null> {
  try {
    const hit = await safeFetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", Accept: opts.accept || "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8" }, signal: AbortSignal.timeout(opts.timeout || 12_000) });
    if (!hit) return null;
    const { res } = hit;
    return { status: res.status, url: hit.url, text: await readCapped(res, opts.max || 2_500_000), type: res.headers.get("content-type") || "" };
  } catch { return null; }
}
const getJson = async (url: string) => {
  const r = await getText(url, { timeout: 15_000, max: 4_000_000, accept: "application/json" });
  if (!r || r.status !== 200 || !/json/i.test(r.type) && !/^\s*[[{]/.test(r.text)) return null;
  try { return JSON.parse(r.text); } catch { return null; }
};

/** A page that redirects by itself: <meta http-equiv="refresh" content="0;url=…"> or location = "https://…".
 * Tag by tag with indexOf (no regex that backtracks over a hostile page). */
function refreshTarget(body: string): string {
  for (let i = body.toLowerCase().indexOf("<meta"); i >= 0; i = body.toLowerCase().indexOf("<meta", i + 5)) {
    const end = body.indexOf(">", i);
    const tag = body.slice(i, end < 0 ? Math.min(body.length, i + 1000) : Math.min(end, i + 1000));
    if (!/http-equiv\s*=\s*["']?refresh/i.test(tag)) continue;
    const url = /content\s*=\s*["'][^"']{0,40}?url\s*=\s*([^"'>\s]{1,2000})/i.exec(tag)?.[1];
    if (url) return url;
  }
  return /(?:window\.)?location(?:\.href)?\s{0,5}=\s{0,5}["'](https?:\/\/[^"'\s]{1,2000})["']/i.exec(body)?.[1] || "";
}

/** Where a short / affiliate link really goes (cached forever — a link's target doesn't change). */
async function follow(admin: SupabaseClient, url: string): Promise<string> {
  const hash = (await sha(url)).slice(0, 40);
  const { data: hit } = await admin.from("link_cache").select("final").eq("url_hash", hash).maybeSingle();
  if (hit) return hit.final || "";
  let current = url, final = "";
  for (let hop = 0; hop < 7; hop++) {
    let res: Response;
    // Only public web addresses are ever asked (a description's link can't point this server inward).
    const target = publicUrl(current);
    if (!target || await resolvesPrivate(target.hostname)) break;
    try { res = await fetch(target.toString(), { redirect: "manual", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(7000) }); } catch { break; }
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) { current = new URL(loc, current).toString(); res.body?.cancel().catch(() => null); if (hostKind(hostOf(current)) !== "redirect") { final = current; break; } continue; }
    // Some trackers redirect from the page itself (read at most 60 KB: a huge or endless body stops there).
    const body = res.status === 200 ? await readCapped(res, 60_000).catch(() => "") : (res.body?.cancel().catch(() => null), "");
    const meta = refreshTarget(body);
    if (meta) { current = new URL(meta.replace(/&amp;/g, "&"), current).toString(); if (hostKind(hostOf(current)) !== "redirect") { final = current; break; } continue; }
    if (hostKind(hostOf(current)) !== "redirect") final = current;
    break;
  }
  await admin.from("link_cache").upsert({ url_hash: hash, final: final.slice(0, 1000) });
  return final;
}

/** SponsorBlock segments by hash prefix (the full video id is never sent). undefined = couldn't ask. */
async function sponsorBlock(id: string): Promise<Segment[] | undefined> {
  const prefix = (await sha(id)).slice(0, 4);
  const cats = encodeURIComponent(JSON.stringify(["sponsor", "selfpromo", "exclusive_access"]));
  const acts = encodeURIComponent(JSON.stringify(["skip", "full", "mute", "poi"]));
  try {
    const res = await fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${cats}&actionTypes=${acts}`, { headers: { "User-Agent": "InfluenceFlow-CRM" }, signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return [];
    if (!res.ok) return undefined;
    const all = await res.json() as { videoID: string; segments: { category: string; actionType: string; segment: [number, number]; votes?: number; description?: string }[] }[];
    const mine = all.find((x) => x.videoID === id);
    return (mine?.segments || []).filter((s) => (s.votes ?? 0) >= -1).slice(0, 12).map((s) => ({ category: s.category, action: s.actionType, start: Math.round(s.segment[0] * 10) / 10, end: Math.round(s.segment[1] * 10) / 10, votes: s.votes ?? 0, ...(s.description ? { description: String(s.description).slice(0, 80) } : {}) }));
  } catch { return undefined; }
}

// ---- known brands ---------------------------------------------------------------------

// Brands + found brands of a member (≈90 KB). A cron run used to load them once per creator / brand it handled,
// and every helper transcript save loaded them again (78 loads an hour at peak, Nov 2026). Now one copy per
// worker, re-used while neither list changed: two index lookups (a few hundred bytes) say whether it still holds.
const knownCache = new Map<string, { at: number; stamp: string; value: Promise<{ known: Known[]; brands: BrandRow[] }> }>();
async function knownStamp(admin: SupabaseClient, userId: string): Promise<string> {
  const [b, s] = await Promise.all([
    admin.from("brands").select("updated_at").eq("user_id", userId).order("updated_at", { ascending: false, nullsFirst: false }).limit(1),
    admin.from("seen_brands").select("updated_at").eq("user_id", userId).order("updated_at", { ascending: false, nullsFirst: false }).limit(1),
  ]);
  if (b.error || s.error) return "";
  return `${(b.data?.[0] as { updated_at?: string } | undefined)?.updated_at || ""}|${(s.data?.[0] as { updated_at?: string } | undefined)?.updated_at || ""}`;
}
async function knownFor(admin: SupabaseClient, userId: string): Promise<{ known: Known[]; brands: BrandRow[] }> {
  const hit = knownCache.get(userId);
  // Inside one run (a minute): no check at all.
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const stamp = await knownStamp(admin, userId);
  if (hit && stamp && hit.stamp === stamp) { hit.at = Date.now(); return hit.value; }
  const value = loadKnown(admin, userId);
  knownCache.set(userId, { at: Date.now(), stamp, value });
  value.catch(() => knownCache.delete(userId));
  return value;
}
async function loadKnown(admin: SupabaseClient, userId: string): Promise<{ known: Known[]; brands: BrandRow[] }> {
  const [{ data: brands }, { data: seen }] = await Promise.all([
    admin.from("brands").select("id, user_id, name, domain, archived_at").eq("user_id", userId).limit(3000),
    // Only found brands whose website was checked count as known (the loop below): the rest never leave the database.
    admin.from("seen_brands").select("brand_key, name, domain, domain_check").eq("user_id", userId).neq("domain", "").in("domain_check", ["site", "guess", "link"]).limit(5000),
  ]);
  const known: Known[] = [];
  for (const b of (brands || []) as BrandRow[]) {
    const d = normalizeDomain(b.domain || "");
    if (b.name && (d || b.name.length >= 3)) known.push({ key: d || nameKey(b.name), name: b.name, domain: d, aliases: [b.name.replace(/\s+(gaming|tech|official|store|inc\.?|llc|co\.?)$/i, "")] });
  }
  for (const s of (seen || []) as { brand_key: string; name: string; domain: string; domain_check: string }[]) {
    if (s.domain && ["site", "guess", "link"].includes(s.domain_check)) known.push({ key: s.domain, name: s.name, domain: s.domain });
  }
  return { known, brands: (brands || []) as BrandRow[] };
}

// ---- Clef: unsure calls only ---------------------------------------------------------------

const JUDGE: Record<string, string> = {
  sponsored: "The brand paid for this video or an ad read in it: 'sponsored by', 'thanks to X for sponsoring', a discount-code ad read, YouTube's paid-promotion label for this brand.",
  seeded: "The brand sent, lent or gave the creator the product (review unit, sample, 'X sent me this'), with no paid ad read.",
  affiliate: "Only an affiliate link or discount code that earns the creator a commission — no ad read, nothing sent.",
  own: "The creator's own product, store, merch, course, app, company or channel.",
  mention: "The brand is only mentioned, reviewed, compared or linked — no deal with it.",
  not_brand: "Not a company or brand at all (a person, a product type, a game, a place, a phrase).",
};

/** Ask Clef about the mentions the rules are unsure of. Changes them in place. */
async function judge(creator: string, rows: VideoRow[]) {
  const todo: { row: VideoRow; m: Mention }[] = [];
  for (const row of rows) for (const m of row.mentions) if (!m.store && (m.unsure || (m.confidence >= 0.4 && m.confidence < 0.85))) todo.push({ row, m });
  for (let i = 0; i < Math.min(todo.length, 60); i += 15) {
    const batch = todo.slice(i, i + 15);
    const state: Record<string, unknown> = { creator };
    const questions: Record<string, ClefQuestion> = {};
    batch.forEach(({ row, m }, k) => {
      const lines = (row.description || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const at = lines.findIndex((l) => l.includes(m.quote.slice(0, 40)) || l.toLowerCase().includes(m.name.toLowerCase()));
      const excerpt = (at >= 0 ? lines.slice(Math.max(0, at - 1), at + 2) : [m.quote]).join("\n").slice(0, 500);
      state[`item${k}`] = { video_title: row.title.slice(0, 140), youtube_paid_promotion_label: row.paid, sponsor_segment_marked: row.segments.some((s) => s.category === "sponsor"), brand: m.name, brand_website: m.domain || "unknown", text: excerpt };
      // A plain affiliate / referral link can be confirmed or dropped, never promoted to a paid deal: the
      // paid label is about the video, not this brand (a referral in every description isn't the sponsor).
      const criteria = m.kind === "affiliate" && !m.unsure ? { affiliate: JUDGE.affiliate, own: JUDGE.own, mention: JUDGE.mention, not_brand: JUDGE.not_brand } : JUDGE;
      questions[`item${k}`] = { type: "choice", instructions: `Look at item${k}. How is the creator connected to the brand "${m.name}" in that video? YouTube's paid-promotion label and a marked sponsor segment say SOMETHING in the video is paid — not that this brand is.`, criteria };
    });
    const answers = await decide(state, questions);
    if (!answers) return;
    batch.forEach(({ m, row }, k) => {
      const a = answers[`item${k}`];
      if (!a?.choice) return;
      const p = a.probs?.[a.choice] ?? a.confidence ?? 0;
      if (["sponsored", "seeded", "affiliate"].includes(a.choice) && p >= 0.5) {
        m.kind = a.choice as DealKind;
        m.confidence = Math.min(0.96, Math.round((0.45 * m.confidence + 0.55 * p + 0.05) * 100) / 100);
        m.signals = Array.from(new Set([...m.signals, "ai" as const]));
      } else if (p >= 0.6) {
        // Clef says it isn't a deal: an explicit "sponsored by" line keeps a doubt, anything else drops out.
        m.confidence = m.confidence >= 0.85 ? 0.55 : Math.min(m.confidence, 0.25);
        m.signals = Array.from(new Set([...m.signals, "ai" as const]));
      }
      m.unsure = false;
      row.judged_at = new Date().toISOString();
    });
  }
}

/** Clef names the topic of videos the rules couldn't place. */
async function refineTopics(creator: string, rows: VideoRow[], extra: string[]) {
  const unclear = rows.filter((r) => !r.topics.length && r.topics_by === "rules").slice(0, 36);
  if (!unclear.length) return;
  const counts = new Map<string, number>();
  for (const r of rows) for (const t of r.topics) counts.set(t.key, (counts.get(t.key) || 0) + t.share);
  const options = Array.from(new Set([...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 9), ...extra])).filter((k) => TOPIC.has(k)).slice(0, 15);
  if (!options.length) return;
  const criteria: Record<string, string> = Object.fromEntries(options.map((k) => [k, topicLabel(k)]));
  criteria.other = "Something else / none of these";
  for (let i = 0; i < unclear.length; i += 18) {
    const batch = unclear.slice(i, i + 18);
    const state: Record<string, unknown> = { channel: creator, videos: Object.fromEntries(batch.map((r, k) => [`v${k}`, `${r.title.slice(0, 120)}${r.tags.length ? ` · tags: ${r.tags.slice(0, 6).join(", ").slice(0, 120)}` : ""}`])) };
    const questions: Record<string, ClefQuestion> = Object.fromEntries(batch.map((_, k) => [`v${k}`, { type: "choice", instructions: `What is video v${k} mostly about?`, criteria } as ClefQuestion]));
    const answers = await decide(state, questions);
    if (!answers) return;
    batch.forEach((r, k) => {
      const a = answers[`v${k}`];
      if (!a?.choice) return;
      r.topics_by = "ai";
      const p = a.probs?.[a.choice] ?? a.confidence ?? 0;
      if (a.choice !== "other" && p >= 0.45) r.topics = [{ key: a.choice, share: 1 }];
    });
  }
}

// ---- reading one creator ------------------------------------------------------------------

type ScanResult = { videos: number; newVideos: number; links: number; status: string; backfilling?: boolean };

async function scanCreator(admin: SupabaseClient, c: CreatorRow, deadline: number, opts: { force?: boolean } = {}): Promise<ScanResult> {
  const now = new Date();
  const saveStatus = (status: string, note = "") => admin.from("creator_content").upsert({ creator_id: c.id, user_id: c.user_id, status, note: note.slice(0, 200), scanned_at: now.toISOString(), updated_at: now.toISOString() });
  let channel = typeof c.youtube?.channel_id === "string" ? c.youtube.channel_id : "";
  if (!/^UC[\w-]{22}$/.test(channel)) {
    const link = youtubeOf(c.socials);
    channel = link ? (await channelIdOf(link)) || "" : "";
  }
  if (!channel) { await saveStatus("no_channel"); return { videos: 0, newVideos: 0, links: 0, status: "no_channel" }; }

  // Every stored video WITHOUT its description and tags (half the table's size): the text is fetched
  // below only for the videos read again or shown to the AI. Loading all of it on every read was most
  // of the project's data transfer.
  const oldRows: VideoRow[] = [];
  for (let from = 0; from < MAX_VIDEOS; from += 1000) {
    const { data } = await admin.from("creator_videos").select(opts.force ? "*" : VIDEO_LIGHT).eq("user_id", c.user_id).eq("creator_id", c.id).order("published_at", { ascending: false }).range(from, from + 999);
    oldRows.push(...((data || []) as unknown as VideoRow[]));
    if (!data || data.length < 1000) break;
  }
  const rows = new Map<string, VideoRow>(oldRows.map((r) => [r.video_id, r]));
  const first = rows.size === 0;
  const since = now.getTime() - BACK_DAYS * DAY;
  const { data: cc } = await admin.from("creator_content").select("backfill").eq("creator_id", c.id).maybeSingle();
  // Where the full-year read stands. Creators read before it existed (capped at 150) start again from the top,
  // skipping what is stored — 1 YouTube unit per 50 videos.
  let backfill = (cc?.backfill || {}) as Backfill;
  if (backfill.done === undefined) backfill = { token: "", done: first ? false : oldRows.length < 140, at: now.toISOString() };

  // 1. Which uploads are new (or were read by older rules): newest first until 12 known in a row.
  const want: string[] = [];
  let token = "", pages = 0, knownRun = 0;
  const take = (items: { id: string; at: string }[]) => {
    for (const it of items) {
      if (it.at && new Date(it.at).getTime() < since) return "old";
      const old = rows.get(it.id);
      if (!old || old.reader_v < READER_V || opts.force && !old.description && (old.paid || old.mentions.length)) { want.push(it.id); knownRun = 0; }
      else if (++knownRun >= 12 && !first) return "known";
    }
    return "";
  };
  headLoop: while (pages < (first ? 3 : 2)) {
    const page = await uploadsPage(channel, token);
    pages++;
    const stop = take(page.items);
    if (stop === "old" || !page.next) { if (first) backfill = { token: "", done: true, at: now.toISOString() }; break headLoop; }
    if (stop === "known") break headLoop;
    token = page.next;
    if (first) backfill = { token, done: false, at: now.toISOString() };
    if (Date.now() > deadline - 25_000) break;
  }
  // 1b. The rest of the year, a few pages a run, until a year back (no 150-video cap).
  knownRun = -1e9;
  for (let p = 0; !backfill.done && p < BACKFILL_PAGES && want.length < 250 && Date.now() < deadline - 40_000; p++) {
    const page = await uploadsPage(channel, backfill.token || "");
    const stop = take(page.items);
    backfill = stop === "old" || !page.next || rows.size + want.length >= MAX_VIDEOS ? { token: "", done: true, at: now.toISOString() } : { token: page.next, done: false, at: now.toISOString() };
  }
  const fresh: FullVideo[] = want.length ? (await videoDetails(want.slice(0, 250))).filter((v) => v.live === "none" || v.live === "") : [];

  // 2. SponsorBlock: new long videos from the last 18 months, and recent ones again (segments come in after release).
  const sbWanted = [
    ...fresh.filter((v) => v.secs > 70 && Date.now() - new Date(v.at).getTime() < 548 * DAY).map((v) => v.id),
    ...[...rows.values()].filter((r) => r.secs > 70 && r.published_at && Date.now() - new Date(r.published_at).getTime() < 30 * DAY && (!r.sb_at || Date.now() - new Date(r.sb_at).getTime() > 3 * DAY)).map((r) => r.video_id),
  ];
  const sbIds = Array.from(new Set(sbWanted)).slice(0, 160);
  const sb = new Map<string, Segment[]>();
  if (sbIds.length && Date.now() < deadline - 20_000) {
    const got = await pool(sbIds, 8, async (id) => [id, await sponsorBlock(id)] as const);
    for (const [id, segs] of got) if (segs) sb.set(id, segs);
  }

  // 3. Short links → the real shop (each link once, ever).
  const { known } = await knownFor(admin, c.user_id);
  const handle = typeof c.youtube?.handle === "string" ? c.youtube.handle : "";
  const ownDomains = (c.socials || []).filter((s) => s && !["YouTube", "Instagram", "TikTok", "X", "Twitch", "Kick", "Facebook", "LinkedIn", "Snapchat", "Pinterest", "Threads", "WhatsApp"].includes(s.platform)).map((s) => normalizeDomain(s.url)).filter(Boolean);
  const toFollow = Array.from(new Set(fresh.flatMap((v) => linksToFollow(v.description)))).slice(0, 60);
  const resolved: Record<string, string> = {};
  if (toFollow.length && Date.now() < deadline - 15_000) {
    const got = await pool(toFollow, 6, async (u) => [u, Date.now() < deadline - 10_000 ? await follow(admin, u) : ""] as const);
    for (const [u, f] of got) if (f) resolved[u] = f;
  }
  const ctx = { creator: c.name, handle, ownDomains, known, resolved };

  // The text of the stored videos that will be read again (older rules, new SponsorBlock segments)
  // or shown to the AI (the newest 60) — and nothing else.
  {
    const freshIds = new Set(fresh.map((v) => v.id));
    const newest = [...rows.values()].sort((a, b) => String(b.published_at).localeCompare(String(a.published_at))).slice(0, 60);
    const need = [...rows.values()].filter((r) => !freshIds.has(r.video_id) && (r.reader_v < READER_V || sb.has(r.video_id) || newest.includes(r)));
    await fillText(admin, c, need);
  }

  // 4. Read every new video; re-read old ones whose SponsorBlock segments changed.
  const touched: VideoRow[] = [];
  const stampOnly: string[] = [];
  for (const v of fresh) {
    const segments = sb.get(v.id) || rows.get(v.id)?.segments || [];
    const reading = readVideo({ id: v.id, title: v.title, description: v.description, tags: v.tags, paid: v.paid, segments, at: v.at, secs: v.secs }, ctx);
    const lead = v.description.split(/\r?\n/).filter((l) => l.trim() && !/https?:\/\//.test(l)).slice(0, 2).join(" ");
    const keep = reading.mentions.length > 0 || v.paid || segments.some((s) => s.category === "sponsor" || s.category === "exclusive_access");
    const old = rows.get(v.id);
    const row: VideoRow = {
      user_id: c.user_id, creator_id: c.id, video_id: v.id, title: v.title, published_at: v.at || null, secs: v.secs, views: v.views, paid: v.paid, tags: v.tags.slice(0, 20),
      description: keep ? v.description.slice(0, 4000) : "", topics: videoTopics({ title: v.title, tags: v.tags, lead }), topics_by: old?.topics_by === "ai" && !old.topics.length ? "ai" : "rules",
      mentions: reading.mentions, segments, listen: old?.listened_at ? null : reading.listen || null, listened_at: old?.listened_at || null,
      sb_at: sb.has(v.id) ? now.toISOString() : old?.sb_at || null, reader_v: READER_V, judged_at: null,
    };
    // A video read again keeps what was learned from its captions (status, hits, version): without these the
    // save reset them and the helper would read the captions all over again.
    if (old) Object.assign(row, { transcript_status: old.transcript_status ?? "", transcript_lang: old.transcript_lang ?? "", transcript_kind: old.transcript_kind ?? "", transcript_at: old.transcript_at ?? null, transcript_hits: old.transcript_hits ?? [], transcript_tries: old.transcript_tries ?? 0, ...(old.tx_v !== undefined ? { tx_v: old.tx_v } : {}) });
    // What was heard in an earlier listen stays.
    if (old?.listened_at || old?.transcript_status === "ok") row.mentions = [...row.mentions, ...old.mentions.filter((m) => (m.signals.includes("voice") || m.signals.includes("transcript")) && !row.mentions.some((x) => x.key === m.key))];
    rows.set(v.id, row);
    touched.push(row);
  }
  // Older videos the paging didn't reach, read by older rules: read again from what is stored (no API call).
  for (const r of rows.values()) {
    if (r.reader_v >= READER_V || touched.includes(r)) continue;
    const reading = readVideo({ id: r.video_id, title: r.title, description: r.description, tags: r.tags, paid: r.paid, segments: r.segments, at: r.published_at || "", secs: r.secs }, ctx);
    r.mentions = [...reading.mentions, ...r.mentions.filter((m) => (m.signals.includes("voice") || m.signals.includes("transcript")) && !reading.mentions.some((x) => x.key === m.key))];
    r.reader_v = READER_V; r.judged_at = null;
    touched.push(r);
  }
  for (const [id, segs] of sb) {
    const r = rows.get(id);
    if (!r || touched.includes(r)) continue;
    r.sb_at = now.toISOString();
    // Same segments as before: only the "checked at" stamp changes — a light update, never a whole-row rewrite.
    if (JSON.stringify(segs) === JSON.stringify(r.segments)) { stampOnly.push(r.video_id); continue; }
    r.segments = segs;
    const reading = readVideo({ id, title: r.title, description: r.description, tags: r.tags, paid: r.paid, segments: segs, at: r.published_at || "", secs: r.secs }, ctx);
    r.mentions = [...reading.mentions, ...r.mentions.filter((m) => (m.signals.includes("voice") || m.signals.includes("transcript")) && !reading.mentions.some((x) => x.key === m.key))];
    if (!r.listened_at) r.listen = reading.listen || null;
    r.judged_at = null;
    touched.push(r);
  }

  // 5. The AI looks only at what the rules were unsure of.
  if (Date.now() < deadline - 12_000) {
    const recent = [...rows.values()].sort((a, b) => String(b.published_at).localeCompare(String(a.published_at))).slice(0, 60);
    const before = new Set(recent.filter((r) => r.topics_by === "ai").map((r) => r.video_id));
    await refineTopics(c.name, recent, ["pc_builds", "pc_cases", "gpus", "desk_furniture", "car_accessories", "software"]);
    for (const r of recent) if (r.topics_by === "ai" && !before.has(r.video_id) && !touched.includes(r)) touched.push(r);
    await judge(c.name, touched.filter((r) => !r.judged_at));
  }

  // 6. Save the videos.
  await saveVideos(admin, touched, now.toISOString());
  for (let i = 0; i < stampOnly.length; i += 200) await admin.from("creator_videos").update({ sb_at: now.toISOString() }).eq("user_id", c.user_id).eq("creator_id", c.id).in("video_id", stampOnly.slice(i, i + 200));

  // 7. One row per brand, and the content mix.
  const links = await rebuildLinks(admin, c, [...rows.values()]);
  const recent = [...rows.values()].filter((r) => r.published_at).sort((a, b) => String(b.published_at).localeCompare(String(a.published_at))).slice(0, 60);
  const profile = contentProfile(recent.map((r): ContentVideo => ({ id: r.video_id, title: r.title, at: r.published_at || "", secs: r.secs, topics: r.topics })), now, recent.some((r) => r.topics_by === "ai") ? "rules+ai" : "rules");
  await admin.from("creator_content").upsert({ creator_id: c.id, user_id: c.user_id, content: profile, status: recent.length ? "ok" : "empty", note: "", backfill, scanned_at: now.toISOString(), updated_at: now.toISOString() });
  return { videos: rows.size, newVideos: fresh.length, links, status: recent.length ? "ok" : "empty", backfilling: !backfill.done };
}

/** creator_brands for one creator from all their videos. Your verdicts and hand-added links stay. */
async function rebuildLinks(admin: SupabaseClient, c: CreatorRow, rows: VideoRow[]): Promise<number> {
  const items = rows.flatMap((r) => r.mentions.filter((m) => m.confidence >= 0.3).map((m) => ({ video: { id: r.video_id, title: r.title, at: r.published_at || "" }, m })));
  const links = combine(items).filter((l) => l.confidence >= 0.4);
  const { brands } = await knownFor(admin, c.user_id);
  const byDomain = new Map<string, string>(), byName = new Map<string, string>();
  for (const b of brands) {
    if (b.archived_at) continue;
    const d = normalizeDomain(b.domain || "");
    if (d && !byDomain.has(d)) byDomain.set(d, b.id);
    const n = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (n.length >= 3 && !byName.has(n)) byName.set(n, b.id);
  }
  const { data: existing } = await admin.from("creator_brands").select("id, brand_key, verdict, manual, sig").eq("user_id", c.user_id).eq("creator_id", c.id);
  const keep = new Set(links.map((l) => l.key));
  const now = new Date().toISOString();
  const payload0 = links.map((l) => ({
    user_id: c.user_id, creator_id: c.id, brand_key: l.key, brand_name: l.name.slice(0, 80), domain: l.domain,
    brand_id: (l.domain && byDomain.get(l.domain)) || byName.get(l.name.toLowerCase().replace(/[^a-z0-9]+/g, "")) || null,
    kind: l.kind, confidence: l.confidence, store: l.store, videos: l.videos, first_at: l.first || null, last_at: l.last || null, evidence: l.evidence,
    by_ai: l.evidence.some((e) => e.signals.includes("ai") || e.signals.includes("voice")), video_ids: l.videoIds,
  }));
  // Each link's fingerprint: a link that reads the same as before is NOT written again (every rebuild used to
  // rewrite every link — over 100,000 needless row writes a day, most of the database's disk I/O).
  const sigOf = new Map(((existing || []) as { brand_key: string; sig: string | null }[]).map((e) => [e.brand_key, e.sig || ""]));
  const signed = await Promise.all(payload0.map(async (p) => ({ ...p, sig: (await sha(JSON.stringify(wellFormed(p)))).slice(0, 32) })));
  const payload = signed.filter((p) => sigOf.get(p.brand_key) !== p.sig).map((p) => ({ ...p, updated_at: now }));
  for (let i = 0; i < payload.length; i += 100) {
    const { error } = await admin.from("creator_brands").upsert(wellFormed(payload.slice(i, i + 100)), { onConflict: "user_id,creator_id,brand_key" });
    if (error) throw new Error(`save links: ${error.message}`);
  }
  const gone = ((existing || []) as { id: string; brand_key: string; verdict: string; manual: boolean }[]).filter((e) => !keep.has(e.brand_key) && !e.verdict && !e.manual).map((e) => e.id);
  if (gone.length) await admin.from("creator_brands").delete().in("id", gone).eq("user_id", c.user_id);
  // Brands not in the CRM: remember them for the "Found in videos" list — brand deals only
  // (shops and affiliate links aren't brands an agency pitches).
  const seen = payload.filter((p) => !p.brand_id && !p.store && p.kind !== "affiliate").map((p) => ({ user_id: c.user_id, brand_key: p.brand_key, name: p.brand_name, domain: p.domain }));
  if (seen.length) await admin.from("seen_brands").upsert(wellFormed(seen), { onConflict: "user_id,brand_key", ignoreDuplicates: true });
  return links.length;
}

// ---- deals on the open web + their older videos (owner, Dec 2026) ------------------------------------------
// "Look deeper" on a profile (and slowly in the background): (1) their own uploads older than the year Match
// reads, back ~3 years — their own words, YouTube units only; (2) two Brave searches for sponsor trackers and
// their videos that say "sponsored by". Every video a page links is fetched from YouTube, kept only when it's on
// THEIR channel and read with the usual rules — so it lands as a normal Sure / Likely deal with its date and
// line. Tracker claims become "Likely" only when 2+ different sites agree (webDeals.ts); never a lone or
// AI-only one. Only videos with a deal signal are stored (an old video without one tells us nothing).

const DEEP_DAYS = 1100;
const WEB_BG_MONTHLY = 200;
/** Background web searches left this month for this member (cron only; "Look deeper" by hand isn't capped here). */
async function bgSearchesLeft(admin: SupabaseClient, userId: string) {
  const d = new Date();
  const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const { data } = await admin.from("ai_budget").select("units").eq("route", `webdeals-bg:${userId}`).gte("day", month).limit(40);
  return Math.max(0, (Number(Deno.env.get("WEB_BG_MONTHLY")) || WEB_BG_MONTHLY) - ((data || []) as { units: number }[]).reduce((n, r) => n + (Number(r.units) || 0), 0));
}
const DEEP_PAGES = 8;
const WEB_DAYS = 90;
type Deep = { token?: string; done?: boolean; read?: number; at?: string };
type WebOutcome = { status: "ok" | "no_channel"; read: number; found: number; deals: number; searches: number; web: "" | "no_key" | "quota" | "bad_key" | "error"; likely: number; single: number; sites: number };

async function webDealsFor(admin: SupabaseClient, c: CreatorRow, deadline: number, opts: { search: boolean }): Promise<WebOutcome> {
  const now = new Date();
  let channel = typeof c.youtube?.channel_id === "string" ? c.youtube.channel_id : "";
  if (!/^UC[\w-]{22}$/.test(channel)) { const link = youtubeOf(c.socials); channel = link ? (await channelIdOf(link)) || "" : ""; }
  const empty: WebOutcome = { status: "no_channel", read: 0, found: 0, deals: 0, searches: 0, web: "", likely: 0, single: 0, sites: 0 };
  if (!channel) return empty;
  const stored = await linkRows(admin, c.user_id, c.id);
  const have = new Set(stored.map((r) => r.video_id));
  const { data: prev } = await admin.from("creator_web").select("deep").eq("creator_id", c.id).maybeSingle();
  let deep = ((prev?.deep || {}) as Deep);
  const cutoff = now.getTime() - DEEP_DAYS * DAY;
  const ids: string[] = [];
  const add = (id: string) => { if (!have.has(id) && !ids.includes(id)) ids.push(id); };

  // 1. Their own older uploads, a few pages a call, skipping what Match already stored.
  let read = 0;
  for (let p = 0; !deep.done && p < DEEP_PAGES && Date.now() < deadline - 45_000; p++) {
    const page = await uploadsPage(channel, deep.token || "");
    let old = false;
    for (const it of page.items) { if (it.at && new Date(it.at).getTime() < cutoff) { old = true; break; } read++; add(it.id); }
    deep = old || !page.next ? { token: "", done: true, read: (deep.read || 0) + page.items.length, at: now.toISOString() } : { token: page.next, done: false, read: (deep.read || 0) + page.items.length, at: now.toISOString() };
  }

  // 2. The web: Brave (the member's own key, inside the free monthly credit).
  const names = Array.from(new Set([c.name, typeof c.youtube?.handle === "string" ? c.youtube.handle : "", typeof c.youtube?.title === "string" ? c.youtube.title : ""].filter((n) => n && n.length >= 3)));
  const { known } = await knownFor(admin, c.user_id);
  const claims: WebClaim[] = [];
  const sites = new Map<string, { site: string; url: string; title: string }>();
  let searches = 0, web: WebOutcome["web"] = "";
  if (opts.search) {
    const key = cred("BRAVE_API_KEY");
    const results: WebResult[] = [];
    if (!key) web = "no_key";
    else for (const q of queriesFor(c.name)) {
      if (Date.now() > deadline - 35_000) break;
      if (!(await braveOk(1))) { web = "quota"; break; }
      await noteBrave(1);
      searches++;
      const ans = await braveWeb(q, key);
      if (!ans.ok) { web = ans.why; if (ans.why === "bad_key" || ans.why === "quota") break; continue; }
      results.push(...ans.results);
    }
    for (const r of results) {
      for (const id of videoIdsIn(r.url)) add(id);
      claims.push(...claimsFrom(r, names, known));
      if (countsAsSource(r.url) && aboutCreator(r, names)) sites.set(r.url, { site: siteOf(r.url), url: r.url, title: r.title.slice(0, 140) });
    }
    // The pages that list their sponsors: opened (public web only, size-capped) for the videos they link
    // and their full text — up to 3.
    const toRead = results.filter((r) => worthReading(r, names)).slice(0, 3);
    await pool(toRead, 3, async (r) => {
      if (Date.now() > deadline - 30_000) return;
      const hit = await safeFetch(r.url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
      if (!hit || !hit.res.ok) { hit?.res.body?.cancel().catch(() => null); return; }
      const html = await readCapped(hit.res, 800_000).catch(() => "");
      for (const id of videoIdsIn(html)) add(id);
      const text = plain(mapTags(dropBlocks(html, ["script", "style", "noscript"]), () => " "));
      claims.push(...claimsFrom({ url: r.url, title: r.title, text }, names, known));
    });
  }

  // 3. Every video found, fetched from YouTube: only THEIR channel's, read with the usual rules.
  const vids = ids.length ? (await videoDetails(ids.slice(0, 300))).filter((v) => v.channel === channel && (v.live === "none" || v.live === "")) : [];
  const handle = typeof c.youtube?.handle === "string" ? c.youtube.handle : "";
  const ownDomains = (c.socials || []).filter((s) => s && !["YouTube", "Instagram", "TikTok", "X", "Twitch", "Kick", "Facebook", "LinkedIn", "Snapchat", "Pinterest", "Threads", "WhatsApp"].includes(s.platform)).map((s) => normalizeDomain(s.url)).filter(Boolean);
  const toFollow = Array.from(new Set(vids.flatMap((v) => linksToFollow(v.description)))).slice(0, 40);
  const resolved: Record<string, string> = {};
  if (toFollow.length && Date.now() < deadline - 20_000) {
    const got = await pool(toFollow, 6, async (u) => [u, Date.now() < deadline - 15_000 ? await follow(admin, u) : ""] as const);
    for (const [u, f] of got) if (f) resolved[u] = f;
  }
  const ctx = { creator: c.name, handle, ownDomains, known, resolved };
  const rows: VideoRow[] = [];
  for (const v of vids) {
    const reading = readVideo({ id: v.id, title: v.title, description: v.description, tags: v.tags, paid: v.paid, segments: [], at: v.at, secs: v.secs }, ctx);
    if (!reading.mentions.length && !v.paid) continue;
    const lead = v.description.split(/\r?\n/).filter((l) => l.trim() && !/https?:\/\//.test(l)).slice(0, 2).join(" ");
    rows.push({
      user_id: c.user_id, creator_id: c.id, video_id: v.id, title: v.title, published_at: v.at || null, secs: v.secs, views: v.views, paid: v.paid, tags: v.tags.slice(0, 20),
      description: v.description.slice(0, 4000), topics: videoTopics({ title: v.title, tags: v.tags, lead }), topics_by: "rules", mentions: reading.mentions, segments: [],
      // Never queued for listening: Gemini's free minutes go to recent videos.
      listen: null, listened_at: null, sb_at: null, reader_v: READER_V, judged_at: null,
    });
  }
  if (rows.length) {
    await saveVideos(admin, rows, now.toISOString());
    await rebuildLinks(admin, c, [...stored, ...rows]);
  }

  // 4. The web's verdict: 2+ different sites = Likely; brands already on file from their videos are shown there.
  const { data: onFile } = await admin.from("creator_brands").select("brand_key, domain").eq("user_id", c.user_id).eq("creator_id", c.id).neq("kind", "affiliate");
  const skip = new Set<string>();
  for (const l of (onFile || []) as { brand_key: string; domain: string | null }[]) { skip.add(l.brand_key); if (l.domain) skip.add(l.domain); }
  const judged = judgeClaims(claims.filter((x) => !(x.domain && skip.has(x.domain))), skip);
  const deals = new Set(rows.flatMap((r) => r.mentions.filter((m) => m.kind !== "affiliate").map((m) => m.key))).size;
  await admin.from("creator_web").upsert({
    creator_id: c.id, user_id: c.user_id, checked_at: now.toISOString(), deep,
    searches, web, read, found: rows.length, deals, likely: judged.likely, single: judged.single,
    sites: [...sites.values()].slice(0, 30), updated_at: now.toISOString(),
  });
  return { status: "ok", read, found: rows.length, deals, searches, web, likely: judged.likely.length, single: judged.single, sites: sites.size };
}

// ---- listening ----------------------------------------------------------------------------

async function listenSome(admin: SupabaseClient, deadline: number, userId: string): Promise<number> {
  if (!listenConfigured() || (await listenLeft()) <= 0) return 0;
  // A video whose captions were read (helper or a transcript service) already has its spoken words: no need to listen.
  // On a paid plan only videos with no captions at all are heard (the free helper and transcript services read
  // the rest as text, at no AI cost). On the free tier listening costs nothing, so captions-not-tried-yet count too.
  let q = admin.from("creator_videos").select("*").eq("user_id", userId).not("listen", "is", null).is("listened_at", null);
  q = listenPaid() ? q.eq("transcript_status", "none") : q.neq("transcript_status", "ok");
  const { data } = await q.order("paid", { ascending: false }).order("published_at", { ascending: false }).limit(6);
  let done = 0;
  const changed = new Map<string, CreatorRow>();
  for (const r of (data || []) as VideoRow[]) {
    if (Date.now() > deadline - 45_000 || !r.listen) break;
    const heard = await listenTo(r.video_id, r.listen.start, r.listen.end);
    if (heard === null) break;
    const { known } = await knownFor(admin, r.user_id);
    const idx = knownIndex([...known, ...DIRECTORY]);
    for (const h of heard) {
      if (h.kind !== "sponsored" && h.kind !== "seeded" && h.kind !== "affiliate") continue;
      const k = idx.byName.get(h.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "")) || namesIn(h.name, idx)[0];
      const domain = k?.domain || h.domain;
      // Heard with their own words = strong; a bare "Werbung" / empty quote = possible only.
      const said = h.quote.replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean).length >= 4;
      const m: Mention = { key: domain || nameKey(h.name), name: k?.name || h.name, domain, domainFrom: k?.domain ? "known" : "", kind: h.kind, confidence: !said ? 0.55 : h.kind === "sponsored" ? 0.84 : h.kind === "seeded" ? 0.8 : 0.66, signals: ["voice", ...(r.paid ? ["paid_label" as const] : [])], quote: `“${h.quote}”`, t: r.listen.start };
      if (!r.mentions.some((x) => x.key === m.key && x.confidence >= m.confidence)) r.mentions = [...r.mentions.filter((x) => x.key !== m.key), m];
    }
    r.listened_at = new Date().toISOString();
    await admin.from("creator_videos").update({ mentions: r.mentions, listened_at: r.listened_at, updated_at: r.listened_at }).eq("user_id", r.user_id).eq("creator_id", r.creator_id).eq("video_id", r.video_id);
    const { data: c } = await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").eq("id", r.creator_id).eq("user_id", r.user_id).maybeSingle();
    if (c) changed.set(c.id, c as CreatorRow);
    done++;
  }
  for (const c of changed.values()) {
    // Every video of the creator (it used to be the first 400: deals from older videos were dropped).
    await rebuildLinks(admin, c, await linkRows(admin, c.user_id, c.id));
  }
  return done;
}

type TxItem = { id: string; status: "ok" | "none" | "error"; lang: string; kind: string; caps: Caption[] };
/**
 * Captions read for a member's videos — by the helper in their browser or by a transcript service — are
 * read for spoken sponsors, saved, and who-works-with-whom is rebuilt. One path for both sources.
 */
/** The same brand from the description and from their words: one finding with both signals. */
function mergeHeard(base: Mention[], heard: TranscriptRead): Mention[] {
  const merged = [...base];
  for (const m of heard.mentions) {
    const i = merged.findIndex((x) => x.key === m.key);
    if (i < 0) { merged.push(m); continue; }
    const x = merged[i];
    const spokenWins = m.confidence >= x.confidence || (x.kind === "affiliate" && m.kind !== "affiliate");
    merged[i] = { ...(spokenWins ? m : x), domain: x.domain || m.domain, domainFrom: x.domain ? x.domainFrom : m.domainFrom, signals: Array.from(new Set([...x.signals, ...m.signals])), confidence: Math.min(0.97, Math.max(x.confidence, m.confidence) + (x.kind === m.kind ? 0.04 : 0)), t: m.t ?? x.t };
  }
  if (heard.notSponsored) for (const m of merged) if (m.kind === "sponsored" && !/sponsor/i.test(m.quote)) m.confidence = Math.min(m.confidence, 0.35);
  return merged;
}
/** Only heard (no description / label / link behind it): what an older reading of the captions added. */
const heardOnly = (m: Mention) => m.signals.includes("transcript") && m.signals.every((s) => s === "transcript" || s === "paid_label");

/**
 * Cron step 3c: videos read by older rules are judged again from what is STORED — the description (READER_V)
 * and the matching caption lines kept in transcript_hits (TX_V) — no YouTube call, no helper. Short links use
 * only the link cache. A few hundred rows a run until none are left; deals rebuilt for creators that changed.
 */
async function rereadStored(admin: SupabaseClient, deadline: number, ids: string[]): Promise<number> {
  const cols = "user_id,creator_id,video_id,title,description,tags,paid,segments,published_at,secs,mentions,listen,listened_at,reader_v,transcript_status,transcript_hits,tx_v";
  // Two index lookups (user_id + version), never a scan: when nothing is left they cost next to nothing.
  const [a, b] = await Promise.all([
    admin.from("creator_videos").select(cols).in("user_id", ids).lt("reader_v", READER_V).limit(200),
    admin.from("creator_videos").select(cols).in("user_id", ids).lt("tx_v", TX_V).eq("transcript_status", "ok").limit(200),
  ]);
  const seenIds = new Set<string>();
  const rows = ([...(a.data || []), ...(b.data || [])] as VideoRow[]).filter((r) => { const k = `${r.creator_id}|${r.video_id}`; if (seenIds.has(k)) return false; seenIds.add(k); return true; });
  if (!rows.length) return 0;
  const byCreator = new Map<string, VideoRow[]>();
  for (const r of rows) byCreator.set(r.creator_id, [...(byCreator.get(r.creator_id) || []), r]);
  const { data: people } = await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").in("id", [...byCreator.keys()]);
  const creators = new Map(((people || []) as CreatorRow[]).map((c) => [c.id, c]));
  // Short links → where they go, from the cache only (each was followed once when first read).
  const links = Array.from(new Set(rows.flatMap((r) => linksToFollow(r.description || "")))).slice(0, 400);
  const hashes = await Promise.all(links.map(async (u) => [u, (await sha(u)).slice(0, 40)] as const));
  const resolved: Record<string, string> = {};
  for (let i = 0; i < hashes.length; i += 150) {
    const part = hashes.slice(i, i + 150);
    const { data: hit } = await admin.from("link_cache").select("url_hash, final").in("url_hash", part.map((h) => h[1]));
    const finals = new Map(((hit || []) as { url_hash: string; final: string }[]).map((h) => [h.url_hash, h.final]));
    for (const [u, h] of part) if (finals.get(h)) resolved[u] = finals.get(h)!;
  }
  const changed: VideoRow[] = [], done: VideoRow[] = [], relinkFor = new Set<string>();
  for (const [cid, list] of byCreator) {
    if (Date.now() > deadline - 25_000) break;
    const c = creators.get(cid);
    if (!c) continue;
    const { known } = await knownFor(admin, c.user_id);
    const handle = typeof c.youtube?.handle === "string" ? c.youtube.handle : "";
    const ownDomains = (c.socials || []).filter((x) => x && !["YouTube", "Instagram", "TikTok", "X", "Twitch", "Kick", "Facebook", "LinkedIn", "Snapchat", "Pinterest", "Threads", "WhatsApp"].includes(x.platform)).map((x) => normalizeDomain(x.url)).filter(Boolean);
    const ctx = { creator: c.name, handle, ownDomains, known, resolved };
    for (const r of list) {
      let ms = r.mentions || [];
      if ((r.reader_v || 0) < READER_V) {
        const reading = readVideo({ id: r.video_id, title: r.title, description: r.description || "", tags: r.tags || [], paid: r.paid, segments: r.segments || [], at: r.published_at || "", secs: r.secs }, ctx);
        ms = [...reading.mentions, ...ms.filter((m) => (m.signals.includes("voice") || m.signals.includes("transcript")) && !reading.mentions.some((x) => x.key === m.key))];
      }
      const hits = r.transcript_status === "ok" ? r.transcript_hits || [] : [];
      if (hits.length) {
        const base = ms.filter((m) => !heardOnly(m));
        const heard = readTranscript(hits.map((h) => [Math.max(0, Number(h.t) || 0) * 1000, h.text] as Caption), { ...ctx, local: base, paid: r.paid, everyday });
        ms = mergeHeard(base, heard);
      }
      const was = JSON.stringify(r.mentions || []);
      const next = { ...r, mentions: ms, reader_v: READER_V, ...(r.transcript_status === "ok" ? { tx_v: TX_V } : {}) };
      if (JSON.stringify(ms) !== was) { changed.push({ ...next, judged_at: null }); relinkFor.add(cid); } else done.push(next);
    }
  }
  const now = new Date().toISOString();
  // Only the findings and the version marks are written (never a whole row: it would need every column).
  // A creator's changed videos are written (and stamped) only together with rebuilding their deals: a run out of
  // time leaves that creator unstamped so the next run redoes both — a stamped row with a stale deal on screen
  // never got rebuilt (Vermax × Logitech stayed "Sure" after its video was fixed, Dec 2026).
  for (const cid of relinkFor) {
    const c = creators.get(cid);
    if (!c || Date.now() > deadline - 15_000) continue;
    await pool(changed.filter((r) => r.creator_id === cid), 6, async (r) => { await admin.from("creator_videos").update({ mentions: wellFormed(r.mentions), reader_v: READER_V, ...(r.transcript_status === "ok" ? { tx_v: TX_V } : {}), judged_at: null, updated_at: now }).eq("user_id", r.user_id).eq("creator_id", r.creator_id).eq("video_id", r.video_id); });
    await rebuildLinks(admin, c, await linkRows(admin, c.user_id, c.id)).catch(() => 0);
  }
  const plain = done.filter((r) => r.transcript_status !== "ok").map((r) => r.video_id);
  const spoken = done.filter((r) => r.transcript_status === "ok").map((r) => r.video_id);
  for (let i = 0; i < plain.length; i += 200) await admin.from("creator_videos").update({ reader_v: READER_V }).in("user_id", ids).in("video_id", plain.slice(i, i + 200));
  for (let i = 0; i < spoken.length; i += 200) await admin.from("creator_videos").update({ reader_v: READER_V, tx_v: TX_V }).in("user_id", ids).in("video_id", spoken.slice(i, i + 200));
  return changed.length + done.length;
}

async function applyTranscripts(admin: SupabaseClient, userId: string, items: TxItem[]): Promise<{ saved: number; found: number }> {
  if (!items.length) return { saved: 0, found: 0 };
  // Only this member's own videos.
  const { data: own } = await admin.from("creator_videos").select("*").eq("user_id", userId).in("video_id", items.map((i) => i.id));
  const rowsById = new Map<string, VideoRow[]>();
  for (const r of (own || []) as VideoRow[]) rowsById.set(r.video_id, [...(rowsById.get(r.video_id) || []), r]);
  const { known } = await knownFor(admin, userId);
  const creatorIds = Array.from(new Set(((own || []) as VideoRow[]).map((r) => r.creator_id)));
  const { data: people } = creatorIds.length ? await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").eq("user_id", userId).in("id", creatorIds) : { data: [] };
  const byCreator = new Map(((people || []) as CreatorRow[]).map((c) => [c.id, c]));
  const now = new Date().toISOString();
  const changed: VideoRow[] = [];
  /** Creators whose deals can change: a transcript that adds nothing leaves the links as they are. */
  const relinkFor = new Set<string>();
  let found = 0;
  for (const it of items) for (const r of rowsById.get(it.id) || []) {
    if (it.status === "error") { const tries = (r.transcript_tries || 0) + 1; changed.push({ ...r, transcript_tries: tries, transcript_status: tries >= 3 ? "error" : "", transcript_at: now }); continue; }
    if (it.status === "none") { changed.push({ ...r, transcript_status: "none", transcript_at: now, transcript_hits: [] }); continue; }
    const c = byCreator.get(r.creator_id);
    const ownDomains = (c?.socials || []).filter((x) => x && !["YouTube", "Instagram", "TikTok", "X", "Twitch", "Kick", "Facebook", "LinkedIn", "Snapchat", "Pinterest", "Threads", "WhatsApp"].includes(x.platform)).map((x) => normalizeDomain(x.url)).filter(Boolean);
    const base = r.mentions.filter((m) => !m.signals.includes("transcript"));
    const heard = readTranscript(it.caps, { creator: c?.name || "", handle: typeof c?.youtube?.handle === "string" ? c.youtube.handle : "", ownDomains, known, resolved: {}, local: base, paid: r.paid, everyday });
    const merged = mergeHeard(base, heard);
    const deal = heard.mentions.some((m) => m.kind !== "affiliate" && m.confidence >= 0.8);
    found += heard.mentions.filter((m) => m.kind !== "affiliate").length;
    if (JSON.stringify(merged) !== JSON.stringify(r.mentions)) relinkFor.add(r.creator_id);
    changed.push({ ...r, mentions: merged, listen: deal ? null : r.listen, transcript_status: "ok", transcript_lang: it.lang, transcript_kind: it.kind, transcript_at: now, transcript_hits: heard.hits, judged_at: null, tx_v: TX_V });
  }
  if (changed.length) {
    await saveVideos(admin, changed, now);
  }
  // Who works with whom, again for the creators whose videos changed.
  for (const cid of relinkFor) {
    const c = byCreator.get(cid);
    if (!c) continue;
    await rebuildLinks(admin, c, await linkRows(admin, userId, cid)).catch(() => 0);
  }
  return { saved: changed.length, found };
}

/** Priority captions from the transcript services (free allowances): paid-labelled videos with no brand
 *  named in writing first (the listening queue), then other paid videos — so the videos most likely to
 *  hold a deal get read even when nobody has a CRM tab open. Whatever is left waits for the helper. */
async function txSome(admin: SupabaseClient, deadline: number, owners: string[]): Promise<number> {
  // The transcript services run on the workspace keys, so only the owner's videos use them.
  if (!owners.length || !txConfigured()) return 0;
  const left = Math.min(5, await txLeft(admin));
  if (left <= 0) return 0;
  const since = new Date(Date.now() - 400 * DAY).toISOString();
  const base = () => admin.from("creator_videos").select("user_id, video_id").in("user_id", owners).eq("transcript_status", "").gt("secs", 60).gte("published_at", since);
  const { data: a } = await base().not("listen", "is", null).order("paid", { ascending: false }).order("published_at", { ascending: false }).limit(left);
  const { data: b } = (a || []).length < left ? await base().eq("paid", true).is("listen", null).order("published_at", { ascending: false }).limit(left - (a || []).length) : { data: [] };
  let done = 0;
  for (const v of [...(a || []), ...(b || [])] as { user_id: string; video_id: string }[]) {
    if (Date.now() > deadline - 40_000) break;
    const got = await fetchTranscript(admin, v.video_id);
    if (!got) break; // every service is out for now
    const item: TxItem = got.status === "ok" ? { id: v.video_id, status: "ok", lang: got.lang.replace(/[^\w-]/g, "").slice(0, 12), kind: got.kind, caps: got.caps } : { id: v.video_id, status: "none", lang: "", kind: "", caps: [] };
    await applyTranscripts(admin, v.user_id, [item]).catch(() => null);
    done++;
  }
  return done;
}

// ---- researching a brand ------------------------------------------------------------------

type Intel = {
  v: number; at: string; domain: string; url: string; name: string; summary: string; sells: { key: string; weight: number }[]; by: string;
  products: number; examples: string[]; price: { min: number; median: number; max: number; currency: string } | null; platform: string;
  programs: { kind: string; url: string; text: string; commission?: string; network?: string }[]; socials: { platform: string; url: string }[];
  markets: string[]; currency: string; wiki: string; works_with_creators: boolean | number | null; pages: string[]; verified: boolean;
  /** Where the shop is: its store's own country (Shopify meta.json) and the company's home (Wikidata). */
  geo?: { shop?: string; cur?: string; hq?: string; at: string };
  /** LinkedIn page + company facts, from their own site, Wikidata or Hunter (by this domain only). */
  company?: CompanyFacts;
  /** People at the company Hunter knows (asked for by the member, kept so the credit is spent once). */
  people?: People;
};

// ---- Clay + Hunter: whose key, and its budget -------------------------------------------------------
// Every lookup runs with ONE member's key (`keyFor`: their own key from Settings, else the workspace key for
// the owner only) and counts against that key's scope in ai_budget ("hunter@<id>" / "clay@<id>" for a
// member's own key, "hunter" / "clay" for the workspace key).
// Hunter: credits left come from Hunter itself (/v2/account, free), capped for the workspace key at
// HUNTER_MONTHLY (50) a calendar month; the cron looks up at most HUNTER_AUTO_DAILY (1) brand a day per key
// and leaves HUNTER_KEEP (15) for searches you ask for. 429 = the plan's limit → paused until the 1st;
// 401 = key refused → a day (and an own key is marked refused). Clay: CLAY_MONTHLY (100) results per rolling
// 30 days, CLAY_AUTO_DAILY (2), CLAY_KEEP (40); 402 = a limit → a day's pause.
type Choice = NonNullable<KeyChoice>;
const envNum = (k: string, d: number) => { const v = Number(Deno.env.get(k)); return Deno.env.get(k) && Number.isFinite(v) && v >= 0 ? v : d; };
const monthStart = () => new Date().toISOString().slice(0, 8) + "01";
const nextMonth = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 5); };
const utcToday = () => new Date().toISOString().slice(0, 10);
type Budget = { used: number; today: number; paused: number; left: number };
async function budgetRows(admin: SupabaseClient, route: string, since: string) {
  const { data } = await admin.from("ai_budget").select("day, calls, units, paused_until").eq("route", route).gte("day", since);
  return (data || []) as { day: string; calls: number; units: number; paused_until: string | null }[];
}
const hunterLive = new Map<string, Promise<number | null>>();
async function hunterState(admin: SupabaseClient, ch: KeyChoice): Promise<Budget> {
  if (!ch) return { used: 0, today: 0, paused: 0, left: 0 };
  const rows = await budgetRows(admin, ch.scope, monthStart());
  const used = rows.reduce((n, r) => n + (Number(r.calls) || 0), 0);
  const today = Number(rows.find((r) => r.day === utcToday())?.calls) || 0;
  const paused = Math.max(0, ...rows.map((r) => (r.paused_until ? new Date(r.paused_until).getTime() : 0)));
  // What Hunter itself says is left (free call, once per key per run).
  if (!hunterLive.has(ch.scope)) hunterLive.set(ch.scope, checkKey("hunter", ch.key).then((r) => (r.ok ? r.left : null)).catch(() => null));
  const live = await hunterLive.get(ch.scope)!;
  const capped = ch.own ? Infinity : Math.max(0, envNum("HUNTER_MONTHLY", 50) - used);
  return { used, today, paused, left: paused > Date.now() ? 0 : Math.max(0, Math.min(capped, live ?? (ch.own ? 25 : capped))) };
}
async function clayState(admin: SupabaseClient, ch: KeyChoice): Promise<Budget> {
  if (!ch) return { used: 0, today: 0, paused: 0, left: 0 };
  const rows = await budgetRows(admin, ch.scope, new Date(Date.now() - 29 * DAY).toISOString().slice(0, 10));
  const used = rows.reduce((n, r) => n + (Number(r.units) || 0), 0);
  const today = Number(rows.find((r) => r.day === utcToday())?.units) || 0;
  const paused = Math.max(0, ...rows.map((r) => (r.paused_until ? new Date(r.paused_until).getTime() : 0)));
  return { used, today, paused, left: paused > Date.now() ? 0 : Math.max(0, envNum("CLAY_MONTHLY", 100) - used) };
}
const spend = (admin: SupabaseClient, ch: Choice, units: number) => Promise.resolve(admin.rpc("ai_budget_use", { p_route: ch.scope, p_units: Math.max(0, units) })).catch(() => null);
const hunterUse = (admin: SupabaseClient, ch: Choice) => spend(admin, ch, 1);
const clayUse = (admin: SupabaseClient, ch: Choice, results: number) => spend(admin, ch, results);
/** A refusal / limit pauses that key's scope; a member's own key that's refused is marked so Settings says so. */
async function keyStop(admin: SupabaseClient, ch: Choice, service: Service, why: string) {
  // A key that's refused pauses only until it's replaced (saving a new key clears every pause of that member).
  const until = why === "quota" ? (service === "hunter" ? nextMonth() : Date.now() + DAY) : why === "bad_key" ? Date.now() + DAY : why === "busy" ? Date.now() + 60_000 : 0;
  if (until) await Promise.resolve(admin.from("ai_budget").upsert({ route: ch.scope, day: utcToday(), paused_until: new Date(until).toISOString(), note: `${service} ${why}` })).catch(() => null);
  if (ch.own && (why === "bad_key" || why === "quota")) {
    const userId = ch.scope.split("@")[1];
    if (UUID.test(userId || "")) await Promise.resolve(admin.from("member_keys").update({ status: why === "bad_key" ? "refused" : "quota", checked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("user_id", userId).eq("service", service)).catch(() => null);
  }
}

/** Clay's company record merged in (LinkedIn only if none was found on their own site / Wikidata). */
async function clayFill(admin: SupabaseClient, ch: Choice, co: CompanyFacts): Promise<{ co: CompanyFacts; why?: string }> {
  const r = await clayCompany(co.domain, undefined, ch.key);
  if (r.results) await clayUse(admin, ch, r.results);
  if (!r.ok) { if (r.why !== "none" && r.why !== "no_key") await keyStop(admin, ch, "clay", r.why); return { co: r.why === "none" ? { ...co, clay_at: new Date().toISOString() } : co, why: r.why }; }
  const v = r.value;
  const facts = Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== "linkedin" && x !== undefined && x !== ""));
  // Facts another service already gave stay; Clay only fills the gaps then.
  const gaps = Object.fromEntries(Object.entries(facts).filter(([k]) => co[k as keyof CompanyFacts] === undefined || co[k as keyof CompanyFacts] === ""));
  const next: CompanyFacts = { ...co, ...(co.facts_via ? gaps : { ...facts, facts_via: "clay" as const }), clay_at: new Date().toISOString() };
  if (!co.linkedin && v.linkedin) { next.linkedin = v.linkedin; next.linkedin_via = "clay"; }
  return { co: next };
}

/** Apollo: credits the CRM spent this month (unlocks + company records; searching is free) and any pause. */
async function apolloState(admin: SupabaseClient, ch: KeyChoice): Promise<Budget> {
  if (!ch) return { used: 0, today: 0, paused: 0, left: 0 };
  const rows = await budgetRows(admin, ch.scope, monthStart());
  const used = rows.reduce((n, r) => n + (Number(r.units) || 0), 0);
  const today = Number(rows.find((r) => r.day === utcToday())?.units) || 0;
  const paused = Math.max(0, ...rows.map((r) => (r.paused_until ? new Date(r.paused_until).getTime() : 0)));
  return { used, today, paused, left: paused > Date.now() ? 0 : 1 };
}
/** Apollo's company record first (1 credit): LinkedIn page, size, revenue, industry, country, founded. */
async function apolloFill(admin: SupabaseClient, ch: Choice, co: CompanyFacts, name: string): Promise<{ co: CompanyFacts; why?: string }> {
  const r = await apolloCompany(co.domain, { key: ch.key, name });
  if (!r.ok) { if (r.why !== "none" && r.why !== "no_key" && r.why !== "plan") await keyStop(admin, ch, "apollo", r.why); return { co: r.why === "none" ? { ...co, apollo_at: new Date().toISOString() } : co, why: r.why }; }
  await spend(admin, ch, 1);
  const v = r.value;
  const facts = Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== "linkedin" && x !== undefined && x !== ""));
  const next: CompanyFacts = { ...co, ...facts, facts_via: "apollo", apollo_at: new Date().toISOString() };
  if (!co.linkedin && v.linkedin) { next.linkedin = v.linkedin; next.linkedin_via = "apollo"; }
  return { co: next };
}

/**
 * LinkedIn from the site (or kept), and the free facts once per domain: Wikidata's record for the item whose
 * website IS theirs (employees, revenue, founded, home, industry, listing, parent — dated, cited), with what
 * their own site's Organization block says filling the gaps. No credits. Wikidata busy → asked again later.
 */
const wdMemo = new Map<string, Promise<Awaited<ReturnType<typeof wikidataFacts>>>>();
async function companyOf(name: string, domain: string, socials: { platform: string; url: string }[] | undefined, kept: CompanyFacts | null | undefined, org?: SiteOrg): Promise<CompanyFacts> {
  const now = new Date().toISOString();
  const co: CompanyFacts = { ...(kept && kept.domain === domain ? kept : {}), domain, at: now };
  const site = siteLinkedin(socials);
  if (site) { co.linkedin = site; co.linkedin_via = "site"; }
  if (!co.wdf_at) {
    // Two members with the same brand in one run: Wikidata is asked once.
    if (!wdMemo.has(domain)) wdMemo.set(domain, wikidataFacts(name, domain));
    const wd = await wdMemo.get(domain)!.catch(() => undefined);
    if (wd !== undefined) {
      co.wdf_at = now;
      co.verified = withSite(wd?.facts || { at: now }, org);
      if (!co.linkedin && wd?.linkedin) { co.linkedin = wd.linkedin; co.linkedin_via = "wikidata"; co.wd_at = now; }
    } else if (org) co.verified = withSite(co.verified || { at: now }, org);
  } else if (org) co.verified = withSite(co.verified || { at: now }, org);
  if (!co.linkedin && !co.wd_at) {
    co.wd_at = now;
    const wd = await wikidataLinkedin(name, domain).catch(() => "");
    if (wd) { co.linkedin = wd; co.linkedin_via = "wikidata"; }
  }
  return co;
}

/** Hunter's company record merged in (LinkedIn only if none was found on their own site / Wikidata). */
async function hunterFill(admin: SupabaseClient, ch: Choice, co: CompanyFacts): Promise<{ co: CompanyFacts; why?: string }> {
  const r = await hunterCompany(co.domain, undefined, ch.key);
  if (!r.ok) { if (r.why !== "none" && r.why !== "no_key") await keyStop(admin, ch, "hunter", r.why); if (r.why === "none" || r.why === "error") await hunterUse(admin, ch); return { co: r.why === "none" ? { ...co, hunter_at: new Date().toISOString() } : co, why: r.why }; }
  await hunterUse(admin, ch);
  const v = r.value;
  const facts = Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== "linkedin" && x !== undefined && x !== ""));
  const gaps = Object.fromEntries(Object.entries(facts).filter(([k]) => co[k as keyof CompanyFacts] === undefined || co[k as keyof CompanyFacts] === ""));
  const next: CompanyFacts = { ...co, ...(co.facts_via ? gaps : { ...facts, facts_via: "hunter" as const }), hunter_at: new Date().toISOString() };
  if (!co.linkedin && v.linkedin) { next.linkedin = v.linkedin; next.linkedin_via = "hunter"; }
  return { co: next };
}


/**
 * Where a brand's shop is: a Shopify store publishes its own country (/meta.json, public); Wikidata knows
 * where the company is based. Both free. The app adds the country domain, the shop currency, the
 * countries the site serves and where the creators they pay are, to rank the brand's markets.
 */
async function brandGeo(name: string, domain: string, origin: string): Promise<NonNullable<Intel["geo"]>> {
  const geo: NonNullable<Intel["geo"]> = { at: new Date().toISOString() };
  const meta = origin ? await getJson(`${origin.replace(/\/$/, "")}/meta.json`).catch(() => null) as { country?: unknown; currency?: unknown; myshopify_domain?: unknown } | null : null;
  if (meta && typeof meta.country === "string" && /^[A-Z]{2}$/.test(meta.country) && (typeof meta.myshopify_domain === "string" || typeof meta.currency === "string")) {
    geo.shop = meta.country;
    // The store's base currency — never localized to whoever asks (a page's currency can be).
    if (typeof meta.currency === "string" && /^[A-Z]{3}$/.test(meta.currency)) geo.cur = meta.currency;
  }
  const hq = await companyCountry(name, domain).catch(() => "");
  if (hq) geo.hq = hq;
  return geo;
}

/**
 * A Wikipedia summary — ONLY when Wikidata's "official website" for that page is
 * this brand's domain. A name match alone is not enough ("Corsair" is also an
 * airline), so anything unverified is thrown away.
 */
async function wikipedia(name: string, domain: string): Promise<{ extract: string; verified: boolean } | null> {
  if (!domain) return null;
  const search = await getJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=6&format=json&origin=*`);
  const titles: string[] = (search?.query?.search || []).map((s: { title: string }) => s.title).slice(0, 6);
  for (const title of titles) {
    const sum = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
    if (!sum?.extract || !sum.wikibase_item || sum.type === "disambiguation") continue;
    const wd = await getJson(`https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(sum.wikibase_item)}.json`);
    const sites: string[] = (wd?.entities?.[sum.wikibase_item]?.claims?.P856 || []).map((c: { mainsnak?: { datavalue?: { value?: string } } }) => String(c.mainsnak?.datavalue?.value || ""));
    if (sites.some((s) => normalizeDomain(s) === domain)) return { extract: String(sum.extract).slice(0, 700), verified: true };
  }
  return null;
}

async function researchBrand(admin: SupabaseClient, b: BrandRow): Promise<Intel | null> {
  const now = new Date();
  const domain = normalizeDomain(b.domain || "");
  if (!domain) { await admin.from("brand_intel").upsert({ brand_id: b.id, user_id: b.user_id, status: "no_domain", researched_at: now.toISOString(), updated_at: now.toISOString() }); return null; }
  const { data: before } = await admin.from("brand_intel").select("intel").eq("brand_id", b.id).maybeSingle();
  const prev = (before?.intel || null) as Intel | null;
  const keptGeo = prev?.geo && prev.domain === domain ? prev.geo : null;
  const keptPeople = prev?.people && prev.people.domain === domain ? prev.people : undefined;
  // The address as you saved it first (a locale path like /en often has the real page), then the bare domain.
  const saved = (() => { try { const u = new URL(/^https?:\/\//i.test(b.domain || "") ? b.domain! : `https://${b.domain}`); return `${u.origin}${u.pathname}`.replace(/\/$/, ""); } catch { return ""; } })();
  const tries = Array.from(new Set([saved, `https://${domain}`, `https://www.${domain}`].filter(Boolean)));
  let facts: SiteFacts | null = null, origin = "", pages: string[] = [];
  for (const url of tries) {
    const page = await getText(url);
    if (!page || page.status >= 400 && page.status !== 403) continue;
    const f = parseHtml(page.text, page.url || url);
    const thin = !f.title && !f.description && !f.nav.length;
    if (!facts || (!f.blocked && (facts.blocked || thin === false))) { facts = f; origin = new URL(page.url || url).origin; pages = [page.url || url]; }
    if (!f.blocked && !thin) break;
    // A script-only shell: try the English locale.
    if (thin && !f.blocked) for (const loc of ["/en", "/en-us", "/us"]) {
      const p2 = await getText(`${new URL(page.url || url).origin}${loc}`);
      if (!p2 || p2.status >= 400) continue;
      const f2 = parseHtml(p2.text, p2.url);
      if (f2.title || f2.description) { facts = f2; origin = new URL(p2.url).origin; pages = [p2.url]; break; }
    }
    if (facts && (facts.title || facts.description)) break;
  }
  let products: Product[] = facts?.products || [];
  let collections: string[] = [];
  if (facts && !facts.blocked && origin) {
    if (facts.platform === "shopify" || !facts.platform) {
      const pj = await getJson(`${origin}/products.json?limit=250`);
      const got = parseShopify(pj);
      if (got.length) { products = got; pages.push(`${origin}/products.json`); facts.platform ||= "shopify"; collections = parseShopifyCollections(await getJson(`${origin}/collections.json?limit=100`)); }
    }
    if (!products.length && facts.platform === "woocommerce") {
      const got = parseWoo(await getJson(`${origin}/wp-json/wc/store/v1/products?per_page=100`));
      if (got.length) { products = got; pages.push(`${origin}/wp-json/wc/store/v1/products`); }
    }
  }
  // Affiliate / creator program: read the first one for its commission and network.
  const programs: Intel["programs"] = (facts?.programs || []).map((p) => ({ ...p }));
  const prog = programs.find((p) => p.kind === "affiliate") || programs.find((p) => p.kind === "creator" || p.kind === "ambassador");
  if (prog && /^https?:\/\//.test(prog.url)) {
    const page = await getText(prog.url, { timeout: 10_000, max: 1_500_000 });
    if (page && page.status < 400) { const r = readProgram(page.text); if (r.commission) prog.commission = r.commission; if (r.network && !prog.network) prog.network = r.network; pages.push(prog.url); }
  }
  const blocked = !facts || facts.blocked;
  const wiki = blocked || !(facts?.description) ? await wikipedia(b.name, domain) : null;
  const siteTexts = [facts?.title || "", facts?.description || "", ...(facts?.nav || []), wiki?.extract || ""].filter(Boolean);
  let sells = brandTopics({ products, collections, site: siteTexts });
  let by = "rules";
  // Clef: how much of what they sell is each candidate topic.
  const candidates = Array.from(new Set([...sells.map((s) => s.key), ...TOPICS.filter((t) => siteTexts.some((x) => t.words.test(x))).map((t) => t.key)])).slice(0, 10);
  if (candidates.length && (siteTexts.length || products.length)) {
    const levels = ["None of it", "A small side line", "A real part", "One of their main lines", "Nearly everything they sell"];
    const state = { brand: b.name, website: domain, in_their_words: (facts?.description || wiki?.extract || "").slice(0, 600), menu: (facts?.nav || []).slice(0, 30).join(" · "), products: products.slice(0, 40).map((p) => p.title).join(" · ").slice(0, 2400), collections: collections.slice(0, 30).join(" · ") };
    const questions: Record<string, ClefQuestion> = Object.fromEntries(candidates.map((k) => [`t_${k}`, { type: "score", instructions: `How much of what ${b.name} sells is ${topicLabel(k)}?`, criteria: levels } as ClefQuestion]));
    questions.creators = { type: "noul", instructions: `Does ${b.name} work with YouTube creators or influencers (sponsorships, an affiliate or creator program, ambassadors)?` };
    const answers = await decide(state, questions);
    if (answers) {
      const w = candidates.map((k) => ({ key: k, weight: Math.max(0, (answers[`t_${k}`]?.score ?? -1)) / 4 })).filter((x) => x.weight >= 0.3);
      const sum = w.reduce((n, x) => n + x.weight, 0);
      if (sum > 0) { sells = w.map((x) => ({ key: x.key, weight: Math.round((x.weight / sum) * 1000) / 1000 })).sort((a, b) => b.weight - a.weight).slice(0, 8); by = "rules+ai"; }
    }
  }
  // The site blocked us, didn't load, or said too little: Gemini reads it (Google's reader + Search), our topics only.
  let asked: Awaited<ReturnType<typeof askBrand>> = null;
  if (!sells.length || blocked) {
    asked = await askBrand(b.name, domain).catch(() => null);
    if (asked?.isBrand && asked.sells.length) { sells = asked.sells; by = "gemini"; }
  }
  const name = (facts && !facts.blocked && siteName(facts, domain, b.name)) || b.name;
  const intel: Intel = {
    // Gemini was needed but couldn't answer (quota, busy): stay on the old version so the cron asks again later.
    v: (!sells.length || blocked) && !asked && brandAskConfigured() ? 1 : INTEL_V, at: now.toISOString(), domain, url: pages[0] || `https://${domain}`, name, summary: (facts?.description || (asked?.isBrand ? asked.summary : "") || "").slice(0, 400), sells, by,
    products: products.length, examples: products.length ? products.slice(0, 10).map((p) => p.title) : asked?.isBrand ? asked.examples : [], price: priceStats(products, facts?.currency || ""), platform: facts?.platform || "",
    programs: programs.slice(0, 5), socials: (facts?.socials || []).slice(0, 8), markets: marketsOf(facts?.locales || []), currency: facts?.currency || "",
    wiki: wiki?.extract || "", works_with_creators: asked?.isBrand ? asked.creators : null, pages: pages.slice(0, 6), verified: facts ? siteIsBrand(b.name, domain, facts) || !!wiki?.verified : !!wiki?.verified,
    // Where the shop is doesn't change: looked up once per website and kept on every later read.
    geo: keptGeo || await brandGeo(b.name, domain, origin || `https://${domain}`).catch(() => ({ at: now.toISOString() })),
    company: await companyOf(b.name, domain, facts && !facts.blocked ? facts.socials : prev?.socials, prev?.company, facts && !facts.blocked ? facts.org : undefined).catch(() => prev?.company && prev.company.domain === domain ? prev.company : undefined),
    people: keptPeople,
  };
  const status = facts && !facts.blocked ? "ok" : blocked && (wiki || by === "gemini") ? "ok" : facts?.blocked ? "blocked" : "unreachable";
  await admin.from("brand_intel").upsert({ brand_id: b.id, user_id: b.user_id, intel, status, researched_at: now.toISOString(), updated_at: now.toISOString() });
  return intel;
}

// ---- brands found in videos: is the domain really theirs? ------------------------------------

type SeenRow = { user_id: string; brand_key: string; name: string; domain: string; domain_check: string; checked_at: string | null };

// Is this found brand real, and what is its own website? In order:
//   1. the creator's own link — only when that domain IS the brand's (its name, not a short link,
//      tracker or agency: sbck.me, plug.dev, dotomi.com) and the page calls itself that name;
//   2. Wikidata's official website for an item that is exactly this company / brand / product;
//   3. name.com — only for a distinctive name, when the page calls itself that and sells something.
// A phrase, a handle or an everyday word ("either", "in advance", "Tom Fox") never gets this far.
// domain_check: site (verified) · guess (a name.com that looks right, not verified) · mismatch · blocked · none.
async function checkSeen(admin: SupabaseClient, s: SeenRow) {
  const now = new Date().toISOString();
  let name = cleanName(s.name) || s.name;
  let domain = s.domain || nameAsDomain(name);
  let check = "none", via = "", site: Record<string, unknown> | null = null;
  let landed = "";
  const look = async (d: string) => {
    landed = "";
    const page = await getText(`https://${d}`, { timeout: 9000, max: 1_500_000 });
    if (!page || page.status >= 400 && page.status !== 403) return null;
    // A short-link service's own error page ("dell.to/error?url=") names the brand but isn't its site.
    if (/\/(?:error|404|not-?found|invalid|expired)(?:[/?#.]|$)/i.test(new URL(page.url || `https://${d}`).pathname)) return null;
    landed = normalizeDomain(page.url || "");
    return parseHtml(page.text, page.url || `https://${d}`);
  };
  // What the site shows they sell: topics, its menu and a few products (for "what they sell" in the app).
  const describe = (f: SiteFacts) => ({ title: f.title.slice(0, 160), description: f.description.slice(0, 300), topics: brandTopics({ products: f.products, site: [f.title, f.description, ...f.nav] }), logo: f.logo, menu: f.nav.map((x) => x.slice(0, 40)).filter(Boolean).slice(0, 14), examples: f.products.map((p) => p.title.slice(0, 90)).filter(Boolean).slice(0, 10) });
  const fromLabel = name === prettyName(domain) || norm(name) === norm(domain.split(".")[0] || "");
  if (brandish(name) || nameAsDomain(name)) {
    // 1. The creator's link.
    if (domain && hostKind(domain) === "brand") {
      const f = await look(domain);
      if (f && !f.blocked && landed && landed !== domain && hostKind(landed) === "brand" && domainFits(name, landed)) domain = landed;
      if (f && !f.blocked && domainFits(name, domain) && siteIsBrand(name, domain, f)) {
        check = "site"; via = "link"; site = describe(f);
        // A name that was only the domain spelled out ("Wtm", "Rayconglobal"): what the site calls itself.
        if (fromLabel) name = siteName(f, domain, name) || name;
      } else if (f?.blocked && domainFits(name, domain)) check = "blocked";
      // The link opens another company's site (chartindustries.com for "Howden"): the creator promoted THAT —
      // don't look the name up elsewhere. A short personal / campaign link (x.la, sbck.me) proves nothing either way.
      else if (f) check = shortLinkDomain(domain) ? "none" : "mismatch";
    }
    if (check === "mismatch") {
      await admin.from("seen_brands").update({ name: cleanName(name) || s.name, domain_check: "mismatch", site: null, checked_at: now, updated_at: now }).eq("user_id", s.user_id).eq("brand_key", s.brand_key);
      return { domain, check, name: cleanName(name) || s.name, via: "" };
    }
    // 2. Wikidata, when the link didn't prove it (a short link, a tracker, a wall, nothing) — and also when
    //    the "site" is a short-style host (dell.to, del.ly): the company's official website wins over it.
    //    Same for a regional shop the creator linked (gmktec.uk, us.roborock.com, shop.zimaspace.com,
    //    desktronic.lt): the brand's main site, when Wikidata names one that fits, is the one we keep.
    const shortHost = check === "site" && (shortLinkDomain(domain) || regionalHost(domain));
    if ((check !== "site" || shortHost) && !(fromLabel && !brandish(name))) {
      const wd = await officialSite(name).catch(() => null);
      if (wd && (!shortHost || (wd.domain !== domain && domainFits(name, wd.domain)))) {
        domain = wd.domain; check = "site"; via = "wikidata";
        site = { ...(site || {}), title: wd.label, description: wd.description };
        if (!site.topics) { const f = await look(domain).catch(() => null); if (f && !f.blocked) site = { ...describe(f), title: wd.label, description: wd.description }; }
      }
    }
    // 3. A search — never a guess: DuckDuckGo's official-site answer (free), then a real Google search
    //    through Gemini for brands that have a real deal behind them. Whatever it says is checked:
    //    the domain must fit the name and the page must call itself that.
    if (check !== "site" && check !== "blocked") {
      let found = await duckSite(name).catch(() => "");
      let how = "search";
      // Brave (a member's free key) before Gemini: the first result that fits the name, checked like the rest.
      if (!found && cred("BRAVE_API_KEY")) { const hosts = await braveSite(name).catch(() => [] as string[]); const fit = hosts.find((h) => domainFits(name, h)); if (fit) { found = normalizeDomain(fit); how = "brave"; } }
      if (!found) {
        const { data: deal } = await admin.from("creator_brands").select("brand_name, evidence").eq("user_id", s.user_id).eq("brand_key", s.brand_key).in("kind", ["sponsored", "seeded"]).gte("confidence", 0.65).limit(1).maybeSingle();
        if (deal) {
          const quote = String(((deal.evidence as { quote?: string }[] | null) || [])[0]?.quote || "").slice(0, 160);
          const got = await searchSite(name, `their words: ${quote}`).catch(() => null);
          if (got) { found = normalizeDomain(got); how = "google"; }
        }
      }
      if (found && domainFits(name, found)) {
        const f = await look(found);
        const home = landed && domainFits(name, landed) ? landed : found;
        if (f && !f.blocked && siteIsBrand(name, home, f)) { domain = home; check = "site"; via = how; site = describe(f); }
        else if (f?.blocked) { domain = home; check = "site"; via = how; site = { title: name, description: "", topics: [] }; }
      }
    }
  } else domain = s.domain;
  if (site) site.via = via;
  await admin.from("seen_brands").update({ name: cleanName(name) || s.name, domain, domain_check: check, site, checked_at: now, updated_at: now }).eq("user_id", s.user_id).eq("brand_key", s.brand_key);
  // Keep the deal rows in step: the verified website, and the cleaned name.
  if (check === "site" || check === "guess") await admin.from("creator_brands").update({ domain }).eq("user_id", s.user_id).eq("brand_key", s.brand_key);
  if (cleanName(name) && cleanName(name) !== s.name) await admin.from("creator_brands").update({ brand_name: cleanName(name) }).eq("user_id", s.user_id).eq("brand_key", s.brand_key);
  return { domain, check, name: cleanName(name) || s.name, via };
}
const norm = (x: string) => String(x || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");

/** A brand's regional or shop host rather than its main site: "us.roborock.com", "shop.zimaspace.com", "gmktec.uk", "desktronic.lt". */
const GLOBAL_TLDS = new Set(["com", "io", "co", "ai", "gg", "net", "org", "app", "dev", "tech", "me", "tv", "xyz", "store", "shop", "health"]);
function regionalHost(domain: string): boolean {
  const parts = normalizeDomain(domain).split(".");
  if (parts.length < 2) return false;
  if (parts.length >= 3 && /^(?:us|uk|eu|de|fr|es|it|nl|ca|au|jp|kr|cn|in|br|mx|en|global|intl|shop|store|buy|get|my|go|en-us|en-gb)$/.test(parts[0])) return true;
  const tld = parts[parts.length - 1];
  return !GLOBAL_TLDS.has(tld);
}

/** Add brands found in a NEW creator's videos when they're sure: a paid or seeded deal, the creator's own link, the site confirmed. */
async function autoAdd(admin: SupabaseClient, s: SeenRow, checked: { domain: string; check: string; name: string; via?: string }) {
  // Only a verified website (the creator's link that IS the brand's, or Wikidata) — never a guess — and a real name.
  if (checked.check !== "site" || !checked.domain || checked.via === "guess" || !brandish(checked.name)) return;
  const { data: me } = await admin.from("profiles").select("preferences").eq("id", s.user_id).maybeSingle();
  if ((me?.preferences as { match_auto_add?: boolean } | null)?.match_auto_add === false) return;
  // Only a PROVEN brand deal (their own words + something else backs it up) — never an affiliate link,
  // a store, or a link that only sat up top in a paid video.
  const { data: rows } = await admin.from("creator_brands").select("creator_id, kind, confidence, last_at, verdict, verdict_kind, manual, store, evidence").eq("user_id", s.user_id).eq("brand_key", s.brand_key).in("kind", ["sponsored", "seeded"]).gte("confidence", 0.85).neq("verdict", "no").limit(20);
  const links = (rows || []).filter((l) => !l.store && dealProof(l as Parameters<typeof dealProof>[0]).level === "proven");
  if (!links.length) return;
  const { data: fresh } = await admin.from("creators").select("id, name, created_at").eq("user_id", s.user_id).in("id", links.map((l) => l.creator_id)).gte("created_at", new Date(Date.now() - 14 * DAY).toISOString()).limit(5);
  if (!fresh?.length) return;
  // Never twice: not if any brand (archived ones too — you removed it once) already has this domain.
  // …nor the same brand on another country domain or under its name (autodoc.de vs autodoc.com vs "AUTODOC").
  const label = (d: string) => normalizeDomain(d || "").split(".")[0].toLowerCase().replace(/[^a-z0-9]+/g, "");
  const flat = (n: string) => String(n || "").toLowerCase().normalize("NFKD").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
  const mine = new Set([label(checked.domain), flat(checked.name), flat(s.name)].filter((x) => x.length >= 3));
  const { data: all } = await admin.from("brands").select("id, name, domain").eq("user_id", s.user_id).limit(5000);
  if ((all || []).some((b: { name: string; domain: string | null }) => normalizeDomain(b.domain || "") === checked.domain || mine.has(label(b.domain || "")) || mine.has(flat(b.name)))) return;
  const from = fresh[0] as { id: string; name: string };
  const link = links.find((l) => l.creator_id === from.id) || links[0];
  const kindWord = link.kind === "seeded" ? "sent them product" : "sponsored them";
  const month = link.last_at ? new Date(link.last_at).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "";
  const { data: added, error } = await admin.from("brands").insert({
    user_id: s.user_id, name: checked.name.slice(0, 80), domain: checked.domain, pipeline_status: "new",
    notes: `Found in ${from.name}'s videos — ${kindWord}${month ? ` (${month})` : ""}.`,
    discovered: { creator_id: from.id, creator: from.name, kind: link.kind, at: new Date().toISOString(), auto: true },
  }).select("id").maybeSingle();
  if (error || !added) return;
  knownCache.delete(s.user_id); // the new brand counts as known from now on
  await admin.from("seen_brands").update({ added_brand_id: added.id }).eq("user_id", s.user_id).eq("brand_key", s.brand_key);
  await admin.from("creator_brands").update({ brand_id: added.id }).eq("user_id", s.user_id).eq("brand_key", s.brand_key);
  await admin.from("activities").insert({ user_id: s.user_id, entity_type: "brand", entity_id: added.id, text: `Added from ${from.name}'s videos (${kindWord})` }).then(() => null, () => null);
}

/** Link found brands to CRM brands you added since (same domain or name). */
async function relink(admin: SupabaseClient, userId: string) {
  // Only when something it depends on changed: a brand added / edited, or a new unlinked deal. Before, every
  // 3-minute run read ~1,700 open links + every brand + every found brand to change nothing (~300 MB a day).
  const [nb, nl] = await Promise.all([
    admin.from("brands").select("updated_at").eq("user_id", userId).order("updated_at", { ascending: false }).limit(1),
    admin.from("creator_brands").select("updated_at").eq("user_id", userId).is("brand_id", null).order("updated_at", { ascending: false }).limit(1),
  ]);
  if (nb.error || nl.error) return;
  const stamp = `${nb.data?.[0]?.updated_at || ""}|${nl.data?.[0]?.updated_at || ""}`;
  const route = `relink@${userId}`;
  const { data: last } = await admin.from("ai_budget").select("note").eq("route", route).eq("day", "2000-01-01").maybeSingle();
  if (last?.note === stamp) return;
  const { data: open } = await admin.from("creator_brands").select("id, domain, brand_name").eq("user_id", userId).is("brand_id", null).limit(2000);
  const done = () => Promise.resolve(admin.from("ai_budget").upsert({ route, day: "2000-01-01", note: stamp })).catch(() => null);
  if (!open?.length) { await done(); return; }
  const { brands } = await knownFor(admin, userId);
  const byDomain = new Map<string, string>(), byName = new Map<string, string>();
  for (const b of brands) { if (b.archived_at) continue; const d = normalizeDomain(b.domain || ""); if (d) byDomain.set(d, b.id); const n = b.name.toLowerCase().replace(/[^a-z0-9]+/g, ""); if (n.length >= 3) byName.set(n, b.id); }
  for (const l of open as { id: string; domain: string; brand_name: string }[]) {
    const id = (l.domain && byDomain.get(l.domain)) || byName.get(l.brand_name.toLowerCase().replace(/[^a-z0-9]+/g, ""));
    if (id) await admin.from("creator_brands").update({ brand_id: id }).eq("id", l.id).eq("user_id", userId);
  }
  await done();
}

// ---- the server ------------------------------------------------------------------------------

const approvedUser = async (admin: SupabaseClient, auth: string) => {
  if (!auth.startsWith("Bearer ")) return null;
  const { data } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } }).auth.getUser();
  if (!data.user) return null;
  const { data: me } = await admin.from("profiles").select("access").eq("id", data.user.id).maybeSingle();
  // Fails closed: no profile row, or a read that failed, is never "approved".
  return me?.access === "approved" ? data.user.id : null;
};

async function cron(admin: SupabaseClient) {
  const start = Date.now();
  const deadline = start + 115_000;
  const log: Record<string, number | string> = { creators: 0, brands: 0, seen: 0, listened: 0 };
  const { data: members } = await admin.from("profiles").select("id").eq("access", "approved").limit(500);
  const users = new Set((members || []).map((m: { id: string }) => m.id));
  if (!users.size) return log;
  const ids = [...users];
  // Every member's work runs on their own keys (keyring.ts). Who has which key decides what is done for whom:
  // a member without a YouTube key gets no video reads (and never blocks anyone else's), one whose quota ran
  // out today is skipped for the rest of the run.
  const rings = new Map<string, Ring>();
  for (const u of ids) { const r = await ringFor(admin, u).catch(() => null); if (r) rings.set(u, r); }
  const as = <T>(u: string, fn: () => Promise<T>): Promise<T> => { const r = rings.get(u); if (!r) return Promise.reject(new Error("no key ring")); return runInRing(r, fn); };
  const test = async (fn: () => boolean) => { const out: string[] = []; for (const [u, r] of rings) if (await runInRing(r, async () => fn())) out.push(u); return out; };
  const ytUsers = await test(youtubeConfigured);
  const listenUsers = await test(listenConfigured);
  const owners = [...rings.values()].filter((r) => r.owner).map((r) => r.userId);
  const quotaUsers = new Set<string>();
  const readCreator = async (c: CreatorRow, onError?: (e: unknown) => Promise<void>) => {
    if (quotaUsers.has(c.user_id) || !rings.has(c.user_id)) return false;
    // Match reading is background work: it stops before the key runs dry (Quick fill keeps its units).
    if (!(await as(c.user_id, () => youtubeBackgroundOk()))) { quotaUsers.add(c.user_id); log.ytPaused = Number(log.ytPaused || 0) + 1; return false; }
    try { await as(c.user_id, () => scanCreator(admin, c, deadline - 30_000)); return true; }
    catch (e) { if (e instanceof YouTubeQuota) { quotaUsers.add(c.user_id); log.quota = Number(log.quota || 0) + 1; } else if (onError) await onError(e); return false; }
  };

  // 1. Creators never read (newest added first — you just added them).
  if (ytUsers.length) {
    const { data: done } = await admin.from("creator_content").select("creator_id").in("user_id", ids).limit(20000);
    const seen = new Set((done || []).map((d: { creator_id: string }) => d.creator_id));
    // Ids first (a few KB), the full rows only for the ones never read — every creator's YouTube data on every
    // 3-minute run was ~700 MB of egress a day (Nov 2026).
    const { data: ids0 } = await admin.from("creators").select("id, created_at").in("user_id", ytUsers).is("archived_at", null).order("created_at", { ascending: false }).limit(3000);
    const unseen = ((ids0 || []) as { id: string }[]).map((c) => c.id).filter((id) => !seen.has(id)).slice(0, 40);
    const { data: list } = unseen.length ? await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").in("id", unseen).order("created_at", { ascending: false }) : { data: [] };
    const todo = ((list || []) as CreatorRow[]).filter((c) => youtubeOf(c.socials));
    // A few per run: a first read is the heaviest work (up to 150 videos); the rest wait 3 minutes.
    let n = 0;
    for (const c of todo) {
      if (n >= 4 || Date.now() > deadline - 50_000) break;
      if (quotaUsers.has(c.user_id)) continue;
      n++;
      if (await readCreator(c, async (e) => { await admin.from("creator_content").upsert({ creator_id: c.id, user_id: c.user_id, status: "error", note: e instanceof Error ? e.message.slice(0, 200) : "error", scanned_at: new Date().toISOString() }); })) log.creators = Number(log.creators) + 1;
    }
  }
  // 2. Brands never researched.
  {
    const { data: done } = await admin.from("brand_intel").select("brand_id").in("user_id", ids).limit(20000);
    const seen = new Set((done || []).map((d: { brand_id: string }) => d.brand_id));
    const { data: list } = await admin.from("brands").select("id, user_id, name, domain, archived_at").in("user_id", ids).is("archived_at", null).order("created_at", { ascending: false }).limit(3000);
    for (const b of ((list || []) as BrandRow[]).filter((x) => !seen.has(x.id)).slice(0, 6)) {
      if (Date.now() > deadline - 40_000) break;
      try { await as(b.user_id, () => researchBrand(admin, b)); log.brands = Number(log.brands) + 1; } catch { await admin.from("brand_intel").upsert({ brand_id: b.id, user_id: b.user_id, status: "error", researched_at: new Date().toISOString() }); }
    }
  }
  // 2b. Brands read before Gemini could help whose site blocked us or said nothing: once, a few a run.
  if (Date.now() < deadline - 60_000) {
    // Only the rows that need it, only their id (it read every brand's whole research each run: ~300 MB a day).
    const { data: rows } = await admin.from("brand_intel").select("brand_id, status, v:intel->v, sells:intel->sells").in("user_id", ids).in("status", ["blocked", "unreachable", "ok"]).or(`intel->>v.is.null,intel->>v.neq.${INTEL_V}`).limit(500);
    const todo = ((rows || []) as { brand_id: string; status: string; v: number | null; sells: unknown[] | null }[]).filter((r) => (Number(r.v) || 0) < INTEL_V && (r.status !== "ok" || !(r.sells || []).length)).map((r) => r.brand_id).slice(0, 3);
    const { data: list } = todo.length ? await admin.from("brands").select("id, user_id, name, domain, archived_at").in("id", todo).is("archived_at", null) : { data: [] };
    for (const b of (list || []) as BrandRow[]) { if (Date.now() > deadline - 45_000) break; await as(b.user_id, () => researchBrand(admin, b)).catch(() => null); log.brands = Number(log.brands) + 1; }
  }
  // 3. Brands found in videos: check the domain is theirs (then maybe add them).
  {
    const { data: list } = await admin.from("seen_brands").select("user_id, brand_key, name, domain, domain_check, checked_at").in("user_id", ids).eq("hidden", false).or(`checked_at.is.null,and(domain_check.eq.none,domain.neq.,checked_at.lt.${new Date(Date.now() - 2 * DAY).toISOString()})`).limit(24);
    await pool((list || []) as SeenRow[], 6, async (s) => {
      if (Date.now() > deadline - 25_000) return;
      const checked = await as(s.user_id, () => checkSeen(admin, s)).catch(() => null);
      if (checked) { log.seen = Number(log.seen) + 1; await autoAdd(admin, s, checked).catch(() => null); }
    });
  }
  for (const u of ids) await as(u, () => relink(admin, u)).catch(() => null);
  // 3b. Creators whose full year isn't read yet (the first read stops at 150; the rest follows here).
  const ytLeft = () => ytUsers.filter((u) => !quotaUsers.has(u));
  if (ytLeft().length && Date.now() < deadline - 50_000) {
    const { data: open } = await admin.from("creator_content").select("creator_id, backfill, status").in("user_id", ytLeft()).in("status", ["ok", "empty"]).limit(5000);
    const cids = ((open || []) as { creator_id: string; backfill: Backfill | null }[]).filter((r) => r.backfill?.done !== true).map((r) => r.creator_id).slice(0, 3);
    const { data: list } = cids.length ? await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").in("id", cids).is("archived_at", null) : { data: [] };
    for (const c of (list || []) as CreatorRow[]) {
      if (Date.now() > deadline - 50_000) break;
      if (await readCreator(c)) log.backfill = Number(log.backfill || 0) + 1;
    }
  }
  // 3c. Videos read by older rules: judged again from what is stored (no YouTube call), a few hundred a run.
  if (Date.now() < deadline - 50_000) log.reread = await rereadStored(admin, deadline, ids).catch(() => 0);
  // 4. Creators not read for a week.
  if (ytLeft().length && Date.now() < deadline - 50_000) {
    const { data: stale } = await admin.from("creator_content").select("creator_id, scanned_at").in("user_id", ytLeft()).lt("scanned_at", new Date(Date.now() - RESCAN_DAYS * DAY).toISOString()).order("scanned_at", { ascending: true }).limit(6);
    const cids = (stale || []).map((s: { creator_id: string }) => s.creator_id);
    const { data: list } = cids.length ? await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").in("id", cids).is("archived_at", null) : { data: [] };
    for (const c of (list || []) as CreatorRow[]) {
      if (Date.now() > deadline - 50_000) break;
      if (await readCreator(c)) log.creators = Number(log.creators) + 1;
    }
  }
  // 4b. Brands read before markets were looked up: where their shop is (free, a few a run).
  if (Date.now() < deadline - 45_000) {
    const { data: rows } = await admin.from("brand_intel").select("brand_id, user_id, intel").in("user_id", ids).eq("status", "ok").is("intel->geo", null).limit(6);
    for (const r of (rows || []) as { brand_id: string; user_id: string; intel: Intel | null }[]) {
      if (Date.now() > deadline - 35_000 || !r.intel?.domain) continue;
      const { data: b } = await admin.from("brands").select("id, user_id, name, domain, archived_at").eq("id", r.brand_id).maybeSingle();
      // The brand's website was changed since its site was read (opr.as → opera.com): read it again in full.
      if (b && normalizeDomain(b.domain || "") && normalizeDomain(b.domain || "") !== r.intel.domain) {
        await as(b.user_id, () => researchBrand(admin, b as BrandRow)).catch(() => null);
        log.brands = Number(log.brands) + 1;
        continue;
      }
      const origin = (() => { try { return new URL(r.intel!.url).origin; } catch { return `https://${r.intel!.domain}`; } })();
      const geo = await brandGeo(b?.name || r.intel.name, r.intel.domain, origin).catch(() => ({ at: new Date().toISOString() }));
      await admin.from("brand_intel").update({ intel: { ...r.intel, geo } }).eq("brand_id", r.brand_id).eq("user_id", r.user_id);
      log.geo = Number(log.geo || 0) + 1;
    }
  }
  // 4e. Found brands checked before their menu / products were kept: read their verified site once more for "what they sell".
  if (Date.now() < deadline - 45_000) {
    const { data: rows } = await admin.from("seen_brands").select("user_id, brand_key, domain, site").in("user_id", ids).eq("domain_check", "site").eq("hidden", false).is("site->menu", null).limit(15);
    for (const r of (rows || []) as { user_id: string; brand_key: string; domain: string; site: Record<string, unknown> | null }[]) {
      if (Date.now() > deadline - 40_000 || !r.domain) continue;
      const page = await getText(`https://${r.domain}`, { timeout: 9000, max: 1_500_000 });
      const f = page && page.status < 400 ? parseHtml(page.text, page.url || `https://${r.domain}`) : null;
      const menu = f && !f.blocked ? f.nav.map((x) => x.slice(0, 40)).filter(Boolean).slice(0, 14) : [];
      const examples = f && !f.blocked ? f.products.map((p) => p.title.slice(0, 90)).filter(Boolean).slice(0, 10) : [];
      await admin.from("seen_brands").update({ site: { ...(r.site || {}), menu, examples } }).eq("user_id", r.user_id).eq("brand_key", r.brand_key);
      log.seenMenu = Number(log.seenMenu || 0) + 1;
    }
  }
  // 4c. LinkedIn pages for brands read before they were looked for: their site's link (already read), else Wikidata.
  if (Date.now() < deadline - 45_000) {
    const { data: rows } = await admin.from("brand_intel").select("brand_id, user_id, intel").in("user_id", ids).not("intel", "is", null).is("intel->company", null).neq("intel->>domain", "").limit(40);
    for (const r of (rows || []) as { brand_id: string; user_id: string; intel: Intel | null }[]) {
      if (Date.now() > deadline - 35_000 || !r.intel?.domain) continue;
      const { data: b } = await admin.from("brands").select("name").eq("id", r.brand_id).maybeSingle();
      const company = await companyOf(b?.name || r.intel.name, r.intel.domain, r.intel.socials, null).catch(() => null);
      if (company) await admin.from("brand_intel").update({ intel: { ...r.intel, company } }).eq("brand_id", r.brand_id).eq("user_id", r.user_id);
      log.linkedin = Number(log.linkedin || 0) + 1;
    }
  }
  // 4f. Free company facts for brands read before they existed: Wikidata once per domain (size, revenue, founded,
  //     home, industry, listing, parent — dated and cited). No credits, no key. A few a run until every brand has them.
  if (Date.now() < deadline - 45_000) {
    const { data: rows } = await admin.from("brand_intel").select("brand_id, user_id, intel").in("user_id", ids).not("intel->company", "is", null).is("intel->company->>wdf_at", null).limit(12);
    const names = new Map(((await admin.from("brands").select("id, name").in("id", ((rows || []) as { brand_id: string }[]).map((r) => r.brand_id))).data || [] as { id: string; name: string }[]).map((b: { id: string; name: string }) => [b.id, b.name]));
    for (const r of (rows || []) as { brand_id: string; user_id: string; intel: Intel | null }[]) {
      if (Date.now() > deadline - 35_000 || !r.intel?.domain || !r.intel.company) continue;
      const company = await companyOf(names.get(r.brand_id) || r.intel.name, r.intel.domain, r.intel.socials, r.intel.company).catch(() => null);
      if (!company?.wdf_at) continue;
      await admin.from("brand_intel").update({ intel: { ...r.intel, company } }).eq("brand_id", r.brand_id).eq("user_id", r.user_id);
      log.facts = Number(log.facts || 0) + 1;
    }
  }
  // 4d. Clay / Hunter, each member with their own key (the owner also with the workspace key): a few brands a
  //     day with no LinkedIn yet — brands you're talking to first. One member's key never looks up another's brands.
  if (Date.now() < deadline - 40_000) {
    const STAGE: Record<string, number> = { negotiating: 6, replied: 5, inbound: 5, contacted: 4, no_reply: 3, roster: 3, signed: 3, new: 2, denied: 0 };
    const memo = new Map<string, KeyChoice>();
    const nextBrand = async (userId: string, asked: "clay_at" | "hunter_at") => {
      const { data: rows } = await admin.from("brand_intel").select("brand_id").eq("user_id", userId).not("intel->company", "is", null).is("intel->company->>linkedin", null).is(`intel->company->>${asked}`, null).limit(500);
      const bids = ((rows || []) as { brand_id: string }[]).map((r) => r.brand_id);
      if (!bids.length) return null;
      const { data: bs } = await admin.from("brands").select("id, pipeline_status, updated_at").eq("user_id", userId).in("id", bids.slice(0, 300)).is("archived_at", null);
      const pick = ((bs || []) as { id: string; pipeline_status: string; updated_at: string }[]).filter((b) => (STAGE[b.pipeline_status] ?? 1) > 0)
        .sort((a, b) => (STAGE[b.pipeline_status] ?? 1) - (STAGE[a.pipeline_status] ?? 1) || b.updated_at.localeCompare(a.updated_at))[0];
      if (!pick) return null;
      const { data: r } = await admin.from("brand_intel").select("brand_id, user_id, intel").eq("brand_id", pick.id).eq("user_id", userId).maybeSingle();
      return (r as { brand_id: string; user_id: string; intel: Intel } | null)?.intel?.company ? r as { brand_id: string; user_id: string; intel: Intel } : null;
    };
    const { data: keyed } = await admin.from("member_keys").select("user_id").in("user_id", ids).neq("status", "refused");
    const { data: owners } = await admin.from("profiles").select("id").in("id", ids).eq("role", "owner");
    const who = Array.from(new Set([...((keyed || []) as { user_id: string }[]).map((r) => r.user_id), ...((owners || []) as { id: string }[]).map((r) => r.id)]));
    for (const userId of who) {
      if (Date.now() > deadline - 35_000) break;
      const clay = await keyFor(admin, userId, "clay", memo).catch(() => null);
      if (clay) {
        const c = await clayState(admin, clay);
        if (c.left > envNum("CLAY_KEEP", 40) && c.today < envNum("CLAY_AUTO_DAILY", 2)) {
          const r = await nextBrand(userId, "clay_at");
          if (r) { const { co } = await clayFill(admin, clay, r.intel.company!); await admin.from("brand_intel").update({ intel: { ...r.intel, company: co } }).eq("brand_id", r.brand_id).eq("user_id", r.user_id); log.clay = Number(log.clay || 0) + 1; }
        }
      }
      if (Date.now() > deadline - 30_000) break;
      const hunter = await keyFor(admin, userId, "hunter", memo).catch(() => null);
      if (hunter) {
        const h = await hunterState(admin, hunter);
        if (h.left > envNum("HUNTER_KEEP", 15) && h.today < envNum("HUNTER_AUTO_DAILY", 1)) {
          const r = await nextBrand(userId, "hunter_at");
          if (r) { const { co } = await hunterFill(admin, hunter, r.intel.company!); await admin.from("brand_intel").update({ intel: { ...r.intel, company: co } }).eq("brand_id", r.brand_id).eq("user_id", r.user_id); log.hunter = Number(log.hunter || 0) + 1; }
        }
      }
    }
  }
  // 5. Brands not researched for two weeks.
  if (Date.now() < deadline - 40_000) {
    const { data: stale } = await admin.from("brand_intel").select("brand_id").in("user_id", ids).lt("researched_at", new Date(Date.now() - BRAND_DAYS * DAY).toISOString()).order("researched_at", { ascending: true }).limit(3);
    const bids = (stale || []).map((s: { brand_id: string }) => s.brand_id);
    const { data: list } = bids.length ? await admin.from("brands").select("id, user_id, name, domain, archived_at").in("id", bids).is("archived_at", null) : { data: [] };
    for (const b of (list || []) as BrandRow[]) { if (Date.now() > deadline - 35_000) break; await as(b.user_id, () => researchBrand(admin, b)).catch(() => null); log.brands = Number(log.brands) + 1; }
  }
  // 5b. Look deeper (their older videos + the open web), one creator a run: the people you're closest to a
  // deal with first, each again after WEB_DAYS. Background web searches stay small (≤ WEB_BG_MONTHLY a month per
  // key owner, and never the last 300 of the free Brave credit — the people finder keeps those).
  // On a slow clock (one run in three ≈ every 30 min): its two small reads never run on every 10-minute tick.
  if (ytUsers.length && Math.floor(start / 60_000) % 30 < 10 && Date.now() < deadline - 70_000) {
    const { data: checked } = await admin.from("creator_web").select("creator_id, checked_at").in("user_id", ytUsers).limit(20000);
    const fresh = new Set(((checked || []) as { creator_id: string; checked_at: string }[]).filter((r) => Date.now() - new Date(r.checked_at).getTime() < WEB_DAYS * DAY).map((r) => r.creator_id));
    const { data: cands } = await admin.from("creators").select("id, pipeline_status").in("user_id", ytUsers).is("archived_at", null).in("pipeline_status", ["roster", "signed", "negotiating", "interested", "replied", "contacted", "inbound"]).limit(5000);
    const order = ["roster", "signed", "negotiating", "interested", "replied", "inbound", "contacted"];
    const next = ((cands || []) as { id: string; pipeline_status: string }[]).filter((x) => !fresh.has(x.id)).sort((a, b) => order.indexOf(a.pipeline_status) - order.indexOf(b.pipeline_status))[0];
    const { data: c } = next ? await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").eq("id", next.id).maybeSingle() : { data: null };
    if (c && youtubeOf((c as CreatorRow).socials) && !quotaUsers.has((c as CreatorRow).user_id) && rings.has((c as CreatorRow).user_id)) {
      const u = (c as CreatorRow).user_id;
      try {
        await as(u, async () => {
          if (!(await youtubeBackgroundOk())) return;
          const search = ["roster", "signed", "negotiating", "interested"].includes(next!.pipeline_status) && (await braveOk(300)) && (await bgSearchesLeft(admin, u)) >= 2;
          const r = await webDealsFor(admin, c as CreatorRow, deadline - 20_000, { search });
          if (r.searches) await admin.rpc("ai_budget_use", { p_route: `webdeals-bg:${u}`, p_units: r.searches });
          log.deeper = Number(log.deeper || 0) + 1;
        });
      } catch (e) { if (e instanceof YouTubeQuota) quotaUsers.add(u); }
    }
  }
  // 6. Listen to promoted clips nothing written names.
  // Transcript services first (they read the whole video for a credit), Gemini listens to what's left.
  if (Date.now() < deadline - 50_000) log.transcribed = await txSome(admin, deadline, owners).catch(() => 0);
  // Gemini listening: each member with their own Gemini key, on their own videos and daily allowance.
  for (const u of listenUsers) {
    if (Date.now() > deadline - 50_000) break;
    log.listened = Number(log.listened) + await as(u, () => listenSome(admin, deadline, u)).catch(() => 0);
  }
  log.ms = Date.now() - start;
  return log;
}

/** For the app: which lookup services this member can use, whose key, and what's left. */
async function lookupStatus(admin: SupabaseClient, userId: string) {
  const memo = new Map<string, KeyChoice>();
  const [h, c, a] = await Promise.all([keyFor(admin, userId, "hunter", memo).catch(() => null), keyFor(admin, userId, "clay", memo).catch(() => null), keyFor(admin, userId, "apollo", memo).catch(() => null)]);
  const [hs, cs, aps] = await Promise.all([hunterState(admin, h).catch(() => null), clayState(admin, c).catch(() => null), apolloState(admin, a).catch(() => null)]);
  return {
    hunter: { configured: !!h, own: !!h?.own, left: hs?.left ?? 0 }, clay: { configured: !!c, own: !!c?.own, left: cs?.left ?? 0 },
    apollo: { configured: !!a, own: !!a?.own, used: aps?.used ?? 0, paused: !!aps && aps.paused > Date.now() },
    // The open-web people search: Brave (exact LinkedIn results) or Gemini's Google Search. Read inside the member's key ring.
    web: { brave: !!cred("BRAVE_API_KEY"), gemini: !!(cred("GEMINI_API_KEYS") || cred("GEMINI_API_KEY")) },
  };
}

// ---- who to email at a brand: rules, then the web, then the AI (owner, Dec 1 2026) ------------------------------
type Vettable = { first_name: string; middle_name?: string; last_name: string; title: string; location?: string; power?: string; power_why?: string; evidence?: string; linkedin_url: string; seniority: number; found_via?: string };
const VET_MAX = 8;
const VET_DAYS = 30;
/**
 * 1. Rules on every title (other company, SEO / editors, sales, assistants…).
 * 2. One free Brave search `"Name" "Company"` for the best ≤ 8 (full names only, not checked in 30 days): their
 *    own LinkedIn headline gives the CURRENT title or shows they moved on.
 * 3. The AI reads name + title + place + those lines for everyone (≤ 40), with the company's size and home.
 * 4. `mergeVet` keeps it honest (titles only from the evidence, one step at most, assistants never up).
 * Mutates the list; returns how many web checks ran and whether an AI answered.
 */
async function vetAt(admin: SupabaseClient, userId: string, brandId: string, company: string, domain: string, wanted: string[], list: Vettable[], vettedRecently: Set<string>): Promise<{ checked: Set<string>; ai: boolean }> {
  const nameOf = (p: Vettable) => [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const keyOf = (p: Vettable) => foldName(`${p.first_name} ${p.last_name}`).replace(/\s+/g, " ");
  for (const p of list) { const r = powerOf(p.title, company); p.power = r.power; p.power_why = r.why; }
  const ORDER = ["budget", "decides", "hands_on"];
  const pick = list.map((p, i) => ({ p, i }))
    .filter((x) => ORDER.includes(x.p.power || "") && (x.p.last_name || "").replace(/\./g, "").length >= 2 && !vettedRecently.has(keyOf(x.p)))
    .sort((a, b) => ORDER.indexOf(a.p.power || "") - ORDER.indexOf(b.p.power || "") || b.p.seniority - a.p.seniority)
    .slice(0, VET_MAX);
  const web = new Map<number, Vetting>();
  const checked = new Set<string>();
  if (cred("BRAVE_API_KEY")) {
    for (const x of pick) {
      const v = await braveVet(nameOf(x.p), company, domain).catch(() => null);
      if (!v) break; // out of the free credit, or Brave is down — the rest stay with the rules
      web.set(x.i, v); checked.add(keyOf(x.p));
    }
  }
  const { data: ir } = await admin.from("brand_intel").select("company:intel->company").eq("brand_id", brandId).eq("user_id", userId).maybeSingle();
  const co = ((ir as { company?: Record<string, unknown> } | null)?.company || {}) as Record<string, unknown>;
  const employees = Number(co.employees) || null;
  const country = typeof co.country === "string" ? co.country : "";
  // Everyone the rules didn't already rule out, the checked ones first.
  const order = list.map((p, i) => ({ p, i })).filter((x) => !String(x.p.power_why || "").startsWith("Works at "))
    .sort((a, b) => Number(web.has(b.i)) - Number(web.has(a.i)) || ORDER.indexOf(a.p.power || "x") - ORDER.indexOf(b.p.power || "x")).slice(0, 40);
  const read = order.length ? await vetPeople({ company, domain, employees, country, wanted, people: order.map((x) => ({ i: x.i, name: nameOf(x.p), title: x.p.title, location: x.p.location || "", evidence: web.get(x.i)?.evidence || x.p.evidence || "" })) }).catch(() => null) : null;
  const ai = new Map((read || []).map((r) => [r.i, r]));
  list.forEach((p, i) => {
    const w = web.get(i);
    const m = mergeVet(p, company, { title: w?.title, elsewhere: w?.elsewhere, evidence: w?.evidence || p.evidence || "" }, ai.get(i));
    if (m.title !== p.title) { p.title = m.title.slice(0, 160); p.seniority = seniorityOf(p.title); }
    p.power = m.power; p.power_why = m.why.slice(0, 160);
    if (w) {
      if (w.linkedin && !p.linkedin_url) p.linkedin_url = w.linkedin;
      if (w.location && !p.location) p.location = w.location.slice(0, 120);
      if (w.evidence) p.evidence = w.evidence.slice(0, 300);
    }
  });
  return { checked, ai: !!read };
}

// ---- who to email at a brand, in order (owner, Dec 2 2026 — web/src/lib/reachPlan.ts) ----------------------------
type PlanAnswer = { id: string; role: Role; why: string; team: string; order: number; ai: boolean };
/**
 * Everyone saved at one brand (yours only), placed Budget owner / Plan B / Leave out: the rules first, then the AI
 * reads the whole list together (titles, places and the search lines the people finder kept — never emails) and
 * `mergePlan` keeps it honest. A team the AI left without a budget owner keeps the rules' one. Nothing is written
 * here: the app stores the answer on its contacts (so an unsaved edit never races a server write).
 */
async function planBrand(admin: SupabaseClient, userId: string, brandId: string, fixed: Map<string, Role> = new Map()): Promise<{ plans: PlanAnswer[]; ai: boolean } | null> {
  const { data: b } = await admin.from("brands").select("id, name, domain, company_check").eq("id", brandId).eq("user_id", userId).maybeSingle();
  if (!b) return null;
  const company = String(b.name || "").trim();
  const { data: cs } = await admin.from("brand_contacts").select("id, first_name, last_name, title, country, scope, pipeline_status").eq("user_id", userId).eq("brand_id", brandId).is("archived_at", null).limit(60);
  const contacts = ((cs || []) as { id: string; first_name: string; last_name: string; title: string; country: string; scope?: string; pipeline_status: string }[]).map((c) => ({ ...c, title: String(c.title || ""), scope: String(c.scope || "") }));
  if (!contacts.length) return { plans: [], ai: false };
  const [{ data: ir }, { data: found }] = await Promise.all([
    admin.from("brand_intel").select("company:intel->company").eq("brand_id", brandId).eq("user_id", userId).maybeSingle(),
    admin.from("brand_people").select("contact_id, location, evidence").eq("user_id", userId).eq("brand_id", brandId).in("contact_id", contacts.map((c) => c.id)).limit(200),
  ]);
  const co = ((ir as { company?: Record<string, unknown> } | null)?.company || {}) as Record<string, unknown>;
  const mine = ((b.company_check as { mine?: { employees?: number } } | null)?.mine || {});
  const employees = Number(mine.employees) || Number(co.employees) || null;
  const seen = new Map(((found || []) as { contact_id: string; location: string; evidence: string }[]).map((r) => [r.contact_id, r]));
  const people = contacts.map((c) => ({ id: c.id, name: `${c.first_name} ${c.last_name}`.trim(), title: c.title, status: c.pipeline_status, scope: c.scope }));
  const rules = planPeople(people, company, { employees });
  const byId = new Map(rules.map((r) => [r.id, r]));
  const read = await planReach({
    company, domain: String(b.domain || ""), employees, country: typeof co.country === "string" ? co.country : "",
    people: contacts.map((c, i) => ({ i, name: `${c.first_name} ${c.last_name}`.trim(), title: c.title, covers: c.scope, location: seen.get(c.id)?.location || c.country || "", evidence: seen.get(c.id)?.evidence || "", rule: fixed.has(c.id) ? `${fixed.get(c.id)} — fixed by the agency, keep it` : byId.get(c.id)?.role || "", team: byId.get(c.id)?.team || "" })),
  }).catch(() => null);
  const ai = new Map((read || []).map((r) => [r.i, r]));
  let plans: PlanAnswer[] = contacts.map((c, i) => {
    const rule = byId.get(c.id)!;
    const m = mergePlan(rule, c.title, company, ai.get(i));
    return { id: c.id, ...m, order: m.ai ? ai.get(i)!.order : 1000 + rules.indexOf(rule) };
  });
  // A team the rules gave a budget owner keeps one, whatever the AI said.
  for (const team of new Set(rules.filter((r) => r.role === "lead").map((r) => r.team))) {
    if (plans.some((p) => p.team === team && p.role === "lead")) continue;
    const back = rules.find((r) => r.team === team && r.role === "lead")!;
    plans = plans.map((p) => (p.id === back.id ? { ...p, role: "lead", why: back.why, ai: false } : p));
  }
  // Their places 0, 1, 2… inside each role, in the AI's order (else the rules').
  const ROLE_AT: Role[] = ["lead", "backup", "skip"];
  plans.sort((a, b) => ROLE_AT.indexOf(a.role) - ROLE_AT.indexOf(b.role) || a.order - b.order);
  const n: Record<string, number> = {};
  plans = plans.map((p) => ({ ...p, order: (n[p.role] = (n[p.role] ?? -1) + 1) }));
  return { plans, ai: !!read };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") || "";
  const cors = { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : new URL(APP_URL).origin, "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  useClefBudget(admin);
  useListenBudget(admin);
  useBrandAskBudget(admin);
  useSpendStore(admin);
  useKeyStore(admin);
  useYoutubeMeter(admin);
  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  if (input.action === "cron") {
    const given = req.headers.get("x-cron-secret") || "";
    const { data: ok } = given.length >= 32 ? await admin.rpc("gmail_cron_secret_ok", { p_secret: given }) : { data: false };
    if (ok !== true) return json({ error: "Unauthorized" }, 401);
    // Never two runs at once: a run holds the lease for 140 s.
    const { data: lease } = await admin.from("ai_budget").select("paused_until").eq("route", "brand-match-lease").eq("day", "2000-01-01").maybeSingle();
    if (lease?.paused_until && new Date(lease.paused_until).getTime() > Date.now()) return json({ skipped: "running" });
    await admin.from("ai_budget").upsert({ route: "brand-match-lease", day: "2000-01-01", paused_until: new Date(Date.now() + 140_000).toISOString() });
    try { return json(await cron(admin)); }
    finally { await flushYoutubeMeter(); await admin.from("ai_budget").upsert({ route: "brand-match-lease", day: "2000-01-01", paused_until: null }); }
  }

  // Server-only self-test of the key vault (cron secret): seal/open with the real Vault key, the binding to
  // member + service, the live key checks, and that the workspace key is the owner's only. Returns booleans,
  // never a key.
  if (input.action === "keys_selftest") {
    const given = req.headers.get("x-cron-secret") || "";
    const { data: ok } = given.length >= 32 ? await admin.rpc("gmail_cron_secret_ok", { p_secret: given }) : { data: false };
    if (ok !== true) return json({ error: "Unauthorized" }, 401);
    const vk = vaultKey(admin);
    const a = "00000000-0000-4000-8000-00000000000a", b2 = "00000000-0000-4000-8000-00000000000b";
    const probe = `probe_${crypto.randomUUID()}`;
    const sealed = await sealKey(vk, a, "clay", probe).catch(() => "");
    const { data: owner } = await admin.from("profiles").select("id").eq("role", "owner").limit(1).maybeSingle();
    const { data: member } = await admin.from("profiles").select("id").neq("role", "owner").eq("access", "approved").limit(1).maybeSingle();
    const ownerHunter = owner?.id ? await keyFor(admin, owner.id, "hunter") : null;
    const memberHunter = member?.id ? await keyFor(admin, member.id, "hunter") : null;
    const { data: memberRow } = member?.id ? await admin.from("member_keys").select("service").eq("user_id", member.id).eq("service", "hunter").maybeSingle() : { data: null };
    const live = Deno.env.get("HUNTER_API_KEY") ? await checkKey("hunter", Deno.env.get("HUNTER_API_KEY")!) : null;
    const wrong = await checkKey("hunter", "0000000000000000000000000000000000000000");
    // The key ring travels with the work: two members' work interleaved, each sees only its own keys —
    // across awaits, timers and database calls; a member with no key gets nothing; outside a ring = workspace.
    const r1: Ring = { userId: a, owner: false, creds: { GEMINI_API_KEYS: "ring-one" }, services: [] };
    const r2: Ring = { userId: b2, owner: false, creds: { GEMINI_API_KEYS: "ring-two" }, services: [] };
    const seenIn = async (r: Ring, wait: number) => runInRing(r, async () => { const before = cred("GEMINI_API_KEYS"); await new Promise((ok) => setTimeout(ok, wait)); await admin.from("profiles").select("id").limit(1); const after = cred("GEMINI_API_KEYS"); return before === after ? after : "mixed"; });
    const [one, two] = await Promise.all([seenIn(r1, 40), seenIn(r2, 5)]);
    const bare: Ring = { userId: b2, owner: false, creds: {}, services: [] };
    const ownerRing: Ring = { userId: a, owner: true, creds: {}, services: [] };
    const ringOk = {
      isolated: one === "ring-one" && two === "ring-two",
      memberWithoutKeyGetsNothing: await runInRing(bare, async () => cred("YOUTUBE_API_KEYS") === "" && cred("GEMINI_API_KEYS") === "" && cred("HUNTER_API_KEY") === "" && cred("YTAI_API_KEY") === "" && !youtubeConfigured()),
      ownerGetsWorkspace: await runInRing(ownerRing, async () => !!cred("YOUTUBE_API_KEYS") === !!Deno.env.get("YOUTUBE_API_KEYS")),
      scopedBudgets: await runInRing(bare, async () => scoped("listen") === `listen@${b2}`) && await runInRing(ownerRing, async () => scoped("listen") === "listen"),
      outsideRingIsWorkspace: cred("YOUTUBE_API_KEYS") === (Deno.env.get("YOUTUBE_API_KEYS") || "").trim(),
      workspaceYoutubeKeys: (Deno.env.get("YOUTUBE_API_KEYS") || "").split(/[\s,;]+/).filter((k) => k.trim()).length,
    };
    return json({
      ring: ringOk,
      vault: !!sealed, sealedHidesKey: !!sealed && !sealed.includes(probe), roundTrip: (await openKey(vk, a, "clay", sealed)) === probe,
      otherMemberCant: (await openKey(vk, b2, "clay", sealed)) === "", otherServiceCant: (await openKey(vk, a, "hunter", sealed)) === "",
      ownerUsesWorkspaceKey: !!ownerHunter && !ownerHunter.own, memberNeverUsesWorkspaceKey: !memberHunter || (memberHunter.own && !!memberRow),
      hunterLiveCheck: live ? { ok: live.ok, label: live.ok ? live.label : "", left: live.ok ? live.left : null, total: live.ok ? live.total : null } : "no workspace key",
      hunterWrongKeyRefused: !wrong.ok && wrong.why === "refused",
    });
  }

  const userId = await approvedUser(admin, req.headers.get("Authorization") || "");
  if (!userId) return json({ error: "Unauthorized" }, 401);
  // Everything below runs on this member's own keys (keyring.ts) — never another member's or the owner's.
  return await asMember(admin, userId, async () => {

  if (input.action === "status") {
    const newest = (table: string, col: string) => admin.from(table).select(col).eq("user_id", userId).order(col, { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    const [{ data: people }, { data: done }, { count: brands }, { count: researched }, clef, l1, l2, l3, { count: links }] = await Promise.all([
      admin.from("creators").select("id, socials").eq("user_id", userId).is("archived_at", null).limit(5000),
      admin.from("creator_content").select("creator_id, scanned_at, status, backfill").eq("user_id", userId).limit(5000),
      admin.from("brands").select("id", { count: "exact", head: true }).eq("user_id", userId).is("archived_at", null),
      admin.from("brand_intel").select("brand_id", { count: "exact", head: true }).eq("user_id", userId),
      clefStatus(),
      newest("creator_brands", "updated_at"), newest("brand_intel", "researched_at"), newest("seen_brands", "checked_at"),
      admin.from("creator_brands").select("id", { count: "exact", head: true }).eq("user_id", userId),
    ]);
    // Changes when anything the app shows changed: the app reloads only then.
    const at = (r: { data: unknown }, col: string) => String(((r.data || {}) as Record<string, unknown>)[col] || "");
    const stamp = [at(l1, "updated_at"), at(l2, "researched_at"), at(l3, "checked_at"), links || 0, (done || []).length].join("|");
    // Only creators with a YouTube channel can be read; the rest never count as "waiting".
    const withYoutube = ((people || []) as { id: string; socials: CreatorRow["socials"] }[]).filter((c) => youtubeOf(c.socials)).map((c) => c.id);
    const readAt = new Map(((done || []) as { creator_id: string; scanned_at: string | null }[]).map((d) => [d.creator_id, d.scanned_at || ""]));
    // "Read" = their videos really were read; a channel that couldn't be read is counted apart.
    const rowsOf = new Map(((done || []) as { creator_id: string; status: string; backfill: Backfill | null }[]).map((d) => [d.creator_id, d]));
    const creators = withYoutube.length;
    const read = withYoutube.filter((id) => ["ok", "empty"].includes(rowsOf.get(id)?.status || "")).length;
    const failed = withYoutube.filter((id) => ["error", "no_channel", "quota"].includes(rowsOf.get(id)?.status || "")).length;
    const backfilling = withYoutube.filter((id) => rowsOf.get(id) && rowsOf.get(id)!.backfill?.done !== true && ["ok", "empty"].includes(rowsOf.get(id)!.status)).length;
    const lastRead = [...readAt.values()].sort().pop() || null;
    const year = new Date(Date.now() - 365 * DAY).toISOString();
    // All seven coverage counts in ONE pass over the member's videos of the last year (match_video_counts,
    // migration 20261206000100) — seven separate counts timed out on the free plan's disk.
    const { data: vcRow } = await admin.rpc("match_video_counts", { p_user: userId, p_since: year });
    const vcs = (vcRow || {}) as Record<string, number>;
    const [videos, paidVideos, transcripts, noCaptions, waiting, listened, listenQueue] = ["videos", "paid", "transcripts", "none", "waiting", "listened", "queue"].map((k) => Number(vcs[k]) || 0);
    return json({ ok: true, stamp, creators, read, failed, backfilling, videos, paidVideos, transcripts, noCaptions, transcriptWaiting: waiting, listened, listenQueue, noYoutube: (people || []).length - creators, lastRead, everyMin: 3, perRun: 4, rescanDays: RESCAN_DAYS, brandDays: BRAND_DAYS, brands: brands || 0, researched: researched || 0, youtube: youtubeConfigured(), clef, listen: { configured: listenConfigured(), secondsLeft: await listenLeft() }, tx: { services: txProviders().map((p) => p.name), left: await txLeft(admin).catch(() => 0), out: await txOut(admin).catch(() => []) }, ...(await lookupStatus(admin, userId)) });
  }

  // ---- transcripts from the browser helper (the member's own connection; YouTube blocks servers) ----
  if (input.action === "transcript_queue") {
    // Videos of the last year with no captions read yet: YouTube-labelled paid ones first, then the newest.
    const n = Math.min(20, Math.max(1, Math.floor(Number(input.n) || 10)));
    const skip = new Set((Array.isArray(input.skip) ? input.skip : []).filter((x): x is string => typeof x === "string" && /^[\w-]{11}$/.test(x)).slice(0, 300));
    const cutoff = new Date(Date.now() - BACK_DAYS * DAY).toISOString();
    const pick = (paid: boolean) => admin.from("creator_videos").select("video_id, creator_id, title, published_at, paid").eq("user_id", userId).eq("transcript_status", "").eq("paid", paid).gt("secs", 60).gte("published_at", cutoff).order("published_at", { ascending: false }).limit(n + skip.size);
    const [{ data: a }, { data: b }, { count: left }] = await Promise.all([pick(true), pick(false), admin.from("creator_videos").select("video_id", { count: "exact", head: true }).eq("user_id", userId).eq("transcript_status", "").gt("secs", 60).gte("published_at", cutoff)]);
    const items = [...(a || []), ...(b || [])].filter((v) => !skip.has(v.video_id)).slice(0, n).map((v) => ({ id: v.video_id, title: String(v.title || "").slice(0, 120) }));
    return json({ ok: true, items, left: left || 0 });
  }

  if (input.action === "transcript_save") {
    const raw = Array.isArray(input.items) ? input.items.slice(0, 8) : [];
    const items: TxItem[] = [];
    let chars = 0;
    for (const x of raw as Record<string, unknown>[]) {
      const id = typeof x?.id === "string" && /^[\w-]{11}$/.test(x.id) ? x.id : "";
      const status = x?.status === "ok" || x?.status === "none" || x?.status === "error" ? x.status : "";
      if (!id || !status) continue;
      const caps: Caption[] = [];
      if (status === "ok" && Array.isArray(x.caps)) for (const c of (x.caps as unknown[]).slice(0, 12_000)) {
        if (!Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "string") continue;
        const t = c[1].slice(0, 400);
        chars += t.length;
        if (chars > 900_000) break;
        caps.push([Math.max(0, Math.min(36_000_000, Math.round(c[0]))), t]);
      }
      items.push({ id, status: status === "ok" && !caps.length ? "none" : status, lang: String(x.lang || "").replace(/[^\w-]/g, "").slice(0, 12), kind: x.kind === "asr" ? "asr" : x.kind === "manual" ? "manual" : "", caps });
    }
    if (!items.length) return json({ ok: true, saved: 0, found: 0 });
    try {
      return json({ ok: true, ...(await applyTranscripts(admin, userId, items)) });
    } catch {
      return json({ error: "Couldn't save the transcripts." }, 500);
    }
  }

  if (input.action === "scan_creator") {
    const id = typeof input.id === "string" && UUID.test(input.id) ? input.id : "";
    if (!id) return json({ error: "Pick an influencer." }, 400);
    if (!youtubeConfigured()) return json({ error: "Add your YouTube API key first — Settings → Your API keys. It's free from Google Cloud.", code: "no_key" }, 412);
    const { data: c } = await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").eq("id", id).eq("user_id", userId).maybeSingle();
    if (!c) return json({ error: "That influencer isn't in your CRM (or hasn't saved yet) — try again in a moment." }, 404);
    if (!youtubeOf((c as CreatorRow).socials)) return json({ error: "Add their YouTube channel first." }, 400);
    try {
      const r = await scanCreator(admin, c as CreatorRow, Date.now() + 120_000, { force: input.force === true });
      // Check new finds right away so the list shows real domains.
      const { data: seen } = await admin.from("seen_brands").select("user_id, brand_key, name, domain, domain_check, checked_at").eq("user_id", userId).is("checked_at", null).limit(8);
      await pool((seen || []) as SeenRow[], 4, async (s) => { const ch = await checkSeen(admin, s).catch(() => null); if (ch) await autoAdd(admin, s, ch).catch(() => null); });
      return json({ ok: true, ...r });
    } catch (e) {
      if (e instanceof YouTubeQuota) return json({ error: "YouTube's daily limit is reached — it resets at midnight Pacific time; the CRM reads them then.", quota: true }, 429);
      return json({ error: e instanceof Error ? e.message : "Couldn't read their videos." }, 502);
    }
  }

  // "Look deeper" on a creator's profile: their older videos + deals on the open web (webDealsFor).
  if (input.action === "web_deals") {
    const id = typeof input.id === "string" && UUID.test(input.id) ? input.id : "";
    if (!id) return json({ error: "Pick an influencer." }, 400);
    if (!youtubeConfigured()) return json({ error: "Add your YouTube API key first — Settings → Your API keys. It's free from Google Cloud.", code: "no_key" }, 412);
    const { data: c } = await admin.from("creators").select("id, user_id, name, socials, youtube, created_at, archived_at").eq("id", id).eq("user_id", userId).maybeSingle();
    if (!c) return json({ error: "That influencer isn't in your CRM (or hasn't saved yet) — try again in a moment." }, 404);
    if (!youtubeOf((c as CreatorRow).socials)) return json({ error: "Add their YouTube channel first." }, 400);
    try {
      const r = await webDealsFor(admin, c as CreatorRow, Date.now() + 110_000, { search: input.web !== false });
      // New brands found: check their websites now, so the list shows real ones.
      const { data: seen } = await admin.from("seen_brands").select("user_id, brand_key, name, domain, domain_check, checked_at").eq("user_id", userId).is("checked_at", null).limit(8);
      await pool((seen || []) as SeenRow[], 4, async (s) => { const ch = await checkSeen(admin, s).catch(() => null); if (ch) await autoAdd(admin, s, ch).catch(() => null); });
      return json({ ok: true, ...r });
    } catch (e) {
      if (e instanceof YouTubeQuota) return json({ error: "YouTube's daily limit is reached — it resets at midnight Pacific time. Try again then.", quota: true }, 429);
      return json({ error: e instanceof Error ? e.message : "Couldn't look deeper right now." }, 502);
    }
  }

  if (input.action === "research_brand") {
    const id = typeof input.id === "string" && UUID.test(input.id) ? input.id : "";
    const { data: b } = id ? await admin.from("brands").select("id, user_id, name, domain, archived_at").eq("id", id).eq("user_id", userId).maybeSingle() : { data: null };
    if (!b) return json({ error: "That brand isn't in your CRM (or hasn't saved yet) — try again in a moment." }, 404);
    if (!normalizeDomain((b as BrandRow).domain || "")) return json({ error: "Add their website first — that's where the research starts." }, 400);
    try { const intel = await researchBrand(admin, b as BrandRow); return json({ ok: true, intel }); }
    catch (e) { return json({ error: e instanceof Error ? e.message : "Couldn't read their site." }, 502); }
  }

  // ---- Your own Clay / Hunter keys ----------------------------------------------------------------
  // The key is checked with the service (free call) BEFORE anything is stored; only then sealed and saved.
  // Nothing about a key ever comes back except its last 4 characters, the account label and credits.
  // ---- Same company? (Brands → "Part of another brand?"): one Google search through Gemini ------------------------
  if (input.action === "brand_family") {
    const a = typeof input.parent === "string" && UUID.test(input.parent) ? input.parent : "";
    const c = typeof input.child === "string" && UUID.test(input.child) ? input.child : "";
    if (!a || !c || a === c) return json({ error: "Which two brands? Nothing was checked." }, 400);
    const { data: two } = await admin.from("brands").select("id, name, domain").eq("user_id", userId).in("id", [a, c]);
    const parent = (two || []).find((x: { id: string }) => x.id === a), child = (two || []).find((x: { id: string }) => x.id === c);
    if (!parent || !child) return json({ error: "One of those brands isn't in your CRM any more." }, 404);
    if (!brandAskConfigured()) return json({ error: "Add a Gemini key in Settings → Your API keys to check this with a Google search.", setup: true }, 400);
    const v = await askFamily({ name: String(parent.name || ""), domain: normalizeDomain(String(parent.domain || "")) }, { name: String(child.name || ""), domain: normalizeDomain(String(child.domain || "")) }).catch(() => null);
    if (!v) return json({ error: "Gemini couldn't check it right now (busy, out of quota or today's AI budget) — try again later." }, 502);
    return json({ ok: true, verdict: v });
  }

  // ---- AI spending (Settings): what Gemini cost this month by task, the cap and today's ceiling ----------------
  if (input.action === "ai_spend") {
    const { data: me } = await admin.from("profiles").select("preferences").eq("id", userId).maybeSingle();
    return json({ ok: true, ...(await spendReport((me?.preferences as { ai_spend?: unknown } | null)?.ai_spend)) });
  }

  if (input.action === "keys_status") {
    const { data: rows } = await admin.from("member_keys").select("service, slot, hint, label, status, checked_at, updated_at").eq("user_id", userId).order("slot", { ascending: true });
    const { data: me } = await admin.from("profiles").select("role, access").eq("id", userId).maybeSingle();
    const owner = me?.role === "owner" && me?.access === "approved";
    const saved = ((rows || []) as { service: Service; slot: number; hint: string; label: string; status: string; checked_at: string | null; updated_at: string }[]);
    // What the workspace (owner-only) secrets cover, so the owner sees "Workspace key" instead of "Not connected".
    const ws: Record<Service, boolean> = {
      youtube: !!(Deno.env.get("YOUTUBE_API_KEYS") || Deno.env.get("YOUTUBE_API_KEY")), gemini: !!(Deno.env.get("GEMINI_API_KEYS") || Deno.env.get("GEMINI_API_KEY")), gemini_paid: !!Deno.env.get("GEMINI_PAID_API_KEY"),
      groq: !!(Deno.env.get("GROQ_API_KEYS") || Deno.env.get("GROQ_API_KEY")), cloudflare: !!(Deno.env.get("CLOUDFLARE_ACCOUNT_ID") && (Deno.env.get("CLOUDFLARE_AI_TOKENS") || Deno.env.get("CLOUDFLARE_AI_TOKEN"))),
      openrouter: !!(Deno.env.get("OPENROUTER_API_KEYS") || Deno.env.get("OPENROUTER_API_KEY")), apollo: !!Deno.env.get("APOLLO_API_KEY"), hunter: !!Deno.env.get("HUNTER_API_KEY"), clay: !!Deno.env.get("CLAY_API_KEY"), brave: !!Deno.env.get("BRAVE_API_KEY"),
    };
    // A workspace key the service refused / ran dry: shown on its card so the owner pastes their own instead.
    const { data: wsRows } = owner ? await admin.from("ai_budget").select("route, paused_until, note").in("route", ["apollo", "hunter", "clay"]).gte("day", new Date(Date.now() - 31 * DAY).toISOString().slice(0, 10)) : { data: [] };
    const wsState = (service: Service) => {
      const live = ((wsRows || []) as { route: string; paused_until: string | null; note: string }[]).filter((r) => r.route === service && r.paused_until && new Date(r.paused_until).getTime() > Date.now());
      return live.some((r) => /bad_key/.test(r.note || "")) ? "refused" : live.some((r) => /quota/.test(r.note || "")) ? "quota" : "";
    };
    const memo = new Map<string, KeyChoice>();
    const extra = async (service: Service) => {
      if (service !== "hunter" && service !== "clay" && service !== "apollo") return { left: null as number | null, paused_until: null as string | null };
      const ch = await keyFor(admin, userId, service, memo).catch(() => null);
      const st = service === "hunter" ? await hunterState(admin, ch).catch(() => null) : service === "clay" ? await clayState(admin, ch).catch(() => null) : await apolloState(admin, ch).catch(() => null);
      return { left: ch ? (service === "apollo" ? null : st?.left ?? null) : null, paused_until: st && st.paused > Date.now() ? new Date(st.paused).toISOString() : null, ...(service === "apollo" && ch ? { used: st?.used ?? 0 } : {}) };
    };
    const keys = await Promise.all(SERVICES.map(async (service) => {
      const mine = saved.filter((r) => r.service === service).map((r) => ({ slot: r.slot, hint: r.hint, label: r.label, status: r.status, checked_at: r.checked_at, saved_at: r.updated_at }));
      const x = await extra(service);
      // YouTube: today's units on this member's own key(s) (or, for the owner, the workspace key).
      const usage = service === "youtube" && youtubeConfigured() ? await youtubeUsage().catch(() => null) : null;
      const workspace = owner && ws[service] && !mine.some((k) => k.status !== "refused");
      return { service, max: SLOTS[service], keys: mine, workspace, ...(workspace ? { workspace_status: wsState(service) } : {}), ...x, ...(usage ? { usage } : {}) };
    }));
    return json({ ok: true, owner, keys });
  }

  if (input.action === "key_save" || input.action === "key_check" || input.action === "key_remove") {
    const service = SERVICES.find((x) => x === input.service);
    if (!service) return json({ error: "Pick a service." }, 400);
    const name = SERVICE_NAME[service];
    const slot = Number.isInteger(input.slot) && Number(input.slot) >= 0 && Number(input.slot) < SLOTS[service] ? Number(input.slot) : -1;
    const { data: rows } = await admin.from("member_keys").select("slot, sealed").eq("user_id", userId).eq("service", service);
    const taken = ((rows || []) as { slot: number; sealed: string }[]);
    if (input.action === "key_remove") {
      if (slot < 0) return json({ error: "Which key? Nothing was removed." }, 400);
      const { error } = await admin.from("member_keys").delete().eq("user_id", userId).eq("service", service).eq("slot", slot);
      if (error) return json({ error: "Couldn't remove the key — nothing changed. Try again." }, 500);
      forgetRing(userId);
      await admin.from("activities").insert({ user_id: userId, text: `${name} key removed from Settings`, entity_type: null, entity_id: null }).then(() => null, () => null);
      return json({ ok: true });
    }
    // At most 30 checks / saves a day per member: a key is never brute-forced through us.
    const tries = `keycheck@${userId}`;
    const { data: t } = await admin.from("ai_budget").select("calls").eq("route", tries).eq("day", utcToday()).maybeSingle();
    if ((Number(t?.calls) || 0) >= 30) return json({ error: "Too many key checks today — try again tomorrow." }, 429);
    await admin.rpc("ai_budget_use", { p_route: tries, p_units: 0 });
    let plain = "";
    let target = slot;
    if (input.action === "key_check") {
      // Re-check a saved key (credits, still valid) — the browser never sends or gets the key.
      const row = taken.find((r) => r.slot === slot);
      plain = row?.sealed ? await openKey(vaultKey(admin), userId, service, row.sealed, slot) : "";
      if (!plain) return json({ error: "There's no saved key to check — paste it again." }, 404);
    } else {
      if (service === "cloudflare") {
        const account = cleanAccount(input.account);
        const token = cleanKey("cloudflare", input.key);
        if (!account) return json({ error: "That account ID isn't right — it's 32 letters and numbers (Cloudflare → Workers AI → Account ID).", field: "account" }, 400);
        if (!token) return json({ error: "That doesn't look like a Cloudflare API token — create one with the “Workers AI” template.", field: "key" }, 400);
        plain = JSON.stringify({ account, token });
      } else {
        plain = cleanKey(service, input.key);
        if (!plain) return json({ error: `That doesn't look like a ${name} API key — copy the whole key from ${name}.`, field: "key" }, 400);
      }
      // The same key twice (e.g. pasted into a second YouTube slot) adds nothing.
      for (const r of taken) if (r.slot !== slot && (await openKey(vaultKey(admin), userId, service, r.sealed, r.slot)) === plain) return json({ error: "That key is already saved.", field: "key" }, 400);
      // One key can't be both free and paid: a key belongs to ONE Google project, and a project with billing is billed
      // for every key in it. The free slot only takes keys from a project with no billing.
      if (service === "gemini" || service === "gemini_paid") {
        const other: Service = service === "gemini" ? "gemini_paid" : "gemini";
        const { data: o } = await admin.from("member_keys").select("slot, sealed").eq("user_id", userId).eq("service", other);
        for (const r of (o || []) as { slot: number; sealed: string }[]) if ((await openKey(vaultKey(admin), userId, other, r.sealed, r.slot)) === plain) return json({ error: service === "gemini" ? "That's your pay-as-you-go key — the free slot needs a key from a project with NO billing." : "That key is already your free key — the pay-as-you-go slot needs a key from your project WITH billing.", field: "key" }, 400);
      }
      if (target < 0) { target = [...Array(SLOTS[service]).keys()].find((i) => !taken.some((r) => r.slot === i)) ?? -1; }
      if (target < 0) return json({ error: `You already have ${SLOTS[service]} ${name} keys — replace or remove one first.` }, 400);
      // A second / third YouTube key is only for a project with its own approved quota (YouTube's rules).
      if (service === "youtube" && target > 0 && input.ack !== true) return json({ error: "Confirm the extra key follows YouTube's rules first.", field: "ack" }, 400);
    }
    const check = await checkKey(service, plain);
    const now = new Date().toISOString();
    const nothing = input.action === "key_save" ? " Nothing was saved." : "";
    if (!check.ok) {
      if (input.action === "key_check") { await admin.from("member_keys").update({ status: check.why === "unreachable" ? "ok" : check.why, checked_at: now, updated_at: now }).eq("user_id", userId).eq("service", service).eq("slot", target); forgetRing(userId); }
      const why = check.why === "refused" ? `${name} refused this ${service === "cloudflare" ? "token / account ID" : "key"} — check it's copied whole and still active.`
        : check.why === "not_enabled" ? (service === "youtube" ? "This key works, but “YouTube Data API v3” isn't turned on for its project — enable it in Google Cloud → APIs & Services, then try again." : `This key's project hasn't turned on the ${name} API yet — enable it, then try again.`)
          : check.why === "quota" ? `${name} says this key is over its limit right now.` : `${name} didn't answer — try again in a minute.`;
      return json({ error: `${why}${nothing}`, field: check.why === "refused" ? "key" : undefined, why: check.why }, check.why === "unreachable" ? 502 : 400);
    }
    if (input.action === "key_save") {
      let sealed = "";
      try { sealed = await sealKey(vaultKey(admin), userId, service, plain, target); } catch { return json({ error: "The key vault isn't available right now — nothing was saved. Try again in a minute." }, 503); }
      // Read it back before saying "saved": it must open to the very same key.
      if ((await openKey(vaultKey(admin), userId, service, sealed, target)) !== plain) return json({ error: "The key couldn't be sealed safely — nothing was saved." }, 500);
      const hint = service === "cloudflare" ? hintOf(JSON.parse(plain).token) : hintOf(plain);
      const { error } = await admin.from("member_keys").upsert({ user_id: userId, service, slot: target, sealed, hint, label: check.label, status: "ok", checked_at: now, updated_at: now }, { onConflict: "user_id,service,slot" });
      if (error) return json({ error: "Couldn't save the key — nothing changed. Try again." }, 500);
      const { data: back } = await admin.from("member_keys").select("sealed").eq("user_id", userId).eq("service", service).eq("slot", target).maybeSingle();
      if (back?.sealed !== sealed || (await openKey(vaultKey(admin), userId, service, back.sealed, target)) !== plain) return json({ error: "The key didn't save completely — try again." }, 500);
      forgetRing(userId);
      // A new key starts with a clean slate (no pause left from an old one).
      await admin.from("ai_budget").update({ paused_until: null }).like("route", `%@${userId}`).gte("day", new Date(Date.now() - 31 * DAY).toISOString().slice(0, 10));
      await admin.from("activities").insert({ user_id: userId, text: `${name} key saved in Settings (•••• ${hint})`, entity_type: null, entity_id: null }).then(() => null, () => null);
      return json({ ok: true, service, slot: target, hint, label: check.label, left: check.left, total: check.total, resets: check.resets, checked_at: now });
    }
    await admin.from("member_keys").update({ status: "ok", label: check.label, checked_at: now, updated_at: now }).eq("user_id", userId).eq("service", service).eq("slot", target);
    forgetRing(userId);
    return json({ ok: true, service, slot: target, hint: "", label: check.label, left: check.left, total: check.total, resets: check.resets, checked_at: now });
  }

  // A brand's company record / people from Clay and Hunter — only when you ask, for your own brand, by its
  // website, with YOUR key (or the workspace key if you're the owner), within that key's allowance.
  if (input.action === "company_lookup" || input.action === "people_find") {
    const id = typeof input.id === "string" && UUID.test(input.id) ? input.id : "";
    const { data: b } = id ? await admin.from("brands").select("id, user_id, name, domain, archived_at").eq("id", id).eq("user_id", userId).maybeSingle() : { data: null };
    if (!b) return json({ error: "That brand isn't in your CRM (or hasn't saved yet) — try again in a moment." }, 404);
    const domain = normalizeDomain((b as BrandRow).domain || "");
    if (!domain) return json({ error: "Add their website first — lookups go by website, never by name." }, 400);
    const memo = new Map<string, KeyChoice>();
    const [hk, ck, ak] = await Promise.all([keyFor(admin, userId, "hunter", memo), keyFor(admin, userId, "clay", memo), keyFor(admin, userId, "apollo", memo)]);
    if (!hk && !ck && !ak) return json({ error: "Connect Apollo, Clay or Hunter in Settings → Your API keys first.", setup: true }, 400);
    const [h, c, a] = await Promise.all([hunterState(admin, hk), clayState(admin, ck), apolloState(admin, ak)]);
    const left = () => ({ hunter: { configured: !!hk, own: !!hk?.own, left: h.left }, clay: { configured: !!ck, own: !!ck?.own, left: c.left }, apollo: { configured: !!ak, own: !!ak?.own, used: a.used, paused: a.paused > Date.now() } });
    if (h.left <= 0 && c.left <= 0 && a.left <= 0) return json({ error: "No lookups left right now — Hunter refills on its reset date, Clay a little every day, Apollo with your plan.", quota: true }, 429);
    const { data: row } = await admin.from("brand_intel").select("intel").eq("brand_id", id).eq("user_id", userId).maybeSingle();
    let intel = (row?.intel || null) as Intel | null;
    if (!intel || intel.domain !== domain) intel = await researchBrand(admin, b as BrandRow).catch(() => null);
    if (!intel) return json({ error: "Couldn't read their site yet — try again in a minute." }, 502);
    let company = intel.company && intel.company.domain === domain ? intel.company : await companyOf((b as BrandRow).name, domain, intel.socials, null);
    const said = (why?: string) => why === "quota" ? "the allowance is used up" : why === "bad_key" ? "the key was refused" : "it didn't answer";
    if (input.action === "company_lookup") {
      const notes: string[] = [];
      let found = false;
      // Apollo first; Clay and Hunter only fill what it didn't have.
      if (ak && a.left > 0 && !company.apollo_at) { const r = await apolloFill(admin, ak, company, (b as BrandRow).name); company = r.co; if (r.why && r.why !== "none") notes.push(`Apollo: ${r.why === "plan" ? "your plan doesn't include company records" : said(r.why)}`); else if (!r.why) { found = true; a.used++; } }
      const full = !!company.linkedin && !!(company.size || company.employees) && !!company.industry;
      if (!full && ck && c.left > 0 && !company.clay_at) { const r = await clayFill(admin, ck, company); company = r.co; if (r.why && r.why !== "none") notes.push(`Clay: ${said(r.why)}`); else if (!r.why) { found = true; c.left = Math.max(0, c.left - 1); } }
      if (!full && hk && h.left > 0 && !company.hunter_at && (!company.linkedin || !(company.size || company.employees))) { const r = await hunterFill(admin, hk, company); company = r.co; if (r.why && r.why !== "none") notes.push(`Hunter: ${said(r.why)}`); else { h.left = Math.max(0, h.left - 1); if (!r.why) found = true; } }
      await admin.from("brand_intel").update({ intel: { ...intel, company } }).eq("brand_id", id).eq("user_id", userId);
      if (!found && notes.length) return json({ error: `No company facts — ${notes.join("; ")}.` }, 502);
      return json({ ok: true, company, found, ...left() });
    }
    const notes: string[] = [];
    let fromHunter: Person[] = [], fromClay: Person[] = [], total = 0;
    if (hk && h.left > 0) {
      const r = await hunterPeople(domain, undefined, hk.key);
      if (r.ok) { await hunterUse(admin, hk); h.left = Math.max(0, h.left - 1); fromHunter = r.value.list; total = r.value.total; }
      else if (r.why !== "none") { await keyStop(admin, hk, "hunter", r.why); if (r.why === "error") await hunterUse(admin, hk); notes.push(`Hunter: ${said(r.why)}`); }
      else { await hunterUse(admin, hk); h.left = Math.max(0, h.left - 1); }
    }
    if (ck && c.left > 0) {
      const r = await clayPeople(domain, Math.min(5, c.left), undefined, ck.key);
      if (r.results) { await clayUse(admin, ck, r.results); c.left = Math.max(0, c.left - r.results); }
      if (r.ok) fromClay = r.value;
      else if (r.why !== "none") { await keyStop(admin, ck, "clay", r.why); notes.push(`Clay: ${said(r.why)}`); }
    }
    if (!fromHunter.length && !fromClay.length && notes.length) return json({ error: `No people found — ${notes.join("; ")}.` }, 502);
    const list = mergePeople(fromHunter, fromClay);
    const people: People = { at: new Date().toISOString(), domain, list, total: Math.max(total, list.length) };
    await admin.from("brand_intel").update({ intel: { ...intel, company, people } }).eq("brand_id", id).eq("user_id", userId);
    return json({ ok: true, people, ...left() });
  }

  // ---- People finder: who to reach at a brand, by the titles you rank in Settings ----------------------------
  // people_plan: who to email at this brand, in order (Budget owner / Plan B / Leave out) — rules + the AI, guarded.
  if (input.action === "people_plan") {
    const id = typeof input.id === "string" && UUID.test(input.id) ? input.id : "";
    if (!id) return json({ error: "Which brand? Nothing changed." }, 400);
    // People you pinned ("Update on new searches" off): the AI plans around them; the app never changes them.
    const fixed = new Map<string, Role>();
    for (const f of Array.isArray(input.fixed) ? input.fixed.slice(0, 60) : []) {
      const fid = typeof f?.id === "string" && UUID.test(f.id) ? f.id : "";
      const role = (["lead", "backup", "skip"] as Role[]).find((x) => x === f?.role);
      if (fid && role) fixed.set(fid, role);
    }
    const r = await planBrand(admin, userId, id, fixed);
    if (!r) return json({ error: "That brand isn't yours or was deleted." }, 404);
    return json({ ok: true, ...r, at: new Date().toISOString() });
  }

  // people_search: Apollo first (free search: everyone at their website with a matching title), Hunter + Clay
  //   only when there's no Apollo key or Apollo can't search. Kept per person in brand_people.
  // people_list: what's on file for one brand (read when its profile opens). people_mark: the contact you made
  //   from a person. people_unlock: full name, LinkedIn profile and work email — Apollo (1 credit), then
  //   Hunter's Email Finder (1 credit) when Apollo has no email.
  if (input.action === "people_search" || input.action === "people_list" || input.action === "people_mark" || input.action === "people_unlock" || input.action === "people_paste") {
    const COLS = "id, brand_id, source, ext_id, first_name, middle_name, last_name, last_hint, title, seniority, has_email, email, email_status, linkedin_url, location, power, power_why, found_via, evidence, guesses, contact_id, found_at, unlocked_at, unlock_via, vetted_at";
    type Extra = { middle_name?: string; location?: string; power?: string; power_why?: string; found_via?: string; evidence?: string; vetted_at?: string | null };
    type Guess = { email: string; status: string; at: string };
    type Row = FoundPerson & Extra & { id: string; brand_id: string; source: "apollo" | "hunter" | "clay" | "web"; guesses: Guess[]; contact_id: string | null; found_at: string; unlocked_at: string | null; unlock_via: string };
    const listOf = async (brandId: string) => {
      const { data, error } = await admin.from("brand_people").select(COLS).eq("user_id", userId).eq("brand_id", brandId).order("found_at", { ascending: false }).limit(600);
      if (error) throw new Error("people");
      return (data || []) as Row[];
    };
    const said = (why?: string) => why === "quota" ? "your credits are used up" : why === "bad_key" ? "the key was refused" : why === "plan" ? "your Apollo plan doesn't allow API search" : why === "busy" ? "it's busy — try again in a minute" : "it didn't answer";
    /** Write back what re-ranking changed on people already on file (only rows that changed — Disk IO). */
    const saveVetted = async (rows: Row[], vetted: Vettable[], vettedAt: (r: { first_name: string; last_name: string }) => string | null) => {
      for (let i = 0; i < rows.length && i < 300; i++) {
        const r = rows[i], v = vetted[i];
        const next = { title: v.title, seniority: v.seniority, power: v.power || "", power_why: (v.power_why || "").slice(0, 160), evidence: (v.evidence || "").slice(0, 300), linkedin_url: r.linkedin_url || v.linkedin_url || "", location: r.location || v.location || "", vetted_at: vettedAt(r) || r.vetted_at || null };
        const same = next.title === r.title && next.power === (r.power || "") && next.power_why === (r.power_why || "") && next.evidence === (r.evidence || "") && next.linkedin_url === (r.linkedin_url || "") && next.location === (r.location || "") && next.vetted_at === (r.vetted_at || null);
        if (!same) await admin.from("brand_people").update(next).eq("id", r.id).eq("user_id", userId);
      }
    };

    if (input.action === "people_mark") {
      const person = typeof input.person === "string" && UUID.test(input.person) ? input.person : "";
      const contact = input.contact === null ? null : typeof input.contact === "string" && UUID.test(input.contact) ? input.contact : undefined;
      if (!person || contact === undefined) return json({ error: "Which person? Nothing changed." }, 400);
      const { data, error } = await admin.from("brand_people").update({ contact_id: contact }).eq("id", person).eq("user_id", userId).select(COLS).maybeSingle();
      if (error || !data) return json({ error: "That person isn't on file any more — search again." }, 404);
      return json({ ok: true, person: data });
    }

    if (input.action === "people_unlock") {
      const person = typeof input.person === "string" && UUID.test(input.person) ? input.person : "";
      const { data: row } = person ? await admin.from("brand_people").select(COLS).eq("id", person).eq("user_id", userId).maybeSingle() : { data: null };
      if (!row) return json({ error: "That person isn't on file any more — search again." }, 404);
      const r0 = row as Row;
      if (r0.email) return json({ ok: true, person: r0, already: true });
      const { data: b } = await admin.from("brands").select("id, name, domain").eq("id", r0.brand_id).eq("user_id", userId).maybeSingle();
      const domain = normalizeDomain(String(b?.domain || ""));
      if (!b || !domain) return json({ error: "Add the brand's website first — emails are only looked up at their own domain." }, 400);
      const memo = new Map<string, KeyChoice>();
      const [ak, hk] = await Promise.all([keyFor(admin, userId, "apollo", memo), keyFor(admin, userId, "hunter", memo)]);
      if (!ak && !hk) return json({ error: "Connect Apollo (or Hunter) in Settings → Your API keys to get emails.", setup: true }, 400);
      const [a, h] = await Promise.all([apolloState(admin, ak), hunterState(admin, hk)]);
      const next: Partial<Row> = {};
      const notes: string[] = [];
      let via = "";
      if (ak && a.left > 0) {
        const r = await apolloUnlock({ id: r0.source === "apollo" ? r0.ext_id : undefined, linkedin_url: r0.linkedin_url, first_name: r0.first_name, last_name: r0.last_name, domain, company: String(b.name || "") }, { key: ak.key });
        if (r.ok) {
          await spend(admin, ak, 1);
          const v = r.value;
          Object.assign(next, { first_name: v.first_name || r0.first_name, last_name: v.last_name || r0.last_name, last_hint: "", linkedin_url: v.linkedin_url || r0.linkedin_url, email: v.email, email_status: v.email_status, ...(v.title ? { title: v.title, seniority: v.seniority } : {}) });
          if (v.email) via = "apollo";
        } else if (r.why !== "none") { if (r.why !== "plan" && r.why !== "no_key") await keyStop(admin, ak, "apollo", r.why); notes.push(`Apollo: ${said(r.why)}`); }
        else notes.push("Apollo: no match");
      }
      const last = next.last_name || r0.last_name;
      if (!next.email && hk && h.left > 0 && last) {
        const r = await hunterEmail(domain, next.first_name || r0.first_name, last, undefined, hk.key);
        if (r.ok) { await hunterUse(admin, hk); Object.assign(next, { email: r.value.email, email_status: r.value.status, ...(r.value.linkedin && !(next.linkedin_url || r0.linkedin_url) ? { linkedin_url: r.value.linkedin } : {}) }); via = "hunter"; }
        else if (r.why !== "none") { await keyStop(admin, hk, "hunter", r.why); notes.push(`Hunter: ${said(r.why)}`); }
        else notes.push("Hunter: no email found");
      }
      // Still no email: the brand's own address pattern (from Hunter's domain search), every spelling of the name —
      // middle names, double / particle surnames — checked one by one with Hunter's Email Verifier (≤ 3 checks).
      // A "valid" answer is a real inbox; a catch-all server takes anything, so that guess is kept but flagged.
      if (!next.email && hk && (next.last_name || r0.last_name)) {
        const st = await hunterState(admin, hk);
        if (st.left > 0) {
          const { data: ir } = await admin.from("brand_intel").select("intel").eq("brand_id", r0.brand_id).eq("user_id", userId).maybeSingle();
          const pattern = String(((ir?.intel as { email_pattern?: { pattern?: string } } | null)?.email_pattern?.pattern) || "");
          const tried: Guess[] = Array.isArray(r0.guesses) ? [...r0.guesses] : [];
          const done = new Set(tried.map((g) => g.email));
          const list = emailGuesses({ first: next.first_name || r0.first_name, middle: String(r0.middle_name || "").split(/\s+/).filter(Boolean), last: next.last_name || r0.last_name }, domain, pattern).filter((g) => !done.has(g));
          let checks = 0;
          for (const g of list) {
            if (checks >= Math.min(3, st.left)) break;
            const v = await hunterVerify(g, domain, undefined, hk.key);
            if (!v.ok) { if (v.why !== "none") { await keyStop(admin, hk, "hunter", v.why); notes.push(`Hunter: ${said(v.why)}`); } break; }
            checks++;
            await hunterUse(admin, hk);
            tried.push({ email: g, status: v.value.status, at: new Date().toISOString() });
            if (v.value.status === "valid" || v.value.status === "accept_all") { next.email = g; next.email_status = v.value.status === "valid" ? "verified" : "accept_all"; via = "guess"; break; }
          }
          if (checks) { next.guesses = tried.slice(-12); if (!next.email) notes.push(`${checks} likely address${checks === 1 ? "" : "es"} checked — none is a real inbox`); }
        }
      }
      if (!Object.keys(next).length) return json({ error: notes.length ? `Nothing unlocked — ${notes.join("; ")}.` : "Nothing unlocked — no lookups left right now.", notes }, 502);
      const { data: saved, error } = await admin.from("brand_people").update({ ...next, ...(next.email ? { has_email: true } : {}), unlocked_at: new Date().toISOString(), unlock_via: via || (next.linkedin_url || next.last_name ? "apollo" : "search") }).eq("id", r0.id).eq("user_id", userId).select(COLS).maybeSingle();
      if (error || !saved) return json({ error: "Found it, but couldn't save it — try again." }, 500);
      return json({ ok: true, person: saved, notes, apollo: ak ? { used: a.used + (via === "apollo" || next.last_name ? 1 : 0) } : undefined });
    }

    const id = typeof input.id === "string" && UUID.test(input.id) ? input.id : "";
    const { data: b } = id ? await admin.from("brands").select("id, user_id, name, domain, archived_at").eq("id", id).eq("user_id", userId).maybeSingle() : { data: null };
    if (!b) return json({ error: "That brand isn't in your CRM (or hasn't saved yet) — try again in a moment." }, 404);
    const domain = normalizeDomain((b as BrandRow).domain || "");

    if (input.action === "people_list") {
      let rows = await listOf(id).catch(() => null);
      if (!rows) return json({ error: "Couldn't load the people — try again." }, 500);
      // People an older search kept on the brand's research (Hunter / Clay) move into the list once.
      if (!rows.length) {
        const { data: ir } = await admin.from("brand_intel").select("intel").eq("brand_id", id).eq("user_id", userId).maybeSingle();
        const old = ((ir?.intel as Intel | null)?.people?.list || []) as Person[];
        if (old.length) {
          const add = old.map((p) => ({ user_id: userId, brand_id: id, source: p.via === "clay" ? "clay" : "hunter", ext_id: (p.email || p.linkedin || `${p.first} ${p.last}`).toLowerCase().slice(0, 200), first_name: p.first.slice(0, 80), last_name: p.last.slice(0, 80), title: p.title.slice(0, 160), seniority: seniorityOf(p.title), has_email: !!p.email, email: p.email, email_status: p.email ? (p.confidence >= 90 ? "verified" : "likely") : "", linkedin_url: p.linkedin, unlocked_at: p.email ? new Date().toISOString() : null, unlock_via: p.email ? "hunter" : "" })).filter((p) => p.ext_id.trim());
          await admin.from("brand_people").upsert(add, { onConflict: "user_id,brand_id,source,ext_id", ignoreDuplicates: true });
          rows = await listOf(id).catch(() => rows);
        }
      }
      return json({ ok: true, people: rows });
    }

    // people_paste: people you copied from LinkedIn / Apollo (the app parsed them) — works with no keys at all.
    // Saved like any other find (source "web", via "paste"), ranked by who holds the budget (rules, then the AI
    // on the titles only when there's an AI key). Nobody already on file is added twice.
    if (input.action === "people_paste") {
      const raw = Array.isArray(input.people) ? (input.people as unknown[]).slice(0, 400) : [];
      const clean = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
      const people = raw.map((x) => x as Record<string, unknown>).map((x) => ({ name: clean(x.name, 80), title: clean(x.title, 160), location: clean(x.location, 120) }))
        .filter((x) => /^[\p{L}][\p{L}'’ .-]{2,79}$/u.test(x.name) && x.name.split(" ").length >= 2);
      if (!people.length) return json({ error: "No names found in what you pasted — copy the people list from LinkedIn (company → People) or Apollo's results." }, 400);
      const before = await listOf(id).catch(() => [] as Row[]);
      const byName = new Map(before.map((r) => [foldName(`${r.first_name} ${r.last_name}`).replace(/\s+/g, " "), r]));
      const now = new Date().toISOString();
      const company = String((b as BrandRow).name || "");
      type New = { first_name: string; middle_name: string; last_name: string; title: string; location: string; power: string; power_why: string };
      const fresh: New[] = [];
      const touch: { id: string; title?: string; location?: string }[] = [];
      for (const p of people) {
        const nm = splitName(p.name);
        const had = byName.get(foldName(`${nm.first} ${nm.last}`).replace(/\s+/g, " "));
        if (had) { if ((!had.title && p.title) || (!had.location && p.location)) touch.push({ id: had.id, ...(!had.title && p.title ? { title: p.title } : {}), ...(!had.location && p.location ? { location: p.location } : {}) }); continue; }
        if (fresh.some((f) => foldName(`${f.first_name} ${f.last_name}`) === foldName(`${nm.first} ${nm.last}`))) continue;
        const r = powerOf(p.title);
        fresh.push({ first_name: nm.first.slice(0, 80), middle_name: nm.middle.join(" ").slice(0, 80), last_name: nm.last.slice(0, 80), title: p.title, location: p.location, power: r.power, power_why: r.why });
      }
      const wanted = readFinder((await admin.from("profiles").select("preferences").eq("id", userId).maybeSingle()).data?.preferences?.people_finder).titles;
      const vet = fresh.map((p) => ({ ...p, linkedin_url: "", seniority: seniorityOf(p.title), evidence: "" }));
      // Everyone already on file is ranked again with the new people (a title the paste filled in included).
      const fill = new Map(touch.map((t) => [t.id, t]));
      const beforeVet: Vettable[] = before.map((r) => { const t = fill.get(r.id); const title = t?.title || r.title; return { first_name: r.first_name, middle_name: r.middle_name || "", last_name: r.last_name, title, location: t?.location || r.location || "", power: r.power || "", power_why: r.power_why || "", evidence: r.evidence || "", linkedin_url: r.linkedin_url || "", seniority: seniorityOf(title), found_via: r.found_via || "" }; });
      const cutoff = Date.now() - VET_DAYS * 86_400_000;
      const recentNames = new Set(before.filter((r) => r.vetted_at && Date.parse(r.vetted_at) >= cutoff).map((r) => foldName(`${r.first_name} ${r.last_name}`).replace(/\s+/g, " ")));
      const v = vet.length ? await vetAt(admin, userId, id, company, domain || "", wanted, [...vet, ...beforeVet], recentNames) : { checked: new Set<string>(), ai: false };
      const read = v.ai;
      const rows = vet.map((p) => ({
        user_id: userId, brand_id: id, source: "web", ext_id: `paste|${foldName(`${p.first_name} ${p.last_name}`).replace(/\s+/g, "-")}`.slice(0, 200),
        first_name: p.first_name, middle_name: p.middle_name, last_name: p.last_name, last_hint: "", title: p.title, seniority: p.seniority, has_email: false, email: "", email_status: "",
        linkedin_url: p.linkedin_url, location: p.location || "", power: p.power || "", power_why: p.power_why || "", found_via: "paste", evidence: p.evidence || "Pasted by you", guesses: [], found_at: now, unlocked_at: null, unlock_via: "",
        vetted_at: v.checked.has(foldName(`${p.first_name} ${p.last_name}`).replace(/\s+/g, " ")) ? now : null,
      }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await admin.from("brand_people").upsert(rows.slice(i, i + 200), { onConflict: "user_id,brand_id,source,ext_id", ignoreDuplicates: true });
        if (error) return json({ error: "Couldn't save them — try again." }, 500);
      }
      if (vet.length) await saveVetted(before, beforeVet, (r) => v.checked.has(foldName(`${r.first_name} ${r.last_name}`).replace(/\s+/g, " ")) ? now : null);
      else for (const t of touch.slice(0, 200)) await admin.from("brand_people").update({ ...(t.title ? { title: t.title, seniority: seniorityOf(t.title), power: powerOf(t.title, company).power, power_why: powerOf(t.title, company).why } : {}), ...(t.location ? { location: t.location } : {}) }).eq("id", t.id).eq("user_id", userId);
      const list = await listOf(id).catch(() => null);
      return json({ ok: true, people: list || [], added: rows.length, updated: touch.length, skipped: people.length - rows.length - touch.length, ai: !!read, checked: v.checked.size });
    }

    // people_search
    if (!domain) return json({ error: "Add their website first — people are found by the company's website, never by name." }, 400);
    const tries = `finder@${userId}`;
    const { data: t } = await admin.from("ai_budget").select("calls").eq("route", tries).eq("day", utcToday()).maybeSingle();
    if ((Number(t?.calls) || 0) >= 120) return json({ error: "That's 120 searches today — try again tomorrow." }, 429);
    await admin.rpc("ai_budget_use", { p_route: tries, p_units: 0 });
    const { data: me } = await admin.from("profiles").select("preferences").eq("id", userId).maybeSingle();
    const saved = readFinder((me?.preferences as { people_finder?: unknown } | null)?.people_finder);
    const asked = input.titles !== undefined || input.seniority !== undefined ? readFinder({ titles: input.titles ?? saved.titles, seniority: input.seniority ?? saved.seniority }) : saved;
    const memo = new Map<string, KeyChoice>();
    const [ak, hk, ck] = await Promise.all([keyFor(admin, userId, "apollo", memo), keyFor(admin, userId, "hunter", memo), keyFor(admin, userId, "clay", memo)]);
    if (!ak && !hk && !ck) return json({ error: "Connect Apollo in Settings → Your API keys — searching is free with it.", setup: true }, 400);
    const notes: string[] = [];
    let found: (FoundPerson & Extra & { source: "apollo" | "hunter" | "clay" | "web" })[] = [];
    let pattern = "";
    let total = 0;
    let source: "apollo" | "hunter+clay" | "web" | "" = "";
    let apolloOk = false;
    if (ak) {
      const st = await apolloState(admin, ak);
      if (st.paused > Date.now()) notes.push("Apollo: paused after an error — it tries again soon");
      else {
        const r = await apolloPeople(domain, asked.titles, asked.seniority, { key: ak.key, pages: 3 });
        await spend(admin, ak, 0);
        if (r.ok) { apolloOk = true; source = "apollo"; total = r.value.total; found = r.value.list.map((p) => ({ ...p, source: "apollo" as const })); }
        else { if (r.why !== "none" && r.why !== "plan" && r.why !== "no_key") await keyStop(admin, ak, "apollo", r.why); if (r.why === "none") apolloOk = true; else notes.push(`Apollo: ${said(r.why)}`); if (r.why === "none") source = "apollo"; }
      }
    }
    // No Apollo (or it can't search): Hunter's people with emails (1 credit) + Clay's with LinkedIn (≤ 5 results).
    if (!apolloOk) {
      const [h, c] = await Promise.all([hunterState(admin, hk), clayState(admin, ck)]);
      const people: Person[][] = [[], []];
      if (hk && h.left > 0) {
        const r = await hunterPeople(domain, undefined, hk.key);
        if (r.ok) { await hunterUse(admin, hk); people[0] = r.value.list; total = Math.max(total, r.value.total); pattern = r.value.pattern; }
        else if (r.why !== "none") { await keyStop(admin, hk, "hunter", r.why); if (r.why === "error") await hunterUse(admin, hk); notes.push(`Hunter: ${said(r.why)}`); }
        else await hunterUse(admin, hk);
      }
      if (ck && c.left > 0) {
        const r = await clayPeople(domain, Math.min(5, c.left), undefined, ck.key);
        if (r.results) await clayUse(admin, ck, r.results);
        if (r.ok) people[1] = r.value;
        else if (r.why !== "none") { await keyStop(admin, ck, "clay", r.why); notes.push(`Clay: ${said(r.why)}`); }
      }
      if (hk || ck) source = "hunter+clay";
      found = mergePeople(people[0], people[1]).map((p) => ({
        source: p.via === "clay" ? "clay" as const : "hunter" as const, ext_id: (p.email || p.linkedin || `${p.first} ${p.last}`).toLowerCase().slice(0, 200),
        first_name: p.first.slice(0, 80), last_name: p.last.slice(0, 80), last_hint: "", title: p.title.slice(0, 160), seniority: seniorityOf(p.title),
        has_email: !!p.email, email: p.email, email_status: p.email ? (p.confidence >= 90 ? "verified" : "likely") : "", linkedin_url: p.linkedin,
      })).filter((p) => p.ext_id.trim());
    }
    // The open web: public LinkedIn profiles at this company with your titles (Brave, else Gemini + Google Search) —
    // the people Apollo's free plan and Hunter can't list, shown even with no email so you can find it yourself.
    const company = String((b as BrandRow).name || "");
    let webRan = false;
    if (input.web !== false && (!apolloOk || found.length < 8)) {
      const brave = cred("BRAVE_API_KEY") ? await bravePeople(company, domain, asked.titles).catch(() => null) : null;
      if (brave && !brave.ok && brave.why !== "none") notes.push(`Brave: ${brave.why === "quota" ? "this month's free searches are used up" : brave.why === "bad_key" ? "the key was refused" : "it didn't answer"}`);
      let web = brave?.ok ? brave : null;
      if (!web) {
        const g = await geminiPeople(company, domain, asked.titles).catch(() => null);
        if (g?.ok) web = g;
        else if (g && g.why === "budget") notes.push("Web search: today's AI budget is used up");
        if (g) webRan = webRan || g.ok || g.why === "none";
      }
      if (brave?.ok || brave?.why === "none") webRan = true;
      if (web?.ok) {
        webRan = true;
        for (const w of web.list) {
          const nm = splitName(w.name);
          const same = found.find((f) => (w.linkedin && f.linkedin_url && profileUrl(f.linkedin_url) === w.linkedin) || (foldName(f.first_name) === foldName(nm.first) && !!f.last_name && foldName(f.last_name) === foldName(nm.last)));
          if (same) { if (!same.linkedin_url && w.linkedin) same.linkedin_url = w.linkedin; if (!same.location && w.location) same.location = w.location; if (!same.title && w.title) same.title = w.title; continue; }
          found.push({ source: "web", ext_id: (w.linkedin || `${foldName(w.name)}|${domain}`).toLowerCase().slice(0, 200), first_name: nm.first.slice(0, 80), middle_name: nm.middle.join(" ").slice(0, 80), last_name: nm.last.slice(0, 80), last_hint: "", title: w.title.slice(0, 160), seniority: seniorityOf(w.title), has_email: false, email: "", email_status: "", linkedin_url: w.linkedin, location: w.location.slice(0, 120), found_via: w.via, evidence: w.evidence.slice(0, 300) });
        }
        total = Math.max(total, found.length);
      }
      if (webRan && !source) source = "web";
    }
    if (!source) return json({ error: `No search ran — ${notes.join("; ") || "no lookups left right now"}.`, notes }, 502);
    // Who holds the budget: rules on every title, then the AI's read of the titles (never names). An assistant
    // never becomes a decision maker, and a VP / C-suite never drops below "holds the budget".
    for (const p of found) if (!p.found_via) p.found_via = p.source === "web" ? "" : p.source;
    // The whole list is ranked together (owner, Dec 1 2026: "50 pasted + 5 from Hunter + 30 more pasted = the best of
    // all 85"): what this search found AND everyone already on file that stays — pasted people, other sources,
    // people you added or unlocked. Pasted people are never dropped by a search.
    const before = await listOf(id).catch(() => [] as Row[]);
    const key = (r: { source: string; ext_id: string }) => `${r.source}|${r.ext_id}`;
    const nameKey = (r: { first_name: string; last_name: string }) => foldName(`${r.first_name} ${r.last_name}`).replace(/\s+/g, " ");
    const foundKeys = new Set(found.map(key));
    const sources = [...(source === "apollo" ? ["apollo"] : source === "hunter+clay" ? ["hunter", "clay"] : []), ...(webRan ? ["web"] : [])];
    const isStale = (r: Row) => sources.includes(r.source) && !foundKeys.has(key(r)) && !r.contact_id && !r.unlocked_at && r.found_via !== "paste";
    const kept = before.filter((r) => !foundKeys.has(key(r)) && !isStale(r));
    // People checked on the web in the last 30 days keep that check (their title / evidence) — no second search.
    const cutoff = Date.now() - VET_DAYS * 86_400_000;
    const recent = new Map(before.filter((r) => r.vetted_at && Date.parse(r.vetted_at) >= cutoff).map((r) => [nameKey(r), r]));
    for (const p of found) { const r = recent.get(nameKey(p)); if (r) { if (r.title) p.title = r.title; if (r.evidence) p.evidence = r.evidence; } }
    const keptVet = kept.map((r) => ({ first_name: r.first_name, middle_name: r.middle_name || "", last_name: r.last_name, title: r.title, location: r.location || "", power: r.power || "", power_why: r.power_why || "", evidence: r.evidence || "", linkedin_url: r.linkedin_url || "", seniority: r.seniority, found_via: r.found_via || "" }));
    const vet = await vetAt(admin, userId, id, company, domain, asked.titles, [...(found as Vettable[]), ...keptVet], new Set(recent.keys()));
    // The company's email pattern is kept with its research, for "Get email" guesses later.
    if (pattern) {
      const { data: ir } = await admin.from("brand_intel").select("intel").eq("brand_id", id).eq("user_id", userId).maybeSingle();
      if (ir?.intel && typeof ir.intel === "object") await admin.from("brand_intel").update({ intel: { ...(ir.intel as Record<string, unknown>), email_pattern: { pattern, at: new Date().toISOString() } } }).eq("brand_id", id).eq("user_id", userId);
    }
    // Save: what a search can't know (an unlocked name / email / LinkedIn, the contact you made) is never overwritten.
    const had = new Map(before.map((r) => [key(r), r]));
    const now = new Date().toISOString();
    const vettedAt = (r: { first_name: string; last_name: string }) => vet.checked.has(nameKey(r)) ? now : recent.get(nameKey(r))?.vetted_at || null;
    const rows = found.map((p) => {
      const old = had.get(key(p));
      const keep = !!old?.unlocked_at;
      // Every row carries exactly the same columns (a batch mixing key sets is refused or nulls the missing ones).
      return {
        user_id: userId, brand_id: id, source: p.source, ext_id: p.ext_id,
        first_name: keep ? old!.first_name : p.first_name, middle_name: p.middle_name || old?.middle_name || "", last_name: keep ? old!.last_name : p.last_name, last_hint: keep ? old!.last_hint : p.last_hint,
        title: p.title, seniority: p.seniority, has_email: keep ? old!.has_email || !!old!.email : p.has_email,
        email: keep ? old!.email : p.email, email_status: keep ? old!.email_status : p.email_status, linkedin_url: keep && old!.linkedin_url ? old!.linkedin_url : p.linkedin_url,
        location: p.location || old?.location || "", power: p.power || "", power_why: (p.power_why || "").slice(0, 160), found_via: p.found_via || "", evidence: p.evidence || old?.evidence || "",
        guesses: old?.guesses || [], found_at: now,
        unlocked_at: keep ? old!.unlocked_at : p.email ? now : null, unlock_via: keep ? old!.unlock_via : p.email ? p.source === "web" ? "search" : p.source : "",
        vetted_at: vettedAt(p),
      };
    });
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await admin.from("brand_people").upsert(rows.slice(i, i + 200), { onConflict: "user_id,brand_id,source,ext_id" });
      if (error) return json({ error: "Found them, but couldn't save the list — try again." }, 500);
    }
    await saveVetted(kept, keptVet, vettedAt);
    // People the new search no longer returns go, unless you added them, unlocked them or pasted them.
    const stale = before.filter(isStale).map((r) => r.id);
    for (let i = 0; i < stale.length; i += 200) await admin.from("brand_people").delete().eq("user_id", userId).in("id", stale.slice(i, i + 200));
    const list = await listOf(id).catch(() => null);
    return json({ ok: true, people: list || [], total: Math.max(total, found.length), source, titles: asked.titles, seniority: asked.seniority, notes, checked: vet.checked.size, ai: vet.ai });
  }

  return json({ error: "Unknown action" }, 400);
  }).finally(() => flushYoutubeMeter());
});

void sleep;
