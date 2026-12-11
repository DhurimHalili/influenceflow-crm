import { forgetOneShot, oneShot } from "../lib/oneShot";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { blankWorkspace } from "../lib/seed";
import { ghostOf } from "../lib/ghosts";
import { readPlan, type StoredPlan } from "../lib/reachPlan";
import { EMPTY_RATES, normalizePreferences, normalizeRates } from "../lib/prefs";
import { cleanWebsite, normalize, OUTREACH_STAGES, setActiveCurrency, overallStars, RATING_DIMS, ratedCount, sanitize, today, uid } from "../lib/utils";
import { hasSupabase, supabase } from "../lib/supabase";
import { changedParts, loadCloudWorkspace, persistCloudWorkspace, workspaceStamps, type WorkspaceStamps } from "../services/supabaseWorkspace";
import { DELETABLE, mergeWorkspace, sameRecord, toBase, type DeletableKind, type Deleted } from "../lib/sync";
import type { Activity, Brand, BrandContact, Campaign, Creator, Followup, Meeting, Profile, TeamMember, WorkspaceData } from "../types";
import { useAuth } from "./AuthContext";
import { socialKey } from "../lib/socials";
import { mergeBriefs } from "../lib/brandBrief";
import { mergeSocialLists } from "../lib/socials";
import { withDealMath } from "../lib/deal";
import { rememberTheme } from "../lib/boot";
import { copyStoreOk, readPair, writePair } from "../lib/workspaceCopy";
import { pastEmailsOf } from "../lib/creatorEmails";

type NewCreator = Omit<Creator, "id" | "user_id" | "created_at" | "status_updated_at" | "archived_at" | "on_roster" | "followup_count" | "last_followup_at" | "lost_reason" | "lost_at" | "draft_subject" | "draft_body" | "stars_engagement" | "rates" | "secondary_email" | "secondary_email_label"> &
  Partial<Pick<Creator, "draft_subject" | "draft_body" | "stars_engagement" | "rates" | "secondary_email" | "secondary_email_label" | "past_emails">>;
type NewBrand = Omit<Brand, "id" | "user_id" | "created_at" | "archived_at" | "lost_reason" | "lost_at" | "status_updated_at" | "draft_subject" | "draft_body"> &
  Partial<Pick<Brand, "draft_subject" | "draft_body">>;
type UpdateOpts = { quiet?: boolean; activity?: string };
type NewContact = Omit<BrandContact, "id" | "user_id" | "created_at" | "lost_reason" | "lost_at">;
type NewCampaign = Omit<Campaign, "id" | "user_id" | "created_at" | "archived_at" | "creator_payout" | "lost_reason" | "lost_at" | "payment_status" | "invoice_due" | "paid_at" | "payout_status" | "payout_model" | "creator_fees"> &
  Partial<Pick<Campaign, "payment_status" | "invoice_due" | "paid_at" | "payout_status" | "payout_model" | "creator_fees">>;
type NewMeeting = Omit<Meeting, "id" | "user_id" | "created_at" | "reminder_sent" | "done"> & { done?: boolean };

export type TouchTarget = { type: "creator" | "brand"; id: string };
type DuplicateMatch = { type: "name" | "link" | "domain"; id: string; label: string };

// A "deal" exists only once two-way engagement happened. Rejecting an
// untouched lead (new/contacted) or a cold thread (no_reply) is NOT a loss —
// only replied-or-beyond moving to denied counts. Campaigns count when
// cancelled out of negotiating/active.
const DEAL_STAGES = ["inbound", "replied", "interested", "negotiating", "roster", "signed"];

export interface LossItem {
  kind: "creator" | "brand" | "contact" | "campaign";
  id: string;
  name: string;
}

type DataContextValue = WorkspaceData & {
  ready: boolean;
  cloudLive: boolean;
  syncState: SyncState;
  syncNow: () => void;
  /** Pushes pending edits and resolves once the cloud confirms (or after a timeout). */
  flushAndWait: (timeoutMs?: number) => Promise<boolean>;
  /** Permanently empties this workspace (keeps the account and settings). */
  resetWorkspace: () => void;
  addCreator: (value: NewCreator) => Creator;
  updateCreator: (id: string, value: Partial<Creator>, opts?: UpdateOpts) => void;
  /** Adds them all at once; returns the new ids in order. */
  addCreators: (values: NewCreator[]) => string[];
  findCreatorDuplicates: (name: string, link: string, ignoreId?: string, links?: string[]) => DuplicateMatch[];
  /** Moves Gmail history, files, links and follow-ups to the kept copy first (server), then removes the other. Resolves false if the move failed (nothing removed). */
  mergeCreators: (keepId: string, removeId: string, merged: Partial<Creator>) => Promise<boolean>;
  addBrand: (value: NewBrand) => Brand;
  updateBrand: (id: string, value: Partial<Brand>, opts?: UpdateOpts) => void;
  completeAction: (kind: "creator" | "brand", id: string) => void;
  /** `people[i]` = the people brand i starts with (its address columns) — saved with it in one go. */
  addBrands: (values: NewBrand[], people?: Omit<NewContact, "brand_id">[][]) => number;
  findBrandDuplicates: (name: string, domain: string, ignoreId?: string, links?: string[]) => DuplicateMatch[];
  mergeBrands: (keepId: string, removeId: string, merged: Partial<Brand>) => Promise<boolean>;
  /** Your verdict on a reply Gmail read as a (maybe) no: 'no' = they said no, 'ok' = they didn't. Saved on the server so Gmail never reads it again. */
  confirmReply: (eventId: string, verdict: "no" | "ok") => Promise<boolean>;
  addContact: (value: NewContact) => BrandContact;
  updateContact: (id: string, value: Partial<BrandContact>) => void;
  deleteContact: (id: string) => void;
  /** Undo of deleteContact: the same person (same id, plan and history links) comes back. */
  restoreContact: (contact: BrandContact) => void;
  /** A brand's email order (Budget owner / Plan B / Leave out): many people at once, one activity line (or none). */
  setPlans: (brandId: string, plans: { id: string; plan: StoredPlan | null }[], activity?: string) => void;
  addCampaign: (value: NewCampaign) => Campaign;
  updateCampaign: (id: string, value: Partial<Campaign>) => void;
  addMeeting: (value: NewMeeting) => Meeting;
  updateMeeting: (id: string, value: Partial<Meeting>, opts?: UpdateOpts) => void;
  deleteMeeting: (id: string) => void;
  archive: (type: "creator" | "brand" | "campaign", ids: string[], restore?: boolean) => void;
  permanentlyDelete: (type: "creator" | "brand" | "campaign", ids: string[]) => void;
  updateProfile: (value: Partial<Profile>) => void;
  logFollowup: (creatorId: string, note?: string) => void;
  /** Removes one logged follow-up (the latest when no id is given). */
  removeFollowup: (creatorId: string, followupId?: string) => void;
  /** Logs a touch by hand on an influencer or a brand: a follow-up you sent, or a reply you got (DM, call…). */
  /** Logs a touch by hand and returns its id (for Undo). */
  /** answer = your answer to their message (not a follow-up): worded as a reply and not counted as a follow-up. */
  logTouch: (target: TouchTarget, touch?: { kind?: "followup" | "reply"; channel?: string; note?: string; at?: string; contactId?: string; answer?: boolean }) => string;
  /** Removes one hand-logged touch (the latest follow-up when no id is given). */
  removeTouch: (target: TouchTarget, followupId?: string) => void;
  /** Reloads from the cloud now (e.g. right after a Gmail sync). */
  refresh: () => void;
  clearFollowups: (creatorId: string) => void;
  pendingLoss: LossItem[];
  resolveLoss: (reason: string | null) => void;
  reviewLoss: (kind: LossItem["kind"], id: string) => void;
  importBackup: (value: WorkspaceData) => void;
  log: (text: string, entity_type?: Activity["entity_type"], entity_id?: string) => void;
};

/**
 * After a merge, every address either copy had must still lead to the kept
 * record (Gmail matches mail by address). One that isn't its email / email 2
 * or already on its team joins the team, marked as from the merge.
 */
const keepAddresses = (kept: Creator, copies: (Creator | undefined)[]): TeamMember[] | undefined => {
  const team = [...(kept.team || [])];
  const has = new Set([kept.contact_email, kept.secondary_email, ...pastEmailsOf(kept.past_emails).map((p) => p.email), ...team.map((t) => t.email)].map((e) => (e || "").trim().toLowerCase()).filter(Boolean));
  for (const copy of copies) {
    if (!copy) continue;
    for (const raw of [copy.contact_email, copy.secondary_email]) {
      const email = (raw || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || has.has(email)) continue;
      has.add(email);
      team.push({ email, role: "team", source: "manual", why: `Kept from merging ${copy.name}`.slice(0, 120), at: new Date().toISOString() });
    }
    for (const t of copy.team || []) {
      const email = (t.email || "").trim().toLowerCase();
      if (!email || has.has(email)) continue;
      has.add(email);
      team.push(t);
    }
  }
  return team.length ? team : kept.team;
};

const DataContext = createContext<DataContextValue | null>(null);

