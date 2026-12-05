import type { AudienceSnapshot, CreatorAudience, ManualAudience } from "../types";
import { COUNTRIES, findCountry } from "./countries.ts";

// Who watches an influencer — three sources, one answer:
//   manual   = numbers you typed or edited (Audience & proof → Enter numbers / Edit). Yours win.
//   verified = read from a media kit or stats screenshot they sent (gmail-sync).
//   claimed  = only said in an email: shown, never used.
// While your numbers are on file a newer kit doesn't replace them: it waits for your yes or no (profile strip,
// popup, Needs attention). No = never asked again for that kit. "Check emails" or "Add file" = you want their
// numbers: the next kit found (or one you said no to) replaces yours without asking — and "Bring mine back"
// undoes it. Pure functions: every change returns a new audience object the app saves.

export const AGE_BUCKETS = ["13–17", "18–24", "25–34", "35–44", "45–54", "55–64", "65+"] as const;
export const FOLLOWER_PLATFORMS = ["YouTube", "TikTok", "Instagram", "Twitch", "X", "Facebook", "Kick", "Snapchat", "Threads", "Pinterest", "LinkedIn"] as const;
const LIST_MAX = 40;
const APPLY_NEXT_DAYS = 14;

export type AudienceDraft = Omit<AudienceSnapshot, "at"> & { at?: string };
export const emptyAudience = (): AudienceDraft => ({ top_countries: [], age_ranges: [], gender_female_pct: 0, avg_views: 0, followers: [], engagement_rate: 0 });

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? round2(Math.min(100, Math.max(0, n))) : 0; };
const count = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.round(Math.min(1e11, Math.max(0, n))) : 0; };
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\p{Cc}<>]/gu, "").trim().slice(0, max) : "");

/** Same order every time: "18-24", "18 – 24", "18 to 24" → "18–24"; "65 +" → "65+". */
export const ageLabel = (raw: string) => {
  const s = raw.replace(/\s+/g, " ").trim();
  const span = s.match(/^(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})$/i);
  if (span) return `${Number(span[1])}–${Number(span[2])}`;
  const plus = s.match(/^(\d{1,2})\s*\+$/);
  return plus ? `${Number(plus[1])}+` : s.slice(0, 12);
};
const ageStart = (label: string) => Number(label.match(/\d+/)?.[0] ?? 999);

/**
 * What gets saved: empty rows dropped, shares clamped to 0–100 (2 decimals, never "tidied"), one row per country
 * and age, countries by size, ages youngest first. The app never stores HTML or control characters here.
 */
export function cleanAudience(d: AudienceDraft): AudienceDraft {
  const countries = new Map<string, number>();
  for (const c of d.top_countries || []) {
    const name = str(findCountry(c.country)?.name || c.country, 60);
    const p = pct(c.pct);
    if (name && p > 0) countries.set(name, round2(Math.min(100, (countries.get(name) || 0) + p)));
  }
  const ages = new Map<string, number>();
  for (const a of d.age_ranges || []) {
    const label = ageLabel(str(a.range, 20));
    const p = pct(a.pct);
    if (label && p > 0) ages.set(label, round2(Math.min(100, (ages.get(label) || 0) + p)));
  }
  const followers = new Map<string, number>();
  for (const f of d.followers || []) {
    const name = str(f.platform, 30);
    const n = count(f.count);
    if (name && n > 0) followers.set(name, n);
  }
  const female = pct(d.gender_female_pct);
  const male = d.gender_male_pct === undefined ? undefined : pct(d.gender_male_pct);
  return {
    top_countries: [...countries].map(([country, p]) => ({ country, pct: p })).sort((a, b) => b.pct - a.pct).slice(0, 8),
    age_ranges: [...ages].map(([range, p]) => ({ range, pct: p })).sort((a, b) => ageStart(a.range) - ageStart(b.range)).slice(0, 8),
    gender_female_pct: female,
    ...(male !== undefined && male > 0 && female > 0 && round2(female + male) !== 100 ? { gender_male_pct: male } : {}),
    avg_views: count(d.avg_views),
    followers: [...followers].map(([platform, n]) => ({ platform, count: n })).slice(0, 10),
    engagement_rate: pct(d.engagement_rate),
  };
}

export const hasNumbers = (s: Partial<AudienceDraft> | null | undefined) =>
  !!s && ((s.top_countries?.length || 0) > 0 || (s.age_ranges?.length || 0) > 0 || (s.gender_female_pct || 0) > 0 || (s.avg_views || 0) > 0 || (s.followers?.length || 0) > 0 || (s.engagement_rate || 0) > 0);

