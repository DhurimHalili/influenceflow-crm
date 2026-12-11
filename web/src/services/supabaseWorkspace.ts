import { preferencesPatch } from "../lib/prefsPatch";
import { normalizeContract } from "../lib/money";
import { supabase } from "../lib/supabase";
import { blankWorkspace } from "../lib/seed";
import { normalizePreferences, normalizeRates } from "../lib/prefs";
import { readPlan } from "../lib/reachPlan";
import { ageLabel } from "../lib/audience";
import { findCountry } from "../lib/countries";
import { threadPicksFrom } from "../lib/followupEngine";
import { PLATFORMS, type Activity, type AudienceSnapshot, type CreatorAudience, type EmailEvent, type Brand, type BrandContact, type Campaign, type Creator, type Followup, type Meeting, type Platform, type Profile, type RecordGhost, type TeamMember, type WorkspaceData } from "../types";
import { asPlatform, detectPlatform, normalizeSocials, socialsWithChannel } from "../lib/socials";
import { normalizeBrief } from "../lib/brandBrief";
import { changedRows, removedIds, sameRecord, type Deleted } from "../lib/sync";
import { withDealMath } from "../lib/deal";
import { normalizeRateHistory, normalizeRateMeta } from "../lib/negotiation";
import { normalizeTerms } from "../lib/dealTerms";
import { normalizeCheck } from "../lib/companyFacts";
import { readBench } from "../lib/bench";
import { pastEmailsOf } from "../lib/creatorEmails";

type JoinRow = { campaign_id: string; creator_id: string };

const LEGACY_STATUS = new Set(["reach_back", "reach_back_1", "reach_back_2", "reach_back_3"]);
// "pitched" (Creators sent) was a brand stage for a day — it reads as Interested now.
const mapStatus = (value: unknown) => (typeof value === "string" && LEGACY_STATUS.has(value) ? "contacted" : value === "pitched" ? "interested" : value);

const text = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
const num = (value: unknown, fallback = 0) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const dateOrNull = (value: unknown) => (typeof value === "string" && value ? value : null);

const toDeliverables = (row: Record<string, unknown>): Campaign["deliverables"] => {
  const items = row.deliverables_items;
  if (Array.isArray(items)) {
    return items
      .filter((d): d is Record<string, unknown> => typeof d === "object" && d !== null)
      .map((d, i) => ({
        id: typeof d.id === "string" && d.id ? d.id : `d-${i}-${Date.now()}`,
        text: typeof d.text === "string" ? d.text : String(d.text ?? ""),
        done: d.done === true,
      }))
      .filter((d) => d.text.trim() !== "");
  }
  const legacy = row.deliverables;
  if (typeof legacy === "string" && legacy.trim()) {
    return legacy
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, i) => ({ id: `legacy-${i}-${Date.now()}`, text: line, done: false }));
  }
  if (Array.isArray(legacy)) {
    return (legacy as unknown[])
      .filter((d): d is Record<string, unknown> => typeof d === "object" && d !== null)
      .map((d, i) => ({
        id: typeof d.id === "string" && d.id ? d.id : `d-${i}-${Date.now()}`,
        text: typeof d.text === "string" ? d.text : String((d as Record<string, unknown>).text ?? ""),
        done: (d as Record<string, unknown>).done === true,
      }));
  }
  return [];
};

// Stored platforms come in any casing ("youtube" from older clients);
// unknown ones fall back to "Other".
const platformOf = (value: unknown): Platform => PLATFORMS.find((p) => p.toLowerCase() === String(value ?? "").trim().toLowerCase()) || "Other";

// A record without a known platform takes it from its channel link, and
// records saved before socials existed show their channel as the first one.
const creatorPlatformAndSocials = (row: Record<string, unknown>): Pick<Creator, "platform" | "socials"> => {
  const link = text(row.channel_link);
  let platform = platformOf(row.platform);
  if (platform === "Other" && link) platform = asPlatform(detectPlatform(link) || undefined);
  return { platform, socials: socialsWithChannel(normalizeSocials(row.socials), link, platform) };
};

const snapshot = (v: unknown): AudienceSnapshot | undefined => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const a = v as Record<string, unknown>;
  const list = <T,>(x: unknown, map: (i: Record<string, unknown>) => T | null) => (Array.isArray(x) ? x : []).map((i) => map((i || {}) as Record<string, unknown>)).filter((i): i is T => !!i);
  return {
    // A kit read before Dec 8 2026 may hold its own language ("Estados Unidos", "65 anos ou mais"): shown in English.
    top_countries: list(a.top_countries, (i) => (text(i.country) ? { country: (findCountry(text(i.country))?.name || text(i.country)).slice(0, 60), pct: num(i.pct) } : null)).slice(0, 8),
    age_ranges: list(a.age_ranges, (i) => (text(i.range) ? { range: ageLabel(text(i.range).slice(0, 40)), pct: num(i.pct) } : null)).slice(0, 8),
    gender_female_pct: num(a.gender_female_pct),
    gender_male_pct: num(a.gender_male_pct),
    avg_views: num(a.avg_views),
    followers: list(a.followers, (i) => (text(i.platform) ? { platform: text(i.platform).slice(0, 30), count: num(i.count) } : null)).slice(0, 10),
    engagement_rate: num(a.engagement_rate),
    at: text(a.at),
    file_id: text(a.file_id) || undefined,
    filename: text(a.filename) || undefined,
    ...(Array.isArray(a.files) && a.files.length ? { files: a.files.filter((f): f is string => typeof f === "string").map((f) => f.slice(0, 120)).slice(-8) } : {}),
    kind: text(a.kind) || undefined,
    subject: text(a.subject) || undefined,
  };
};
const keys = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string" && k.length <= 80).slice(-40) : undefined);
const normalizeAudience = (v: unknown): CreatorAudience => {
  const a = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const basedOn = (x: unknown) => { const b = (x as { based_on?: unknown } | null)?.based_on; return b === "verified" || b === "claimed" || b === "youtube" ? b : ""; };
  const manual = snapshot(a.manual);
  const replaced = snapshot(a.replaced);
  const replacedAt = text((a.replaced as { replaced_at?: unknown } | null)?.replaced_at);
  return {
    verified: snapshot(a.verified),
    claimed: snapshot(a.claimed),
    ...(manual ? { manual: { ...manual, based_on: basedOn(a.manual) } } : {}),
    ...(replaced && replacedAt ? { replaced: { ...replaced, based_on: basedOn(a.replaced), replaced_at: replacedAt } } : {}),
    ...(keys(a.seen) ? { seen: keys(a.seen) } : {}),
    ...(keys(a.declined) ? { declined: keys(a.declined) } : {}),
    ...(typeof a.apply_next === "string" ? { apply_next: a.apply_next } : {}),
  };
};