// Fills fields added in later releases so older local snapshots, backups and
// cloud rows all share one shape.
const upgradeWorkspace = (value: WorkspaceData, userId: string): WorkspaceData => ({
  ...value,
  profile: {
    ...blankWorkspace(userId).profile,
    ...value.profile,
    email_templates: Array.isArray(value.profile?.email_templates) ? value.profile.email_templates : [],
    rating_weights: value.profile?.rating_weights || null,
    preferences: normalizePreferences(value.profile?.preferences),
  },
  creators: (value.creators || []).map((c) => ({
    ...c,
    stars_consistency: Number(c.stars_consistency) || 0,
    stars_demographics: Number(c.stars_demographics) || 0,
    stars_niche: Number(c.stars_niche) || 0,
    stars_engagement: Number(c.stars_engagement) || 0,
    rates: normalizeRates(c.rates),
    stars: Number(c.stars) || 0,
    draft_subject: c.draft_subject || "",
    draft_body: c.draft_body || "",
    country: c.country || "",
    secondary_email: c.secondary_email || "",
    secondary_email_label: c.secondary_email_label || "",
    past_emails: pastEmailsOf(c.past_emails),
    priority: c.priority || "none",
    next_action_date: c.next_action_date || null,
  })),
  brands: (value.brands || []).map((b) => ({
    ...b,
    draft_subject: b.draft_subject || "",
    draft_body: b.draft_body || "",
    status_updated_at: b.status_updated_at || b.created_at || new Date().toISOString(),
    priority: b.priority || "none",
    next_action_date: b.next_action_date || null,
    followup_count: Number((b as { followup_count?: number }).followup_count) || 0,
    last_followup_at: (b as { last_followup_at?: string | null }).last_followup_at || null,
  })),
  contacts: value.contacts || [],
  campaigns: (value.campaigns || []).map((c) =>
    withDealMath({
      ...c,
      payout_model: c.payout_model === "fixed" ? "fixed" : "percent",
      creator_fees: c.creator_fees || {},
      payment_status: c.payment_status || "unpaid",
      invoice_due: c.invoice_due || null,
      paid_at: c.paid_at || null,
      payout_status: c.payout_status || "pending",
    }),
  ),
  followups: (value.followups || []).map((f) => ({ ...f, creator_id: f.creator_id || null, brand_id: f.brand_id || null, kind: f.kind === "reply" ? "reply" : "followup", channel: f.channel || "" })),
  emailEvents: (value.emailEvents || []).filter((e) => !e.bounced_at).slice(0, 6000),
  bounces: [...(value.bounces || []), ...(value.emailEvents || []).filter((e) => !!e.bounced_at)].slice(-500),
  meetings: (value.meetings || []).map((m) => ({ ...m, kind: m.kind || "meeting", done: m.done === true })),
  activities: value.activities || [],
});

export type SyncState = "local" | "loading" | "saving" | "synced" | "offline";

// Audit entries kept in memory (and loaded from the cloud). Momentum stats
// for 30/90 days are derived from this log, so it must reach back far enough.
export const ACTIVITY_LIMIT = 3000;