export const shareTotal = (rows: { pct: number }[]) => round2(rows.reduce((s, r) => s + (Number(r.pct) || 0), 0));

/** The audience the CRM uses (Match, pitch, media kit): yours, else their verified kit. Their words never. */
export function currentAudience(a: CreatorAudience | undefined | null): { snap: AudienceSnapshot; source: "manual" | "verified" } | null {
  if (a?.manual && hasNumbers(a.manual)) return { snap: a.manual, source: "manual" };
  if (a?.verified && hasNumbers(a.verified)) return { snap: a.verified, source: "verified" };
  return null;
}

/** One id per reading: the file it came from, else when it was read. */
export const readingKey = (s: Pick<AudienceSnapshot, "file_id" | "at"> | undefined | null) => (s ? (s.file_id ? `f:${s.file_id}` : `t:${s.at || ""}`) : "");
const add = (list: string[] | undefined, key: string) => (key ? [...(list || []).filter((k) => k !== key), key].slice(-LIST_MAX) : list || []);
const drop = (list: string[] | undefined, key: string) => (list || []).filter((k) => k !== key);

const sameNumbers = (a: AudienceDraft, b: AudienceDraft) => JSON.stringify(cleanAudience(a)) === JSON.stringify(cleanAudience(b));

export type Review = { snap: AudienceSnapshot; key: string; declined: boolean };
/**
 * A kit that arrived after you set your own numbers and that you haven't decided on — `declined` when you said no
 * (then it isn't asked again; it can still be brought in from the profile). Null when there's nothing to decide.
 */
export function reviewOf(a: CreatorAudience | undefined | null): Review | null {
  const v = a?.verified;
  if (!a?.manual || !v || !hasNumbers(v)) return null;
  const key = readingKey(v);
  if ((a.seen || []).includes(key) || sameNumbers(v, a.manual)) return null;
  return { snap: v, key, declined: (a.declined || []).includes(key) };
}
/** Still waiting for a yes or no (not declined, not about to be applied by your Check emails / Add file). */
export const askOf = (a: CreatorAudience | undefined | null) => {
  const r = reviewOf(a);
  return r && !r.declined && !applyNextLive(a) ? r : null;
};

const nowIso = () => new Date().toISOString();
const seenNow = (a: CreatorAudience) => [readingKey(a.verified), readingKey(a.claimed)].filter((k) => k && k !== "t:").reduce((l, k) => add(l, k), a.seen || []);

/** Save your numbers. The kits on file now count as seen: only a newer one asks. */
export function saveManual(a: CreatorAudience, draft: AudienceDraft, basedOn: ManualAudience["based_on"] = "", at = nowIso()): CreatorAudience {
  const { apply_next: _skip, ...rest } = a;
  return { ...rest, manual: { ...cleanAudience(draft), at, based_on: basedOn || "" }, seen: seenNow(a) };
}
/** Yes: their kit replaces your numbers (kept for "Bring mine back"). */
export function approveKit(a: CreatorAudience, at = nowIso()): CreatorAudience {
  const r = reviewOf(a);
  if (!r || !a.manual) return a;
  const { manual, apply_next: _skip, ...rest } = a;
  return { ...rest, replaced: { ...manual, replaced_at: at }, seen: add(a.seen, r.key), declined: drop(a.declined, r.key) };
}
/** No: keep yours, never ask about this kit again. */
export function declineKit(a: CreatorAudience): CreatorAudience {
  const r = reviewOf(a);
  return r ? { ...a, declined: add(a.declined, r.key) } : a;
}
/** Your numbers back, as they were. */
export function restoreMine(a: CreatorAudience): CreatorAudience {
  if (!a.replaced) return a;
  const { replaced, ...rest } = a;
  const { replaced_at: _at, ...mine } = replaced;
  return { ...rest, manual: mine, seen: seenNow(a) };
}
/** Stop using your numbers (their kit shows again); undo-able with restoreMine. */
export function removeMine(a: CreatorAudience, at = nowIso()): CreatorAudience {
  if (!a.manual) return a;
  const { manual, ...rest } = a;
  return { ...rest, replaced: { ...manual, replaced_at: at } };
}
/** "Check emails" / "Add file": you want their numbers — the next kit found replaces yours without asking. */
export const wantTheirs = (a: CreatorAudience, at = nowIso()): CreatorAudience => (a.manual ? { ...a, apply_next: at } : a);
export function applyNextLive(a: CreatorAudience | undefined | null, now = Date.now()) {
  const t = a?.apply_next ? Date.parse(a.apply_next) : NaN;
  return Number.isFinite(t) && now - t < APPLY_NEXT_DAYS * 86400000;
}
/** After Check emails / Add file: a kit you haven't made yours (new, or one you said no to) replaces your numbers. */
export function autoApply(a: CreatorAudience, now = Date.now()): CreatorAudience | null {
  if (!a.manual || !applyNextLive(a, now) || !reviewOf(a)) return null;
  return approveKit(a, new Date(now).toISOString());
}