const normalizeCreator = (row: Record<string, unknown>, userId: string): Creator => ({
  id: String(row.id ?? ""),
  user_id: typeof row.user_id === "string" ? row.user_id : userId,
  name: text(row.name),
  avatar_path: text(row.avatar_path),
  contact_email: text(row.contact_email),
  secondary_email: text(row.secondary_email),
  secondary_email_label: text(row.secondary_email_label),
  past_emails: pastEmailsOf(row.past_emails),
  channel_link: text(row.channel_link),
  niche: text(row.niche),
  country: text(row.country),
  avg_views: num(row.avg_views),
  engagement_rate: num(row.engagement_rate),
  stars_consistency: num(row.stars_consistency),
  stars_demographics: num(row.stars_demographics),
  stars_niche: num(row.stars_niche),
  stars_engagement: num(row.stars_engagement),
  rates: normalizeRates(row.rates),
  rate_meta: normalizeRateMeta(row.rate_meta),
  rate_history: normalizeRateHistory(row.rate_history),
  audience: normalizeAudience(row.audience),
  stars: num(row.stars),
  draft_subject: text(row.draft_subject),
  draft_body: text(row.draft_body),
  ...creatorPlatformAndSocials(row),
  pipeline_status: (mapStatus(row.pipeline_status) as Creator["pipeline_status"]) || "new",
  on_roster: row.on_roster === true || row.pipeline_status === "roster" || row.pipeline_status === "signed",
  date_contacted: dateOrNull(row.date_contacted),
  status_updated_at: typeof row.status_updated_at === "string" && row.status_updated_at ? row.status_updated_at : new Date().toISOString(),
  notes: text(row.notes),
  next_action: text(row.next_action),
  followup_count: num(row.followup_count),
  last_followup_at: dateOrNull(row.last_followup_at),
  priority: (["none", "soon", "urgent"] as const).includes(row.priority as Creator["priority"]) ? (row.priority as Creator["priority"]) : "none",
  next_action_date: dateOrNull(row.next_action_date),
  followup_snooze_until: dateOrNull(row.followup_snooze_until),
  status_source: row.status_source === "gmail" ? "gmail" : "manual",
  contact_channel: CHANNEL_SET.has(text(row.contact_channel)) ? text(row.contact_channel) : "email",
  email_followups: row.email_followups !== false,
  primary_thread: text(row.primary_thread),
  youtube: row.youtube && typeof row.youtube === "object" && !Array.isArray(row.youtube) ? (row.youtube as Creator["youtube"]) : {},
  youtube_synced_at: typeof row.youtube_synced_at === "string" ? row.youtube_synced_at : null,
  channels: row.channels && typeof row.channels === "object" && !Array.isArray(row.channels) ? (row.channels as Creator["channels"]) : {},
  team: (Array.isArray(row.team) ? row.team : []).filter((t): t is TeamMember => !!t && typeof t === "object" && typeof (t as TeamMember).email === "string").slice(0, 30),
  primary_thread_at: typeof row.primary_thread_at === "string" ? row.primary_thread_at : null,
  new_thread_gap: row.new_thread_gap === null || row.new_thread_gap === undefined || row.new_thread_gap === "" ? null : Math.max(0, Math.min(30, Math.round(Number(row.new_thread_gap)) || 0)),
  lost_reason: text(row.lost_reason),
  lost_at: dateOrNull(row.lost_at),
  archived_at: dateOrNull(row.archived_at),
  // The Bench: a flag beside the status (see lib/bench.ts). Dropping these
  // here would bring every benched creator back on the next load.
  benched_at: dateOrNull(row.benched_at),
  bench: row.bench && typeof row.bench === "object" && !Array.isArray(row.bench) ? readBench(row.bench) : null,
  created_at: typeof row.created_at === "string" && row.created_at ? row.created_at : new Date().toISOString(),
});

const normalizeTemplates = (value: unknown): Profile["email_templates"] =>
  Array.isArray(value)
    ? value
        .filter((t): t is Record<string, unknown> => typeof t === "object" && t !== null)
        .map((t, i) => ({ id: text(t.id) || `tpl-${i}`, name: text(t.name) || "Untitled template", subject: text(t.subject), body: text(t.body) }))
    : [];

const normalizeWeights = (value: unknown): Profile["rating_weights"] => {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const pick = (key: string) => Math.max(0, Math.min(100, num(v[key])));
  return { audience: pick("audience"), niche: pick("niche"), engagement: pick("engagement"), consistency: pick("consistency") };
};

