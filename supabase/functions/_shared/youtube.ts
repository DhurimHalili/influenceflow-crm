// YouTube channel facts for the CRM — one place for the quick fill, the
// "Refresh" buttons and the hourly background refresh, so all three agree.
//
//   • the channel is found from whatever was pasted: youtube.com/@handle,
//     /channel/UC…, /user/…, /c/… (one search), a video or Short link, or @handle
//   • average views = the latest 12 long videos from the channel's Videos tab
//     (YouTube's own list: no Shorts, no past live streams — the plain uploads
//     list counts a finished 4-hour stream as a video), videos younger than
//     1 day left out (a video still collecting its first views would drag the
//     number down; Settings can include them),
//     minus the highest and the lowest
//     → the mean of the 10 in the middle; one viral hit or one flop never
//     moves the number
//   • engagement rate = (likes + comments) ÷ views over those same 10 videos
//   • a business email is taken from the channel description when it is
//     written there; YouTube hides the "View email address" one behind a
//     captcha, so that is flagged for you to open, never guessed
//   • stars (quick fill only): engagement and upload consistency from the
//     numbers, audience from the channel's country; niche fit stays yours
//   • niche + sub-niche from what the channel actually makes: YouTube's own
//     topic categories, the description, and the titles/tags of the latest
//     videos (e.g. "Gaming · Mac gaming"). Rules only — no AI quota.
// Uses about 3 quota units per channel (+2 when the Videos tab list is missing,
// +100 for a /c/ name search). The videos behind the average are kept (sample).
// Pure helpers are exported for tests; nothing here touches the database.

import { cred, scoped } from "./keyring.ts";
import { readNiche, type NicheMix } from "./niches.ts";
const YT = "https://www.googleapis.com/youtube/v3";

export type ChannelRef = { kind: "id" | "handle" | "user" | "custom" | "video"; value: string };
export type Stars = { engagement: number; consistency: number; demographics: number };
export type ChannelFacts = {
  channelId: string; handle: string; title: string; url: string; country: string; thumbnail: string;
  subscribers: number; hiddenSubscribers: boolean; videoCount: number; totalViews: number;
  avgViews: number; engagementRate: number; sampled: number; uploads90d: number; lastUploadAt: string;
  emails: string[]; businessEmailHidden: boolean; stars: Stars; at: string;
  niche: string; subNiche: string; nicheMix: NicheMix[]; nicheAvoid: string; includesRecent: boolean;
  /** The videos behind the average, newest first; "high"/"low" = the one left out. */
  sample: SampleVideo[];
};
export type SampleVideo = { id: string; title: string; views: number; at: string; cut?: "high" | "low" };
export type Video = {
  id: string; views: number; likes: number; comments: number; secs: number; at: string; title: string; tags: string[];
  /** liveBroadcastContent: "none" once it's a normal video (also for a finished stream). */
  live: string;
  /** It was broadcast live (or premiered) — liveStreamingDetails.actualStartTime is set. */
  stream: boolean;
  /** Came from the channel's Videos tab (long videos only, YouTube's own split). */
  videosTab?: boolean;
};

export class YouTubeQuota extends Error {
  constructor() { super("Every YouTube key is out of quota for today"); }
}

/** Which channel a pasted link, handle or id points to. */
export function parseChannelRef(input: string): ChannelRef | null {
  const raw = String(input || "").trim();
  if (!raw) return null;
  if (/^UC[\w-]{22}$/.test(raw)) return { kind: "id", value: raw };
  if (/^@[\w.\-·]{2,100}$/.test(raw)) return { kind: "handle", value: raw.slice(1) };
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  if (host === "youtu.be") { const id = u.pathname.slice(1).split("/")[0]; return /^[\w-]{11}$/.test(id) ? { kind: "video", value: id } : null; }
  if (host !== "youtube.com") return null;
  const parts = u.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  if (!parts.length) { const v = u.searchParams.get("v"); return v && /^[\w-]{11}$/.test(v) ? { kind: "video", value: v } : null; }
  if (parts[0] === "watch") { const v = u.searchParams.get("v"); return v && /^[\w-]{11}$/.test(v) ? { kind: "video", value: v } : null; }
  if ((parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed") && /^[\w-]{11}$/.test(parts[1] || "")) return { kind: "video", value: parts[1] };
  if (parts[0].startsWith("@")) return { kind: "handle", value: parts[0].slice(1) };
  if (parts[0] === "channel" && /^UC[\w-]{22}$/.test(parts[1] || "")) return { kind: "id", value: parts[1] };
  if (parts[0] === "user" && parts[1]) return { kind: "user", value: parts[1] };
  if (parts[0] === "c" && parts[1]) return { kind: "custom", value: parts[1] };
  return null;
}

/** ISO 8601 duration ("PT1H2M3S") in seconds. */
export const seconds = (iso: string) => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || "");
  return m ? (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0) : 0;
};