/** Side by side for the yes/no: only what differs, the biggest things first. */
export function compareAudience(mine: AudienceDraft, theirs: AudienceDraft): { label: string; mine: string; theirs: string }[] {
  const out: { label: string; mine: string; theirs: string }[] = [];
  const n = (v: number) => (v >= 1e6 ? `${round2(v / 1e6)}M` : v >= 1e3 ? `${round2(v / 1e3)}K` : String(v));
  const p = (v: number) => `${round2(v)}%`;
  const push = (label: string, a: string, b: string) => { if (a !== b) out.push({ label, mine: a || "—", theirs: b || "—" }); };
  const top = (s: AudienceDraft) => (s.top_countries[0] ? `${s.top_countries[0].country} ${p(s.top_countries[0].pct)}` : "");
  const age = (s: AudienceDraft) => { const best = [...s.age_ranges].sort((x, y) => y.pct - x.pct)[0]; return best ? `${best.range} ${p(best.pct)}` : ""; };
  push("Top country", top(mine), top(theirs));
  push("Avg views", mine.avg_views ? n(mine.avg_views) : "", theirs.avg_views ? n(theirs.avg_views) : "");
  push("Engagement", mine.engagement_rate ? p(mine.engagement_rate) : "", theirs.engagement_rate ? p(theirs.engagement_rate) : "");
  push("Female", mine.gender_female_pct ? p(mine.gender_female_pct) : "", theirs.gender_female_pct ? p(theirs.gender_female_pct) : "");
  push("Biggest age group", age(mine), age(theirs));
  push("Countries listed", mine.top_countries.length ? String(mine.top_countries.length) : "", theirs.top_countries.length ? String(theirs.top_countries.length) : "");
  return out;
}

// ---- paste: numbers copied from YouTube Studio, TikTok / Instagram insights or a media kit ----------------------

const NUM = String.raw`(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d+)?)\s*([kKmMbB])?`;
const PCT = String.raw`(\d{1,3}(?:[.,]\d+)?)`;
/** "1.2M" → 1200000, "45,300" → 45300, "4,5" (a decimal comma) → 4.5. */
export function readNumber(raw: string, unit = ""): number {
  let s = raw.replace(/\s/g, "");
  if (/^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(s) && !unit) s = s.replace(/[.,]/g, "");
  else s = s.replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  const m = { k: 1e3, m: 1e6, b: 1e9 }[unit.toLowerCase()] || 1;
  return Math.round(n * m * 100) / 100;
}
const PLATFORM_WORDS: [string, RegExp][] = [["YouTube", /youtube|\byt\b/i], ["TikTok", /tik\s?tok/i], ["Instagram", /instagram|\big\b|insta\b/i], ["Twitch", /twitch/i], ["X", /twitter|\bx\b/i], ["Facebook", /facebook|\bfb\b/i], ["Kick", /\bkick\b/i], ["Snapchat", /snap/i], ["Threads", /threads/i], ["Pinterest", /pinterest/i], ["LinkedIn", /linkedin/i]];
const countryIn = (label: string) => {
  const t = label.replace(/^[\s\d.•·*\-–—)]+/, "").replace(/[:\s]+$/, "").trim();
  if (!t || t.length > 40) return undefined;
  return findCountry(t) || (t.length === 2 ? COUNTRIES.find((c) => c.code === t.toUpperCase()) : undefined);
};

export type PasteResult = { draft: AudienceDraft; found: { countries: number; ages: number; gender: boolean; views: boolean; engagement: boolean; followers: number } };
/**
 * Turns pasted text into audience numbers. Works line by line and also when a label and its % sit on separate lines
 * (how YouTube Studio copies). Only what it is sure of is filled; everything else is left as it was.
 */