// Backoff for cloud reads/writes that fail (expired token, flaky network).
const RETRY_DELAYS = [2000, 5000, 15000, 30000, 60000];

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id || "guest";
  const storageKey = `influenceflow.workspace.v2.${userId}`;
  // Set while this browser holds edits the cloud has not confirmed yet. It
  // survives reloads, so unsynced work is pushed instead of being replaced by
  // an older cloud copy (the "status jumps back to New" bug).
  const pendingKey = `influenceflow.pending-sync.${userId}`;
  // The last copy this browser knows the cloud had (see lib/sync). Edits are
  // measured against it, so only records really changed here are pushed.
  const baseKey = `influenceflow.sync-base.${userId}`;
  const baseRef = useRef<WorkspaceData | null>(null);
  // Deletes made ON PURPOSE on this device that the cloud hasn't confirmed yet. Only these ever delete a record in
  // the cloud (lib/sync removedIds): a record merely missing from this device's copy is never a delete.
  const deletedKey = `influenceflow.deleted.${userId}`;
  const deletedRef = useRef<Deleted>({});
  // The last download as it came from the cloud, and the fingerprints it matched: a pull
  // downloads only the parts whose fingerprint changed since (often nothing at all).
  const lastCloud = useRef<WorkspaceData | null>(null);
  const lastStamps = useRef<WorkspaceStamps | null>(null);
  const [data, setRawData] = useState<WorkspaceData>(() => blankWorkspace(userId));
  const [ready, setReady] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>("loading");
  // Deals that just died and still need an (optional, skippable) loss reason.
  // In-memory only: never persisted, never synced, gone on reload.
  const [pendingLoss, setPendingLoss] = useState<LossItem[]>([]);
  // Activity rows removed alongside permanently deleted entities, and
  // follow-up rows removed via "clear history". Flushed on the next persist
  // (both tables are otherwise insert-only).
  const activityTombstones = useRef<string[]>([]);
  const followupTombstones = useRef<string[]>([]);
  // Hydrated flips true ONLY after a confirmed successful cloud load for this
  // user. Cloud writes stay disabled until then, so a failed load can never
  // push a blank slate over real rows (the multi-user wipe scenario).
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  // This device's saved copy was read (or the cloud's arrived): its theme is yours, not the blank default.
  const themeKnown = useRef(false);
  const userRef = useRef(userId);
  const dataRef = useRef(data);
  dataRef.current = data;
  // Status changes skip the typing debounce and go to the cloud at once, so
  // leaving a profile right after a click can never strand the move.
  const urgentSave = useRef(false);
  setActiveCurrency(data.profile.preferences?.currency || "USD");
  // Monotonic edit counter: a save only clears the pending flag if no newer
  // edit happened while it was in flight.
  const editVersion = useRef(0);
  const inFlight = useRef(false);
  const pullQueued = useRef(false);
  const pullRef = useRef<() => void>(() => {});
  const queued = useRef(false);
  const retryTimer = useRef<number | undefined>(undefined);
  const retryCount = useRef(0);
  // Audit entries the cloud already has: only new ones are written on save
  // (they are insert-only), keeping every sync small.
  const syncedActivities = useRef<Set<string>>(new Set());

  const writeDeleted = useCallback((value: Deleted) => {
    deletedRef.current = value;
    try {
      if (DELETABLE.some((k) => value[k]?.length)) localStorage.setItem(deletedKey, JSON.stringify(value));
      else localStorage.removeItem(deletedKey);
    } catch {
      // storage unavailable: this session still remembers them
    }
  }, [deletedKey]);
  /** Record a delete the person asked for (button, bulk delete, merge). */
  const markDeleted = useCallback((kind: DeletableKind, ids: string[]) => {
    if (!ids.length) return;
    forgetOneShot(ids);
    const cur = deletedRef.current;
    writeDeleted({ ...cur, [kind]: [...new Set([...(cur[kind] || []), ...ids])] });
  }, [writeDeleted]);

  // This device's saved copy (lib/workspaceCopy): the workspace and its base are written together, from one
  // moment, shortly after a change (and at once when the tab is hidden or closed). IndexedDB where the browser
  // has it; localStorage only where it doesn't — and there a copy that no longer fits is removed, never left stale.
  const storeMode = useRef<"idb" | "local">("local");
  const readyRef = useRef(false);
  const persistTimer = useRef<number | undefined>(undefined);
  const legacyDropped = useRef(false);
  const persistNow = useCallback(() => {
    window.clearTimeout(persistTimer.current);
    persistTimer.current = undefined;
    if (!readyRef.current) return;
    const owner = userRef.current;
    const ws = dataRef.current;
    const base = baseRef.current;
    if (storeMode.current === "idb") {
      void writePair(owner, { ws, base, at: new Date().toISOString() }).then((ok) => {
        // The old localStorage copy (often days old once it stopped fitting) goes once IndexedDB holds this one.
        if (!ok || legacyDropped.current || userRef.current !== owner) return;
        legacyDropped.current = true;
        try {
          localStorage.removeItem(storageKey);
          localStorage.removeItem(baseKey);
        } catch {
          // storage unavailable
        }
      });
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(ws));
      if (base) localStorage.setItem(baseKey, JSON.stringify(base));
      else localStorage.removeItem(baseKey);
    } catch {
      // Too big for localStorage: an older copy left here would open next time as if it were now — drop both.
      try {
        localStorage.removeItem(storageKey);
        localStorage.removeItem(baseKey);
      } catch {
        // storage unavailable: the cloud stays the source of truth
      }
    }
  }, [storageKey, baseKey]);
  const persistSoon = useCallback(() => {
    if (persistTimer.current !== undefined) return;
    persistTimer.current = window.setTimeout(persistNow, 250);
  }, [persistNow]);

  const saveBase = useCallback(
    (value: WorkspaceData) => {
      baseRef.current = toBase(value);
      persistSoon();
    },
    [persistSoon],
  );

  // Fresh cloud copy, minus rows this browser deleted but has not pushed yet.
  const cloudCopy = (cloud: WorkspaceData, owner: string) => {
    const fresh = upgradeWorkspace({ ...cloud, demoSeeded: false }, owner);
    return {
      ...fresh,
      activities: fresh.activities.filter((a) => !activityTombstones.current.includes(a.id)),
      followups: fresh.followups.filter((f) => !followupTombstones.current.includes(f.id)),
    };
  };

  const readPending = useCallback(() => {
    try {
      return localStorage.getItem(pendingKey) === "1";
    } catch {
      return false;
    }
  }, [pendingKey]);
  const writePending = useCallback(
    (value: boolean) => {
      try {
        if (value) localStorage.setItem(pendingKey, "1");
        else localStorage.removeItem(pendingKey);
      } catch {
        // storage unavailable: in-memory editVersion still protects this tab
      }
    },
    [pendingKey],
  );

  // Every user-driven mutation goes through here so it is marked unsynced.
  const setData: typeof setRawData = useCallback(
    (update) => {
      editVersion.current += 1;
      writePending(true);
      if (hasSupabase) setSyncState((prev) => (prev === "offline" ? prev : "saving"));
      setRawData(update);
    },
    [writePending],
  );

  // Load: keyed on the user ID only. Supabase re-emits SIGNED_IN /
  // TOKEN_REFRESHED with a fresh user object on tab focus and every hour;
  // keying on the object re-ran this load mid-session and replaced fresh
  // local edits with the older cloud copy.
  useEffect(() => {
    // The previous account's last change reaches its own copy before anything switches over.
    if (persistTimer.current !== undefined) persistNow();
    userRef.current = userId;
    hydratedRef.current = false;
    setHydrated(false);
    setReady(false);
    readyRef.current = false;
    legacyDropped.current = false;
    window.clearTimeout(persistTimer.current);
    persistTimer.current = undefined;
    retryCount.current = 0;
    try {
      const d = JSON.parse(localStorage.getItem(deletedKey) || "{}") as Deleted;
      deletedRef.current = Object.fromEntries(DELETABLE.map((k) => [k, Array.isArray(d?.[k]) ? d[k]!.filter((x) => typeof x === "string") : []]));
    } catch {
      deletedRef.current = {};
    }
    let cancelled = false;
    let timer: number | undefined;
    const owner = userId;
    const attempt = (n: number) => {
      // Fingerprints first: whatever changes while the download runs shows up as a change next time.
      void workspaceStamps().catch(() => null)
        .then((stamps) => loadCloudWorkspace(owner).then((cloud) => ({ cloud, stamps })))
        .then(({ cloud, stamps }) => {
          if (cancelled || !cloud || userRef.current !== owner) return;
          lastCloud.current = cloud;
          lastStamps.current = stamps;
          const fresh = cloudCopy(cloud, owner);
          const prevBase = baseRef.current;
          syncedActivities.current = new Set(cloud.activities.map((a) => a.id));
          if (readPending() && prevBase) {
            // Edits the cloud never confirmed are kept record by record;
            // everything else (including work from other devices) comes from
            // the cloud. They are pushed on the next save.
            setRawData((current) => mergeWorkspace(current, prevBase, fresh, () => true, ACTIVITY_LIMIT, deletedRef.current));
          } else {
            if (readPending()) writePending(false);
            setRawData(fresh);
          }
          saveBase(fresh);
          hydratedRef.current = true;
          setHydrated(true);
          setSyncState(readPending() ? "saving" : "synced");
        })
        .catch(() => {
          // Offline, expired token or schema hiccup: keep the local snapshot
          // usable, stay read-only against the cloud and try again shortly.
          if (cancelled) return;
          setSyncState("offline");
          timer = window.setTimeout(() => attempt(n + 1), RETRY_DELAYS[Math.min(n, RETRY_DELAYS.length - 1)]);
        });
    };
    void (async () => {
      // This device's saved copy: IndexedDB (lib/workspaceCopy), or the localStorage copy of an older release.
      const idb = await copyStoreOk();
      const pair = idb ? await readPair(owner) : null;
      if (cancelled || userRef.current !== owner) return;
      storeMode.current = idb ? "idb" : "local";
      let local = blankWorkspace(owner);
      let localOk = false;
      let storedBase: WorkspaceData | null = null;
      try {
        if (pair) {
          local = upgradeWorkspace({ ...pair.ws, demoSeeded: false }, owner);
          localOk = true;
          storedBase = pair.base ? upgradeWorkspace(pair.base, owner) : null;
        } else {
          const stored = localStorage.getItem(storageKey);
          if (stored) { local = upgradeWorkspace({ ...(JSON.parse(stored) as WorkspaceData), demoSeeded: false }, owner); localOk = true; }
          const sb = localStorage.getItem(baseKey);
          if (sb) storedBase = upgradeWorkspace(JSON.parse(sb) as WorkspaceData, owner);
        }
      } catch {
        local = blankWorkspace(owner);
        localOk = false;
        storedBase = null;
      }
      themeKnown.current = localOk;
      setRawData(local);
      dataRef.current = local;
      // Base: the stored one, else — when nothing was pending — this copy
      // (it matched the cloud last time). Pending edits with no base can't be
      // told apart from stale data, so the cloud copy wins for those.
      baseRef.current = storedBase;
      // No saved copy on this device (never saved, cleared, or unreadable): there is nothing here to merge — the
      // cloud copy is the truth. Merging an empty copy against an old base once read the whole workspace as deleted.
      if (!localOk) { baseRef.current = null; writePending(false); }
      if (!baseRef.current && !readPending()) baseRef.current = toBase(local);
      readyRef.current = true;
      setReady(true);
      if (!hasSupabase || owner === "guest") {
        setSyncState("local");
        return;
      }
      setSyncState("loading");
      // Another account (or a fresh start): never reuse a previous download.
      lastCloud.current = null;
      lastStamps.current = null;
      attempt(0);
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, userId, readPending]);

  useEffect(() => {
    if (ready) persistSoon();
    // Not before your theme is known: a blank placeholder would flash the default theme over the one you use.
    if (ready && (themeKnown.current || hydrated)) { document.documentElement.dataset.theme = data.profile.theme; rememberTheme(data.profile.theme); }
  }, [data, ready, hydrated, persistSoon]);

  // Save: one write in flight at a time (an older snapshot can never land
  // after a newer one), the newest state queued behind it, automatic retry
  // with backoff, and a flush when the tab is hidden or closed.
  const flush = useCallback(() => {
    if (!hasSupabase || !hydratedRef.current || userRef.current === "guest") return;
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    window.clearTimeout(retryTimer.current);
    const owner = userRef.current;
    const version = editVersion.current;
    const snapshot = dataRef.current;
    const doomed = [...activityTombstones.current];
    const doomedFollowups = [...followupTombstones.current];
    const deletedNow: Deleted = Object.fromEntries(DELETABLE.map((k) => [k, [...(deletedRef.current[k] || [])]]));
    const newActivities = snapshot.activities.filter((a) => !syncedActivities.current.has(a.id));
    inFlight.current = true;
    setSyncState("saving");
    void persistCloudWorkspace({ ...snapshot, activities: newActivities, demoSeeded: false }, owner, baseRef.current, doomed, doomedFollowups, deletedNow)
      .then(() => {
        if (userRef.current !== owner) return;
        saveBase(snapshot);
        retryCount.current = 0;
        newActivities.forEach((a) => syncedActivities.current.add(a.id));
        activityTombstones.current = activityTombstones.current.filter((id) => !doomed.includes(id));
        followupTombstones.current = followupTombstones.current.filter((id) => !doomedFollowups.includes(id));
        const sent = deletedNow;
        writeDeleted(Object.fromEntries(DELETABLE.map((k) => [k, (deletedRef.current[k] || []).filter((id) => !(sent[k] || []).includes(id))])));
        if (editVersion.current === version && !queued.current) {
          writePending(false);
          setSyncState("synced");
        }
      })
      .catch(() => {
        if (userRef.current !== owner) return;
        setSyncState("offline");
        const delay = RETRY_DELAYS[Math.min(retryCount.current, RETRY_DELAYS.length - 1)];
        retryCount.current += 1;
        retryTimer.current = window.setTimeout(() => flush(), delay);
      })
      .finally(() => {
        inFlight.current = false;
        if (queued.current) {
          queued.current = false;
          flush();
        } else if (pullQueued.current) {
          // A refresh asked for while this save ran (e.g. right after a Gmail sync).
          pullQueued.current = false;
          pullRef.current();
        }
      });
  }, [writePending, saveBase, writeDeleted]);

  // Pull: bring in changes made on other devices (phone, other tabs) when
  // this one is opened, refocused or reconnects, and every 45 s while it is
  // on screen. Local edits not yet pushed are kept record by record.
  const pull = useCallback(() => {
    if (!hasSupabase || !hydratedRef.current || userRef.current === "guest") return;
    // Busy: run once the current save or load is done, never drop the request —
    // a dropped refresh after a Gmail sync left new mail off the dashboard.
    if (inFlight.current) {
      pullQueued.current = true;
      return;
    }
    const owner = userRef.current;
    inFlight.current = true;
    void (async () => {
      const stamps = await workspaceStamps().catch(() => null);
      const prev = lastCloud.current;
      const only = stamps && lastStamps.current && prev ? changedParts(lastStamps.current, stamps) : undefined;
      // Nothing changed in the cloud since the last download: nothing to download.
      if (only && only.size === 0) return null;
      const cloud = await loadCloudWorkspace(owner, only ? { only, prev } : undefined);
      if (cloud && userRef.current === owner) { lastCloud.current = cloud; lastStamps.current = stamps; }
      return cloud;
    })()
      .then((cloud) => {
        if (!cloud || userRef.current !== owner) return;
        const fresh = cloudCopy(cloud, owner);
        const prevBase = baseRef.current;
        const wasSynced = syncedActivities.current;
        syncedActivities.current = new Set([...wasSynced, ...cloud.activities.map((a) => a.id)]);
        setRawData((current) => {
          const merged = mergeWorkspace(current, prevBase, fresh, (id) => !wasSynced.has(id), ACTIVITY_LIMIT, deletedRef.current);
          return sameRecord(merged, current) ? current : merged;
        });
        saveBase(fresh);
      })
      .catch(() => {
        // Offline or token hiccup: the next focus or tick tries again.
      })
      .finally(() => {
        inFlight.current = false;
        if (queued.current || readPending()) {
          queued.current = false;
          flush();
        } else if (pullQueued.current) {
          pullQueued.current = false;
          pullRef.current();
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flush, readPending, saveBase]);
  pullRef.current = pull;

  useEffect(() => {
    if (!hasSupabase || !hydrated || !user) return;
    const onShow = () => {
      if (document.visibilityState === "visible") pull();
    };
    const tick = window.setInterval(onShow, 45000);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    window.addEventListener("online", onShow);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
      window.removeEventListener("online", onShow);
    };
  }, [hydrated, user, pull]);

  useEffect(() => {
    if (!hasSupabase || !hydrated || !ready || !user) return;
    if (!readPending()) return;
    const timer = window.setTimeout(() => {
      urgentSave.current = false;
      flush();
    }, urgentSave.current ? 0 : 600);
    return () => window.clearTimeout(timer);
  }, [data, hydrated, ready, user, flush, readPending]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      if (persistTimer.current !== undefined) persistNow();
      if (readPending()) flush();
    };
    const onLeave = () => {
      if (persistTimer.current !== undefined) persistNow();
      if (readPending()) flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("online", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("online", onLeave);
      window.clearTimeout(retryTimer.current);
    };
  }, [flush, readPending, persistNow]);

  // First contact date for a record entering the pipeline. Status "new"
  // never carries one; any later stage defaults to today unless given.
  const contactDateFor = (status: string, given: string | null | undefined) =>
    OUTREACH_STAGES.includes(status) ? given || today() : null;

  const addActivity = (workspace: WorkspaceData, text: string, entity_type?: Activity["entity_type"], entity_id?: string) => {
    const activity: Activity = { id: uid(), user_id: userId, text: sanitize(text), at: new Date().toISOString(), entity_type, entity_id };
    return { ...workspace, activities: [activity, ...workspace.activities].slice(0, ACTIVITY_LIMIT) };
  };

  const log = useCallback(
    (text: string, entity_type?: Activity["entity_type"], entity_id?: string) => {
      setData((current) => addActivity(current, text, entity_type, entity_id));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId],
  );

  const findCreatorDuplicates = useCallback(
    (name: string, link: string, ignoreId?: string, links: string[] = []) => {
      const safeName = normalize(name);
      // Any of their profiles counts: the same Instagram on two records is
      // the same person, however the link was written.
      const wanted = new Set([link, ...links].map((value) => value && socialKey(value)).filter(Boolean));
      const matches: DuplicateMatch[] = [];
      data.creators
        .filter((item) => item.id !== ignoreId && !item.archived_at)
        .forEach((item) => {
          if (safeName && normalize(item.name) === safeName) matches.push({ type: "name", id: item.id, label: item.name });
          else if (wanted.size && [item.channel_link, ...(item.socials || []).map((social) => social.url)].some((value) => value && wanted.has(socialKey(value)))) matches.push({ type: "link", id: item.id, label: item.name });
        });
      return matches;
    },
    [data.creators],
  );

  // A double click / held Enter makes one, not two (lib/oneShot.ts).
  const addCreator = (value: NewCreator) => oneShot("creator", value, () => addCreatorNow(value));
  const addCreatorNow = (value: NewCreator) => {
    const creator: Creator = {
      ...value,
      id: uid(),
      user_id: userId,
      name: sanitize(value.name),
      notes: sanitize(value.notes),
      draft_subject: value.draft_subject || "",
      draft_body: value.draft_body || "",
      secondary_email: value.secondary_email || "",
      secondary_email_label: value.secondary_email_label || "",
      past_emails: pastEmailsOf(value.past_emails),
      stars_engagement: value.stars_engagement || 0,
      rates: value.rates || { ...EMPTY_RATES },
      date_contacted: contactDateFor(value.pipeline_status, value.date_contacted),
      stars: overallStars(value, data.profile.rating_weights),
      on_roster: ["roster", "signed"].includes(value.pipeline_status),
      status_updated_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      archived_at: null,
      followup_count: 0,
      last_followup_at: null,
      lost_reason: "",
      lost_at: null,
    };
    setData((current) => addActivity({ ...current, creators: [creator, ...current.creators] }, `${creator.name} added to influencers`, "creator", creator.id));
    return creator;
  };

  // A double click / held Enter makes one, not two (lib/oneShot.ts).
  const addCreators = (values: NewCreator[]) => oneShot("creators", values, () => addCreatorsNow(values));
  const addCreatorsNow = (values: NewCreator[]) => {
    const stamp = new Date().toISOString();
    const additions = values.map((value) => ({
      ...value,
      id: uid(),
      user_id: userId,
      name: sanitize(value.name),
      notes: sanitize(value.notes),
      draft_subject: value.draft_subject || "",
      draft_body: value.draft_body || "",
      secondary_email: value.secondary_email || "",
      secondary_email_label: value.secondary_email_label || "",
      past_emails: pastEmailsOf(value.past_emails),
      stars_engagement: value.stars_engagement || 0,
      rates: value.rates || { ...EMPTY_RATES },
      date_contacted: contactDateFor(value.pipeline_status, value.date_contacted),
      stars: overallStars(value, data.profile.rating_weights),
      on_roster: ["roster", "signed"].includes(value.pipeline_status),
      status_updated_at: stamp,
      created_at: stamp,
      archived_at: null,
      followup_count: 0,
      last_followup_at: null,
      lost_reason: "",
      lost_at: null,
    }));
    setData((current) => addActivity({ ...current, creators: [...additions, ...current.creators] }, `${additions.length} influencers imported`, "system"));
    return additions.map((a) => a.id);
  };

  const queueLoss = (item: LossItem) =>
    setPendingLoss((prev) => (prev.some((p) => p.kind === item.kind && p.id === item.id) ? prev : [...prev, item]));

  const resolveLoss = (reason: string | null) => {
    const items = pendingLoss;
    if (!items.length) return;
    // Quiet update: the status change itself was already logged, so no new
    // activity entry — only the reason stamp.
    setData((current) => {
      let next = current;
      for (const item of items) {
        if (item.kind === "creator")
          next = { ...next, creators: next.creators.map((c) => (c.id === item.id ? { ...c, lost_reason: reason || "" } : c)) };
        else if (item.kind === "brand")
          next = { ...next, brands: next.brands.map((b) => (b.id === item.id ? { ...b, lost_reason: reason || "" } : b)) };
        else if (item.kind === "contact")
          next = { ...next, contacts: next.contacts.map((c) => (c.id === item.id ? { ...c, lost_reason: reason || "" } : c)) };
        else next = { ...next, campaigns: next.campaigns.map((c) => (c.id === item.id ? { ...c, lost_reason: reason || "" } : c)) };
      }
      return next;
    });
    setPendingLoss([]);
  };

  const reviewLoss = (kind: LossItem["kind"], id: string) => {
    const found =
      kind === "creator"
        ? data.creators.filter((c) => c.id === id && c.pipeline_status === "denied" && c.lost_at).map((c) => c.name)
        : kind === "brand"
          ? data.brands.filter((b) => b.id === id && b.pipeline_status === "denied" && b.lost_at).map((b) => b.name)
          : kind === "contact"
            ? data.contacts
                .filter((c) => c.id === id && c.pipeline_status === "denied" && c.lost_at)
                .map((c) => `${c.first_name} ${c.last_name}`.trim() || "Brand contact")
            : data.campaigns.filter((c) => c.id === id && c.status === "cancelled" && c.lost_at).map((c) => c.name);
    if (found.length) queueLoss({ kind, id, name: found[0] });
  };

  const updateCreator = (id: string, value: Partial<Creator>, opts?: { quiet?: boolean; activity?: string }) => {
    if (value.pipeline_status) urgentSave.current = true;
    const before = data.creators.find((item) => item.id === id);
    const toDenied = value.pipeline_status === "denied" && before?.pipeline_status !== "denied";
    const lostStamp = toDenied && before && DEAL_STAGES.includes(before.pipeline_status) ? new Date().toISOString() : null;
    const clearLoss = !!value.pipeline_status && value.pipeline_status !== "denied" && before?.pipeline_status === "denied";
    // Explicit undo: moving back to New erases the contact date, so the
    // Emails-sent tile drops it. Moving anywhere else keeps history.
    const resetContact = value.pipeline_status === "new" && before?.pipeline_status !== "new";
    // Overall rating always follows the four dimensions and current weights.
    const touchesDims = RATING_DIMS.some((dim) => value[dim.key] !== undefined);
    setData((current) => {
      const existing = current.creators.find((item) => item.id === id);
      const statusChanged = !!value.pipeline_status && existing?.pipeline_status !== value.pipeline_status;
      // Moving into any outreach stage stamps the first-contact date the
      // moment it happens — wherever the move is made (profile, table,
      // kanban, cards, bulk). An existing date is never overwritten.
      const stampContact =
        statusChanged && !!value.pipeline_status && OUTREACH_STAGES.includes(value.pipeline_status) && !(value.date_contacted ?? existing?.date_contacted);
      const creators = current.creators.map((item) =>
        item.id === id
          ? {
              ...item,
              ...value,
              name: value.name ? sanitize(value.name) : item.name,
              notes: value.notes !== undefined ? sanitize(value.notes) : item.notes,
              on_roster: value.pipeline_status ? ["roster", "signed"].includes(value.pipeline_status) : item.on_roster,
              status_updated_at: statusChanged ? new Date().toISOString() : item.status_updated_at,
              ...(statusChanged ? { status_source: value.status_source || "manual" } : {}),
              ...(touchesDims ? { stars: overallStars({ ...item, ...value }, current.profile.rating_weights) } : {}),
              ...(toDenied ? { lost_reason: "", lost_at: lostStamp } : {}),
              ...(stampContact ? { date_contacted: today() } : {}),
              ...(resetContact ? { date_contacted: null } : {}),
              ...(clearLoss ? { lost_reason: "", lost_at: null } : {}),
              // On the Bench and you moved them yourself: you've seen this status (no "moved while on the Bench" popup).
              ...(statusChanged && item.benched_at && value.bench === undefined ? { bench: { ...(item.bench || {}), seen: value.pipeline_status } } : {}),
            }
          : item,
      );
      const next = { ...current, creators };
      if (opts?.quiet && !statusChanged) return next;
      return addActivity(
        next,
        opts?.activity || `${before?.name || "Influencer"} updated${statusChanged ? ` to ${value.pipeline_status}` : ""}`,
        "creator",
        id,
      );
    });
    if (toDenied && lostStamp && before) queueLoss({ kind: "creator", id, name: before.name });
  };

  /** Server first: the duplicate's Gmail history, files, follow-ups and links move to the kept record before the duplicate is deleted. */
  const moveHistory = async (kind: "creator" | "brand", keepId: string, removeId: string) => {
    if (!hasSupabase || userId === "guest") return true;
    const { error } = await supabase.rpc("merge_records", { p_kind: kind, p_keep: keepId, p_remove: removeId });
    if (error) console.warn("[merge] history not moved", error.code);
    return !error;
  };

  const confirmReply = async (eventId: string, verdict: "no" | "ok") => {
    if (hasSupabase && userId !== "guest") {
      const { error } = await supabase.rpc("confirm_reply", { p_event: eventId, p_verdict: verdict });
      if (error) { console.warn("[reply] verdict not saved", error.code); return false; }
    }
    setData((current) => ({ ...current, emailEvents: (current.emailEvents || []).map((e) => (e.id === eventId ? { ...e, reply_kind: verdict === "ok" ? "" : "no" } : e)) }));
    return true;
  };

  const mergeCreators = async (keepId: string, removeId: string, merged: Partial<Creator>) => {
    if (!(await moveHistory("creator", keepId, removeId))) return false;
    markDeleted("creators", [removeId]);
    setData((current) => {
      const removed = current.creators.find((item) => item.id === removeId);
      const kept = current.creators.find((item) => item.id === keepId);
      const creators = current.creators.filter((item) => item.id !== removeId).map((item) => {
        if (item.id !== keepId) return item;
        const next = { ...item, ...merged };
        // Socials from both records survive; the chosen channel stays main.
        const pool = [...(next.socials || []), ...(item.socials || []), ...(removed?.socials || [])];
        const seen = new Set<string>();
        const socials = pool.filter((social) => { const key = socialKey(social.url); if (seen.has(key)) return false; seen.add(key); return true; });
        const mainIndex = socials.findIndex((social) => next.channel_link && socialKey(social.url) === socialKey(next.channel_link));
        if (mainIndex > 0) socials.unshift(...socials.splice(mainIndex, 1));
        return { ...next, socials, stars: overallStars(next, current.profile.rating_weights) };
      });
      const campaigns = current.campaigns.map((campaign) => ({
        ...campaign,
        creator_ids: Array.from(new Set(campaign.creator_ids.map((cid) => (cid === removeId ? keepId : cid)))),
      }));
      const meetings = current.meetings.map((meeting) =>
        meeting.related_type === "creator" && meeting.related_id === removeId ? { ...meeting, related_id: keepId } : meeting,
      );
      // Follow-up history and the audit trail move to the kept profile, so
      // counts and momentum stats stay exact after a merge.
      const followups = current.followups.map((f) => (f.creator_id === removeId ? { ...f, creator_id: keepId } : f));
      const movedActivities = current.activities.filter((a) => a.entity_id === removeId).map((a) => a.id);
      movedActivities.forEach((id) => syncedActivities.current.delete(id));
      const activities = current.activities.map((a) => (a.entity_id === removeId ? { ...a, entity_id: keepId } : a));
      const keptFollowups = followups.filter((f) => f.creator_id === keepId);
      const lastFollowup = keptFollowups.map((f) => f.at).sort().pop() || null;
      const creatorsWithHistory = creators.map((item) =>
        item.id === keepId ? { ...item, followup_count: keptFollowups.length || (item.followup_count || 0) + (removed?.followup_count || 0), last_followup_at: lastFollowup || item.last_followup_at || removed?.last_followup_at || null } : item,
      );
      // An address that only the duplicate had keeps counting for them: Gmail
      // matches mail by address, so it moves to their team instead of vanishing.
      // Earlier addresses of both stay earlier addresses (still theirs for Gmail, never written to).
      const finalCreators = creatorsWithHistory.map((item) => (item.id === keepId ? { ...item, team: keepAddresses(item, [kept, removed]), past_emails: pastEmailsOf([...(item.past_emails || []), ...(kept?.past_emails || []), ...(removed?.past_emails || [])].filter((p) => p.email !== (item.contact_email || "").trim().toLowerCase())) } : item));
      const emailEvents = (current.emailEvents || []).filter((e) => !(e.entity_id === removeId && (current.emailEvents || []).some((k) => k.entity_id === keepId && k.gmail_id === e.gmail_id))).map((e) => (e.entity_id === removeId ? { ...e, entity_id: keepId } : e));
      return addActivity({ ...current, creators: finalCreators, campaigns, meetings, followups, activities, emailEvents }, `Merged ${removed?.name} into ${kept?.name}; emails, files and history moved over`, "creator", keepId);
    });
    return true;
  };

  const findBrandDuplicates = useCallback(
    (name: string, domain: string, ignoreId?: string, links: string[] = []) => {
      const safeName = normalize(name);
      const safeDomain = normalize(domain)
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/.*$/, "");
      const wanted = new Set(links.map((value) => socialKey(value)).filter(Boolean));
      const matches: DuplicateMatch[] = [];
      data.brands
        .filter((item) => item.id !== ignoreId && !item.archived_at)
        .forEach((item) => {
          if (safeName && normalize(item.name) === safeName) matches.push({ type: "name", id: item.id, label: item.name });
          else if (
            safeDomain &&
            normalize(item.domain).replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "") === safeDomain
          )
            matches.push({ type: "domain", id: item.id, label: item.name });
          else if (wanted.size && (item.socials || []).some((social) => wanted.has(socialKey(social.url))))
            matches.push({ type: "domain", id: item.id, label: item.name });
        });
      return matches;
    },
    [data.brands],
  );

  // A double click / held Enter makes one, not two (lib/oneShot.ts).
  const addBrand = (value: NewBrand) => oneShot("brand", value, () => addBrandNow(value));
  const addBrandNow = (value: NewBrand) => {
    const brand: Brand = {
      ...value,
      id: uid(),
      user_id: userId,
      name: sanitize(value.name),
      domain: cleanWebsite(value.domain || ""),
      notes: sanitize(value.notes),
      draft_subject: value.draft_subject || "",
      draft_body: value.draft_body || "",
      date_contacted: contactDateFor(value.pipeline_status, value.date_contacted),
      status_updated_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      archived_at: null,
      lost_reason: "",
      lost_at: null,
    };
    setData((current) => addActivity({ ...current, brands: [brand, ...current.brands] }, `${brand.name} added to brands`, "brand", brand.id));
    return brand;
  };

  // A double click / held Enter makes one, not two (lib/oneShot.ts).
  const addBrands = (values: NewBrand[], people: Omit<NewContact, "brand_id">[][] = []) => oneShot("brands", { values, people }, () => addBrandsNow(values, people));
  const addBrandsNow = (values: NewBrand[], people: Omit<NewContact, "brand_id">[][]) => {
    const stamp = new Date().toISOString();
    const additions = values.map((value) => ({
      ...value,
      id: uid(),
      user_id: userId,
      name: sanitize(value.name),
      domain: cleanWebsite(value.domain || ""),
      notes: sanitize(value.notes),
      draft_subject: value.draft_subject || "",
      draft_body: value.draft_body || "",
      date_contacted: contactDateFor(value.pipeline_status, value.date_contacted),
      status_updated_at: stamp,
      created_at: stamp,
      archived_at: null,
      lost_reason: "",
      lost_at: null,
    }));
    const folks: BrandContact[] = additions.flatMap((brand, i) => (people[i] || []).map((value) => ({
      ...value, id: uid(), user_id: userId, brand_id: brand.id,
      first_name: sanitize(value.first_name), last_name: sanitize(value.last_name), notes: sanitize(value.notes),
      date_contacted: contactDateFor(value.pipeline_status, value.date_contacted), created_at: stamp, lost_reason: "", lost_at: null,
      email_added_at: value.email?.trim() ? stamp : null,
    })));
    setData((current) => addActivity({ ...current, brands: [...additions, ...current.brands], contacts: [...folks, ...current.contacts] }, `${additions.length} brands imported${folks.length ? ` with ${folks.length} people` : ""}`, "system"));
    return additions.length;
  };

  const updateBrand = (id: string, value: Partial<Brand>, opts?: { quiet?: boolean; activity?: string }) => {
    if (value.pipeline_status) urgentSave.current = true;
    const before = data.brands.find((item) => item.id === id);
    const toDenied = value.pipeline_status === "denied" && before?.pipeline_status !== "denied";
    const lostStamp = toDenied && before && DEAL_STAGES.includes(before.pipeline_status) ? new Date().toISOString() : null;
    const clearLoss = !!value.pipeline_status && value.pipeline_status !== "denied" && before?.pipeline_status === "denied";
    const resetContact = value.pipeline_status === "new" && before?.pipeline_status !== "new";
    setData((current) => {
      const existing = current.brands.find((item) => item.id === id);
      const statusChanged = !!value.pipeline_status && existing?.pipeline_status !== value.pipeline_status;
      const stampContact =
        statusChanged && !!value.pipeline_status && OUTREACH_STAGES.includes(value.pipeline_status) && !(value.date_contacted ?? existing?.date_contacted);
      const brands = current.brands.map((item) =>
        item.id === id
          ? {
              ...item,
              ...value,
              name: value.name ? sanitize(value.name) : item.name,
              ...(value.domain !== undefined ? { domain: cleanWebsite(value.domain) } : {}),
              notes: value.notes !== undefined ? sanitize(value.notes) : item.notes,
              status_updated_at: statusChanged ? new Date().toISOString() : item.status_updated_at,
              ...(statusChanged ? { status_source: value.status_source || "manual" } : {}),
              ...(toDenied ? { lost_reason: "", lost_at: lostStamp } : {}),
              ...(stampContact ? { date_contacted: today() } : {}),
              ...(resetContact ? { date_contacted: null } : {}),
              ...(clearLoss ? { lost_reason: "", lost_at: null } : {}),
            }
          : item,
      );
      const next = { ...current, brands };
      if (opts?.quiet && !statusChanged) return next;
      return addActivity(
        next,
        opts?.activity || `${before?.name || "Brand"} updated${statusChanged ? ` to ${value.pipeline_status}` : ""}`,
        "brand",
        id,
      );
    });
    if (toDenied && lostStamp && before) queueLoss({ kind: "brand", id, name: before.name });
  };

  const mergeBrands = async (keepId: string, removeId: string, merged: Partial<Brand>) => {
    if (!(await moveHistory("brand", keepId, removeId))) return false;
    markDeleted("brands", [removeId]);
    setData((current) => {
      const removed = current.brands.find((item) => item.id === removeId);
      const kept = current.brands.find((item) => item.id === keepId);
      // The brief and socials of both records are combined, never lost.
      const brands = current.brands.filter((item) => item.id !== removeId).map((item) => (item.id === keepId ? { ...item, ...merged, brief: mergeBriefs(item.brief, removed?.brief), socials: mergeSocialLists(item.socials, removed?.socials) } : item));
      const contacts = current.contacts.map((contact) => (contact.brand_id === removeId ? { ...contact, brand_id: keepId } : contact));
      const campaigns = current.campaigns.map((campaign) => (campaign.brand_id === removeId ? { ...campaign, brand_id: keepId } : campaign));
      const meetings = current.meetings.map((meeting) =>
        meeting.related_type === "brand" && meeting.related_id === removeId ? { ...meeting, related_id: keepId } : meeting,
      );
      // Follow-ups, the timeline and Gmail history move too (they used to stay behind on the deleted copy).
      const followups = current.followups.map((f) => (f.brand_id === removeId ? { ...f, brand_id: keepId } : f));
      current.activities.filter((a) => a.entity_id === removeId).forEach((a) => syncedActivities.current.delete(a.id));
      const activities = current.activities.map((a) => (a.entity_id === removeId ? { ...a, entity_id: keepId } : a));
      const emailEvents = (current.emailEvents || []).filter((e) => !(e.entity_id === removeId && (current.emailEvents || []).some((k) => k.entity_id === keepId && k.gmail_id === e.gmail_id))).map((e) => (e.entity_id === removeId ? { ...e, entity_id: keepId } : e));
      return addActivity({ ...current, brands, contacts, campaigns, meetings, followups, activities, emailEvents }, `Merged ${removed?.name} into ${kept?.name}; contacts, emails and history moved over`, "brand", keepId);
    });
    return true;
  };

  // A double click / held Enter makes one, not two (lib/oneShot.ts).
  const addContact = (value: NewContact) => oneShot("contact", value, () => addContactNow(value));
  const addContactNow = (value: NewContact) => {
    const contact: BrandContact = {
      ...value,
      id: uid(),
      user_id: userId,
      first_name: sanitize(value.first_name),
      last_name: sanitize(value.last_name),
      notes: sanitize(value.notes),
      date_contacted: contactDateFor(value.pipeline_status, value.date_contacted),
      created_at: new Date().toISOString(),
      lost_reason: "",
      lost_at: null,
    };
    // Same rule as the database's stamp (it has the last word): an email now = found now.
    contact.email_added_at = contact.email?.trim() ? contact.created_at : null;
    setData((current) =>
      addActivity({ ...current, contacts: [contact, ...current.contacts] }, `${contact.first_name} ${contact.last_name} added as brand contact`, "brand", contact.brand_id),
    );
    return contact;
  };
  const updateContact = (id: string, value: Partial<BrandContact>) => {
    if (value.pipeline_status) urgentSave.current = true;
    const contact = data.contacts.find((item) => item.id === id);
    const toDenied = value.pipeline_status === "denied" && contact?.pipeline_status !== "denied";
    const lostStamp = toDenied && contact && DEAL_STAGES.includes(contact.pipeline_status) ? new Date().toISOString() : null;
    const clearLoss = !!value.pipeline_status && value.pipeline_status !== "denied" && contact?.pipeline_status === "denied";
    const resetContact = !!value.pipeline_status && value.pipeline_status === "new" && contact?.pipeline_status !== "new";
    const label = contact ? `${contact.first_name} ${contact.last_name}`.trim() || "Brand contact" : "Brand contact";
    setData((current) => {
      const existing = current.contacts.find((item) => item.id === id);
      // A new or different address = an email found now (the database stamps the same; it has the last word).
      const newEmail = value.email !== undefined && value.email.trim().toLowerCase() !== (existing?.email || "").trim().toLowerCase();
      const statusChanged = !!value.pipeline_status && existing?.pipeline_status !== value.pipeline_status;
      const stampContact =
        statusChanged && !!value.pipeline_status && OUTREACH_STAGES.includes(value.pipeline_status) && !(value.date_contacted ?? existing?.date_contacted);
      return addActivity(
        {
          ...current,
          contacts: current.contacts.map((item) =>
            item.id === id
              ? {
                  ...item,
                  ...value,
                  ...(toDenied ? { lost_reason: "", lost_at: lostStamp } : {}),
                  ...(stampContact ? { date_contacted: today() } : {}),
                  ...(resetContact ? { date_contacted: null } : {}),
                  ...(clearLoss ? { lost_reason: "", lost_at: null } : {}),
                  ...(newEmail ? { email_added_at: value.email?.trim() ? new Date().toISOString() : null } : {}),
                  // Your choice wins over older mail: Gmail only moves this person with an email newer than this.
                  ...(statusChanged ? { status_updated_at: new Date().toISOString() } : {}),
                }
              : item,
          ),
        },
        `${label} updated${statusChanged ? ` to ${value.pipeline_status}` : ""}`,
        "brand",
        contact?.brand_id,
      );
    });
    if (toDenied && lostStamp && contact) queueLoss({ kind: "contact", id, name: label });
  };
  const setPlans = (brandId: string, plans: { id: string; plan: StoredPlan | null }[], activity?: string) => {
    const next = new Map(plans.map((p) => [p.id, p.plan ? readPlan(p.plan) : null]));
    if (!next.size) return;
    setData((current) => {
      const contacts = current.contacts.map((c) => (c.brand_id === brandId && next.has(c.id) ? { ...c, plan: next.get(c.id) ?? null } : c));
      return activity ? addActivity({ ...current, contacts }, activity, "brand", brandId) : { ...current, contacts };
    });
  };
  const deleteContact = (id: string) => {
    markDeleted("contacts", [id]);
    return setData((current) => {
      const contact = current.contacts.find((item) => item.id === id);
      const label = contact ? `${contact.first_name} ${contact.last_name}`.trim() || "Brand contact" : "Brand contact";
      return addActivity(
        { ...current, contacts: current.contacts.filter((item) => item.id !== id) },
        `${label} removed`,
        "brand",
        contact?.brand_id,
      );
    });
  };

  const restoreContact = (contact: BrandContact) => {
    // Not deleted after all: drop it from the pending deletes (if the delete already ran, the next save inserts it again).
    const cur = deletedRef.current;
    if ((cur.contacts || []).includes(contact.id)) writeDeleted({ ...cur, contacts: (cur.contacts || []).filter((x) => x !== contact.id) });
    setData((current) => current.contacts.some((c) => c.id === contact.id) ? current : addActivity({ ...current, contacts: [contact, ...current.contacts] }, `${`${contact.first_name} ${contact.last_name}`.trim() || "Brand contact"} restored`, "brand", contact.brand_id));
  };

  // A double click / held Enter makes one, not two (lib/oneShot.ts).
  const addCampaign = (value: NewCampaign) => oneShot("campaign", value, () => addCampaignNow(value));
  const addCampaignNow = (value: NewCampaign) => {
    const campaign: Campaign = withDealMath({
      ...value,
      id: uid(),
      user_id: userId,
      name: sanitize(value.name),
      notes: sanitize(value.notes),
      payout_model: value.payout_model === "fixed" ? "fixed" : "percent",
      creator_fees: value.creator_fees || {},
      creator_payout: 0,
      payment_status: value.payment_status || "unpaid",
      invoice_due: value.invoice_due || null,
      paid_at: value.paid_at || null,
      payout_status: value.payout_status || "pending",
      created_at: new Date().toISOString(),
      archived_at: null,
      lost_reason: "",
      lost_at: null,
    });
    setData((current) => addActivity({ ...current, campaigns: [campaign, ...current.campaigns] }, `${campaign.name} campaign created`, "campaign", campaign.id));
    return campaign;
  };

  const updateCampaign = (id: string, value: Partial<Campaign>) => {
    if (value.status) urgentSave.current = true;
    const before = data.campaigns.find((item) => item.id === id);
    const toCancelled = value.status === "cancelled" && before?.status !== "cancelled";
    const lostStamp = toCancelled && before && ["negotiating", "active"].includes(before.status) ? new Date().toISOString() : null;
    const clearLoss = !!value.status && value.status !== "cancelled" && before?.status === "cancelled";
    setData((current) => {
      const campaigns = current.campaigns.map((item) => {
        if (item.id !== id) return item;
        // Paid stamps the payment date; moving back un-stamps it.
        const paidStamp =
          value.payment_status === "paid" && item.payment_status !== "paid"
            ? { paid_at: value.paid_at || new Date().toISOString() }
            : value.payment_status && value.payment_status !== "paid"
              ? { paid_at: null }
              : {};
        const next = {
          ...item,
          ...value,
          ...paidStamp,
          ...(toCancelled ? { lost_reason: "", lost_at: lostStamp } : {}),
          ...(clearLoss ? { lost_reason: "", lost_at: null } : {}),
        };
        return withDealMath(next);
      });
      const label = before?.name || "Campaign";
      const text = value.status
        ? `${label} updated to ${value.status}`
        : value.payment_status
          ? `${label} invoice ${value.payment_status === "paid" ? "paid by brand" : value.payment_status === "invoiced" ? "sent to brand" : "marked unpaid"}`
          : value.payout_status
            ? `${label} creator payout ${value.payout_status === "paid" ? "sent" : "marked pending"}`
            : value.agreed_payment !== undefined || value.creator_fees !== undefined || value.payout_model !== undefined || value.agency_percent !== undefined
              ? `${label} deal terms updated`
              : `${label} updated`;
      return addActivity({ ...current, campaigns }, text, "campaign", id);
    });
    if (toCancelled && lostStamp && before) queueLoss({ kind: "campaign", id, name: before.name });
  };

  // A double click / held Enter makes one, not two (lib/oneShot.ts).
  const addMeeting = (value: NewMeeting) => oneShot("meeting", value, () => addMeetingNow(value));
  const addMeetingNow = (value: NewMeeting) => {
    const meeting: Meeting = {
      ...value,
      id: uid(),
      user_id: userId,
      title: sanitize(value.title),
      notes: sanitize(value.notes),
      done: value.done ?? false,
      reminder_sent: false,
      created_at: new Date().toISOString(),
    };
    setData((current) => addActivity({ ...current, meetings: [...current.meetings, meeting] }, `${meeting.title} added to calendar`, "meeting", meeting.id));
    return meeting;
  };
  const updateMeeting = (id: string, value: Partial<Meeting>, opts?: UpdateOpts) =>
    setData((current) => {
      const meeting = current.meetings.find((item) => item.id === id);
      // A new reminder time re-arms the browser alert.
      const rearm = value.remind_at !== undefined && value.remind_at !== meeting?.remind_at && value.reminder_sent === undefined;
      const next = {
        ...current,
        meetings: current.meetings.map((item) =>
          item.id === id ? { ...item, ...value, ...(value.title !== undefined ? { title: sanitize(value.title) } : {}), ...(rearm ? { reminder_sent: false } : {}) } : item,
        ),
      };
      if (opts?.quiet || (Object.keys(value).length === 1 && value.reminder_sent !== undefined)) return next;
      return addActivity(next, opts?.activity || `${meeting?.title || "Meeting"} updated`, "meeting", id);
    });
  const deleteMeeting = (id: string) => {
    markDeleted("meetings", [id]);
    return setData((current) => {
      const meeting = current.meetings.find((item) => item.id === id);
      return addActivity(
        { ...current, meetings: current.meetings.filter((item) => item.id !== id) },
        `${meeting?.title || "Meeting"} deleted`,
        "meeting",
      );
    });
  };

  const archive = (type: "creator" | "brand" | "campaign", ids: string[], restore = false) => {
    if (!restore) forgetOneShot(ids);
    return setData((current) => {
      const key = type === "creator" ? "creators" : type === "brand" ? "brands" : "campaigns";
      const items = current[key].map((item) => (ids.includes(item.id) ? { ...item, archived_at: restore ? null : new Date().toISOString() } : item));
      return addActivity(
        { ...current, [key]: items },
        `${ids.length} ${type}${ids.length === 1 ? "" : "s"} ${restore ? "restored" : "archived"}`,
        type === "creator" ? "creator" : type === "brand" ? "brand" : "campaign",
      );
    });
  };

  const permanentlyDelete = (type: "creator" | "brand" | "campaign", ids: string[]) => {
    // Purge the deleted entities' own audit entries as well: otherwise ghost
    // events (e.g. "X campaign created" for a deleted test campaign) would
    // keep counting in stats forever. Cloud rows are removed via tombstones
    // in persist; local state drops them immediately.
    const doomed = new Set<string>(ids);
    if (type === "brand") {
      for (const c of data.campaigns) if (ids.includes(c.brand_id)) doomed.add(c.id);
    }
    if (type === "creator") markDeleted("creators", ids);
    if (type === "brand") {
      markDeleted("brands", ids);
      markDeleted("contacts", data.contacts.filter((c) => ids.includes(c.brand_id)).map((c) => c.id));
      markDeleted("campaigns", data.campaigns.filter((c) => ids.includes(c.brand_id)).map((c) => c.id));
    }
    if (type === "campaign") markDeleted("campaigns", ids);
    const deadActivities = data.activities.filter((a) => a.entity_id && doomed.has(a.entity_id)).map((a) => a.id);
    if (deadActivities.length)
      activityTombstones.current = [...activityTombstones.current, ...deadActivities.filter((id) => !activityTombstones.current.includes(id))];
    // Follow-up rows of deleted influencers go too (no orphans in the cloud).
    const deadFollowups = data.followups.filter((f) => (type === "creator" ? !!f.creator_id && ids.includes(f.creator_id) : type === "brand" ? !!f.brand_id && ids.includes(f.brand_id) : false)).map((f) => f.id);
    if (deadFollowups.length)
      followupTombstones.current = [...followupTombstones.current, ...deadFollowups.filter((id) => !followupTombstones.current.includes(id))];
    setData((current) => {
      // Your numbers stay true: each deleted influencer / brand leaves a ghost (lib/ghosts.ts) — kept only for
      // history (emails sent, replies, reply rate, roster joins, money), saved before the record is removed.
      const doomedRecords = type === "creator" ? current.creators.filter((c) => ids.includes(c.id)) : type === "brand" ? current.brands.filter((b) => ids.includes(b.id)) : [];
      const had = new Set((current.ghosts || []).map((g) => g.id));
      const ghosts = [...(current.ghosts || []), ...doomedRecords.filter((r) => !had.has(r.id)).map((r) => ghostOf(type as "creator" | "brand", r, current))];
      const activities = current.activities.filter((a) => !(a.entity_id && doomed.has(a.entity_id)));
      // Calendar entries survive (they are your schedule) but lose the link
      // to a record that no longer exists.
      const meetings = current.meetings.map((m) => (m.related_id && doomed.has(m.related_id) ? { ...m, related_type: null, related_id: null } : m));
      const followups = current.followups.filter((f) => !deadFollowups.includes(f.id));
      if (type === "creator")
        return addActivity(
          {
            ...current,
            activities,
            meetings,
            followups,
            ghosts,
            creators: current.creators.filter((item) => !ids.includes(item.id)),
            campaigns: current.campaigns.map((item) => ({ ...item, creator_ids: item.creator_ids.filter((cid) => !ids.includes(cid)) })),
          },
          `${ids.length} influencer record permanently deleted`,
          "system",
        );
      if (type === "brand")
        return addActivity(
          {
            ...current,
            activities,
            meetings,
            ghosts,
            brands: current.brands.filter((item) => !ids.includes(item.id)),
            contacts: current.contacts.filter((item) => !ids.includes(item.brand_id)),
            campaigns: current.campaigns.filter((item) => !ids.includes(item.brand_id)),
          },
          `${ids.length} brand record permanently deleted`,
          "system",
        );
      return addActivity(
        { ...current, activities, meetings, campaigns: current.campaigns.filter((item) => !ids.includes(item.id)) },
        `${ids.length} campaign record permanently deleted`,
        "system",
      );
    });
  };

  const updateProfile = (value: Partial<Profile>) =>
    setData((current) => {
      const profile = { ...current.profile, ...value };
      // New weights re-score every influencer so stored stars, sorting and
      // filters stay consistent with what the profile pages show.
      const creators =
        value.rating_weights !== undefined
          ? current.creators.map((c) => (ratedCount(c) ? { ...c, stars: overallStars(c, profile.rating_weights) } : c))
          : current.creators;
      return { ...current, profile, creators };
    });
  const logTouch: DataContextValue["logTouch"] = (target, touch = {}) => {
    const stamp = touch.at || new Date().toISOString();
    const kind = touch.kind === "reply" ? "reply" : "followup";
    const id = uid();
    setData((current) => {
      const list = target.type === "creator" ? current.creators : current.brands;
      const record = list.find((item) => item.id === target.id);
      if (!record) return current;
      const person = target.type === "brand" && touch.contactId ? current.contacts.find((c) => c.id === touch.contactId && c.brand_id === target.id) : undefined;
      const row: Followup = { id, user_id: userId, creator_id: target.type === "creator" ? target.id : null, brand_id: target.type === "brand" ? target.id : null, ...(person ? { contact_id: person.id } : {}), kind, channel: touch.channel || "", note: sanitize(touch.note || ""), at: stamp };
      const bump = <T extends { id: string; followup_count?: number; last_followup_at?: string | null }>(item: T): T => (item.id === target.id && kind === "followup" && !touch.answer ? { ...item, followup_count: (item.followup_count || 0) + 1, last_followup_at: stamp } : item);
      const next = { ...current, followups: [row, ...current.followups].slice(0, 8000), ...(target.type === "creator" ? { creators: current.creators.map(bump) } : { brands: current.brands.map(bump) }) };
      const how = touch.channel ? ` (${touch.channel === "dm" ? "Instagram DM" : touch.channel})` : "";
      const who = person ? `${person.first_name} ${person.last_name}`.trim() + ` at ${record.name}` : record.name;
      return addActivity(next, kind === "reply" ? `${who} replied${how}` : touch.answer ? `Logged your answer to ${who}${how}` : `Logged a follow-up with ${who}${how}`, target.type, target.id);
    });
    return id;
  };

  const removeTouch: DataContextValue["removeTouch"] = (target, followupId) => {
    const mine = data.followups.filter((f) => (target.type === "creator" ? f.creator_id === target.id : f.brand_id === target.id)).sort((a, b) => b.at.localeCompare(a.at));
    const doomed = followupId ? mine.find((f) => f.id === followupId) : mine.find((f) => f.kind !== "reply");
    if (!doomed) {
      if (target.type === "creator") removeFollowup(target.id);
      return;
    }
    if (target.type === "creator" && doomed.kind !== "reply") return removeFollowup(target.id, doomed.id);
    if (!followupTombstones.current.includes(doomed.id)) followupTombstones.current = [...followupTombstones.current, doomed.id];
    setData((current) => {
      const remaining = current.followups.filter((f) => f.id !== doomed.id);
      const lastFollowup = remaining.filter((f) => f.kind !== "reply" && (target.type === "creator" ? f.creator_id === target.id : f.brand_id === target.id)).map((f) => f.at).sort().pop() || null;
      const fix = <T extends { id: string; name: string; followup_count?: number; last_followup_at?: string | null }>(item: T): T => (item.id === target.id && doomed.kind !== "reply" ? { ...item, followup_count: Math.max(0, (item.followup_count || 0) - 1), last_followup_at: lastFollowup } : item);
      const next = { ...current, followups: remaining, ...(target.type === "creator" ? { creators: current.creators.map(fix) } : { brands: current.brands.map(fix) }) };
      const name = (target.type === "creator" ? current.creators : current.brands).find((item) => item.id === target.id)?.name || "record";
      return addActivity(next, `Removed a logged ${doomed.kind === "reply" ? "reply" : "follow-up"} for ${name}`, target.type, target.id);
    });
  };

  const logFollowup = (creatorId: string, note = "") => {
    const stamp = new Date().toISOString();
    setData((current) => {
      const target = current.creators.find((item) => item.id === creatorId);
      if (!target) return current;
      const followup: Followup = { id: uid(), user_id: userId, creator_id: creatorId, brand_id: null, kind: "followup", channel: "", note: sanitize(note), at: stamp };
      const creators = current.creators.map((item) =>
        item.id === creatorId ? { ...item, followup_count: (item.followup_count || 0) + 1, last_followup_at: stamp } : item,
      );
      return addActivity(
        { ...current, creators, followups: [followup, ...current.followups].slice(0, 5000) },
        `Logged a follow-up with ${target.name}`,
        "creator",
        creatorId,
      );
    });
  };

  const flushAndWait = (timeoutMs = 6000) =>
    new Promise<boolean>((resolve) => {
      if (!hasSupabase || !readPending()) return resolve(true);
      flush();
      const started = Date.now();
      const tick = window.setInterval(() => {
        if (!readPending() && !inFlight.current) {
          window.clearInterval(tick);
          resolve(true);
        } else if (Date.now() - started > timeoutMs) {
          window.clearInterval(tick);
          resolve(false);
        }
      }, 150);
    });

  const resetWorkspace = () => {
    activityTombstones.current = [...activityTombstones.current, ...data.activities.map((a) => a.id)];
    followupTombstones.current = [...followupTombstones.current, ...data.followups.map((f) => f.id)];
    // Starting over keeps your history: every record leaves a ghost, so past numbers don't drop to 0.
    setData((current) => {
      const had = new Set((current.ghosts || []).map((g) => g.id));
      const ghosts = [
        ...(current.ghosts || []),
        ...current.creators.filter((c) => !had.has(c.id)).map((c) => ghostOf("creator", c, current)),
        ...current.brands.filter((b) => !had.has(b.id)).map((b) => ghostOf("brand", b, current)),
      ];
      return addActivity({ ...blankWorkspace(userId), profile: current.profile, ghosts }, "Workspace reset — all records removed (your past numbers are kept)", "system");
    });
  };

  // Marks a next action as done: logs it to the record's audit trail and
  // clears the action + due date (which also removes it from the calendar).
  const completeAction = (kind: "creator" | "brand", id: string) => {
    const target = kind === "creator" ? data.creators.find((c) => c.id === id) : data.brands.find((b) => b.id === id);
    if (!target) return;
    const label = target.next_action?.trim() || "Next action";
    const activity = `Completed for ${target.name}: ${label}`;
    if (kind === "creator") updateCreator(id, { next_action: "", next_action_date: null }, { activity });
    else updateBrand(id, { next_action: "", next_action_date: null }, { activity });
  };

  const importBackup = (value: WorkspaceData) => {
    // Deduplicate by id: re-importing the same backup twice must never
    // double-count stats or duplicate rows.
    const dedupe = <T extends { id: string }>(rows: T[] | undefined) => {
      const seen = new Set<string>();
      return (rows || []).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
    };
    const upgraded = upgradeWorkspace(value, userId);
    setData({
      ...upgraded,
      profile: { ...upgraded.profile, id: userId },
      creators: dedupe(upgraded.creators).map((c) => (ratedCount(c) ? { ...c, stars: overallStars(c, upgraded.profile.rating_weights) } : c)),
      brands: dedupe(upgraded.brands),
      contacts: dedupe(upgraded.contacts),
      campaigns: dedupe(upgraded.campaigns),
      followups: dedupe(upgraded.followups),
      meetings: dedupe(upgraded.meetings),
      activities: dedupe(upgraded.activities),
      demoSeeded: false,
    });
    hydratedRef.current = true;
    setHydrated(true);
  };

  const removeFollowup = (creatorId: string, followupId?: string) => {
    const target = data.creators.find((item) => item.id === creatorId);
    if (!target || (target.followup_count || 0) <= 0) return;
    const history = data.followups.filter((f) => f.creator_id === creatorId && f.kind !== "reply").sort((a, b) => b.at.localeCompare(a.at));
    const doomed = followupId ? history.find((f) => f.id === followupId) : history[0];
    if (doomed && !followupTombstones.current.includes(doomed.id)) followupTombstones.current = [...followupTombstones.current, doomed.id];
    const remaining = history.filter((f) => f.id !== doomed?.id);
    setData((current) => {
      const creators = current.creators.map((item) =>
        item.id === creatorId
          ? {
              ...item,
              followup_count: Math.max(0, (item.followup_count || 0) - 1),
              // Older counts without a logged row keep the previous stamp.
              last_followup_at: remaining[0]?.at || (Math.max(0, (item.followup_count || 0) - 1) > 0 && !doomed ? item.last_followup_at : null),
            }
          : item,
      );
      const followups = doomed ? current.followups.filter((f) => f.id !== doomed.id) : current.followups;
      const when = doomed ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(doomed.at)) : "";
      return addActivity({ ...current, creators, followups }, `Removed a follow-up${when ? ` from ${when}` : ""} for ${target.name}`, "creator", creatorId);
    });
  };

  const clearFollowups = (creatorId: string) => {
    const target = data.creators.find((item) => item.id === creatorId);
    if (!target) return;
    const deadFollowups = data.followups.filter((f) => f.creator_id === creatorId).map((f) => f.id);
    if (deadFollowups.length)
      followupTombstones.current = [...followupTombstones.current, ...deadFollowups.filter((id) => !followupTombstones.current.includes(id))];
    const deadActivities = data.activities
      .filter((a) => a.entity_id === creatorId && a.text.startsWith("Logged a follow-up with "))
      .map((a) => a.id);
    if (deadActivities.length)
      activityTombstones.current = [...activityTombstones.current, ...deadActivities.filter((id) => !activityTombstones.current.includes(id))];
    setData((current) => {
      const creators = current.creators.map((item) =>
        item.id === creatorId ? { ...item, followup_count: 0, last_followup_at: null } : item,
      );
      const followups = current.followups.filter((f) => f.creator_id !== creatorId);
      const activities = current.activities.filter(
        (a) => !(a.entity_id === creatorId && a.text.startsWith("Logged a follow-up with ")),
      );
      return addActivity({ ...current, creators, followups, activities }, `Follow-up history cleared for ${target.name}`, "creator", creatorId);
    });
  };

  const contextValue = useMemo<DataContextValue>(
    () => ({
      ...data,
      demoSeeded: false,
      ready,
      cloudLive: hydrated,
      syncState,
      syncNow: flush,
      flushAndWait,
      resetWorkspace,
      completeAction,
      addCreator,
      updateCreator,
      addCreators,
      findCreatorDuplicates,
      mergeCreators,
      addBrand,
      updateBrand,
      addBrands,
      findBrandDuplicates,
      mergeBrands,
      confirmReply,
      addContact,
      updateContact,
      deleteContact,
      restoreContact,
      setPlans,
      addCampaign,
      updateCampaign,
      addMeeting,
      updateMeeting,
      deleteMeeting,
      archive,
      permanentlyDelete,
      updateProfile,
      importBackup,
      logFollowup,
      removeFollowup,
      logTouch,
      removeTouch,
      refresh: pull,
      clearFollowups,
      pendingLoss,
      resolveLoss,
      reviewLoss,
      log,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, ready, hydrated, syncState, flush, pull, pendingLoss, findCreatorDuplicates, findBrandDuplicates, log],
  );
  return <DataContext.Provider value={contextValue}>{children}</DataContext.Provider>;
}

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) throw new Error("useData must be used inside DataProvider");
  return context;
};
