import { readFinder } from "./peopleFinder";
import { readGuard } from "./mailboxGuard";
import { normalizeCriteria } from "./criteria";
import { normalizeWeekend } from "./dayMode";
import { readTemplate } from "./replyTemplate";
import { readFirstEmail } from "./firstEmail";
import { readAutopilot, readTemplates } from "./autopilot";
import { isDayKey, readChecked, readPins, readRamp } from "./goalRamp";
import { rulesFrom } from "./followupEngine";
import type { Currency, FollowupRules, PayoutModel, RateCard, WorkspacePreferences } from "../types";

export const CURRENCIES: { value: Currency; label: string }[] = [
  { value: "USD", label: "US Dollar ($)" },
  { value: "EUR", label: "Euro (€)" },
  { value: "GBP", label: "British Pound (£)" },
  { value: "CHF", label: "Swiss Franc (CHF)" },
  { value: "CAD", label: "Canadian Dollar (CA$)" },
  { value: "AUD", label: "Australian Dollar (A$)" },
];

// Agency standard: follow up after one business day, three times; then every
// two business days, with no limit. After the 4th follow-up in a thread, a new
// thread 2 to 3 weeks later; someone who said no gets one a month later.
// One reader for app and server: `rulesFrom` (followupEngine.ts).
export const DEFAULT_FOLLOWUP_RULES: FollowupRules = rulesFrom({});

export const normalizeFollowupRules = (value: unknown): FollowupRules => rulesFrom(value);

/** The rules brands follow: their own when set, else the influencers' (one reader for app + server). */
export const brandRulesOf = (prefs: { followup_rules?: unknown; brand_followup_rules?: unknown } | null | undefined): FollowupRules =>
  rulesFrom(prefs?.brand_followup_rules && typeof prefs.brand_followup_rules === "object" ? prefs.brand_followup_rules : prefs?.followup_rules);

export const DEFAULT_PREFERENCES: WorkspacePreferences = {
  agency_name: "",
  currency: "USD",
  default_creator_percent: 80,
  default_deal_model: "fixed",
  email_signature: "",
  action_digest: true,
  followup_rules: DEFAULT_FOLLOWUP_RULES,
  start_page: "dashboard",
  daily_email_goal: 50,
  coach: true,
  youtube_auto: true,
};

export const EMPTY_RATES: RateCard = { video: 0, extended: 0, dedicated: 0, bundle: 0, short: 0, post: 0, carousel: 0, story: 0, stream: 0, podcast: 0, ugc: 0, link_in_bio: 0, usage_rights: 0, exclusivity: 0 };

export type RateGroup = "video" | "social" | "live" | "addon";
export type RateField = { key: keyof RateCard; label: string; short: string; hint: string; group: RateGroup };

// Every way a sponsorship is usually sold. Integrated and dedicated are
// separate prices — a dedicated video costs several times an integration.
// Add-ons are priced on top of a deliverable, so they never get a CPM.
export const RATE_FIELDS: RateField[] = [
  { key: "video", label: "Integrated video", short: "Integrated", hint: "60–90 s sponsored segment inside a video", group: "video" },
  { key: "extended", label: "Extended integration", short: "Extended", hint: "2–3 min sponsored segment inside a video", group: "video" },
  { key: "dedicated", label: "Dedicated video", short: "Dedicated", hint: "A full video about the brand", group: "video" },
  { key: "bundle", label: "Bundle / package", short: "Bundle", hint: "Several formats for one price — see the price history for what's in it", group: "video" },
  { key: "short", label: "Short / Reel / TikTok", short: "Short", hint: "Vertical short-form video", group: "video" },
  { key: "post", label: "Feed post", short: "Post", hint: "Single image / video post", group: "social" },
  { key: "carousel", label: "Carousel", short: "Carousel", hint: "Multi-slide post", group: "social" },
  { key: "story", label: "Story set", short: "Stories", hint: "3-frame story with link", group: "social" },
  { key: "stream", label: "Live stream", short: "Stream", hint: "Sponsored segment / hour on stream", group: "live" },
  { key: "podcast", label: "Podcast ad read", short: "Podcast", hint: "Host-read audio spot", group: "live" },
  { key: "ugc", label: "UGC (no posting)", short: "UGC", hint: "Content for the brand's own channels", group: "live" },
  { key: "link_in_bio", label: "Link in bio / pinned", short: "Link in bio", hint: "Add-on · e.g. 7 days", group: "addon" },
  { key: "usage_rights", label: "Usage rights", short: "Usage", hint: "Add-on · paid ads / whitelisting, per 30 days", group: "addon" },
  { key: "exclusivity", label: "Exclusivity", short: "Exclusivity", hint: "Add-on · no competitors, per month", group: "addon" },
];