export function parseAudience(text: string): PasteResult {
  const draft = emptyAudience();
  const lines = text.replace(/\r/g, "").split(/\n|\s*[·•|]\s*|(?<=%)\s*(?:[,;]\s*|\s+(?=[A-Za-z]))/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 400);
  let label = "";
  let gender = false;
  for (const line of lines) {
    const pctMatch = line.match(new RegExp(String.raw`^(.*?)[\s:=\-–—]*${PCT}\s*%`));
    const head = pctMatch ? pctMatch[1].trim() : "";
    const value = pctMatch ? Number(pctMatch[2].replace(",", ".")) : NaN;
    const name = head || (pctMatch ? label : "");
    if (pctMatch && name && value >= 0 && value <= 100) {
      const lower = name.toLowerCase();
      const age = name.match(/(\d{2})\s*(?:-|–|—|to)\s*(\d{2})|(\d{2})\s*\+/);
      if (/engagement|\ber\b/.test(lower)) draft.engagement_rate = value;
      else if (/female|women|woman|weiblich|femme|mujer/.test(lower)) { draft.gender_female_pct = value; gender = true; }
      else if (/\bmale\b|\bmen\b|\bman\b|männlich|homme|hombre/.test(lower)) { draft.gender_male_pct = value; gender = true; }
      else if (age) draft.age_ranges.push({ range: ageLabel(age[0]), pct: value });
      else { const c = countryIn(name); if (c) draft.top_countries.push({ country: c.name, pct: value }); }
      label = "";
      continue;
    }
    const big = line.match(new RegExp(String.raw`^(.*?)[\s:=\-–—]*${NUM}\s*([a-z ]*)$`, "i"));
    const words = (big ? `${big[1]} ${big[4] || ""}` : line).toLowerCase();
    if (big && /view/.test(words) && /avg|average|per video|typical|median|ø/.test(words) && !/duration|time|length|%/.test(words)) { draft.avg_views = readNumber(big[2], big[3]); label = ""; continue; }
    if (big && /subscriber|follower|fans|abonnent/.test(words)) {
      const platform = PLATFORM_WORDS.find(([, re]) => re.test(words))?.[0] || (/subscriber|abonnent/.test(words) ? "YouTube" : "");
      if (platform) { draft.followers = [...draft.followers.filter((f) => f.platform !== platform), { platform, count: readNumber(big[2], big[3]) }]; label = ""; continue; }
    }
    // A line with only a label ("United States", "18-24", "Female"): its % is on the next line.
    label = /\d{3,}/.test(line) && !/\d{2}\s*(?:-|–|—|to)\s*\d{2}|\d{2}\s*\+/.test(line) ? "" : line;
  }
  // Female only → male follows; male only → female follows.
  if (gender && !draft.gender_female_pct && draft.gender_male_pct) { draft.gender_female_pct = round2(100 - draft.gender_male_pct); delete draft.gender_male_pct; }
  if (draft.gender_female_pct && draft.gender_male_pct && round2(draft.gender_female_pct + draft.gender_male_pct) === 100) delete draft.gender_male_pct;
  const clean = cleanAudience(draft);
  return { draft: clean, found: { countries: clean.top_countries.length, ages: clean.age_ranges.length, gender: clean.gender_female_pct > 0, views: clean.avg_views > 0, engagement: clean.engagement_rate > 0, followers: clean.followers.length } };
}

/** Pasted numbers on top of what's in the editor: only the parts the paste had replace yours. */
export function mergePaste(base: AudienceDraft, got: PasteResult): AudienceDraft {
  const f = got.found;
  return {
    ...base,
    top_countries: f.countries ? got.draft.top_countries : base.top_countries,
    age_ranges: f.ages ? got.draft.age_ranges : base.age_ranges,
    gender_female_pct: f.gender ? got.draft.gender_female_pct : base.gender_female_pct,
    ...(f.gender ? { gender_male_pct: got.draft.gender_male_pct } : {}),
    avg_views: f.views ? got.draft.avg_views : base.avg_views,
    engagement_rate: f.engagement ? got.draft.engagement_rate : base.engagement_rate,
    followers: f.followers ? [...base.followers.filter((x) => !got.draft.followers.some((y) => y.platform === x.platform)), ...got.draft.followers] : base.followers,
  };
}
export const pasteSummary = (f: PasteResult["found"]) => {
  const parts = [f.countries && `${f.countries} ${f.countries === 1 ? "country" : "countries"}`, f.ages && `${f.ages} age ${f.ages === 1 ? "group" : "groups"}`, f.gender && "gender", f.views && "avg views", f.engagement && "engagement", f.followers && `${f.followers} follower ${f.followers === 1 ? "count" : "counts"}`].filter(Boolean);
  return parts.length ? `Filled ${parts.join(", ")}` : "";
};
