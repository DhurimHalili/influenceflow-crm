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

// Age groups as printed in any language: "13–17 anos", "18 à 24 ans", "25-34 Jahre", "65 anos ou mais", "65 y más",
// "65 et plus", "über 65", "65 lat i więcej", "65 and over", "65+ years". Years words are dropped; "or more" words mean +.
const YEARS = String.raw`(?:years?(?:\s+old)?|yrs?|y\.?o\.?|anos|años|ans|jahre|anni|lat|jaar|år|yaş|let|éves|ani|vuotta|роки|лет|歳|세|岁)`;
const SPAN_WORD = String.raw`(?:-|–|—|to|a|à|bis|até|hasta|al|do|tot|till|ile|до)`;
const MORE = /\+|\b(?:and|or)\s+(?:over|older|above|up|more)\b|\bou\s+mais\b|\bo\s+más\b|\by\s+más\b|\bet\s+plus\b|\bou\s+plus\b|\bund\s+(?:älter|mehr|darüber)\b|\be\s+oltre\b|\bo\s+più\b|\bi\s+więcej\b|\bi\s+starsi\b|\ben\s+ouder\b|\boch\s+äldre\b|\bve\s+üzeri\b|\bи\s+старше\b|\bі\s+старше\b|以上|이상|\bplus\b|\bmais\b|\bmás\b|\bover\b/iu;
const MORE_BEFORE = /^(?:over|above|über|ab|plus\s+de|mais\s+de|más\s+de|oltre|powyżej|boven|över|старше)\s+(\d{2})$/iu;
const ageParts = (raw: string): string | null => {
  const s = raw.replace(/\s+/g, " ").trim();
  if (!s || s.length > 40) return null;
  const bare = s.replace(new RegExp(String.raw`\s*(?<!\p{L})${YEARS}\.?(?![\p{Script=Latin}\p{Script=Cyrillic}])\s*`, "giu"), " ").replace(/\s+/g, " ").trim();
  const span = bare.match(new RegExp(String.raw`^(\d{1,2})\s*${SPAN_WORD}\s*(\d{1,2})$`, "iu"));
  if (span && Number(span[1]) < Number(span[2])) return `${Number(span[1])}–${Number(span[2])}`;
  const before = bare.match(MORE_BEFORE);
  if (before) return `${Number(before[1])}+`;
  const one = bare.match(/^(\d{2})\s*(.*)$/u);
  if (one && Number(one[1]) >= 13 && MORE.test(one[2] || "") && one[2].replace(MORE, "").replace(/[\s.,]/g, "") === "") return `${Number(one[1])}+`;
  return null;
};
/** Same order every time: "18-24", "18 – 24", "18 to 24", "18–24 anos" → "18–24"; "65 +", "65 anos ou mais" → "65+". */
export const ageLabel = (raw: string) => ageParts(raw) || raw.replace(/\s+/g, " ").trim().slice(0, 12);
/** An age group in any language, or null when the words aren't one. */
export const ageOf = (raw: string) => ageParts(raw);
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

// ---- several screenshots, one audience ---------------------------------------------------------------------------
/** How far apart two readings may be and still describe one audience (YouTube Studio: ages, gender, countries…). */
export const READING_JOIN_DAYS = 45;
type Reading = { at?: string; file_id?: string; top_countries?: unknown[]; age_ranges?: unknown[]; gender_female_pct?: number; gender_male_pct?: number; avg_views?: number; followers?: unknown[]; engagement_rate?: number; files?: string[]; filename?: string };
/**
 * A creator often sends their stats as several screenshots — one for ages, one for gender, one for countries.
 * Each one read alone would replace the one before. A newer reading keeps what it shows and takes the rest from the
 * reading before it when that one is at most 45 days older. Never mixes in anything older, never invents a number.
 */
export function joinReadings<T extends Reading>(prev: Reading | null | undefined, next: T): T {
  if (!prev || !prev.at || !next.at || (prev.file_id && prev.file_id === next.file_id)) return next;
  const gap = Date.parse(next.at) - Date.parse(prev.at);
  if (!Number.isFinite(gap) || gap < 0 || gap > READING_JOIN_DAYS * 86400000) return next;
  const has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : Number(v) > 0);
  const out: Reading & Record<string, unknown> = { ...next };
  let took = false;
  for (const k of ["top_countries", "age_ranges", "avg_views", "followers", "engagement_rate"] as const) if (!has(next[k]) && has(prev[k])) { out[k] = prev[k] as never; took = true; }
  if (!has(next.gender_female_pct) && has(prev.gender_female_pct)) { out.gender_female_pct = prev.gender_female_pct; out.gender_male_pct = prev.gender_male_pct; took = true; }
  if (!took) return next;
  const names = [...(prev.files || (prev.filename ? [prev.filename] : [])), next.filename || ""].filter(Boolean) as string[];
  return { ...out, files: [...new Set(names)].slice(-8) } as T;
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