export const RATE_GROUPS: { id: RateGroup; label: string }[] = [
  { id: "video", label: "Video" },
  { id: "social", label: "Social posts" },
  { id: "live", label: "Live, audio & UGC" },
  { id: "addon", label: "Add-ons" },
];

/** Deliverables a brand can buy on their own (add-ons excluded). */
export const DELIVERABLE_RATES = RATE_FIELDS.filter((f) => f.group !== "addon");

const isCurrency = (value: unknown): value is Currency => CURRENCIES.some((c) => c.value === value);

const readSkip = (v: unknown): { week: string; total: number } | null => {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  return o && isDayKey(o.week) && Number.isFinite(Number(o.total)) ? { week: o.week, total: Math.round(Number(o.total)) } : null;
};

/** One-off popup counters: short ids → small whole numbers, nothing else kept. */
const readNotices = (v: object): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v).slice(0, 30)) if (/^[a-z0-9-]{1,40}$/.test(k) && Number.isFinite(Number(n))) out[k] = Math.max(0, Math.min(99, Math.round(Number(n))));
  return out;
};

/** Same rules as the server's readSpendConfig (_shared/aiSpend.ts): paid on/off, a monthly cap of $1–$10,000 (default $10). */
export const readAiSpend = (value: unknown): { paid: boolean; monthly: number } => {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const monthly = Number(v.monthly);
  return { paid: v.paid === true, monthly: Number.isFinite(monthly) && monthly >= 1 ? Math.min(Math.round(monthly * 100) / 100, 10_000) : 10 };
};

/** Same rules as the server's readAiPrivacy (_shared/keyring.ts): every provider on unless switched off. */
export type AiPrivacy = { anthropic: boolean; gemini_free: boolean; gemini_paid: boolean; groq: boolean; cloudflare: boolean; openrouter: boolean };
export const readAiPrivacy = (value: unknown): AiPrivacy => {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { anthropic: v.anthropic !== false, gemini_free: v.gemini_free !== false, gemini_paid: v.gemini_paid !== false, groq: v.groq !== false, cloudflare: v.cloudflare !== false, openrouter: v.openrouter !== false };
};

/** Same rules as the server's readClaudeConfig (_shared/aiSpend.ts): a $1–$10,000 monthly Claude cap (default $10), shared unless turned off. */
export const readAiClaude = (value: unknown): { monthly: number; share: boolean } => {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const monthly = Number(v.monthly);
  return { monthly: Number.isFinite(monthly) && monthly >= 1 ? Math.min(Math.round(monthly * 100) / 100, 10_000) : 10, share: v.share !== false };
};