/** Mean of the middle: with 4+ values the single highest and lowest are dropped. */
export function middleMean(values: number[]) {
  const v = values.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const mid = v.length >= 4 ? v.slice(1, -1) : v;
  return mid.length ? mid.reduce((s, x) => s + x, 0) / mid.length : 0;
}

/**
 * Average views + ER from a channel's latest videos:
 *   the latest 12 long videos that are 1 day+ old (any age with includeRecent),
 *   minus the single highest and lowest → the mean of the middle 10.
 * Long = from the Videos tab (YouTube already left out Shorts and streams), or,
 * from the plain uploads list, over 3 minutes and never broadcast live.
 * A Shorts-only channel falls back to its latest 12 settled videos of any length
 * (still no streams).
 */
export function averageOf(videos: Video[], now: Date, opts: { includeRecent?: boolean } = {}) {
  const settled = opts.includeRecent ? Infinity : now.getTime() - 86400000;
  const newest = [...videos].filter((v) => v.live === "none" && new Date(v.at).getTime() < settled).sort((a, b) => b.at.localeCompare(a.at));
  const notStream = (v: Video) => v.videosTab || !v.stream;
  let pick = newest.filter((v) => notStream(v) && (v.videosTab || v.secs > 180)).slice(0, 12);
  if (pick.length < 4) pick = newest.filter(notStream).slice(0, 12);
  const sorted = [...pick].sort((a, b) => a.views - b.views);
  const trim = sorted.length >= 4;
  const middle = trim ? sorted.slice(1, -1) : sorted;
  const views = middle.reduce((s, v) => s + v.views, 0);
  const low = trim ? sorted[0] : null;
  const high = trim ? sorted[sorted.length - 1] : null;
  return {
    avgViews: Math.round(middleMean(pick.map((v) => v.views))),
    engagementRate: views ? Math.round(((middle.reduce((s, v) => s + v.likes + v.comments, 0) / views) * 100) * 100) / 100 : 0,
    sampled: middle.length,
    sample: pick.map((v): SampleVideo => ({ id: v.id, title: v.title.slice(0, 160), views: v.views, at: v.at, ...(v === high ? { cut: "high" as const } : v === low ? { cut: "low" as const } : {}) })),
  };
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
/** Business emails written in a channel description (no image/file look-alikes). */
export const emailsIn = (text: string) =>
  Array.from(new Set((String(text || "").match(EMAIL) || []).map((e) => e.toLowerCase().replace(/[.,;:]+$/, ""))))
    .filter((e) => !/\.(png|jpe?g|gif|webp|svg)$/i.test(e) && !/^(noreply|no-reply)@/.test(e))
    .slice(0, 3);

const TIER1 = new Set(["US", "GB", "CA", "AU"]);
const TIER2 = new Set(["DE", "FR", "NL", "SE", "NO", "DK", "CH", "AT", "IE", "NZ", "BE", "FI", "LU"]);
const TIER3 = new Set(["ES", "IT", "PT", "PL", "CZ", "JP", "KR", "SG", "AE", "IL", "HK", "TW", "SA", "QA"]);

export function starsFor(f: { engagementRate: number; uploads90d: number; country: string; sampled: number }): Stars {
  const er = f.engagementRate;
  const engagement = !f.sampled ? 0 : er >= 6 ? 5 : er >= 4 ? 4 : er >= 2.5 ? 3 : er >= 1.2 ? 2 : 1;
  const u = f.uploads90d;
  const consistency = u >= 12 ? 5 : u >= 8 ? 4 : u >= 4 ? 3 : u >= 2 ? 2 : 1;
  const c = (f.country || "").toUpperCase();
  const demographics = !c ? 0 : TIER1.has(c) ? 5 : TIER2.has(c) ? 4 : TIER3.has(c) ? 3 : 2;
  return { engagement, consistency, demographics };
}

// ---- niche ------------------------------------------------------------------------
// Deep halal niches + sub-niches, each video judged on its own: see niches.ts.

/** The niche and sub-niche a channel's own content shows. Empty when nothing is clear. */
export function nicheOf(input: { topics: string[]; description: string; titles: string[]; tags: string[]; videos?: { title: string; tags?: string[] }[] }): { niche: string; subNiche: string; nicheMix: NicheMix[]; nicheAvoid: string } {
  const r = readNiche({ videos: input.videos || input.titles.map((title) => ({ title })), topics: input.topics, description: input.description });
  return { niche: r.niche, subNiche: r.subNiche, nicheMix: r.mix, nicheAvoid: r.avoid };
}

// ---- API ------------------------------------------------------------------------

// The work's own YouTube keys (keyring.ts): a member's own, or the owner's workspace key.
const keys = () => Array.from(new Set(`${cred("YOUTUBE_API_KEYS")},${cred("YOUTUBE_API_KEY")}`.split(/[\s,;]+/).map((k) => k.trim()).filter((k) => /^[\w-]{20,60}$/.test(k))));
export const youtubeConfigured = () => keys().length > 0;
const dead = new Set<string>();

// ---- the unit meter: every call is counted against the key owner's day ------------------------
// YouTube gives each project 10,000 units a day (search = 100, everything we use otherwise = 1). The
// meter keeps a running count per key owner in ai_budget (route "youtube" / "youtube@<member>") so the
// background work (hourly refresh, Match reading) stops BEFORE the key runs dry and leaves room for what
// you ask for yourself (Quick fill, Refresh). Counted in UTC days; YouTube resets at midnight Pacific, so
// the guard keeps a margin.
const COST: Record<string, number> = { search: 100 };
// deno-lint-ignore no-explicit-any
type MeterAdmin = { rpc: (fn: string, args: Record<string, unknown>) => any; from: (t: string) => any };
let meterAdmin: MeterAdmin | null = null;
const pending = new Map<string, number>();
export function useYoutubeMeter(a: MeterAdmin) { meterAdmin = a; }
/** Saves the units counted so far (called at the end of every request / run, and every 20 units). */
export async function flushYoutubeMeter() {
  if (!meterAdmin || !pending.size) return;
  const items = [...pending];
  pending.clear();
  for (const [route, n] of items) await Promise.resolve(meterAdmin.rpc("ai_budget_use", { p_route: route, p_units: n })).catch(() => null);
}
const count = (path: string) => {
  const route = scoped("youtube");
  const n = (pending.get(route) || 0) + (COST[path] ?? 1);
  pending.set(route, n);
  if (n >= 20) void flushYoutubeMeter();
};
const envNum = (k: string, d: number) => { const v = Number(typeof Deno !== "undefined" ? Deno.env.get(k) : ""); return Number.isFinite(v) && v > 0 ? v : d; };
/** Units the current key owner used today, and what their keys allow (10,000 per project). */
export async function youtubeUsage(): Promise<{ used: number; capacity: number; background: number }> {
  const route = scoped("youtube");
  let used = pending.get(route) || 0;
  if (meterAdmin) {
    const { data } = await meterAdmin.from("ai_budget").select("units").eq("route", route).eq("day", new Date().toISOString().slice(0, 10)).maybeSingle();
    used += Number(data?.units) || 0;
  }
  const capacity = Math.max(1, keys().length) * envNum("YT_DAILY_UNITS", 10_000);
  // Background work stops here; the rest is kept for what you do by hand.
  const background = Math.max(0, capacity - envNum("YT_KEEP_UNITS", 1_500));
  return { used, capacity, background };
}
/** May background work (refresh, Match reading) spend units now? */
export async function youtubeBackgroundOk(): Promise<boolean> {
  const u = await youtubeUsage();
  return u.used < u.background;
}

// deno-lint-ignore no-explicit-any
async function api(path: string, params: Record<string, string>): Promise<any> {
  for (const key of keys()) {
    if (dead.has(key)) continue;
    // The key travels in a header, never in the URL (URLs end up in logs).
    const q = new URLSearchParams(params);
    count(path);
    const res = await fetch(`${YT}/${path}?${q}`, { headers: { "X-Goog-Api-Key": key }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res) throw new Error("YouTube didn't answer — try again in a moment");
    if (res.status === 403 || res.status === 429) {
      const body = await res.text().catch(() => "");
      if (/quota|rateLimit|dailyLimit|keyInvalid|accessNotConfigured|forbidden/i.test(body)) { dead.add(key); continue; }
    }
    if (res.status === 400) {
      const body = await res.text().catch(() => "");
      if (/API key not valid|keyInvalid/i.test(body)) { dead.add(key); continue; }
      throw new Error("YouTube couldn't read that channel");
    }
    if (!res.ok) throw new Error(`YouTube answered ${res.status} — try again in a moment`);
    return res.json();
  }
  throw new YouTubeQuota();
}

async function channelIdFor(ref: ChannelRef): Promise<string | null> {
  if (ref.kind === "id") return ref.value;
  if (ref.kind === "handle") return (await api("channels", { part: "id", forHandle: `@${ref.value}` })).items?.[0]?.id || null;
  if (ref.kind === "user") return (await api("channels", { part: "id", forUsername: ref.value })).items?.[0]?.id || null;
  if (ref.kind === "video") return (await api("videos", { part: "snippet", id: ref.value })).items?.[0]?.snippet?.channelId || null;
  // /c/name: try it as a handle first (most /c/ names became handles), then one search.
  const asHandle = (await api("channels", { part: "id", forHandle: `@${ref.value}` })).items?.[0]?.id;
  if (asHandle) return asHandle;
  return (await api("search", { part: "snippet", type: "channel", q: ref.value, maxResults: "1" })).items?.[0]?.snippet?.channelId || null;
}

/** Everything the CRM knows how to use about one channel. Null when it can't be found. */
export async function channelFacts(input: string, now = new Date(), opts: { includeRecent?: boolean; knownId?: string } = {}): Promise<ChannelFacts | null> {
  const ref = parseChannelRef(input);
  if (!ref) return null;
  // A channel id we already know for this very link saves the lookup (1 unit, 100 for a /c/ name search).
  const id = opts.knownId && /^UC[\w-]{22}$/.test(opts.knownId) ? opts.knownId : await channelIdFor(ref);
  if (!id) return null;
  const ch = (await api("channels", { part: "snippet,statistics,contentDetails,brandingSettings,topicDetails", id })).items?.[0];
  if (!ch) return null;
  const uploads = ch.contentDetails?.relatedPlaylists?.uploads || "";
  // The channel's "Videos" tab as its own playlist (UULF…): long videos only —
  // no Shorts and no past live streams. The plain uploads list (UU…) mixes all
  // three, and a finished stream looks like a normal video there.
  const longList = /^UC[\w-]{22}$/.test(id) ? `UULF${id.slice(2)}` : "";
  const listed = async (playlistId: string) => {
    const got = await api("playlistItems", { part: "contentDetails", playlistId, maxResults: "40" });
    return (got.items || []).map((i: { contentDetails?: { videoId?: string } }) => i.contentDetails?.videoId).filter(Boolean).slice(0, 40) as string[];
  };
  const read = async (ids: string[]) => {
    const out: Video[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const got = await api("videos", { part: "statistics,contentDetails,snippet,liveStreamingDetails", id: ids.slice(i, i + 50).join(",") });
      for (const v of got.items || []) out.push({ id: String(v.id || ""), views: Number(v.statistics?.viewCount || 0), likes: Number(v.statistics?.likeCount || 0), comments: Number(v.statistics?.commentCount || 0), secs: seconds(v.contentDetails?.duration || ""), at: v.snippet?.publishedAt || "", live: v.snippet?.liveBroadcastContent || "none", stream: !!v.liveStreamingDetails?.actualStartTime, title: String(v.snippet?.title || ""), tags: Array.isArray(v.snippet?.tags) ? v.snippet.tags.map(String) : [] });
    }
    return out;
  };
  // The Videos tab first; the full uploads list only when it is missing or too
  // thin (a Shorts-only channel), and then streams are filtered out by hand.
  const longIds = longList ? await listed(longList).catch(() => []) : [];
  let videos: Video[] = longIds.length ? (await read(longIds)).map((v) => ({ ...v, videosTab: true })) : [];
  let avg = averageOf(videos, now, opts);
  if (avg.sampled < 4 && uploads) {
    const all = await read(await listed(uploads).catch(() => []));
    const avgAll = averageOf(all, now, opts);
    if (avgAll.sampled > avg.sampled) { videos = all; avg = avgAll; }
  }
  videos.sort((a, b) => b.at.localeCompare(a.at));
  const engagementRate = avg.engagementRate;
  const uploads90d = videos.filter((v) => new Date(v.at).getTime() > now.getTime() - 90 * 86400000).length;
  const description = String(ch.snippet?.description || "");
  const country = String(ch.snippet?.country || ch.brandingSettings?.channel?.country || "").toUpperCase().slice(0, 2);
  const handle = String(ch.snippet?.customUrl || "").replace(/^@/, "");
  const emails = emailsIn(description);
  const facts = {
    channelId: id, handle, title: String(ch.snippet?.title || "").slice(0, 200), url: handle ? `https://www.youtube.com/@${handle}` : `https://www.youtube.com/channel/${id}`,
    country, thumbnail: String(ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url || ""),
    subscribers: ch.statistics?.hiddenSubscriberCount ? 0 : Number(ch.statistics?.subscriberCount || 0), hiddenSubscribers: !!ch.statistics?.hiddenSubscriberCount,
    videoCount: Number(ch.statistics?.videoCount || 0), totalViews: Number(ch.statistics?.viewCount || 0),
    avgViews: avg.avgViews, engagementRate, sampled: avg.sampled, sample: avg.sample, uploads90d, lastUploadAt: videos[0]?.at || "",
    emails, businessEmailHidden: !emails.length, at: now.toISOString(), includesRecent: !!opts.includeRecent,
    ...nicheOf({ topics: [...(ch.topicDetails?.topicCategories || [])].map(String), description, titles: videos.map((v) => v.title), tags: videos.flatMap((v) => v.tags), videos: videos.map((v) => ({ title: v.title, tags: v.tags })) }),
  };
  return { ...facts, stars: starsFor(facts) };
}

// ---- reading a channel's videos (brand-match) ------------------------------------

/** `channel`: the channel that posted it — a video found on the web counts for a creator only when it's theirs. */
export type FullVideo = { id: string; title: string; description: string; tags: string[]; at: string; secs: number; views: number; paid: boolean; live: string; stream: boolean; channel: string };

/**
 * The channel id already stored for a creator, when it still belongs to the link on file (the same
 * @handle, or the id itself) — so a refresh never looks the channel up again. "" when unsure.
 */
export function knownChannelId(link: string, stored: { channel_id?: unknown; handle?: unknown; url?: unknown } | null | undefined): string {
  const id = typeof stored?.channel_id === "string" && /^UC[\w-]{22}$/.test(stored.channel_id) ? stored.channel_id : "";
  if (!id) return "";
  const ref = parseChannelRef(link);
  if (!ref) return "";
  if (ref.kind === "id") return ref.value === id ? id : "";
  const handle = String(stored?.handle || "").replace(/^@/, "").toLowerCase();
  if ((ref.kind === "handle" || ref.kind === "custom") && handle && ref.value.toLowerCase() === handle) return id;
  // The same URL as last time (a /c/ or /user/ link that resolved to this id before).
  const norm = (u: unknown) => String(u || "").toLowerCase().replace(/^https?:\/\/(www\.|m\.)?/, "").replace(/\/+$/, "");
  return norm(stored?.url) && norm(stored?.url) === norm(link) ? id : "";
}

/** The channel id behind a link / handle / id (1 unit, 0 for a plain id). */
export async function channelIdOf(input: string): Promise<string | null> {
  const ref = parseChannelRef(input);
  return ref ? await channelIdFor(ref) : null;
}

/** One page (50) of a channel's uploads, newest first: ids + publish dates. 1 unit. */
export async function uploadsPage(channelId: string, pageToken = ""): Promise<{ items: { id: string; at: string }[]; next: string }> {
  if (!/^UC[\w-]{22}$/.test(channelId)) return { items: [], next: "" };
  const got = await api("playlistItems", { part: "contentDetails", playlistId: `UU${channelId.slice(2)}`, maxResults: "50", ...(pageToken ? { pageToken } : {}) });
  const items = (got.items || []).map((i: { contentDetails?: { videoId?: string; videoPublishedAt?: string } }) => ({ id: String(i.contentDetails?.videoId || ""), at: String(i.contentDetails?.videoPublishedAt || "") })).filter((x: { id: string }) => /^[\w-]{11}$/.test(x.id));
  return { items, next: typeof got.nextPageToken === "string" ? got.nextPageToken : "" };
}

/** Full details of up to 50 videos per unit: description, tags, YouTube's paid-promotion label. */
export async function videoDetails(ids: string[]): Promise<FullVideo[]> {
  const out: FullVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const got = await api("videos", { part: "snippet,contentDetails,statistics,liveStreamingDetails,paidProductPlacementDetails", id: ids.slice(i, i + 50).join(",") });
    for (const v of got.items || []) out.push({
      id: String(v.id || ""), title: String(v.snippet?.title || "").slice(0, 300), description: String(v.snippet?.description || "").slice(0, 6000),
      tags: Array.isArray(v.snippet?.tags) ? v.snippet.tags.map(String).slice(0, 40) : [], at: String(v.snippet?.publishedAt || ""),
      secs: seconds(v.contentDetails?.duration || ""), views: Number(v.statistics?.viewCount || 0),
      paid: v.paidProductPlacementDetails?.hasPaidProductPlacement === true, live: String(v.snippet?.liveBroadcastContent || "none"), stream: !!v.liveStreamingDetails?.actualStartTime,
      channel: String(v.snippet?.channelId || ""),
    });
  }
  return out;
}

// ---- a creator's other channels (youtube-sync "channels") --------------------------

export type LightChannel = {
  id: string; title: string; handle: string; description: string; thumbnail: string; country: string;
  subscribers: number; hiddenSubscribers: boolean; videoCount: number; totalViews: number; publishedAt: string;
};
// deno-lint-ignore no-explicit-any
const lightOf = (ch: any): LightChannel => {
  const handle = String(ch.snippet?.customUrl || "").replace(/^@/, "");
  return {
    id: String(ch.id || ""), title: String(ch.snippet?.title || "").slice(0, 200), handle, description: String(ch.snippet?.description || "").slice(0, 5000),
    thumbnail: String(ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url || ""),
    country: String(ch.snippet?.country || "").toUpperCase().slice(0, 2),
    subscribers: ch.statistics?.hiddenSubscriberCount ? 0 : Number(ch.statistics?.subscriberCount || 0), hiddenSubscribers: !!ch.statistics?.hiddenSubscriberCount,
    videoCount: Number(ch.statistics?.videoCount || 0), totalViews: Number(ch.statistics?.viewCount || 0), publishedAt: String(ch.snippet?.publishedAt || ""),
  };
};

/** Title, description, numbers of up to 50 channels in ONE unit. */
export async function channelsLight(ids: string[]): Promise<LightChannel[]> {
  const ok = [...new Set(ids.filter((id) => /^UC[\w-]{22}$/.test(id)))].slice(0, 50);
  if (!ok.length) return [];
  const got = await api("channels", { part: "snippet,statistics", id: ok.join(","), maxResults: "50" });
  return (got.items || []).map(lightOf);
}

/** The channels a channel features on its home page (1 unit). Featured ≠ theirs — friends get featured too. */
export async function featuredChannels(id: string): Promise<string[]> {
  if (!/^UC[\w-]{22}$/.test(id)) return [];
  const got = await api("channelSections", { part: "contentDetails,snippet", channelId: id });
  const out: string[] = [];
  for (const s of got.items || []) if (/multiple_?channels/i.test(String(s.snippet?.type || ""))) for (const c of s.contentDetails?.channels || []) if (/^UC[\w-]{22}$/.test(String(c))) out.push(String(c));
  return [...new Set(out)].slice(0, 40);
}

/** Newest upload's date and how many of the last 50 uploads are from the last 90 days (1 unit). */
export async function uploadPulse(id: string, now = new Date()): Promise<{ lastUploadAt: string; uploads90d: number }> {
  const page = await uploadsPage(id).catch(() => ({ items: [] as { id: string; at: string }[], next: "" }));
  const dates = page.items.map((i) => i.at).filter(Boolean).sort().reverse();
  return { lastUploadAt: dates[0] || "", uploads90d: dates.filter((d) => new Date(d).getTime() > now.getTime() - 90 * 86400000).length };
}