// The words YouTube Studio, TikTok and Instagram print, in the languages creators send them in.
const ENGAGEMENT = /engagement|\ber\b|engajamento|interacci[oó]n|interação|coinvolgimento|interakcj|betrokkenheid|etkileşim|вовлеч/u;
const FEMALE = /female|wom[ae]n|feminin|femenin|féminin|femme|mujer|weiblich|frauen?\b|femminil|donn[ae]|kobiet|vrouw|kvinn|kadın|женск|女性|여성/u;
const MALE = /\bmale\b|\bm[ae]n\b|masculin|homme|hombre|männlich|männer|maschil|uomin|mężczy|\bmannen\b|\bman\b|\bmän\b|erkek|мужск|男性|남성/u;
const VIEWS = /view|visualiza|aufruf|\bvues\b|visualizzazion|wyświetle|weergave|görüntüleme|просмотр/u;
const AVERAGE = /avg|average|per video|typical|median|ø|média|media|medio|promedio|durchschn|moyenne|średni|gemiddeld|ortalama|средн/u;
const DURATION = /duration|time|length|duração|duración|dauer|durée|durata|tempo|tiempo|zeit|temps|czas|duur|süre|%/u;
const SUBSCRIBERS = /subscriber|abonnent|abonnés|inscritos|suscriptor|iscritti|subskryb|abonne|подписчик/u;
const FOLLOWERS = new RegExp(`${SUBSCRIBERS.source}|follower|fans|seguidores|obserwuj|volgers|takipçi`, "u");

export type PasteResult = { draft: AudienceDraft; found: { countries: number; ages: number; gender: boolean; views: boolean; engagement: boolean; followers: number } };
/**
 * Turns pasted text into audience numbers. Works line by line and also when a label and its % sit on separate lines
 * (how YouTube Studio copies). Only what it is sure of is filled; everything else is left as it was.
 */
export function parseAudience(text: string): PasteResult {
  const draft = emptyAudience();
  const lines = text.replace(/\r/g, "").split(/\n|\s*[·•|]\s*|(?<=%)\s*(?:[,;]\s*|\s+(?=\p{L}))/u).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 400);
  let label = "";
  let gender = false;
  for (const line of lines) {
    const pctMatch = line.match(new RegExp(String.raw`^(.*?)[\s:=\-–—]*${PCT}\s*%`));
    const head = pctMatch ? pctMatch[1].trim() : "";
    const value = pctMatch ? Number(pctMatch[2].replace(",", ".")) : NaN;
    const name = head || (pctMatch ? label : "");
    if (pctMatch && name && value >= 0 && value <= 100) {
      // "Estados Unidos 322 116 14,6%": the label is the words before the numbers of other columns.
      const words = name.replace(/^[\s☐☑✓✔□■▢-]+/u, "").replace(/(?:\s+[\d.,:]+)+$/u, "").trim();
      const lower = words.toLowerCase();
      const age = ageOf(words) || ageOf(lower.replace(/^(?:age|idade|edad|âge|alter|età|wiek)\s*/u, ""));
      if (ENGAGEMENT.test(lower)) draft.engagement_rate = value;
      else if (FEMALE.test(lower)) { draft.gender_female_pct = value; gender = true; }
      else if (MALE.test(lower)) { draft.gender_male_pct = value; gender = true; }
      else if (age) draft.age_ranges.push({ range: age, pct: value });
      else { const c = countryIn(words); if (c) draft.top_countries.push({ country: c.name, pct: value }); }
      label = "";
      continue;
    }
    const big = line.match(new RegExp(String.raw`^(.*?)[\s:=\-–—]*${NUM}\s*([a-z ]*)$`, "i"));
    const words = (big ? `${big[1]} ${big[4] || ""}` : line).toLowerCase();
    if (big && VIEWS.test(words) && AVERAGE.test(words) && !DURATION.test(words)) { draft.avg_views = readNumber(big[2], big[3]); label = ""; continue; }
    if (big && FOLLOWERS.test(words)) {
      const platform = PLATFORM_WORDS.find(([, re]) => re.test(words))?.[0] || (SUBSCRIBERS.test(words) ? "YouTube" : "");
      if (platform) { draft.followers = [...draft.followers.filter((f) => f.platform !== platform), { platform, count: readNumber(big[2], big[3]) }]; label = ""; continue; }
    }
    // A line with only a label ("United States", "18-24", "Female"): its % is on the next line.
    label = /\d{3,}/.test(line) && !ageOf(line) ? "" : line;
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