const normalizeFollowup = (row: Record<string, unknown>, userId: string): Followup => ({
  id: String(row.id ?? ""),
  user_id: typeof row.user_id === "string" ? row.user_id : userId,
  creator_id: typeof row.creator_id === "string" ? row.creator_id : null,
  brand_id: typeof row.brand_id === "string" ? row.brand_id : null,
  contact_id: typeof row.contact_id === "string" ? row.contact_id : null,
  kind: row.kind === "reply" ? "reply" : "followup",
  channel: text(row.channel),
  note: text(row.note),
  at: typeof row.at === "string" && row.at ? row.at : new Date().toISOString(),
});

const CHANNEL_SET = new Set(["email", "whatsapp", "dm", "tiktok", "call", "linkedin", "other"]);
const normalizeEmailEvent = (row: Record<string, unknown>): EmailEvent => ({
  id: String(row.id ?? ""),
  gmail_id: text(row.gmail_id),
  thread_id: text(row.thread_id),
  direction: row.direction === "in" ? "in" : "out",
  entity_type: row.entity_type === "brand" ? "brand" : "creator",
  entity_id: text(row.entity_id),
  counterpart: text(row.counterpart),
  subject: text(row.subject),
  snippet: text(row.snippet),
  at: typeof row.at === "string" && row.at ? row.at : new Date().toISOString(),
  mailbox: text(row.mailbox).toLowerCase(),
  scheduled: row.scheduled === true,
  reply_kind: (["no", "maybe_no", "team", "auto", "managed_no", "reaction"] as const).find((k) => k === row.reply_kind) || "",
  message_key: text(row.message_key),
  in_reply_to: text(row.in_reply_to),
  gone: row.gone === "trash" || row.gone === "deleted" ? row.gone : "",
  gone_at: typeof row.gone_at === "string" ? row.gone_at : null,
  ...(typeof row.created_at === "string" && row.created_at ? { created_at: row.created_at } : {}),
  ...(typeof row.bounced_at === "string" && row.bounced_at ? { bounced_at: row.bounced_at, bounce_reason: text(row.bounce_reason), bounce_to: text(row.bounce_to).toLowerCase() } : {}),
  // A brand's reply, read person by person on the server (only known values; anything else reads as nothing).
  ...((["interested", "redirect", "away", "no_brand", "no_person"] as const).some((k) => k === row.intent) ? { intent: row.intent as EmailEvent["intent"], intent_to: text(row.intent_to).toLowerCase().slice(0, 320), intent_until: typeof row.intent_until === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.intent_until) ? row.intent_until.slice(0, 10) : null } : {}),
});

/** brands.people_hidden: [{ email, at }] — anything odd is dropped. */
export const readHidden = (v: unknown): { email: string; at: string }[] => (Array.isArray(v) ? v : [])
  .filter((x): x is { email: string; at: string } => !!x && typeof x === "object" && typeof (x as { email?: unknown }).email === "string" && /^[^\s@<>]+@[^\s@<>]+$/.test((x as { email: string }).email) && typeof (x as { at?: unknown }).at === "string" && !Number.isNaN(Date.parse((x as { at: string }).at)))
  .map((x) => ({ email: x.email.trim().toLowerCase().slice(0, 254), at: new Date(x.at).toISOString() })).slice(-200);

const normalizeBrand = (row: Record<string, unknown>, userId: string): Brand => ({
  id: String(row.id ?? ""),
  user_id: typeof row.user_id === "string" ? row.user_id : userId,
  name: text(row.name),
  avatar_path: text(row.avatar_path),
  domain: text(row.domain),
  brand_type: text(row.brand_type),
  people_hidden: readHidden(row.people_hidden),
  brief: normalizeBrief(row.brief),
  socials: normalizeSocials(row.socials),
  match_topics: Array.isArray(row.match_topics) ? row.match_topics.filter((x): x is string => typeof x === "string" && /^[a-z_]{2,30}$/.test(x)).slice(0, 8) : [],
  discovered: row.discovered && typeof row.discovered === "object" && !Array.isArray(row.discovered) ? (row.discovered as Brand["discovered"]) : null,
  company_check: normalizeCheck(row.company_check),
  pipeline_status: (mapStatus(row.pipeline_status) as Brand["pipeline_status"]) || "new",
  date_contacted: dateOrNull(row.date_contacted),
  status_updated_at:
    typeof row.status_updated_at === "string" && row.status_updated_at
      ? row.status_updated_at
      : typeof row.updated_at === "string" && row.updated_at
        ? row.updated_at
        : new Date().toISOString(),
  draft_subject: text(row.draft_subject),
  draft_body: text(row.draft_body),
  notes: text(row.notes),
  next_action: text(row.next_action),
  priority: (["none", "soon", "urgent"] as const).includes(row.priority as Brand["priority"]) ? (row.priority as Brand["priority"]) : "none",
  next_action_date: dateOrNull(row.next_action_date),
  followup_snooze_until: dateOrNull(row.followup_snooze_until),
  status_source: row.status_source === "gmail" ? "gmail" : "manual",
  contact_channel: CHANNEL_SET.has(text(row.contact_channel)) ? text(row.contact_channel) : "email",
  email_followups: row.email_followups !== false,
  primary_thread: text(row.primary_thread),
  primary_thread_at: typeof row.primary_thread_at === "string" ? row.primary_thread_at : null,
  thread_picks: threadPicksFrom(row.thread_picks),
  new_thread_gap: row.new_thread_gap === null || row.new_thread_gap === undefined || row.new_thread_gap === "" ? null : Math.max(0, Math.min(30, Math.round(Number(row.new_thread_gap)) || 0)),
  lost_reason: text(row.lost_reason),
  lost_at: dateOrNull(row.lost_at),
  archived_at: dateOrNull(row.archived_at),
  created_at: typeof row.created_at === "string" && row.created_at ? row.created_at : new Date().toISOString(),
});

