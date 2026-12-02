import type { Activity, Brand, Campaign, Creator, Followup, RecordGhost, WorkspaceData } from "../types";

// Your numbers never shrink because you tidied up (owner, Dec 2026: "I reached 100, 20 replied = 20%; archiving
// one must not make it 19%, and deleting everything must not turn yesterday into 0 emails").
//
//   • Archived records stay in every HISTORY number (emails sent, replies, reply rate, funnel, roster joins,
//     money earned) — they're only left out of what's live now (follow-ups, "negotiating now", the board).
//   • Deleted records leave a ghost: a small copy kept only for those numbers. No notes, drafts, email
//     addresses, files or team — just the dates and stages the reports count, plus the activity / hand-logged
//     touches / agreed deals they had. Their Gmail rows stay in email_events as they always did.
//
// Pure: the app (useStatsData) and the weekly report on the server both use it.

/** Record fields a ghost never keeps (free text you wrote, addresses, heavy blobs). */
const DROP = new Set([
  "notes", "personalization", "draft_subject", "draft_body", "contact_email", "contact_email_label", "secondary_email", "secondary_email_label",
  "team", "audience", "audience_history", "media_kit", "rates_history", "rate_history", "rate_meta", "brief", "intel", "company_check", "discovered",
  "socials", "avatar_url", "avatar_path", "thumbnail_url", "description", "next_action", "next_action_date",
]);

/** The ghost of a record you're deleting for good — built from what the workspace holds right now. */
export function ghostOf(kind: "creator" | "brand", record: Creator | Brand, data: Pick<WorkspaceData, "activities" | "followups" | "campaigns">, now = new Date()): RecordGhost {
  const kept: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record as unknown as Record<string, unknown>)) if (!DROP.has(k)) kept[k] = v;
  const id = record.id;
  const deals = kind === "brand" ? data.campaigns.filter((c) => c.brand_id === id && c.status !== "cancelled") : [];
  return {
    id,
    user_id: record.user_id,
    kind,
    deleted_at: now.toISOString(),
    record: kept,
    activities: data.activities.filter((a) => a.entity_id === id).map((a) => ({ ...a })),
    followups: data.followups.filter((f) => (kind === "creator" ? f.creator_id === id : f.brand_id === id)).map((f) => ({ ...f, note: "" })),
    // Money history only: what was agreed and when (names of the creators on it aren't needed).
    campaigns: deals.map((c) => ({ ...c, notes: "", deliverables: [], creator_ids: [] } as Campaign)),
  };
}

export type StatsData = {
  creators: Creator[];
  brands: Brand[];
  followups: Followup[];
  activities: Activity[];
  campaigns: Campaign[];
  /** Ids of deleted records (ghosts): count them, never link to them. */
  gone: Set<string>;
};

/** Everything the history numbers count: your records (archived included) + the ghosts of deleted ones. */
export function statsData(data: Pick<WorkspaceData, "creators" | "brands" | "followups" | "activities" | "campaigns" | "ghosts">): StatsData {
  const ghosts = (data.ghosts || []).filter((g) => g && g.id && g.record);
  if (!ghosts.length) return { creators: data.creators, brands: data.brands, followups: data.followups, activities: data.activities, campaigns: data.campaigns, gone: new Set() };
  const live = new Set([...data.creators.map((c) => c.id), ...data.brands.map((b) => b.id)]);
  const kept = ghosts.filter((g) => !live.has(g.id)); // restored / re-imported with the same id: the real one wins
  const asRecord = (g: RecordGhost) => ({ socials: [], team: [], name: "Deleted", ...g.record, id: g.id, user_id: g.user_id, archived_at: (g.record.archived_at as string) || g.deleted_at, deleted_at: g.deleted_at });
  const seenCampaign = new Set(data.campaigns.map((c) => c.id));
  return {
    creators: [...data.creators, ...kept.filter((g) => g.kind === "creator").map((g) => asRecord(g) as unknown as Creator)],
    brands: [...data.brands, ...kept.filter((g) => g.kind === "brand").map((g) => asRecord(g) as unknown as Brand)],
    followups: [...data.followups, ...kept.flatMap((g) => g.followups || [])],
    activities: [...data.activities, ...kept.flatMap((g) => g.activities || [])],
    campaigns: [...data.campaigns, ...kept.flatMap((g) => (g.campaigns || []).filter((c) => !seenCampaign.has(c.id)))],
    gone: new Set(kept.map((g) => g.id)),
  };
}

/** Archived or deleted: still counted in history, never in what's live now. */
export const isGoneOrArchived = (r: { archived_at?: string | null }) => !!r.archived_at;