export const normalizePreferences =(value: unknown): WorkspacePreferences => {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const pct = Number(v.default_creator_percent);
  return {
    agency_name: typeof v.agency_name === "string" ? v.agency_name : "",
    currency: isCurrency(v.currency) ? v.currency : DEFAULT_PREFERENCES.currency,
    default_creator_percent: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : DEFAULT_PREFERENCES.default_creator_percent,
    default_deal_model: v.default_deal_model === "percent" ? "percent" : ("fixed" as PayoutModel),
    email_signature: typeof v.email_signature === "string" ? v.email_signature : "",
    // Kept through every load and save (it used to be dropped as an unknown key).
    ...(v.reply_template !== undefined ? { reply_template: readTemplate(v.reply_template) } : {}),
    ...(v.brand_first_email !== undefined ? { brand_first_email: readFirstEmail(v.brand_first_email) } : {}),
    ...(typeof v.brand_first_subject_last === "string" ? { brand_first_subject_last: v.brand_first_subject_last.slice(0, 150) } : {}),
    ...(v.followup_templates !== undefined ? { followup_templates: readTemplates(v.followup_templates) } : {}),
    ...(v.brand_followup_templates !== undefined ? { brand_followup_templates: readTemplates(v.brand_followup_templates) } : {}),
    ...(v.autopilot !== undefined ? { autopilot: readAutopilot(v.autopilot) } : {}),
    ...(v.notices && typeof v.notices === "object" ? { notices: readNotices(v.notices) } : {}),
    ...(v.mailbox_ramp && typeof v.mailbox_ramp === "object" ? { mailbox_ramp: readRamp(v.mailbox_ramp) } : {}),
    ...(readChecked(v.ramp_checked) ? { ramp_checked: readChecked(v.ramp_checked)! } : {}),
    ...(v.mailbox_pins && typeof v.mailbox_pins === "object" ? { mailbox_pins: readPins(v.mailbox_pins) } : {}),
    ...(readSkip(v.goal_skip) ? { goal_skip: readSkip(v.goal_skip)! } : {}),
    ...(v.mailbox_guard !== undefined ? { mailbox_guard: readGuard(v.mailbox_guard) } : {}),
    ...(v.people_finder !== undefined ? { people_finder: readFinder(v.people_finder) } : {}),
    ...(v.ai_spend !== undefined ? { ai_spend: readAiSpend(v.ai_spend) } : {}),
    ...(v.ai_privacy !== undefined ? { ai_privacy: readAiPrivacy(v.ai_privacy) } : {}),
    ...(v.ai_claude !== undefined ? { ai_claude: readAiClaude(v.ai_claude) } : {}),
    action_digest: v.action_digest !== false,
    followup_rules: normalizeFollowupRules(v.followup_rules),
    ...(v.brand_followup_rules && typeof v.brand_followup_rules === "object" ? { brand_followup_rules: normalizeFollowupRules(v.brand_followup_rules) } : {}),
    start_page: v.start_page === "influencers" || v.start_page === "calendar" ? v.start_page : "dashboard",
    daily_email_goal: Number.isFinite(Number(v.daily_email_goal)) && Number(v.daily_email_goal) >= 5 && Number(v.daily_email_goal) <= 500 ? Math.round(Number(v.daily_email_goal)) : 50,
    coach: v.coach !== false,
    youtube_auto: v.youtube_auto !== false,
    // Match's "add sure brand deals by themselves" — off must stay off after a reload.
    ...(typeof v.match_auto_add === "boolean" ? { match_auto_add: v.match_auto_add } : {}),
    youtube_recent: v.youtube_recent === true,
    youtube_criteria: normalizeCriteria(v.youtube_criteria),
    weekly_report: v.weekly_report === "off" || v.weekly_report === "monday" ? v.weekly_report : "sunday",
    weekly_backup: v.weekly_backup !== false,
    weekend: normalizeWeekend(v.weekend),
    not_duplicates: Array.isArray(v.not_duplicates) ? Array.from(new Set(v.not_duplicates.filter((k): k is string => typeof k === "string" && /^(creator|brand):[\w-]{1,64}\|[\w-]{1,64}$/.test(k)))).slice(-1000) : [],
    timezone: typeof v.timezone === "string" && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+){0,3}$/.test(v.timezone) && v.timezone.length <= 64 ? v.timezone : undefined,
  };
};

export const normalizeRates = (value: unknown): RateCard => {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const n = (key: string) => Math.max(0, Number(v[key]) || 0);
  return Object.fromEntries(Object.keys(EMPTY_RATES).map((key) => [key, n(key)])) as unknown as RateCard;
};

// Cost per 1,000 views for a deliverable price — the number brands compare.
export const cpm = (price: number, avgViews: number) => (price > 0 && avgViews > 0 ? (price / avgViews) * 1000 : 0);