const normalizeContact = (row: Record<string, unknown>, userId: string): BrandContact => ({
  id: String(row.id ?? ""),
  user_id: typeof row.user_id === "string" ? row.user_id : userId,
  brand_id: typeof row.brand_id === "string" ? row.brand_id : "",
  first_name: text(row.first_name),
  last_name: text(row.last_name),
  title: text(row.title),
  email: text(row.email),
  linkedin_url: text(row.linkedin_url),
  country: text(row.country).slice(0, 80),
  pipeline_status: (mapStatus(row.pipeline_status) as BrandContact["pipeline_status"]) || "new",
  date_contacted: dateOrNull(row.date_contacted),
  notes: text(row.notes),
  lost_reason: text(row.lost_reason),
  lost_at: dateOrNull(row.lost_at),
  created_at: typeof row.created_at === "string" && row.created_at ? row.created_at : new Date().toISOString(),
  scope: text(row.scope).replace(/[<>]/g, "").slice(0, 80),
  city: text(row.city).replace(/[<>]/g, "").slice(0, 80),
  plan: readPlan(row.plan),
  email_added_at: typeof row.email_added_at === "string" && row.email_added_at ? row.email_added_at : null,
  status_updated_at: typeof row.status_updated_at === "string" && row.status_updated_at ? row.status_updated_at : null,
});

const normalizeCampaign = (row: Record<string, unknown>, userId: string, links: JoinRow[]): Campaign => {
  // The payout is always derived from the deal inputs, never read from the
  // creator_payout column: that column is not written by the app (it is a
  // generated column on fresh installs), so a stored value can be stale or
  // NULL — which used to load as 0 and broke payouts in stats and exports.
  return withDealMath({
    id: String(row.id ?? ""),
    user_id: typeof row.user_id === "string" ? row.user_id : userId,
    name: text(row.name),
    brand_id: typeof row.brand_id === "string" ? row.brand_id : "",
    platform: platformOf(row.platform),
    deliverables: toDeliverables(row),
    agreed_payment: num(row.agreed_payment),
    agency_percent: num(row.agency_percent),
    payout_model: row.payout_model === "fixed" ? "fixed" : "percent",
    brand_terms: normalizeTerms(row.brand_terms),
    contract: normalizeContract(row.contract),
    creator_fees: (row.creator_fees && typeof row.creator_fees === "object" ? row.creator_fees : {}) as Record<string, number>,
    creator_payout: 0,
    status: (["negotiating", "active", "completed", "cancelled"] as const).includes(row.status as Campaign["status"])
      ? (row.status as Campaign["status"])
      : "negotiating",
    start_date: typeof row.start_date === "string" && row.start_date ? row.start_date : new Date().toISOString().slice(0, 10),
    due_date: typeof row.due_date === "string" && row.due_date ? row.due_date : new Date().toISOString().slice(0, 10),
    notes: text(row.notes),
    next_action: text(row.next_action),
    lost_reason: text(row.lost_reason),
    lost_at: dateOrNull(row.lost_at),
    creator_ids: links.filter((l) => l.campaign_id === String(row.id ?? "")).map((l) => l.creator_id),
    payment_status: row.payment_status === "invoiced" || row.payment_status === "paid" ? row.payment_status : "unpaid",
    invoice_due: dateOrNull(row.invoice_due),
    paid_at: dateOrNull(row.paid_at),
    payout_status: row.payout_status === "paid" ? "paid" : "pending",
    archived_at: dateOrNull(row.archived_at),
    created_at: typeof row.created_at === "string" && row.created_at ? row.created_at : new Date().toISOString(),
  });
};

const normalizeMeeting = (row: Record<string, unknown>, userId: string): Meeting => {
  const starts = typeof row.starts_at === "string" && row.starts_at ? row.starts_at : new Date().toISOString();
  return {
    id: String(row.id ?? ""),
    user_id: typeof row.user_id === "string" ? row.user_id : userId,
    title: text(row.title),
    starts_at: starts,
    ends_at:
      typeof row.ends_at === "string" && row.ends_at ? row.ends_at : new Date(new Date(starts).getTime() + 30 * 60000).toISOString(),
    related_type: (["creator", "brand", "campaign"] as const).includes(row.related_type as Meeting["related_type"] & string)
      ? (row.related_type as Meeting["related_type"])
      : null,
    related_id: typeof row.related_id === "string" ? row.related_id : null,
    notes: text(row.notes),
    remind_at: dateOrNull(row.remind_at),
    reminder_sent: row.reminder_sent === true,
    done: row.done === true,
    kind: (["meeting", "task", "reminder"] as const).includes(row.kind as Meeting["kind"]) ? (row.kind as Meeting["kind"]) : "meeting",
    created_at: typeof row.created_at === "string" && row.created_at ? row.created_at : new Date().toISOString(),
  };
};

async function loadJoins(userId: string, campaignIds: string[]): Promise<JoinRow[]> {
  // Prefer user_id-scoped reads (post-migration). Fall back to unscoped reads
  // filtered client-side for deploys where campaign_creators.user_id is missing.
  const scoped = await supabase.from("campaign_creators").select("campaign_id,creator_id").eq("user_id", userId);
  if (!scoped.error) return (scoped.data || []) as JoinRow[];
  const unscoped = await supabase.from("campaign_creators").select("campaign_id,creator_id");
  if (unscoped.error) throw unscoped.error;
  const allowed = new Set(campaignIds);
  return ((unscoped.data || []) as JoinRow[]).filter((r) => allowed.has(r.campaign_id));
}

const PAGE = 1000;

type PagedResult = { data: Record<string, unknown>[] | null; error: { message: string } | null };

async function fetchAll(table: string, userId: string, opts?: { order?: string; max?: number; select?: string }): Promise<PagedResult> {
  const rows: Record<string, unknown>[] = [];
  const max = opts?.max ?? Infinity;
  for (let from = 0; from < max; from += PAGE) {
    let query = supabase.from(table).select(opts?.select || "*").eq("user_id", userId);
    // A stable order is required for correct paging.
    query = opts?.order ? query.order(opts.order, { ascending: false }).order("id") : query.order("id");
    const to = Math.min(from + PAGE, max) - 1;
    const { data, error } = await query.range(from, to);
    if (error) return { data: null, error };
    rows.push(...((data || []) as unknown as Record<string, unknown>[]));
    if (!data || data.length < to - from + 1) break;
  }
  return { data: rows, error: null };
}

/** Parts of the workspace with their own fingerprint (`workspace_stamps()`, migration 20261124000000). */
export type WorkspacePart = "profile" | "creators" | "brands" | "contacts" | "campaigns" | "joins" | "meetings" | "activities" | "followups" | "events";
export type WorkspaceStamps = Partial<Record<WorkspacePart, string>>;

/** A fingerprint per part, or null when the database can't say (older deploy, offline): then load everything. */
export async function workspaceStamps(): Promise<WorkspaceStamps | null> {
  const { data, error } = await supabase.rpc("workspace_stamps");
  // Anything but the expected shape means "can't tell": load everything rather than skip.
  if (error || !data || typeof data !== "object" || Array.isArray(data) || typeof (data as WorkspaceStamps).creators !== "string") return null;
  return data as WorkspaceStamps;
}

/** The parts whose fingerprint changed (campaigns and their creator links travel together). */
export function changedParts(before: WorkspaceStamps, now: WorkspaceStamps): Set<WorkspacePart> {
  const out = new Set<WorkspacePart>();
  for (const k of Object.keys(now) as WorkspacePart[]) if (before[k] !== now[k]) out.add(k);
  if (out.has("joins")) out.add("campaigns");
  if (out.has("campaigns")) out.add("joins");
  return out;
}

// Only what the app shows of a Gmail row — never the server's bookkeeping columns.
const EVENT_COLS = "id,user_id,gmail_id,thread_id,direction,entity_type,entity_id,counterpart,subject,snippet,at,created_at,mailbox,message_key,scheduled,reply_kind,in_reply_to,gone,gone_at,bounced_at,bounce_reason,bounce_to,intent,intent_to,intent_until";

const skip: PagedResult = { data: null, error: null };

/** A part of the workspace that must load: one quick retry, then throw (the caller keeps the saved copy and retries). */
export async function mustLoad(read: () => Promise<PagedResult>, wait = 600): Promise<Record<string, unknown>[]> {
  let last: unknown = null;
  for (let n = 0; n < 2; n++) {
    if (n) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await read();
      if (!res.error) return res.data || [];
      last = res.error;
    } catch (error) {
      last = error;
    }
  }
  throw last instanceof Error ? last : new Error(String((last as { message?: string })?.message || "load failed"));
}

const normalizeGhost = (row: Record<string, unknown>): RecordGhost | null => {
  const kind = row.kind === "brand" ? "brand" : row.kind === "creator" ? "creator" : null;
  if (!kind || typeof row.id !== "string" || !row.record || typeof row.record !== "object") return null;
  const list = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  return { id: row.id, user_id: text(row.user_id), kind, deleted_at: text(row.deleted_at), record: row.record as Record<string, unknown>, activities: list<Activity>(row.activities), followups: list<Followup>(row.followups), campaigns: list<Campaign>(row.campaigns) };
};

/**
 * The member's workspace. With `only` + `prev`, just the changed parts are downloaded and the rest
 * is taken from `prev` (the last full copy) — a tab left open used to re-download every table every
 * 45 s, which was most of the project's data transfer.
 */
export async function loadCloudWorkspace(userId: string, opts?: { only?: Set<WorkspacePart>; prev?: WorkspaceData | null }): Promise<WorkspaceData | null> {
  const prev = opts?.only && opts.prev ? opts.prev : null;
  const need = (p: WorkspacePart) => !prev || opts!.only!.has(p);
  // Every table is read in pages: PostgREST caps a single response (1000 rows
  // by default), and a silently truncated load would also truncate every
  // export and stat built from it.
  const [profile, creators, brands, contacts, campaigns, meetings, activities] = await Promise.all([
    need("profile") ? supabase.from("profiles").select("*").eq("id", userId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    need("creators") ? fetchAll("creators", userId) : skip,
    need("brands") ? fetchAll("brands", userId) : skip,
    need("contacts") ? fetchAll("brand_contacts", userId) : skip,
    need("campaigns") ? fetchAll("campaigns", userId) : skip,
    need("meetings") ? fetchAll("meetings", userId) : skip,
    need("activities") ? fetchAll("activities", userId, { order: "at", max: 3000 }) : skip,
  ]);
  // Ghosts change only when something is deleted for good — which also changes creators / brands.
  const wantGhosts = need("creators") || need("brands");
  const ghostRows = wantGhosts ? await fetchAll("record_ghosts", userId).catch(() => ({ data: null, error: null })) : { data: null, error: null };
  // Every part must load. A part that quietly came back empty (emails, follow-ups, settings) used to be
  // taken as the truth — and since its fingerprint was then "known", it stayed empty until something in
  // it changed: follow-ups, filters and Autopilot numbers showed up minutes or hours late. A failed read
  // now fails the load: the saved copy stays on screen and the whole load is tried again.
  const critical = [creators.error, brands.error, contacts.error, campaigns.error, meetings.error, profile.error, activities.error].find(Boolean);
  if (critical) throw critical;
  const base = blankWorkspace(userId);
  const campaignRows = ((campaigns.data || []) as Record<string, unknown>[]);
  let links: JoinRow[] = [];
  if (need("campaigns")) {
    try {
      links = await loadJoins(
        userId,
        campaignRows.map((c) => String(c.id ?? "")),
      );
    } catch {
      links = [];
    }
  }
  const storedProfile = (profile.data as Record<string, unknown> | null) || null;
  // Every member has a profile row (made at sign-up). None back = a read that didn't see it — never "defaults": a blank
  // profile showed goal 50 / no mailbox weeks to the goal popup, and saving it would overwrite real settings.
  if (need("profile") && !storedProfile) throw new Error("profile not readable");
  // Follow-up history and Gmail activity: read twice before giving up, then the load fails (never "none").
  const followupRows = need("followups") ? await mustLoad(() => fetchAll("followups", userId, { order: "at", max: 5000 })) : [];
  const eventRows = need("events") ? await mustLoad(() => fetchAll("email_events", userId, { order: "at", max: 6000, select: EVENT_COLS })) : [];
  const full = buildWorkspace();
  if (!prev) return full;
  // Unchanged parts: exactly what the last download had.
  return {
    ...full,
    profile: need("profile") ? full.profile : prev.profile,
    creators: need("creators") ? full.creators : prev.creators,
    brands: need("brands") ? full.brands : prev.brands,
    contacts: need("contacts") ? full.contacts : prev.contacts,
    campaigns: need("campaigns") ? full.campaigns : prev.campaigns,
    followups: need("followups") ? full.followups : prev.followups,
    meetings: need("meetings") ? full.meetings : prev.meetings,
    activities: need("activities") ? full.activities : prev.activities,
    emailEvents: need("events") ? full.emailEvents : prev.emailEvents,
    bounces: need("events") ? full.bounces : prev.bounces,
    ghosts: wantGhosts ? full.ghosts : prev.ghosts,
  };

  function buildWorkspace(): WorkspaceData {
  return {
    // A bounced email never arrived: it counts nowhere (sent, follow-ups, statuses) — it's kept apart for the "Wrong email" flag.
    // A table that isn't there yet (or a failed read) gives no ghosts: never a reason to fail the load.
    ghosts: ((ghostRows.data || []) as Record<string, unknown>[]).map(normalizeGhost).filter((g): g is RecordGhost => !!g),
    emailEvents: eventRows.map(normalizeEmailEvent).filter((e) => !e.bounced_at),
    bounces: eventRows.map(normalizeEmailEvent).filter((e) => !!e.bounced_at),
    profile: storedProfile
      ? {
          id: userId,
          display_name: text(storedProfile.display_name),
          avatar_path: text(storedProfile.avatar_path),
          theme: (["agency", "light", "dark", "honey", "ocean", "sauce"] as const).includes(storedProfile.theme as Profile["theme"])
            ? (storedProfile.theme as Profile["theme"])
            : "agency",
          reminder_prefs: (["browser", "email", "both", "off"] as const).includes(
            storedProfile.reminder_prefs as Profile["reminder_prefs"],
          )
            ? (storedProfile.reminder_prefs as Profile["reminder_prefs"])
            : "browser",
          onboarding_done: storedProfile.onboarding_done === true,
          email_templates: normalizeTemplates(storedProfile.email_templates),
          rating_weights: normalizeWeights(storedProfile.rating_weights),
          preferences: normalizePreferences(storedProfile.preferences),
        }
      : base.profile,
    creators: ((creators.data || []) as Record<string, unknown>[]).map((r) => normalizeCreator(r, userId)),
    brands: ((brands.data || []) as Record<string, unknown>[]).map((r) => normalizeBrand(r, userId)),
    contacts: ((contacts.data || []) as Record<string, unknown>[]).map((r) => normalizeContact(r, userId)),
    campaigns: campaignRows.map((r) => normalizeCampaign(r, userId, links)),
    followups: followupRows.map((r) => normalizeFollowup(r, userId)),
    meetings: ((meetings.data || []) as Record<string, unknown>[]).map((r) => normalizeMeeting(r, userId)),
    activities: ((activities.data || []) as Record<string, unknown>[]).map((r) => ({
      id: String(r.id ?? ""),
      user_id: typeof r.user_id === "string" ? r.user_id : userId,
      text: text(r.text),
      at: typeof r.at === "string" && r.at ? r.at : new Date().toISOString(),
      entity_type: (["creator", "brand", "campaign", "meeting", "system"] as const).includes(r.entity_type as Activity["entity_type"] & string)
        ? (r.entity_type as Activity["entity_type"])
        : undefined,
      entity_id: typeof r.entity_id === "string" ? r.entity_id : undefined,
    })),
    demoSeeded: false,
  };
  }
}

// Columns added by later migrations. If a deploy hasn't run one yet,
// PostgREST rejects the upsert with an unknown-column error: strip exactly
// the column it names and retry, so one missing column never blocks the
// whole save (and never drops the columns that do exist).
const OPTIONAL_COLUMNS = ["people_hidden", "engagement_rate", "next_action", "deliverables_items", "entity_type", "entity_id", "updated_at", "followup_count", "last_followup_at", "lost_reason", "lost_at", "stars", "stars_consistency", "stars_demographics", "stars_niche", "stars_engagement", "priority", "next_action_date", "kind", "done", "draft_subject", "draft_body", "status_updated_at", "email_templates", "rating_weights", "preferences", "rates", "payment_status", "invoice_due", "paid_at", "payout_status", "socials", "brief", "country", "secondary_email", "secondary_email_label", "past_emails", "payout_model", "creator_fees", "followup_snooze_until", "status_source", "brand_id", "kind", "channel", "brand_terms", "rate_meta", "rate_history", "audience", "contract", "avatar_path", "contact_channel", "email_followups", "primary_thread", "primary_thread_at", "thread_picks", "new_thread_gap", "youtube", "youtube_synced_at", "channels", "team", "match_topics", "discovered", "company_check", "contact_email_label", "contact_id", "plan", "scope", "city", "benched_at", "bench"];

const missingColumn = (error: { message?: string; details?: string; hint?: string; code?: string }) => {
  const msg = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  const named = /column "?'?([a-z_]+)'?"? of|'([a-z_]+)' column|column "?([a-z_]+)"? does not exist/i.exec(msg);
  const name = named ? named[1] || named[2] || named[3] : "";
  if (name && OPTIONAL_COLUMNS.includes(name)) return name;
  return OPTIONAL_COLUMNS.find((c) => new RegExp(`\\b${c}\\b`).test(msg)) || "";
};

async function upsertResilient(table: string, rows: Record<string, unknown>[], opts?: { ignoreDuplicates?: boolean }) {
  if (!rows.length) return;
  let payload = rows;
  const stripped = new Set<string>();
  for (let attempt = 0; attempt <= OPTIONAL_COLUMNS.length; attempt++) {
    const { error } = await supabase.from(table).upsert(payload as never[], opts?.ignoreDuplicates ? { ignoreDuplicates: true } : undefined);
    if (!error) return;
    // A database that hasn't run the "inbound" migration rejects that status
    // with a check violation. Save those rows as "new" rather than blocking
    // every other change; the status returns once the migration is run.
    if (error.code === "23514" && /pipeline_status/.test(`${error.message} ${error.details || ""}`) && !stripped.has("inbound")) {
      stripped.add("inbound");
      console.warn(`[sync] ${table}: the database does not know the "inbound" status yet — run the latest migrations. Saving those rows as "new".`);
      payload = payload.map((row) => (row.pipeline_status === "inbound" ? { ...row, pipeline_status: "new" } : row));
      continue;
    }
    const column = missingColumn(error);
    // campaign_creators.user_id is structural (RLS scoping) and is handled by
    // the caller; never strip it here.
    if (!column || stripped.has(column) || (table === "campaign_creators" && column === "user_id")) throw error;
    stripped.add(column);
    console.warn(`[sync] ${table}.${column} is missing in the database — run the latest migrations. Saving without it.`);
    payload = payload.map((row) => {
      const next = { ...row };
      delete next[column];
      return next;
    });
  }
}

/**
 * The profile row, without ever replacing settings another tab or device saved:
 * plain columns are written as before, but preferences go through
 * `merge_preferences` with ONLY the keys changed here (and the ones removed here).
 * A tab holding an older copy can no longer wipe templates saved elsewhere.
 */
async function saveProfile(full: WorkspaceData, base: WorkspaceData | null, userId: string) {
  const { preferences, ...columns } = full.profile as unknown as Record<string, unknown> & { preferences?: Record<string, unknown> };
  // No base = nothing to compare with: never write a whole profile blind (a blank one would overwrite real settings).
  if (!base) return;
  const before = base.profile as unknown as Record<string, unknown> & { preferences?: Record<string, unknown> };
  const { preferences: _p, ...beforeColumns } = before;
  const { patch, drop, stale } = preferencesPatch(preferences, before.preferences);
  // A copy missing settings its base had is blank or stale, not an edit: nothing of the profile is written from it.
  if (stale) return;
  if (!sameRecord(columns as never, beforeColumns as never)) await upsertResilient("profiles", [{ ...columns, id: userId }]);
  if (!Object.keys(patch).length && !drop.length) return;
  const { error } = await supabase.rpc("merge_preferences", { patch, drop_keys: drop });
  if (error) throw error;
}

// Only records changed on this device since `base` (the last copy it knows
// the cloud had) are written, and only records deleted here are deleted.
// A device holding old data therefore can't roll back or wipe work done on
// another device.
export async function persistCloudWorkspace(
  full: WorkspaceData,
  userId: string,
  base: WorkspaceData | null,
  activityTombstones: string[] = [],
  followupTombstones: string[] = [],
  deleted: Deleted = {},
) {
  if (full.demoSeeded) return;
  const owned = <T extends { user_id: string }>(rows: T[]) => rows.map((row) => ({ ...row, user_id: userId }));
  const workspace: WorkspaceData = {
    ...full,
    creators: changedRows(full.creators, base?.creators ?? null),
    brands: changedRows(full.brands, base?.brands ?? null),
    contacts: changedRows(full.contacts, base?.contacts ?? null),
    campaigns: changedRows(full.campaigns, base?.campaigns ?? null),
    meetings: changedRows(full.meetings, base?.meetings ?? null),
    followups: changedRows(full.followups, base?.followups ?? null),
  };
  if (!base || !sameRecord(full.profile, base.profile)) await saveProfile(full, base, userId);

  // Records from older backups or caches may lack socials; the column is
  // NOT NULL, so always send a list.
  await upsertResilient(
    "creators",
    owned(workspace.creators).map((row) => ({ ...row, socials: Array.isArray(row.socials) ? row.socials : [] })) as unknown as Record<string, unknown>[],
  );
  await upsertResilient(
    "brands",
    owned(workspace.brands).map((row) => ({ ...row, brief: row.brief && typeof row.brief === "object" ? row.brief : {}, socials: Array.isArray(row.socials) ? row.socials : [] })) as unknown as Record<string, unknown>[],
  );
  await upsertResilient(
    "brand_contacts",
    owned(workspace.contacts) as unknown as Record<string, unknown>[],
  );
  if (workspace.campaigns.length) {
    const rows = workspace.campaigns.map(({ creator_ids: _creatorIds, creator_payout: _generatedPayout, ...campaign }) => {
      const deliverables = campaign.deliverables || [];
      return {
        ...campaign,
        user_id: userId,
        // Dual-write during transition: legacy text column keeps old clients
        // working, jsonb checklist powers the new UI.
        deliverables: deliverables.map((d) => d.text).join("\n"),
        deliverables_items: deliverables,
      };
    });
    await upsertResilient("campaigns", rows as unknown as Record<string, unknown>[]);
  }
  await upsertResilient(
    "meetings",
    owned(workspace.meetings) as unknown as Record<string, unknown>[],
  );
  // Only audit entries the cloud doesn't have yet are passed in (see
  // DataContext). The audit log is append-only in the database (UPDATE and
  // DELETE are revoked), so this must be a pure insert: a regular upsert
  // needs UPDATE rights, was rejected with 403 and blocked every save.
  await upsertResilient("activities", owned(workspace.activities) as unknown as Record<string, unknown>[], { ignoreDuplicates: true });
  // Final cleanup for permanently deleted entities: their own audit entries
  // were dropped locally at delete time; try to remove the cloud copies too.
  // Where the append-only log refuses deletes, keep the rows rather than
  // failing (and endlessly retrying) the whole save.
  if (activityTombstones.length) {
    const { error: tombstoneError } = await supabase.from("activities").delete().eq("user_id", userId).in("id", activityTombstones);
    if (tombstoneError && tombstoneError.code !== "42501") throw tombstoneError;
  }
  if (followupTombstones.length) {
    const { error: followupTombstoneError } = await supabase.from("followups").delete().eq("user_id", userId).in("id", followupTombstones);
    if (followupTombstoneError) throw followupTombstoneError;
  }
  // Follow-up history is append-only; a missing table (pre-migration deploy)
  // skips silently while local state keeps working.
  if (workspace.followups.length) {
    const forCreators = workspace.followups.filter((f) => f.creator_id);
    const forBrands = workspace.followups.filter((f) => !f.creator_id && f.brand_id);
    try {
      await upsertResilient("followups", owned(forCreators) as unknown as Record<string, unknown>[]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/does not exist|42P01|PGRST205/i.test(msg)) throw e;
    }
    // Brand follow-ups need the Nov 2026 migration; until it runs they stay
    // on this device instead of blocking every other save.
    if (forBrands.length) {
      try {
        await upsertResilient("followups", owned(forBrands) as unknown as Record<string, unknown>[]);
      } catch (e) {
        console.warn("[sync] brand follow-ups not saved to the cloud yet — run the latest migrations.", e);
      }
    }
  }

  // Ghosts of records deleted for good (lib/ghosts.ts) are saved BEFORE the records go, so a delete never
  // takes your numbers with it. Insert-only.
  const newGhosts = (full.ghosts || []).filter((g) => !(base?.ghosts || []).some((b) => b.id === g.id));
  if (newGhosts.length) {
    const rows = newGhosts.map((g) => ({ id: g.id, user_id: userId, kind: g.kind, deleted_at: g.deleted_at, record: g.record, activities: g.activities, followups: g.followups, campaigns: g.campaigns }));
    const { error: ghostError } = await supabase.from("record_ghosts").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (ghostError) throw ghostError;
  }
  const removals: [string, string[]][] = [
    ["brand_contacts", removedIds(full.contacts, base?.contacts ?? null, deleted.contacts)],
    ["meetings", removedIds(full.meetings, base?.meetings ?? null, deleted.meetings)],
    ["campaigns", removedIds(full.campaigns, base?.campaigns ?? null, deleted.campaigns)],
    ["creators", removedIds(full.creators, base?.creators ?? null, deleted.creators)],
    ["brands", removedIds(full.brands, base?.brands ?? null, deleted.brands)],
  ];
  await Promise.all(
    removals
      .filter(([, ids]) => ids.length)
      .map(async ([table, ids]) => {
        const { error } = await supabase.from(table).delete().eq("user_id", userId).in("id", ids);
        if (error) throw error;
      }),
  );

  // Diff-based link sync (never wipe-then-write): deleting all links before a
  // failed insert would orphan campaign assignments with no way back.
  const desired = new Set<string>();
  const desiredRows: { user_id: string; campaign_id: string; creator_id: string }[] = [];
  for (const campaign of workspace.campaigns) {
    for (const creator_id of campaign.creator_ids) {
      desired.add(`${campaign.id}::${creator_id}`);
      desiredRows.push({ user_id: userId, campaign_id: campaign.id, creator_id });
    }
  }
  let existing: JoinRow[] = [];
  try {
    existing = await loadJoins(
      userId,
      workspace.campaigns.map((c) => c.id),
    );
  } catch {
    existing = [];
  }
  const stale = existing.filter((l) => !desired.has(`${l.campaign_id}::${l.creator_id}`));
  for (const link of stale) {
    const { error } = await supabase
      .from("campaign_creators")
      .delete()
      .eq("campaign_id", link.campaign_id)
      .eq("creator_id", link.creator_id);
    if (error) throw error;
  }
  const have = new Set(existing.map((l) => `${l.campaign_id}::${l.creator_id}`));
  const missing = desiredRows.filter((r) => !have.has(`${r.campaign_id}::${r.creator_id}`));
  if (missing.length) {
    try {
      await upsertResilient("campaign_creators", missing as unknown as Record<string, unknown>[]);
    } catch (e) {
      // Pre-migration tables without user_id: retry without the column.
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("user_id")) {
        const { error } = await supabase
          .from("campaign_creators")
          .upsert(missing.map(({ user_id: _u, ...rest }) => rest) as never);
        if (error) throw error;
      } else throw e;
    }
  }
}
