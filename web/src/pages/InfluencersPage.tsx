import Papa from "papaparse";
import { fitsNiche, nicheOptions, nicheText } from "../lib/nicheView";
import { PenLine, PlaneTakeoff } from "lucide-react";
import { useAutopilot } from "../contexts/AutopilotContext";
import { readTemplates, templateCount } from "../lib/autopilot";
import { Archive, ArrowDownAZ, BadgeCheck, CirclePause, MessageCircleX, CircleSlash, MailPlus, TriangleAlert, CalendarClock, CalendarX, Users, ClipboardCopy, FileText, Link2, ArrowLeft, ArrowRight, Columns3, Download, ExternalLink, Filter, Flag, Inbox, LayoutGrid, List, Mail, Merge, Pencil, Plus, RotateCcw, Send, SlidersHorizontal, Sparkles, Star, Reply, Upload, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { WriteEmail } from "../components/WriteEmail";
import { BulkBar } from "../components/BulkBar";
import { KanbanBoard } from "../components/KanbanBoard";
import { ImportReport, SmartImport, type ImportSummary } from "../components/SmartImport";
import { ExportDialog } from "../components/ExportDialog";
import { CREATOR_HEADERS, CREATOR_PRESETS, creatorRow } from "../lib/exports";
import { cpm, EMPTY_RATES, RATE_FIELDS } from "../lib/prefs";
import { NextActionEditor } from "../components/NextAction";
import { CreatorFields, creatorToDraft, draftHasErrors, draftSocials, draftToCreator, emptyDraft, socialRow, socialRowError, type CreatorDraft, type SocialDraft } from "../components/CreatorForm";
import { SocialList, SocialStrip } from "../components/SocialIcon";
import { CreatorMatchPanel } from "../components/MatchPanels";
import { detectPlatform, extractFromText, SOCIAL_META, socialKey } from "../lib/socials";
import { ArchivedBanner, Avatar, Button, EmptyState, FieldMergeReview, Input, Modal, PageHeader, SearchInput, Select, StarInput, Stars, StatusBadge, Tabs, Textarea } from "../components/ui";
import { useSaveOnLeave } from "../hooks/useSaveOnLeave";
import { useProgressive } from "../hooks/useProgressive";
import { useScrollMemory, useSessionState } from "../hooks/useSessionState";
import { useData } from "../contexts/DataContext";
import { useYouTube } from "../contexts/YouTubeContext";
import { YouTubePanel, YouTubeRefreshAll, YouTubeRefreshOne } from "../components/YouTubeStats";
import { ContactLine, CriteriaCard, CriteriaChip, NoContactMark, useCriteria } from "../components/Marks";
import { hasNoContact } from "../lib/contact";
import { LEVEL_RANK, verdictOf, type Verdict } from "../lib/criteria";

// Priority owns a row's edge (flag, side bar, card top stripe); the criteria
// verdict owns the numbers it judged — so "urgent" and "below criteria" never
// paint the same red twice.
const missed = (v: Verdict, key: "views" | "er") => v.checks.some((c) => c.key === key && !c.ok);
import { CreatorTeam } from "../components/CreatorTeam";
import { ChannelPill, ChannelsSection } from "../components/Channels";
import { MailboxFilter, MailboxTag } from "../components/MailboxBits";
import { mailboxCounts, matchesMailbox } from "../lib/mailboxOf";
import { useMailboxOrder } from "../hooks/useOutreach";
import { useToast } from "../contexts/ToastContext";
import { CSV_BOM, compact, creatorScore, dateLabel, daysAgoLabel, download, dueLabel, erContext, firstName, isPastDay, isTodayDay, isValidEmail, isValidUrl, lossReasonLabel, money, normalize, OUTREACH_STAGES, parsePriorityCell, parseStatusCell, PRIORITY_LABELS, RATING_DIMS, relativeTime, scoreLabel, shortDate, headerKey, looksLikeHeader, unguard, today, weightShares } from "../lib/utils";
import { ENTITY_STATUSES, PLATFORMS, STATUS_LABELS, type Creator, type EntityStatus, type Platform, type Priority, type RateCard, type SocialPlatform } from "../types";
import { useChase } from "../hooks/useChase";
import { ConversationSection, FollowFlag } from "../components/Conversation";
import { MediaKitDialog } from "../components/MediaKitDialog";
import { copyText, emailList } from "../lib/clipboard";
import { RateCardSection } from "../components/RateCard";
import { AudienceProof } from "../components/CreatorProof";
import { CreatorInsights } from "../components/Insights";
import { ArchivedHits } from "../components/ArchivedHits";
import { AvatarButton } from "../components/AvatarEditor";
import { matchesCreatorQuery } from "../lib/duplicates";
import { CREATOR_MERGE_FIELDS, DuplicateAlert, DuplicateStrip, DupTag, useDuplicates } from "../components/Duplicates";
import { NoTag, NoVerdictStrip } from "../components/SaidNo";
import { BounceAlert, BounceStrip, BounceTag, useWrongEmails } from "../components/Bounces";
import { Addr, EarlierEmails, MainEmailNote, OwnAddressHint } from "../components/CreatorEmails";
import { switchMain } from "../lib/creatorEmails";
import { AutopilotTag, MarkedReplyStrip, useAutopilotWaiting } from "../components/AutopilotTag";
import { NOT_INTERESTED_ORDER } from "../lib/saidNo";
import { BenchButton, BenchGlyph, BenchHitBar, BenchModeBar, BenchProfileStrip, BenchTag, useBench, useBenchActions, type BenchHit } from "../components/Bench";
import { isBenched } from "../lib/bench";
import type { LucideIcon } from "lucide-react";
import { SoonChips } from "../components/SoonChips";
import { CountryChips, RegionChips } from "../components/PlaceChips";
import { CountryLine, CountryTag } from "../components/CountryTag";
import { isRegion, regionCounts, regionLabel, regionOf } from "../lib/regions";
import { firstAt } from "../lib/comingUp";

const SAVED_FLAG = "if.creator-saved";
const SAVED_FILTERS = "if.creator-filters";
const readSavedFlag = () => {
  try {
    return localStorage.getItem(SAVED_FLAG) === "1";
  } catch {
    return false;
  }
};
const readSavedFilters = (): Record<string, string> => {
  try {
    if (!readSavedFlag()) return {};
    const raw = localStorage.getItem(SAVED_FILTERS);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

export default function InfluencersPage() {
  const youtube = useYouTube();
  const data = useData();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState(localStorage.getItem("if.creator-view") || "table");
  // Filters stick while you move around the app (open a profile, come back)
  // and reset when the tab closes or you press Reset. A saved view is the
  // starting point for a fresh visit.
  const [query, setQuery] = useSessionState("creators.query", () => readSavedFilters().query ?? "");
  const [status, setStatus] = useSessionState("creators.status", () => readSavedFilters().status || "all");
  const [platform, setPlatform] = useSessionState("creators.platform", () => readSavedFilters().platform || "all");
  const [niche, setNiche] = useSessionState("creators.niche", () => readSavedFilters().niche || "all");
  const [engagement, setEngagement] = useSessionState("creators.engagement", () => readSavedFilters().engagement || "all");
  const [rating, setRating] = useSessionState("creators.rating", () => readSavedFilters().rating || "all");
  const [priorityFilter, setPriorityFilter] = useSessionState("creators.priority", () => readSavedFilters().priority || "all");
  const [country, setCountry] = useSessionState("creators.country", () => readSavedFilters().country || "all");
  const [regionPick, setRegion] = useSessionState("creators.region", () => readSavedFilters().region || "all");
  const region = isRegion(regionPick) ? regionPick : "all";
  const [followFilter, setFollowFilter] = useSessionState("creators.followup", () => readSavedFilters().followup || "all");
  const [minViews, setMinViews] = useSessionState("creators.minViews", () => readSavedFilters().minViews ?? "");
  // YouTube criteria: fits / outside (over → slightly below → below) or one of them.
  const [critFilter, setCritFilter] = useSessionState("creators.criteria", () => readSavedFilters().criteria || "all");
  const [contactFilter, setContactFilter] = useSessionState("creators.contact", () => readSavedFilters().contact || "all");
  // Emailed from: one of your mailboxes (where the conversation runs now) or "none".
  const [boxPick, setBoxFilter] = useSessionState("creators.mailbox", () => readSavedFilters().mailbox || "all");
  const boxOrder = useMailboxOrder();
  const boxFilter = boxPick === "none" || boxOrder.includes(boxPick) ? boxPick : "all";
  const criteria = useCriteria();
  const [sort, setSort] = useSessionState("creators.sort", () => readSavedFilters().sort || "newest");
  const [filtersOpen, setFiltersOpen] = useSessionState("creators.filtersOpen", false);
  // A link such as /app/influencers?status=replied (dashboard) picks that status.
const linkedStatus = params.get("status");
  useEffect(() => { if (linkedStatus) setStatus(linkedStatus); }, [linkedStatus, setStatus]);
  // The coach links straight to ?follow=due / ?follow=reply.
  const linkedFollow = params.get("follow");
  useEffect(() => { if (linkedFollow && ["due", "reply", "attention", "thread", "parked", "no", "byhand", "later", "next"].includes(linkedFollow)) { setFollowFilter(linkedFollow); setStatus("all"); setSort("followup"); } }, [linkedFollow, setFollowFilter, setStatus, setSort]);
  // The guide links to ?criteria=outside / ?contact=none.
  const linkedCrit = params.get("criteria");
  const linkedContact = params.get("contact");
  useEffect(() => { if (linkedCrit && ["fits", "outside", "over", "slight", "hard"].includes(linkedCrit)) setCritFilter(linkedCrit); }, [linkedCrit, setCritFilter]);
  useEffect(() => { if (linkedContact === "none") setContactFilter("none"); }, [linkedContact, setContactFilter]);
  const clearFilters = () => { setStatus("all"); setPlatform("all"); setNiche("all"); setEngagement("all"); setRating("all"); setPriorityFilter("all"); setRegion("all"); setCountry("all"); setFollowFilter("all"); setMinViews(""); setCritFilter("all"); setContactFilter("all"); setBoxFilter("all"); if (linkedStatus) setParams((current) => { current.delete("status"); return current; }, { replace: true }); };
  const resetAll = () => { clearFilters(); setQuery(""); setSort("newest"); };
  const activeFilters = [status !== "all", platform !== "all", niche !== "all", engagement !== "all", rating !== "all", priorityFilter !== "all", region !== "all", country !== "all", followFilter !== "all", !!minViews, critFilter !== "all", contactFilter !== "all", boxFilter !== "all"].filter(Boolean).length;
  const narrowed = activeFilters > 0 || !!query || sort !== "newest";
  // Open form and its draft survive a reload or an app update (unsaved work is never lost).
  const [createOpen, setCreateOpen] = useSessionState("influencers.add.open", false);
  const [importOpen, setImportOpen] = useState(false);
  const [draft, setDraft] = useSessionState<CreatorDraft>("influencers.add.draft", emptyDraft);
  const [duplicateIds, setDuplicateIds] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const goTo = useNavigate();
  const [density, setDensity] = useState(localStorage.getItem("if.creator-density") || "comfortable");
  const [saved, setSaved] = useState(() => readSavedFlag());
  const toggleSaved = () => {
    if (saved) {
      try {
        localStorage.removeItem(SAVED_FLAG);
      } catch {
        // private mode: flag simply returns next visit
      }
      setSaved(false);
      toast("Saved view cleared");
      return;
    }
    try {
      localStorage.setItem(SAVED_FLAG, "1");
      localStorage.setItem(SAVED_FILTERS, JSON.stringify({ query, status, platform, niche, engagement, rating, priority: priorityFilter, region, country, followup: followFilter, minViews, criteria: critFilter, contact: contactFilter, mailbox: boxFilter, sort }));
    } catch {
      // private mode: view stays for this session only
    }
    setSaved(true);
    toast("View saved — restored on your next visit");
  };
  const [tipHidden, setTipHidden] = useState(() => {
    try {
      return localStorage.getItem("if-sponsor-tip-hidden-v2") === "1";
    } catch {
      return false;
    }
  });
  const dismissTip = () => {
    setTipHidden(true);
    try {
      localStorage.setItem("if-sponsor-tip-hidden-v2", "1");
    } catch {
      // private mode: banner simply returns next visit
    }
  };

  // ?new=1 opens the form; ?new=inbound opens it already marked Inbound.
  useEffect(() => { const mode = params.get("new"); if (!mode) return; if (mode === "inbound") setDraft((current) => ({ ...current, pipeline_status: "inbound", date_contacted: current.date_contacted || today() }));
    // From the tracking check: someone you already emailed — Gmail fills in the history once they're added.
    const email = (params.get("email") || "").trim().toLowerCase();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254) setDraft((current) => ({ ...current, contact_email: email, pipeline_status: current.pipeline_status === "new" ? "contacted" : current.pipeline_status, date_contacted: current.date_contacted || today() }));
    setCreateOpen(true); }, [params]);
  const closeCreate = () => { setCreateOpen(false); setParams((current) => { current.delete("new"); return current; }, { replace: true }); setDraft(emptyDraft); setDuplicateIds([]); };

  const weights = data.profile.rating_weights;
  const chase = useChase();
  const autopilot = useAutopilot();
  const byHandIds = useMemo(() => new Set(autopilot.pool.byHand.map((b) => b.id)), [autopilot.pool.byHand]);
  const stateOf = (id: string) => chase.byId.get(id)?.state;

  // Countries in use, busiest first, with how many creators are in each.
  // With one mailbox picked, every count on the page is that mailbox's share — never the whole workspace.
  const inBox = useCallback((id: string) => matchesMailbox(boxFilter, chase.boxes.get(id)), [boxFilter, chase.boxes]);
  // The Bench (lib/bench.ts): ?bench=1 shows only them; the pipeline hides them unless they hit your criteria,
  // you owe them a reply or a scheduled email needs cancelling (or you search for them by name).
  const benchMode = params.get("bench") === "1";
  const bench = useBench();
  const benchActs = useBenchActions();
  const setBenchMode = useCallback((on: boolean) => setParams((current) => { if (on) current.set("bench", "1"); else current.delete("bench"); return current; }), [setParams]);
  // Follow-up filters that can never match on the Bench (nothing is chased there) are cleared on the way in.
  useEffect(() => { if (benchMode && !["all", "reply", "cancel", "no", "attention"].includes(followFilter)) setFollowFilter("all"); }, [benchMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const inPool = useCallback((c: Creator) => (benchMode ? isBenched(c) : !c.benched_at || bench.surfaces.has(c.id)), [benchMode, bench.surfaces]);
  const live = useMemo(() => data.creators.filter((c) => !c.archived_at && inPool(c)), [data.creators, inPool]);
  const poolIds = useMemo(() => new Set(live.map((c) => c.id)), [live]);
  const countries = useMemo(() => {
    const counts = new Map<string, number>();
    live.filter((item) => inBox(item.id)).forEach((item) => { const c = (item.country || "").trim(); if (c) counts.set(c, (counts.get(c) || 0) + 1); });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [live, inBox]);
  const unknownCountry = live.filter((item) => inBox(item.id) && !(item.country || "").trim()).length;
  // Regions above the countries: a quick "everyone in Europe"; picking one narrows the country chips to it.
  const regions = useMemo(() => regionCounts(countries), [countries]);
  const regionCountries = useMemo(() => (region === "all" ? countries : countries.filter(([name]) => regionOf(name) === region)), [countries, region]);
  const pickRegion = (key: string) => { const next = region === key ? "all" : key; setRegion(next); if (next !== "all" && country !== "all" && country !== "unknown" && regionOf(country) !== next) setCountry("all"); if (next !== "all" && country === "unknown") setCountry("all"); };
  const nicheOpts = useMemo(() => nicheOptions(live), [live]);
  const dups = useDuplicates("creator");
  const wrong = useWrongEmails();
  const apWaiting = useAutopilotWaiting();
  // Every filter but the search, as one test — the list uses it, and so does the Bench mark beside each stage count.
  const matches = useCallback((item: Creator) => {
      const matchesStatus = status === "all" || item.pipeline_status === status;
      const matchesPlatform = platform === "all" || item.platform === platform || (item.socials || []).some((social) => social.platform === platform);
      const matchesNiche = fitsNiche(item, niche);
      const matchesEngagement = engagement === "all" || (engagement === "high" ? item.engagement_rate >= 8 : engagement === "mid" ? item.engagement_rate >= 4 && item.engagement_rate < 8 : item.engagement_rate < 4);
      const stars = creatorScore(item, weights);
      const matchesRating = rating === "all" || (rating === "5" ? stars >= 4.5 : rating === "4plus" ? stars >= 4 : rating === "3plus" ? stars >= 3 : stars === 0);
      const matchesPriority = priorityFilter === "all" || item.priority === priorityFilter;
      const matchesCountry = (region === "all" || regionOf(item.country) === region) && (country === "all" || (country === "unknown" ? !(item.country || "").trim() : (item.country || "").trim().toLowerCase() === country.toLowerCase()));
      const fk = stateOf(item.id)?.kind;
      // A new thread is due: 4 follow-ups with no answer (also people you write by hand), or a no a month ago.
      // New thread = no reply after the last follow-up in a thread. Someone who said no is "Try again", never here.
      const isThread = fk === "due" && (stateOf(item.id) as { next?: string })?.next === "new-thread" && !chase.today.followupsPaused;
      const lv = verdictOf(item, criteria).level;
      const matchesCrit = critFilter === "all" || (critFilter === "outside" ? lv === "over" || lv === "slight" || lv === "hard" : lv === critFilter);
      const matchesContact = contactFilter === "all" || (contactFilter === "none" ? hasNoContact(item) : !hasNoContact(item));
      const matchesFollow = followFilter === "all" || (followFilter === "byhand" ? byHandIds.has(item.id) && !chase.today.followupsPaused : followFilter === "no" ? chase.no.has(item.id) : followFilter === "parked" ? chase.parkedIds.has(item.id) : followFilter === "due" ? fk === "due" && !isThread && !apWaiting.has(item.id) : followFilter === "autopilot" ? apWaiting.has(item.id) : followFilter === "thread" ? isThread : followFilter === "reply" ? fk === "reply-needed" : followFilter === "waiting" ? fk === "waiting" : followFilter === "attention" ? fk === "due" || fk === "reply-needed" : followFilter === "snoozed" ? stateOf(item.id)?.kind === "idle" && (stateOf(item.id) as { reason?: string })?.reason === "snoozed" : followFilter === "reach" ? fk === "reach-back" : followFilter === "managed" ? fk === "managed" : followFilter === "cancel" ? !!stateOf(item.id)?.cancel : followFilter === "later" ? chase.soon.laterIds.has(item.id) : followFilter === "next" ? chase.soon.nextIds.has(item.id) : true);
      return matchesStatus && matchesPlatform && matchesNiche && matchesEngagement && matchesRating && matchesPriority && matchesCountry && matchesFollow && matchesCrit && matchesContact && matchesMailbox(boxFilter, chase.boxes.get(item.id)) && (!minViews || item.avg_views >= Number(minViews));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, platform, niche, engagement, rating, priorityFilter, region, country, followFilter, minViews, critFilter, contactFilter, boxFilter, criteria, weights, chase, byHandIds, apWaiting]);
  const filtered = useMemo(() => {
    // A search finds benched influencers from the pipeline too (they wear the Bench tag).
    const base = query.trim() && !benchMode ? data.creators.filter((item) => !item.archived_at) : live;
    const result = base.filter((item) => matchesCreatorQuery(item, query) && matches(item));
    const prioRank = (p: string) => (p === "urgent" ? 0 : p === "soon" ? 1 : 2);
    const levelOf = new Map(critFilter === "outside" ? result.map((c) => [c.id, LEVEL_RANK[verdictOf(c, criteria).level]]) : []);
    // Possible duplicates are pinned to the top, side by side, until they're fixed.
    const dupKey = (id: string) => { const g = dups.byId.get(id); return g?.strong ? g.key : ""; };
    const soonOrder = followFilter === "later" ? firstAt(chase.soon.later) : followFilter === "next" ? firstAt(chase.soon.next) : null;
    return result.sort((a, b) => {
      // A bounced address is urgent: pinned above everything until it's fixed.
      const wa = wrong.has(a.id), wb = wrong.has(b.id);
      if (wa !== wb) return wa ? -1 : 1;
      // Back over your bar while benched: pinned next, so the comeback is the first thing you see.
      const ha = bench.hits.has(a.id), hb = bench.hits.has(b.id);
      if (ha !== hb) return ha ? -1 : 1;
      const da = dupKey(a.id), db = dupKey(b.id);
      if (da !== db) return !da ? 1 : !db ? -1 : da < db ? -1 : 1;
      // Not interested: the maybes that need your call first, then the latest no.
      if (followFilter === "no") { const ea = chase.no.get(a.id), eb = chase.no.get(b.id); const r = NOT_INTERESTED_ORDER[ea?.group || "denied"] - NOT_INTERESTED_ORDER[eb?.group || "denied"]; if (r !== 0) return r; const ta = ea?.verdict?.event.at || a.lost_at || "", tb = eb?.verdict?.event.at || b.lost_at || ""; if (ta !== tb) return tb.localeCompare(ta); }
      // Coming up: in the order they turn due (earliest first).
      if (soonOrder) { const r = (soonOrder.get(a.id) ?? Infinity) - (soonOrder.get(b.id) ?? Infinity); if (r !== 0) return r; }
      // Outside criteria: above → slightly below → below, then your sort.
      if (critFilter === "outside") { const lr = (levelOf.get(a.id) ?? 9) - (levelOf.get(b.id) ?? 9); if (lr !== 0) return lr; }
      const pr = prioRank(a.priority) - prioRank(b.priority);
      if (pr !== 0) return pr;
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "views") return b.avg_views - a.avg_views;
      if (sort === "rating") return creatorScore(b, weights) - creatorScore(a, weights);
      if (sort === "engagement") return b.engagement_rate - a.engagement_rate;
      if (sort === "status") return ENTITY_STATUSES.indexOf(a.pipeline_status) - ENTITY_STATUSES.indexOf(b.pipeline_status);
      if (sort === "contacted") return (b.date_contacted || "").localeCompare(a.date_contacted || "");
      if (sort === "country") {
        // Creators with no country go last; ties keep the highest views first.
        const ca = (a.country || "").trim(); const cb = (b.country || "").trim();
        if (!ca !== !cb) return ca ? -1 : 1;
        return ca.localeCompare(cb) || b.avg_views - a.avg_views;
      }
      if (sort === "followup") {
        // Most urgent first: overdue follow-ups, then replies you owe, then upcoming.
        const rank = (id: string) => { const st = stateOf(id); return st?.kind === "due" ? 0 - st.overdueDays / 100 : st?.kind === "reply-needed" ? 1 : st?.kind === "waiting" ? 2 : 3; };
        return rank(a.id) - rank(b.id) || (stateOf(a.id)?.kind === "waiting" ? ((stateOf(a.id) as { due: string }).due || "").localeCompare((stateOf(b.id) as { due?: string })?.due || "") : 0);
      }
      if (sort === "oldest") return a.created_at.localeCompare(b.created_at);
      return b.created_at.localeCompare(a.created_at);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.creators, live, benchMode, matches, query, followFilter, critFilter, criteria, sort, weights, chase, dups.byId, wrong, bench.hits]);
  // Per stage: everyone of that stage on the Bench under this view (the small mark beside each count) — including the
  // ones still shown because you owe them a reply or they hit your criteria. A stage count never includes anyone
  // on the Bench (owner, Dec 8 2026 — Granit benched Oli on Roster while a reply was owed: Roster said 17, not 16 + 1).
  const benchHidden = useMemo(() => {
    const out = new Map<EntityStatus, number>();
    if (benchMode) return out;
    for (const c of bench.benched) if (matches(c) && matchesCreatorQuery(c, query)) out.set(c.pipeline_status, (out.get(c.pipeline_status) || 0) + 1);
    return out;
  }, [benchMode, bench.benched, matches, query]);
  const benchHere = bench.benched.filter((c) => inBox(c.id));
  const benchHits = benchHere.filter((c) => bench.hits.has(c.id)).length;
  // First rows at once, the rest right after — and the scroll position comes back once all are in.
  const [shownRows, allShown] = useProgressive(filtered);
  useScrollMemory(benchMode ? "creators-bench" : "creators", data.ready && allShown);
  // Someone you archived is hidden from the list — but a search for them says so.
  const archivedHits = useMemo(() => (query.trim() ? data.creators.filter((item) => item.archived_at && matchesCreatorQuery(item, query.trim())) : []), [data.creators, query]);
  const restoreHit = (item: { id: string; name: string }) => { data.archive("creator", [item.id], true); toast(`${item.name} restored from the archive`); };
  const isNewThread = (c: { state: { kind: string } }) => (c.state as { next?: string }).next === "new-thread";
  const mine = (c: { type: string; id: string }) => c.type === "creator" && inBox(c.id) && poolIds.has(c.id);
  // Autopilot already has an email waiting for them: not yours to write (they show the Autopilot marker instead).
  const dueCount = chase.due.filter((c) => mine(c) && !isNewThread(c) && !apWaiting.has(c.id)).length;
  const apCount = live.filter((c) => apWaiting.has(c.id) && inBox(c.id)).length;
  const threadCount = chase.due.filter((c) => mine(c) && isNewThread(c)).length;
  // Autopilot: due follow-ups to people who answered at some point are yours to write (another colour).
  const autoOn = autopilot.items.length > 0 || templateCount(readTemplates(data.profile.preferences?.followup_templates)) > 0;
  const byHandCount = chase.today.followupsPaused ? 0 : autopilot.pool.byHand.filter((b) => inBox(b.id) && poolIds.has(b.id)).length;
  const autoReadyCount = autopilot.pool.ready.filter((r) => inBox(r.id) && poolIds.has(r.id)).length;
  // The mailbox chips themselves count over everyone; everything else over the picked mailbox.
  const liveHere = useMemo(() => live.filter((c) => inBox(c.id)), [live, inBox]);
  const critCounts = useMemo(() => {
    const out = { fits: 0, over: 0, slight: 0, hard: 0, none: 0 };
    for (const c of liveHere) out[verdictOf(c, criteria).level]++;
    return out;
  }, [liveHere, criteria]);
  const outsideCount = critCounts.over + critCounts.slight + critCounts.hard;
  const noContactCount = useMemo(() => liveHere.filter(hasNoContact).length, [liveHere]);
  const boxCounts = useMemo(() => mailboxCounts(live.map((c) => c.id), chase.boxes), [live, chase.boxes]);
  const replyCount = chase.reply.filter(mine).length;
  // Coming up: not due yet — later today at a clock time, and on the next follow-up day.
  const soonLater = chase.soon.later.filter(mine);
  const soonNext = chase.soon.next.filter(mine);
  // Weekend: follow-ups (and on a scout day, replies) wait for the next working day.
  const parkedCount = [...chase.parked.due, ...chase.parked.reply].filter(mine).length;
  const reachCount = chase.reach.filter(mine).length;
  const managedCount = chase.managed.filter(mine).length;
  const cancelCount = chase.cancel.filter(mine).length;
  const noList = [...chase.no.entries()].filter(([id, e]) => e.type === "creator" && inBox(id) && poolIds.has(id)).map(([, e]) => e);
  const noCount = noList.length;
  const maybeCount = noList.filter((e) => e.group === "maybe").length;
  const inboundCount = useMemo(() => liveHere.filter((item) => item.pipeline_status === "inbound").length, [liveHere]);

  const cyclePriority = (creator: Creator) => {
    const next = creator.priority === "none" ? "soon" : creator.priority === "soon" ? "urgent" : ("none" as Priority);
    data.updateCreator(creator.id, { priority: next });
    toast(next === "none" ? `Priority cleared for ${creator.name}` : next === "urgent" ? `${creator.name} marked urgent — pinned to top` : `${creator.name} — follow up soon`);
  };

  // The contact date is stamped centrally (DataContext) for every status
  // change, so cards, table, kanban, bulk and profile all behave the same.
  const setCardStatus = (id: string, pipeline_status: EntityStatus) => {
    data.updateCreator(id, { pipeline_status });
    toast(`Moved to ${STATUS_LABELS[pipeline_status]}`);
  };
  // The status pickers also hold "Move to the Bench" / "Bring back from the Bench" (a flag beside the status, never a status).
  const pickStatus = (id: string, value: string) => { if (value === BENCH_IN) benchActs.bench([id]); else if (value === BENCH_OUT) benchActs.back([id]); else setCardStatus(id, value as EntityStatus); };

  const formRef = useRef<HTMLFormElement>(null);
  const addAnother = useRef(false);
  const canSubmit = !!draft.name.trim() && isValidEmail(draft.contact_email) && !draftHasErrors(draft);
  const create = (event: FormEvent) => {
    event.preventDefault();
    const another = addAnother.current;
    addAnother.current = false;
    if (!canSubmit) return;
    const links = draftSocials(draft).map((item) => item.url);
    const duplicates = data.findCreatorDuplicates(draft.name, links[0] || "", undefined, links);
    if (duplicates.length) { setDuplicateIds(duplicates.map((item) => item.id)); return; }
    const created = data.addCreator(draftToCreator(draft)); toast(`${draft.name.trim()} added to your pipeline`);
    // Added without the YouTube quick fill: read the channel now (everything but the stars).
    if (youtube.enabled && !created.youtube_synced_at && youtube.channelOf(created.socials)) window.setTimeout(() => void youtube.refresh([created.id], { quiet: true }), 50);
    if (another) { setDraft(emptyDraft); setDuplicateIds([]); requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>("input[required]")?.focus()); return; }
    closeCreate();
  };

  const mergeDraftIntoExisting = (id: string) => {
    const value = draftToCreator(draft);
    const existing = data.creators.find((item) => item.id === id);
    if (!existing) return;
    // Only what was actually typed wins: untouched form defaults (platform,
    // status New, no priority, empty ratings) never overwrite the record.
    const untouched = new Set<string>([
      ...(draft.platform === emptyDraft.platform ? ["platform"] : []),
      ...(draft.pipeline_status === "new" ? ["pipeline_status", "date_contacted"] : []),
      ...(draft.priority === "none" ? ["priority"] : []),
      ...(RATING_DIMS.every((dim) => !draft[dim.key]) ? ["stars", ...RATING_DIMS.map((dim) => dim.key)] : []),
      "socials", "channel_link", ...(draftSocials(draft).length ? [] : ["platform"]),
    ]);
    // Profiles are added to the existing ones, never replacing them.
    const known = new Set(existing.socials.map((item) => socialKey(item.url)));
    const extra = draftSocials(draft).filter((item) => !known.has(socialKey(item.url)));
    const socials = [...existing.socials, ...extra];
    data.updateCreator(id, { ...(Object.fromEntries(Object.entries(value).filter(([key, field]) => !untouched.has(key) && field !== "" && field !== 0 && field !== null)) as Partial<Creator>), ...(extra.length ? { socials, channel_link: socials[0].url } : {}) });
    data.log(`Duplicate submission reviewed and merged into ${existing.name}`, "creator", id);
    toast("Duplicate merged. Campaign and meeting links preserved."); closeCreate();
  };

  // Bulk actions only ever touch rows you can see: a tick on a row that a
  // search/filter later hides is ignored, never acted on blindly.
  const picked = selected.filter((id) => filtered.some((item) => item.id === id));
  // Ticks on rows that a search/filter hides are dropped, not kept for later.
  useEffect(() => {
    setSelected((current) => {
      const visible = current.filter((id) => filtered.some((item) => item.id === id));
      return visible.length === current.length ? current : visible;
    });
  }, [filtered]);
  const setBulkStatus = (next: EntityStatus) => { const before = picked.map((id) => ({ id, status: data.creators.find((item) => item.id === id)?.pipeline_status })); picked.forEach((id) => data.updateCreator(id, { pipeline_status: next })); toast(`${picked.length} influencers moved to ${STATUS_LABELS[next]}`, "success", { label: "Undo", run: () => before.forEach((row) => row.status && data.updateCreator(row.id, { pipeline_status: row.status })) }); setSelected([]); };
  const bulkBench = () => { if (benchMode) benchActs.back(picked); else benchActs.bench(picked, "bulk"); setSelected([]); };
  const bulkArchive = () => { const ids = [...picked]; data.archive("creator", ids); toast(`${ids.length} influencers moved to Archive`, "success", { label: "Undo", run: () => data.archive("creator", ids, true) }); setSelected([]); };
  const [exportOpen, setExportOpen] = useState(false);
  const exportSelected = () => setExportOpen(true);
  // Follow-up day: log one for every ticked influencer in one go.
  const bulkFollowup = () => {
    const targets = data.creators.filter((item) => picked.includes(item.id));
    targets.forEach((item) => { data.logTouch({ type: "creator", id: item.id }, { kind: "followup", channel: "email" }); if (item.pipeline_status === "new") data.updateCreator(item.id, { pipeline_status: "contacted" }); });
    toast(`Follow-up logged for ${targets.length} influencer${targets.length === 1 ? "" : "s"} · ${dateLabel(today())}`);
    setSelected([]);
  };
  // Each person's main email (or their second one when that's all there is).
  const copyEmails = async () => {
    const list = emailList(data.creators.filter((item) => picked.includes(item.id)).map((item) => item.contact_email || item.secondary_email));
    if (!list) return toast("None of them has an email yet", "error");
    const ok = await copyText(list);
    toast(ok ? `${list.split(", ").length} emails copied — paste into To or BCC` : "Copy failed — your browser blocked the clipboard", ok ? "success" : "error");
  };


  const toggleView = (next: string) => { setView(next); localStorage.setItem("if.creator-view", next); };
  const toggleDensity = () => { const next = density === "comfortable" ? "compact" : "comfortable"; setDensity(next); localStorage.setItem("if.creator-density", next); toast(`${next === "compact" ? "Compact" : "Comfortable"} density saved`); };

  return <div className={`entity-page${benchMode ? " is-bench" : ""}`}>
    <PageHeader eyebrow={benchMode ? "Influencers · off your pipeline" : "Relationship CRM"} title={benchMode ? "The Bench" : "Influencers"} description={benchMode ? "Under your criteria for now. Kept, tracked and refreshed — and back in your pipeline the day they hit your bar." : "Find the right fit, remember every conversation, and turn outreach into a trusted roster."} actions={<>{youtube.enabled && <YouTubeRefreshAll />}<Button variant="secondary" onClick={() => setImportOpen(true)}><Upload size={15} /> Import</Button><Button variant="secondary" onClick={() => setExportOpen(true)}><Download size={15} /> Export</Button><Button onClick={() => setCreateOpen(true)}><Plus size={16} /> Add influencer</Button></>} />
    {benchMode && <BenchModeBar total={benchHere.length} onLeave={() => setBenchMode(false)} />}
    <BounceAlert kind="creator" />
    <DuplicateAlert kind="creator" />
    {!tipHidden && <div className="tip-banner"><div><Sparkles size={15} /><span><strong>Scouting brands to pitch?</strong> CreatorDB lets you discover sponsors and vetted creators in one place — build your shortlist from live data.</span></div><div><a href="https://app.creatordb.app/discover" target="_blank" rel="noreferrer">Discover sponsors <ExternalLink size={13} /></a><button onClick={dismissTip} aria-label="Dismiss"><X size={15} /></button></div></div>}
    <div className="entity-toolbar"><SearchInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, @handle, email, niche..." /><div className="toolbar-filters"><button className={filtersOpen ? "active" : ""} onClick={() => setFiltersOpen(!filtersOpen)}><Filter size={15} /> Filters{activeFilters > 0 && <b>{activeFilters}</b>}</button><label className="inline-select"><ArrowDownAZ size={15} /><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A-Z</option><option value="views">Avg. views</option><option value="rating">Top rated</option><option value="engagement">Engagement rate</option><option value="status">Pipeline status</option><option value="contacted">Date contacted</option><option value="country">Country A-Z</option><option value="followup">Follow-ups due first</option></select></label><button onClick={toggleSaved} className={saved ? "active" : ""}><Star size={15} fill={saved ? "currentColor" : "none"} /> {saved ? "View saved" : "Save view"}</button><button onClick={toggleDensity} title="Toggle density"><SlidersHorizontal size={15} /></button><div className="view-toggle"><button className={view === "table" ? "active" : ""} onClick={() => toggleView("table")}><List size={15} /></button><button className={view === "kanban" ? "active" : ""} onClick={() => toggleView("kanban")}><Columns3 size={15} /></button><button className={view === "cards" ? "active" : ""} onClick={() => toggleView("cards")}><LayoutGrid size={15} /></button></div></div></div>
    {filtersOpen && <div className="filter-drawer"><Select label="Pipeline status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">All statuses</option>{ENTITY_STATUSES.map((item) => <option key={item} value={item}>{STATUS_LABELS[item]}{benchHidden.get(item) ? ` (+${benchHidden.get(item)} on the Bench)` : ""}</option>)}</Select><Select label="Platform" value={platform} onChange={(event) => setPlatform(event.target.value)}><option value="all">All platforms</option>{PLATFORMS.map((item) => <option key={item}>{item}</option>)}</Select><Select label="Niche" value={niche} onChange={(event) => setNiche(event.target.value)}><option value="all">All niches</option>{nicheOpts.map((o) => <option key={o.value} value={o.value}>{o.sub ? `\u00a0\u00a0\u00a0${o.label}` : o.label} ({o.count})</option>)}</Select><Select label="Engagement rate" value={engagement} onChange={(event) => setEngagement(event.target.value)}><option value="all">Any engagement</option><option value="high">High (8%+)</option><option value="mid">Medium (4-8%)</option><option value="low">Under 4%</option></Select><Select label="Rating" value={rating} onChange={(event) => setRating(event.target.value)}><option value="all">Any rating</option><option value="5">5 stars</option><option value="4plus">4+ stars</option><option value="3plus">3+ stars</option><option value="unrated">Unrated</option></Select><Select label="Priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}><option value="all">Any priority</option><option value="urgent">Urgent</option><option value="soon">Follow up soon</option><option value="none">No priority</option></Select>{regions.length > 1 && <Select label="Region" value={region} onChange={(event) => pickRegion(event.target.value === "all" ? region : event.target.value)}><option value="all">Every region</option>{regions.map((r) => <option key={r.key} value={r.key}>{r.label} ({r.count})</option>)}</Select>}<Select label="Country" value={country} onChange={(event) => setCountry(event.target.value)}><option value="all">{region === "all" ? "All countries" : `All of ${regionLabel(region)}`}</option>{regionCountries.map(([name, count]) => <option key={name} value={name}>{name} ({count})</option>)}{unknownCountry > 0 && region === "all" && <option value="unknown">Not set ({unknownCountry})</option>}</Select><Select label="Follow-ups" value={followFilter} onChange={(event) => setFollowFilter(event.target.value)}><option value="all">Any</option><option value="attention">Needs you now ({dueCount + replyCount})</option><option value="due">Follow up now — no reply ({dueCount})</option><option value="thread">Start a new thread — no reply after the last follow-up ({threadCount})</option>{autoOn && <option value="byhand">Follow up by hand — they answered before ({byHandCount})</option>}<option value="reply">Reply needed — they wrote last ({replyCount})</option><option value="later">Due later today — not yet ({new Set(soonLater.map((x) => x.id)).size})</option><option value="next">Due {chase.soon.nextWord} ({new Set(soonNext.map((x) => x.id)).size})</option><option value="waiting">Waiting on them, not due yet</option><option value="snoozed">Snoozed / reminders off</option><option value="cancel">Scheduled email to cancel ({cancelCount})</option><option value="managed">Managed — reach on socials ({managedCount})</option><option value="reach">Try again — said no a while ago ({reachCount})</option><option value="no">Not interested — said no or maybe no ({noCount})</option></Select><Select label="YouTube criteria" value={critFilter} onChange={(event) => setCritFilter(event.target.value)}><option value="all">Any</option><option value="fits">Fits criteria ({critCounts.fits})</option><option value="outside">Outside criteria — above, slightly below, below ({outsideCount})</option><option value="over">Above criteria ({critCounts.over})</option><option value="slight">Slightly below ({critCounts.slight})</option><option value="hard">Below criteria ({critCounts.hard})</option><option value="none">Not checked yet ({critCounts.none})</option></Select><Select label="Contact info" value={contactFilter} onChange={(event) => setContactFilter(event.target.value)}><option value="all">Any</option><option value="none">No contact info ({noContactCount})</option><option value="some">Reachable</option></Select>{boxOrder.length > 1 && <Select label="Emailed from" value={boxFilter} onChange={(event) => setBoxFilter(event.target.value)}><option value="all">Any mailbox</option>{boxOrder.map((m) => <option key={m} value={m}>{m} ({boxCounts.counts.get(m) || 0})</option>)}<option value="none">Not emailed from a mailbox ({boxCounts.none})</option></Select>}<Input label="Minimum avg. views" type="number" value={minViews} onChange={(event) => setMinViews(event.target.value)} placeholder="0" /><Button variant="ghost" onClick={clearFilters}>Clear filters</Button></div>}
    <MailboxFilter value={boxFilter} onChange={setBoxFilter} order={boxOrder} counts={boxCounts.counts} none={boxCounts.none} total={live.length} />
    {(parkedCount > 0 || noCount > 0 || dueCount > 0 || soonLater.length > 0 || soonNext.length > 0 || apCount > 0 || (autoOn && byHandCount > 0) || threadCount > 0 || replyCount > 0 || inboundCount > 0 || countries.length > 1 || regions.length > 1 || noContactCount > 0 || critCounts.fits + outsideCount > 0 || benchHere.length > 0 || benchMode) && <div className="quick-chips" aria-label="Quick filters">
      {inboundCount > 0 && <button type="button" className={`qchip qchip-inbound${status === "inbound" ? " on" : ""}`} onClick={() => setStatus(status === "inbound" ? "all" : "inbound")} aria-pressed={status === "inbound"}><Inbox size={13} /> Inbound <b>{inboundCount}</b></button>}
      {parkedCount > 0 && <button type="button" className={`qchip qchip-parked${followFilter === "parked" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "parked" ? "all" : "parked")} aria-pressed={followFilter === "parked"} title={`${chase.today.mode === "scout" ? "Scout day — nothing goes out today" : "No follow-ups today"}. These are first on ${chase.today.resume}'s list; schedule them in Gmail for ${chase.today.resume} if you like.`}><CirclePause size={13} /> Waiting for {chase.today.resume} <b>{parkedCount}</b></button>}
      {dueCount > 0 && <button type="button" className={`qchip qchip-due${followFilter === "due" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "due" ? "all" : "due")} aria-pressed={followFilter === "due"} title={`No reply and the follow-up day has come${autoOn && autoReadyCount ? ` · Autopilot can send ${autoReadyCount} of them` : ""}`}><Send size={13} /> Follow up now <b>{dueCount}</b></button>}
      {apCount > 0 && <button type="button" className={`qchip qchip-ap${followFilter === "autopilot" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "autopilot" ? "all" : "autopilot")} aria-pressed={followFilter === "autopilot"} title="Autopilot has a follow-up waiting for them — leave these to it (cancel on the Autopilot page)"><PlaneTakeoff size={13} /> Autopilot sending <b>{apCount}</b></button>}
      {autoOn && byHandCount > 0 && <button type="button" className={`qchip qchip-hand${followFilter === "byhand" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "byhand" ? "all" : "byhand")} aria-pressed={followFilter === "byhand"} title="They answered at some point, then went quiet — Autopilot never writes to them. Follow up yourself, in your own words."><PenLine size={13} /> Follow up by hand <b>{byHandCount}</b></button>}
      {threadCount > 0 && <button type="button" className={`qchip qchip-thread${followFilter === "thread" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "thread" ? "all" : "thread")} aria-pressed={followFilter === "thread"} title="No reply after the last follow-up in a thread — time for a fresh email with a new subject"><MailPlus size={13} /> New thread <b>{threadCount}</b></button>}
      {replyCount > 0 && <button type="button" className={`qchip qchip-reply${followFilter === "reply" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "reply" ? "all" : "reply")} aria-pressed={followFilter === "reply"} title="They wrote last — your turn to answer"><Reply size={13} /> Reply needed <b>{replyCount}</b></button>}
      <SoonChips later={soonLater} next={soonNext} nextDay={chase.soon.nextDay} nextWord={chase.soon.nextWord} filter={followFilter} onFilter={setFollowFilter} note={autoOn ? "Autopilot sends the ones it can by itself; the rest are yours." : undefined} />
      {cancelCount > 0 && <button type="button" className={`qchip qchip-due${followFilter === "cancel" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "cancel" ? "all" : "cancel")} aria-pressed={followFilter === "cancel"} title="They replied, but a follow-up is still scheduled in Gmail"><CalendarX size={13} /> Cancel scheduled <b>{cancelCount}</b></button>}
      {managedCount > 0 && <button type="button" className={`qchip qchip-managed${followFilter === "managed" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "managed" ? "all" : "managed")} aria-pressed={followFilter === "managed"} title="Their management or an autoresponder declined by email — reach them on Instagram, TikTok or WhatsApp"><Users size={13} /> Managed · DM them <b>{managedCount}</b></button>}
      {reachCount > 0 && <button type="button" className={`qchip qchip-reach${followFilter === "reach" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "reach" ? "all" : "reach")} aria-pressed={followFilter === "reach"} title="They said no a while ago (your wait in Settings → Follow-up rules) — write them a fresh email"><RotateCcw size={13} /> Try again · said no <b>{reachCount}</b></button>}
      {noCount > 0 && <button type="button" className={`qchip qchip-no${followFilter === "no" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "no" ? "all" : "no")} aria-pressed={followFilter === "no"} title={`Said no by email or marked Denied${maybeCount ? ` · ${maybeCount} only maybe — your call` : ""}`}><MessageCircleX size={13} /> Not interested <b>{noCount}</b>{maybeCount > 0 && <em className="qchip-maybe">{maybeCount} maybe</em>}</button>}
      {noContactCount > 0 && <button type="button" className={`qchip qchip-nocontact${contactFilter === "none" ? " on" : ""}`} onClick={() => setContactFilter(contactFilter === "none" ? "all" : "none")} aria-pressed={contactFilter === "none"} title="No email, manager or DM-able profile — add one so you can reach them"><CircleSlash size={13} /> No contact info <b>{noContactCount}</b></button>}
      {critCounts.fits + outsideCount > 0 && <span className="qchip-sep" aria-hidden="true" />}
      {critCounts.fits > 0 && <button type="button" className={`qchip qchip-fits${critFilter === "fits" ? " on" : ""}`} onClick={() => setCritFilter(critFilter === "fits" ? "all" : "fits")} aria-pressed={critFilter === "fits"} title="Inside every rule of your YouTube criteria (Settings)"><BadgeCheck size={13} /> Fits criteria <b>{critCounts.fits}</b></button>}
      {outsideCount > 0 && <button type="button" className={`qchip qchip-outside${critFilter === "outside" ? " on" : ""}`} onClick={() => setCritFilter(critFilter === "outside" ? "all" : "outside")} aria-pressed={critFilter === "outside"} title={`Above criteria ${critCounts.over} · slightly below ${critCounts.slight} · below ${critCounts.hard} — listed in that order`}><TriangleAlert size={13} /> Outside criteria <b>{outsideCount}</b><span className="qchip-dots" aria-hidden="true">{critCounts.over > 0 && <i className="d-over" />}{critCounts.slight > 0 && <i className="d-slight" />}{critCounts.hard > 0 && <i className="d-hard" />}</span></button>}
      {(regions.length > 1 || countries.length > 1) && <span className="qchip-sep" aria-hidden="true" />}
      {regions.length > 1 && <RegionChips regions={regions} region={region} onPick={pickRegion} />}
      {regionCountries.length > 1 && <CountryChips countries={regionCountries} country={country} onPick={setCountry} more={region === "all" ? 5 : 6} />}
      {(benchHere.length > 0 || benchMode) && <><span className="qchip-sep" aria-hidden="true" /><button type="button" className={`qchip qchip-bench${benchMode ? " on" : ""}`} onClick={() => setBenchMode(!benchMode)} aria-pressed={benchMode} title={benchMode ? "Back to your pipeline" : "Influencers under your criteria you parked for now — off your pipeline, follow-ups and Autopilot. Combine with any other filter."}><BenchGlyph size={13} /> Bench <b>{benchHere.length}</b>{benchHits > 0 && <em className="qchip-hit">{benchHits} hit</em>}</button></>}
    </div>}
    {!(benchMode && !filtered.length) && <div className="results-meta"><span><strong>{filtered.length}</strong> {benchMode ? "on the Bench" : "influencers"} {filtered.length !== (benchMode ? benchHere.length : live.length) && "in this view"}</span>{narrowed && <button type="button" className="reset-view" onClick={resetAll} title="Clear search, filters and sort"><RotateCcw size={12} /> Reset</button>}</div>}
    {picked.length > 0 && <BulkBar noun="influencers" count={picked.length} total={filtered.length} onSelectAll={() => setSelected(filtered.map((item) => item.id))} onClear={() => setSelected([])} onStatus={setBulkStatus} onArchive={bulkArchive} actions={[
      { key: "followup", label: "Log follow-up", icon: Send, onClick: bulkFollowup, title: "Log a follow-up for each selected influencer" },
      { key: "emails", label: "Copy emails", icon: Mail, onClick: () => void copyEmails(), title: "Copy their emails for To or BCC" },
      { key: "pitch", label: "Pitch PDF", icon: FileText, onClick: () => goTo(`/app/pitch?ids=${picked.join(",")}`), title: "A brand-ready PDF with verified audience and your marked-up prices" },
      { key: "export", label: "Export", icon: Download, onClick: exportSelected, title: "Export the selected influencers" },
      benchMode ? { key: "bench", label: "Bring back", icon: ArrowRight, onClick: bulkBench, title: "Back to your pipeline at the status they have now" } : { key: "bench", label: "Bench", icon: BenchGlyph as unknown as LucideIcon, onClick: bulkBench, title: "Off your pipeline, follow-ups and Autopilot until they hit your criteria" },
    ]} />}
    {filtered.length > 0 && <ArchivedHits items={archivedHits} query={query.trim()} noun="influencer" to={(id) => `/app/influencers/${id}`} onRestore={restoreHit} />}
    {!filtered.length && benchMode && !benchHere.length ? (bench.benched.length
      ? <EmptyState icon="search" title="No one on the Bench matches this view" text={`Everyone on the Bench is still tracked and refreshed. Clear the filters${query ? " and search" : ""} to see all ${bench.benched.length}.`} action={<Button variant="secondary" onClick={() => { clearFilters(); setQuery(""); }}>Clear filters</Button>} />
      : <EmptyState title="Park people here instead of deleting them" text="Influencers under your criteria rest on the Bench: off your pipeline, follow-ups and Autopilot, but their emails still sync and YouTube still refreshes. When their views climb back to your criteria, they return to your pipeline to ask." />) : !filtered.length ? <EmptyState icon={archivedHits.length ? "archive" : "search"} title={archivedHits.length && !activeFilters ? `No active influencer matches “${query.trim()}”` : narrowed ? "No influencers match this view" : "Build your creator pipeline"} text={archivedHits.length && !activeFilters ? `${archivedHits.length === 1 ? "They're" : "They are"} in your archive — restore to bring them back with their history.` : narrowed ? "Your search and filters are kept while you move around — reset them to see everyone." : "Add creators manually or import a clean CSV with duplicate protection."} action={<>{narrowed ? <Button variant="secondary" onClick={resetAll}><RotateCcw size={15} /> {activeFilters ? "Reset filters" : "Clear search"}</Button> : <Button onClick={() => setCreateOpen(true)}><Plus size={15} /> Add influencer</Button>}<ArchivedHits items={archivedHits} query={query.trim()} noun="influencer" to={(id) => `/app/influencers/${id}`} onRestore={restoreHit} /></>} /> : view === "kanban" ? <CreatorKanban creators={shownRows} boxOrder={boxOrder} setStatus={pickStatus} benchMode={benchMode} hidden={benchHidden} hits={bench.hits} /> : view === "cards" ? <CreatorCards creators={shownRows} cyclePriority={cyclePriority} setStatus={pickStatus} boxOrder={boxOrder} benchMode={benchMode} hits={bench.hits} /> : <CreatorTable creators={shownRows} selected={selected} setSelected={setSelected} density={density} cyclePriority={cyclePriority} setStatus={pickStatus} boxOrder={boxOrder} benchMode={benchMode} hits={bench.hits} />}

    <Modal open={createOpen} onClose={closeCreate} title="Add influencer" description="Start with the essentials. You can enrich the record anytime." wide>
      <form ref={formRef} onSubmit={create} className="entity-form creator-form" onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.requestSubmit(); } }}><CreatorFields draft={draft} setDraft={setDraft} mode="add" />
      {duplicateIds.length > 0 && <div className="duplicate-warning"><div><Merge size={19} /><span><strong>Possible duplicate found</strong><p>Same name, or one of these social profiles is already on another record.</p></span></div>{duplicateIds.map((id) => { const item = data.creators.find((creator) => creator.id === id); return item && <div className="duplicate-record" key={id}><Avatar name={item.name} path={item.avatar_path} /><span><strong>{item.name}</strong><small>{item.contact_email || item.channel_link}</small></span><Button type="button" variant="secondary" size="sm" onClick={() => mergeDraftIntoExisting(id)}>Review & merge</Button></div>; })}<Button type="button" variant="ghost" size="sm" onClick={() => setDuplicateIds([])}>Go back and edit</Button></div>}
      <div className="modal-actions cf-actions"><small className="cf-kbd">Ctrl + Enter to add</small><Button type="button" variant="ghost" onClick={closeCreate}>Cancel</Button><Button type="button" variant="secondary" disabled={!canSubmit} onClick={() => { addAnother.current = true; formRef.current?.requestSubmit(); }}>Add & next</Button><Button type="submit" disabled={!canSubmit}>Check & add influencer</Button></div></form>
    </Modal>
    <ImportCreators open={importOpen} onClose={() => setImportOpen(false)} />
    <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} noun="influencers" fileBase="influenceflow-influencers" all={data.creators.filter((item) => !item.archived_at)} view={filtered} selected={data.creators.filter((item) => picked.includes(item.id))} archived={data.creators.filter((item) => item.archived_at)} toRow={(item) => creatorRow(item, weights)} headers={CREATOR_HEADERS} presets={CREATOR_PRESETS} />
  </div>;
}

function CreatorTable({ creators, selected, setSelected, density, cyclePriority, setStatus, boxOrder, benchMode, hits }: { creators: Creator[]; selected: string[]; setSelected: (ids: string[]) => void; density: string; cyclePriority: (creator: Creator) => void; setStatus: (id: string, status: string) => void; boxOrder: string[]; benchMode: boolean; hits: Hits }) {
  const apWaiting = useAutopilotWaiting();
  const dups = useDuplicates("creator");
  const weights = useData().profile.rating_weights;
  const criteria = useCriteria();
  const chase = useChase();
  const all = creators.length > 0 && creators.every((item) => selected.includes(item.id));
  return <><div className={`data-table-wrap density-${density}`}><table className="data-table creator-table"><thead><tr><th><input type="checkbox" checked={all} onChange={() => setSelected(all ? [] : creators.map((item) => item.id))} /></th><th>Influencer</th><th>Platform / niche</th><th>Performance</th><th>Rating</th><th>Status</th><th>Contacted</th><th>Next action</th><th /></tr></thead><tbody>{creators.map((item) => { const v = verdictOf(item, criteria); const benched = isBenched(item); const hit = hits.get(item.id); return <Fragment key={item.id}><tr className={`${item.priority !== "none" ? item.priority : ""}${dups.byId.get(item.id)?.strong ? " is-dup" : ""}${benched ? " is-benched" : ""}${hit ? " is-hit" : ""}`}><td><input type="checkbox" checked={selected.includes(item.id)} onChange={() => setSelected(selected.includes(item.id) ? selected.filter((id) => id !== item.id) : [...selected, item.id])} /></td><td><div className="person-first"><button className={`flag-btn ${item.priority}`} title={item.priority === "none" ? "Set priority" : `${PRIORITY_LABELS[item.priority]} — click to change`} onClick={() => cyclePriority(item)}><Flag size={14} /></button><Link className="person-cell" to={`/app/influencers/${item.id}`}><Avatar name={item.name} path={item.avatar_path} /><span><strong>{item.name}</strong><ContactLine creator={item} /><CountryTag country={item.country} className="ctag-row" /><span className="flag-inline"><FollowFlag state={apWaiting.has(item.id) ? undefined : chase.byId.get(item.id)?.state} compact /><NoTag entry={chase.no.get(item.id)} /></span></span></Link><BounceTag id={item.id} /><AutopilotTag id={item.id} />{dups.byId.has(item.id) && <DupTag kind="creator" id={item.id} strong={!!dups.byId.get(item.id)?.strong} />}<BenchTag creator={item} /></div></td><td><span className="stacked-cell"><strong>{item.platform}</strong><small>{nicheText(item) || "No niche"}</small>{(item.socials || []).length > 1 && <span className="ch-strip-row"><SocialStrip socials={item.socials} max={4} /><ChannelPill creator={item} /></span>}{(item.socials || []).length <= 1 && <ChannelPill creator={item} />}</span></td><td><span className={`performance-cell crit-${v.level}`}><strong className={missed(v, "views") ? "crit-miss" : ""}>{compact(item.avg_views)} <small>avg</small></strong><em className={missed(v, "er") ? "crit-miss" : ""}>{item.engagement_rate}% engagement</em><span className="crit-row"><CriteriaChip verdict={v} />{v.level === "hard" && !benched && !benchMode && <BenchButton creator={item} />}</span></span></td><td><Stars value={creatorScore(item, weights)} showValue /></td><td><label className={`status-select status-${item.pipeline_status}`} title="Change status"><StatusBadge status={item.pipeline_status} /><select value={item.pipeline_status} onChange={(event) => setStatus(item.id, event.target.value)} aria-label={`Status for ${item.name}`}><StatusOptions benched={benched} /></select></label></td><td>{item.date_contacted ? <span className="stacked-cell"><strong className="date-cell">{dateLabel(item.date_contacted)}</strong><small className="muted">{item.pipeline_status === "inbound" ? `came in ${daysAgoLabel(item.date_contacted)}` : daysAgoLabel(item.date_contacted)}</small><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} /><><FollowFlag state={apWaiting.has(item.id) ? undefined : chase.byId.get(item.id)?.state} /><NoTag entry={chase.no.get(item.id)} wide /></></span> : chase.byId.get(item.id)?.state && chase.byId.get(item.id)?.state.kind !== "idle" ? <><FollowFlag state={apWaiting.has(item.id) ? undefined : chase.byId.get(item.id)?.state} /><NoTag entry={chase.no.get(item.id)} wide /></> : <span className="muted">—</span>}</td><td><span className={item.next_action ? "next-action" : "muted"}>{item.next_action || (item.next_action_date ? "Action" : "None set")}</span>{item.next_action_date && <small className={isPastDay(item.next_action_date) ? "due-overdue" : isTodayDay(item.next_action_date) ? "due-today" : "muted"}>{dueLabel(item.next_action_date)}</small>}</td><td><Link className="row-action" to={`/app/influencers/${item.id}`} aria-label={`Open ${item.name}`}><ArrowRight size={15} /></Link></td></tr>{hit && <tr className="bench-hit-tr"><td colSpan={9}><BenchHitBar creator={item} hit={hit} wide /></td></tr>}</Fragment>; })}</tbody></table></div><div className="table-mobile-fallback"><CreatorCards creators={creators} cyclePriority={cyclePriority} setStatus={setStatus} boxOrder={boxOrder} benchMode={benchMode} hits={hits} /></div></>;
}

function CreatorKanban({ creators, boxOrder, setStatus, benchMode, hidden, hits }: { creators: Creator[]; boxOrder: string[]; setStatus: (id: string, status: string) => void; benchMode: boolean; hidden: Map<EntityStatus, number>; hits: Hits }) {
  const apWaiting = useAutopilotWaiting();
  const dups = useDuplicates("creator");
  const criteria = useCriteria();
  const chase = useChase();
  // Every stage gets a column; roster creators show under Roster, never under Signed (a brand stage).
  // The count is the people of that stage in your pipeline; the small Bench mark beside it is that stage's people on
  // the Bench (a benched card still shown — a reply owed, a criteria hit — counts there, not in the number).
  const stages = ENTITY_STATUSES.filter((status) => status !== "signed" || creators.some((item) => item.pipeline_status === "signed")).map((status) => {
    const cards = creators.filter((item) => item.pipeline_status === status);
    return { status, cards: cards.length, count: benchMode ? cards.length : cards.filter((item) => !isBenched(item)).length, bench: benchMode ? 0 : hidden.get(status) || 0 };
  });
  return <KanbanBoard stages={stages} renderColumn={(stage) => creators.filter((item) => item.pipeline_status === stage).map((item) => { const benched = isBenched(item); const hit = hits.get(item.id); const v = verdictOf(item, criteria); return <article className={`kanban-item ${item.priority !== "none" ? item.priority : ""}${benched ? " is-benched" : ""}${hit ? " is-hit" : ""}`} key={item.id}><Link to={`/app/influencers/${item.id}`}><div><Avatar name={item.name} path={item.avatar_path} size="sm" /><strong>{item.name}</strong></div><p>{item.niche || "No niche"} / {item.platform}</p><CountryTag country={item.country} className="ctag-kb" /><span className={`kb-perf crit-${v.level}`}><b className={missed(v, "views") ? "crit-miss" : ""}>{compact(item.avg_views)} avg views</b><em className={missed(v, "er") ? "crit-miss" : ""}>{item.engagement_rate}% ER</em></span>{hasNoContact(item) && <NoContactMark />}<CriteriaChip verdict={v} /><FollowFlag state={apWaiting.has(item.id) ? undefined : chase.byId.get(item.id)?.state} compact /><NoTag entry={chase.no.get(item.id)} /><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} /></Link><BounceTag id={item.id} /><AutopilotTag id={item.id} />{dups.byId.has(item.id) && <DupTag kind="creator" id={item.id} strong={!!dups.byId.get(item.id)?.strong} />}<BenchTag creator={item} />{hit && <BenchHitBar creator={item} hit={hit} />}<div className="kb-foot"><select value={item.pipeline_status} onChange={(event) => setStatus(item.id, event.target.value)} aria-label={`Status for ${item.name}`}><StatusOptions benched={benched} /></select>{v.level === "hard" && !benched && !benchMode && <BenchButton creator={item} />}</div></article>; })} />;
}

const BENCH_IN = "__bench";
const BENCH_OUT = "__unbench";
/** Every status, then the Bench — one list for the table, board and cards. */
function StatusOptions({ benched }: { benched: boolean }) {
  return <>{ENTITY_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}<optgroup label="The Bench">{benched ? <option value={BENCH_OUT}>Bring back from the Bench</option> : <option value={BENCH_IN}>Move to the Bench</option>}</optgroup></>;
}
type Hits = Map<string, BenchHit>;

const PLATFORM_TONE: Record<string, string> = { ...Object.fromEntries(Object.entries(SOCIAL_META).map(([key, meta]) => [key, meta.color])), Other: "#8c95a7" };

// Card view: the whole card opens the profile (stretched link), while the
// priority flag and status picker stay independently clickable on top.
function CreatorCards({ creators, cyclePriority, setStatus, boxOrder, benchMode, hits }: { creators: Creator[]; cyclePriority: (creator: Creator) => void; setStatus: (id: string, status: string) => void; boxOrder: string[]; benchMode: boolean; hits: Hits }) {
  const apWaiting = useAutopilotWaiting();
  const weights = useData().profile.rating_weights;
  const criteria = useCriteria();
  const chase = useChase();
  const dups = useDuplicates("creator");
  return <div className="creator-card-grid">{creators.map((item) => {
    const score = creatorScore(item, weights);
    const due = item.next_action_date ? (isPastDay(item.next_action_date) ? "overdue" : isTodayDay(item.next_action_date) ? "today" : "upcoming") : "none";
    const v = verdictOf(item, criteria);
    const benched = isBenched(item);
    const hit = hits.get(item.id);
    return <article className={`creator-card prio-${item.priority}${dups.byId.get(item.id)?.strong ? " is-dup" : ""}${benched ? " is-benched" : ""}${hit ? " is-hit" : ""}`} key={item.id}>
      <header>
        <Avatar name={item.name} path={item.avatar_path} />
        <div className="cc-id"><Link className="cc-link" to={`/app/influencers/${item.id}`}><strong>{item.name}</strong></Link><span><i style={{ background: PLATFORM_TONE[item.platform] || PLATFORM_TONE.Other }} />{item.platform}{item.niche ? ` · ${nicheText(item)}` : ""}</span><CountryTag country={item.country} className="ctag-card" /><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} />{(item.socials || []).length > 1 && <SocialStrip socials={item.socials} />}<ChannelPill creator={item} />{hasNoContact(item) && <NoContactMark />}<BounceTag id={item.id} /><AutopilotTag id={item.id} />{dups.byId.has(item.id) && <DupTag kind="creator" id={item.id} strong={!!dups.byId.get(item.id)?.strong} />}<BenchTag creator={item} /></div>
        <button className={`flag-btn cc-flag ${item.priority}`} title={item.priority === "none" ? "Set priority" : `${PRIORITY_LABELS[item.priority]} — click to change`} aria-label="Change priority" onClick={() => cyclePriority(item)}><Flag size={14} /></button>
      </header>
      <div className="cc-score">{score > 0 ? <><Stars value={score} size={14} showValue /><em className={`cc-grade grade-${Math.round(score)}`}>{scoreLabel(score)}</em></> : <span className="cc-unrated"><Star size={13} /> Not rated yet</span>}<CriteriaChip verdict={v} />{item.priority !== "none" && <b className={`cc-prio ${item.priority}`}>{item.priority === "urgent" ? "Urgent" : "Soon"}</b>}</div>
      <dl className={`cc-stats crit-${v.level}`}><div><dt>Avg. views</dt><dd className={missed(v, "views") ? "crit-miss" : ""}>{item.avg_views ? compact(item.avg_views) : "—"}</dd></div><div><dt>Engagement</dt><dd className={missed(v, "er") ? "crit-miss" : ""}>{item.engagement_rate ? `${item.engagement_rate}%` : "—"}</dd></div><div><dt>Contacted</dt><dd>{item.date_contacted ? shortDate(item.date_contacted) : "—"}</dd></div></dl>
      {hit && <BenchHitBar creator={item} hit={hit} />}
      <div className={`cc-next due-${due}`}><CalendarClock size={13} /><span>{item.next_action || (item.next_action_date ? "Action" : "No next action")}</span>{item.next_action_date && <em>{dueLabel(item.next_action_date)}</em>}</div>
      <footer><label className={`status-select status-${item.pipeline_status}`} title="Change status"><StatusBadge status={item.pipeline_status} /><select value={item.pipeline_status} onChange={(event) => setStatus(item.id, event.target.value)} aria-label={`Status for ${item.name}`}><StatusOptions benched={benched} /></select></label>{v.level === "hard" && !benched && !benchMode && <BenchButton creator={item} label />}<FollowFlag state={apWaiting.has(item.id) ? undefined : chase.byId.get(item.id)?.state} compact /><NoTag entry={chase.no.get(item.id)} /><ArrowRight size={15} className="cc-go" /></footer>
    </article>;
  })}</div>;
}

type ImportRow = CreatorDraft & { row: number; errors: string[]; duplicate: boolean };

// Spreadsheet columns that hold one network's handle or link.
const SOCIAL_COLUMNS: Record<string, SocialPlatform> = { instagram: "Instagram", ig: "Instagram", tiktok: "TikTok", tik_tok: "TikTok", youtube: "YouTube", yt: "YouTube", x: "X", twitter: "X", x_twitter: "X", twitch: "Twitch", kick: "Kick", linkedin: "LinkedIn", facebook: "Facebook", fb: "Facebook", snapchat: "Snapchat", pinterest: "Pinterest", threads: "Threads", whatsapp: "WhatsApp", website: "Website", link_in_bio: "Website" };

// "Rate: integrated" → rate:_integrated; older exports wrote "Rate: video".
const RATE_IMPORT: [keyof RateCard, string[]][] = RATE_FIELDS.map((f) => [f.key, [`rate:_${f.short.toLowerCase().replace(/[ /]+/g, "_")}`, `rate_${f.key}`, ...(f.key === "video" ? ["rate:_video", "rate:_integrated_video"] : [])]]);
const SECOND_EMAIL_HEADERS = ["email_2", "email2", "secondary_email", "second_email", "manager_email"];
const SECOND_LABEL_HEADERS = ["email_2_is", "secondary_email_label", "email_2_label"];

const CREATOR_IMPORT_HEADERS = ["name", "full_name", "influencer", "creator", "email", "contact_email", ...SECOND_EMAIL_HEADERS, ...SECOND_LABEL_HEADERS, "country", ...RATE_IMPORT.flatMap(([, names]) => names), "channel", "channel_link", "link", "url", "profile_link", "niche", "category", "platform", "avg_views", "average_views", "views", "engagement_rate", "engagement", "er", "engagement_%", "stars", "rating", "star", "consistency", "posting_consistency", "demographics", "audience_demographics", "audience", "niche_fit", "niche_alignment", "alignment", "brand_fit", "engagement_stars", "engagement_quality", "engagement_rating", "status", "pipeline_status", "priority", "action_due", "due", "due_date", "date_contacted", "contacted", "date", "next_action", "notes", "follow_ups", "added_on", "archived", ...Object.keys(SOCIAL_COLUMNS), "socials", "other_socials"];

function ImportCreators({ open, onClose: close }: { open: boolean; onClose: () => void }) {
  const data = useData();
  const { toast } = useToast();
  const youtube = useYouTube();
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  // Closing always discards an unconfirmed preview, so reopening starts fresh.
  const onClose = () => { setRows([]); setSummary(null); close(); };
  const preview = (raw: string) => {
    const parsed = Papa.parse<string[]>(raw.trim(), { skipEmptyLines: true }).data;
    const hasHeader = looksLikeHeader(parsed[0], CREATOR_IMPORT_HEADERS);
    const headers = (hasHeader ? parsed[0] : []).map(headerKey);
    const column = (cells: string[], names: string[]) => {
      const index = headers.findIndex((header) => names.includes(header));
      return index >= 0 ? cells[index]?.trim() || "" : "";
    };
    const values = hasHeader ? parsed.slice(1) : parsed;
    const seen = new Set<string>();
    const seenLinks = new Set<string>();
    const next = values.map((cells, index) => {
      const trimmed = cells.map((cell) => unguard(cell?.trim() || ""));
      const linkIndex = trimmed.findIndex((cell) => /^https?:\/\//.test(cell));
      const emailIndex = trimmed.findIndex((cell) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cell));
      const name = hasHeader ? column(trimmed, ["name", "full_name", "influencer", "creator"]) : trimmed[0] || "";
      const channel = hasHeader ? column(trimmed, ["channel", "channel_link", "link", "url", "profile_link"]) : linkIndex >= 0 ? trimmed[linkIndex] : "";
      const email = hasHeader ? column(trimmed, ["email", "contact_email"]) : emailIndex >= 0 ? trimmed[emailIndex] : "";
      const nicheValue = hasHeader ? column(trimmed, ["niche", "category"]) : trimmed.find((cell, cellIndex) => cellIndex > 0 && cellIndex !== linkIndex && cellIndex !== emailIndex && !PLATFORMS.includes(cell as Platform)) || "";
      const platformRaw = hasHeader ? column(trimmed, ["platform"]) : trimmed.find((cell) => PLATFORMS.some((p) => p.toLowerCase() === cell.toLowerCase())) || "";
      const platformValue = PLATFORMS.find((p) => p.toLowerCase() === platformRaw.toLowerCase()) || (platformRaw ? platformRaw : (detectPlatform(channel) && detectPlatform(channel) !== "Website" ? detectPlatform(channel)! : "Other"));
      // Every social profile on the row: dedicated columns, a "socials" cell
      // with several links, or (no header) every link cell after the first.
      const socialRows: SocialDraft[] = [];
      if (channel) socialRows.push(socialRow(detectPlatform(channel) || (PLATFORMS.includes(platformValue as Platform) && platformValue !== "Other" ? (platformValue as SocialPlatform) : "Website"), channel));
      if (hasHeader) {
        headers.forEach((header, cellIndex) => { const target = SOCIAL_COLUMNS[header]; const value = trimmed[cellIndex] || ""; if (target && value) socialRows.push(socialRow(detectPlatform(value) || target, value)); });
        const many = column(trimmed, ["socials", "other_socials"]);
        if (many) extractFromText(many).socials.forEach((social) => socialRows.push(socialRow(social.platform, social.url)));
      } else {
        trimmed.forEach((cell, cellIndex) => { if (cellIndex !== linkIndex && /^https?:\/\//.test(cell)) socialRows.push(socialRow(detectPlatform(cell) || "Website", cell)); });
      }
      const badSocial = socialRows.find((row) => socialRowError(row));
      const viewsValue = hasHeader ? column(trimmed, ["avg_views", "average_views", "views"]) : "";
      const engagementValue = hasHeader ? column(trimmed, ["engagement_rate", "engagement", "er", "engagement_%"]).replace("%", "") : "";
      const starsValue = hasHeader ? column(trimmed, ["stars", "rating", "star"]) : "";
      const dimValue = (names: string[]) => { const v = hasHeader ? column(trimmed, names) : ""; return /^[0-5]$/.test(v.trim()) ? Number(v) : 0; };
      const dimCon = dimValue(["consistency", "posting_consistency"]);
      const dimAud = dimValue(["demographics", "audience_demographics", "audience"]);
      const dimNiche = dimValue(["niche_fit", "niche_alignment", "alignment", "brand_fit"]);
      const dimEng = dimValue(["engagement_stars", "engagement_quality", "engagement_rating"]);
      const rated = /^[0-5](\.\d)?$/.test(starsValue.trim()) ? Math.round(Number(starsValue)) : 0;
      const finalDims = [dimCon, dimAud, dimNiche, dimEng].every((d) => d === 0) && rated > 0 ? [rated, rated, rated, rated] : [dimCon, dimAud, dimNiche, dimEng];
      const statusValue = hasHeader ? parseStatusCell(column(trimmed, ["status", "pipeline_status"])) : "new";
      const priorityValue = hasHeader ? parsePriorityCell(column(trimmed, ["priority"])) : "";
      const secondEmail = hasHeader ? column(trimmed, SECOND_EMAIL_HEADERS) : "";
      const secondLabel = hasHeader ? column(trimmed, SECOND_LABEL_HEADERS) : "";
      const countryValue = hasHeader ? column(trimmed, ["country"]) : "";
      const rateValues = hasHeader ? Object.fromEntries(RATE_IMPORT.map(([key, names]) => [key, Math.max(0, Number(column(trimmed, names).replace(/[^\d.]/g, "")) || 0)])) as unknown as RateCard : null;
      const hasRates = !!rateValues && Object.values(rateValues).some((v) => v > 0);
      const dueValue = hasHeader ? column(trimmed, ["action_due", "due", "due_date"]) : "";
      const dateValue = hasHeader ? column(trimmed, ["date_contacted", "contacted", "date"]) : "";
      const nextActionValue = hasHeader ? column(trimmed, ["next_action"]) : "";
      const key = normalize(name);
      const linkKey = normalize(channel);
      const errors = [...(!name ? ["Name required"] : []), ...(!isValidEmail(email) ? ["Invalid email"] : []), ...(!isValidEmail(secondEmail) ? ["Invalid email 2"] : []), ...(!isValidUrl(channel) ? ["Invalid URL"] : []), ...(viewsValue && !/^\d+(\.\d+)?$/.test(viewsValue) ? ["Invalid avg. views"] : []), ...(engagementValue && !/^\d+(\.\d+)?$/.test(engagementValue) ? ["Invalid engagement"] : []), ...(statusValue && !ENTITY_STATUSES.includes(statusValue as EntityStatus) ? ["Invalid status"] : []), ...(platformValue && !PLATFORMS.includes(platformValue as Platform) ? ["Invalid platform"] : []), ...(badSocial ? [`Invalid ${SOCIAL_META[badSocial.platform].label}`] : [])];
      const rowLinks = draftSocials({ ...emptyDraft, socials: socialRows }).map((social) => social.url);
      const duplicate = seen.has(key) || Boolean(linkKey && seenLinks.has(linkKey)) || rowLinks.some((link) => seenLinks.has(socialKey(link))) || data.findCreatorDuplicates(name, channel, undefined, rowLinks).length > 0;
      seen.add(key);
      if (linkKey) seenLinks.add(linkKey);
      rowLinks.forEach((link) => seenLinks.add(socialKey(link)));
      return { ...emptyDraft, row: index + 1 + (hasHeader ? 1 : 0), name, contact_email: email, secondary_email: secondEmail, secondary_email_label: secondEmail ? secondLabel : "", country: countryValue, ...(hasRates && rateValues ? { rates: { ...EMPTY_RATES, ...rateValues } } : {}), channel_link: channel, niche: nicheValue, avg_views: viewsValue, engagement_rate: engagementValue, stars_consistency: finalDims[0], stars_demographics: finalDims[1], stars_niche: finalDims[2], stars_engagement: finalDims[3], priority: (["none", "soon", "urgent"] as const).includes(priorityValue as Priority) ? (priorityValue as Priority) : "none", next_action_date: /^\d{4}-\d{2}-\d{2}$/.test(dueValue) ? dueValue : "", platform: (PLATFORMS.includes(platformValue as Platform) ? platformValue : "Other") as Platform, pipeline_status: (ENTITY_STATUSES.includes(statusValue as EntityStatus) ? statusValue : "new") as EntityStatus, date_contacted: /^\d{4}-\d{2}-\d{2}$/.test(dateValue) ? dateValue : "", next_action: nextActionValue, notes: hasHeader ? column(trimmed, ["notes"]) : "", socials: socialRows, errors, duplicate };
    });
    setRows(next);
  };
  const confirm = () => {
    const valid = rows.filter((row) => !row.errors.length && !row.duplicate);
    const ids = data.addCreators(valid.map(({ row: _row, errors: _errors, duplicate: _duplicate, ...item }) => draftToCreator(item)));
    // Everyone with a YouTube channel gets read right away: real name, numbers, country, niche, a missing email.
    const withChannel = ids.filter((_, i) => youtube.channelOf(draftSocials(valid[i])));
    if (youtube.enabled && withChannel.length) window.setTimeout(() => void youtube.refresh(withChannel), 400);
    toast(`${valid.length} influencer${valid.length === 1 ? "" : "s"} imported${rows.length - valid.length ? ` · ${rows.length - valid.length} flagged row${rows.length - valid.length === 1 ? "" : "s"} skipped` : ""}${youtube.enabled && withChannel.length ? ` · reading ${withChannel.length} YouTube channel${withChannel.length === 1 ? "" : "s"}` : ""}`);
    setRows([]); setSummary(null); onClose();
  };
  const template = () => download("influenceflow-influencer-template.csv", CSV_BOM + "Name,Email,Email 2,Email 2 is,Channel,Instagram,TikTok,X,Niche,Country,Platform,Avg views,Engagement %,Audience,Niche fit,Engagement stars,Consistency,Rate: integrated,Rate: dedicated,Rate: short,Priority,Status,Date contacted,Action due,Next action,Notes\nMaya Chen,maya@example.com,team@mayamgmt.com,Manager,https://youtube.com/@maya,@maya.chen,@mayachen,,Design,United States,YouTube,150000,8.4,4,5,4,5,2000,6000,800,Urgent,Contacted,2026-09-01,2026-09-05,Send intro,Add context here", "text/csv");
  return <Modal open={open} onClose={onClose} title="Import influencers" description="Bring any sheet — Excel, Google Sheets or CSV, your own columns and words. You check the plan, nothing is imported until you confirm." wide><div className="import-flow"><div hidden={rows.length > 0}><SmartImport kind="creator" template={template} onReady={(csv, sum) => { setSummary(sum); preview(csv); }} /></div>{rows.length > 0 && <>{summary && <ImportReport summary={summary} youtube={rows.filter((row) => !row.errors.length && !row.duplicate && youtube.channelOf(draftSocials(row)) ).length} />}<div className="import-summary"><span><b>{rows.length}</b> parsed</span><span className="valid"><b>{rows.filter((row) => !row.errors.length && !row.duplicate).length}</b> ready</span><span className="invalid"><b>{rows.filter((row) => row.errors.length).length}</b> invalid</span><span className="duplicate"><b>{rows.filter((row) => row.duplicate).length}</b> duplicates</span></div><div className="import-table-wrap"><table className="import-table"><thead><tr><th>Row</th><th>Name</th><th>Email / socials</th><th>Status</th><th>Result</th></tr></thead><tbody>{rows.map((row) => <tr key={row.row} className={row.errors.length || row.duplicate ? "row-invalid" : ""}><td>{summary?.rowNumbers[row.row - 2] ?? row.row}</td><td>{row.name || "Missing"}</td><td>{row.contact_email || row.channel_link || "-"}{row.socials.length > 1 && <small className="import-socials"> +{row.socials.length - 1} more social{row.socials.length > 2 ? "s" : ""}</small>}</td><td><StatusBadge status={row.pipeline_status} /></td><td>{row.errors.length ? <span className="validation-error">{row.errors.join(", ")}</span> : row.duplicate ? <span className="validation-duplicate">Duplicate: review manually</span> : <span className="validation-valid">Ready</span>}</td></tr>)}</tbody></table></div><div className="modal-actions"><Button variant="ghost" onClick={() => setRows([])}>Back</Button><Button onClick={confirm} disabled={!rows.some((row) => !row.errors.length && !row.duplicate)}>Import {rows.filter((row) => !row.errors.length && !row.duplicate).length} valid rows</Button></div></>}</div></Modal>;
}

export function InfluencerDetailPage() {
  const { id } = useParams();
  const data = useData();
  const navigate = useNavigate();
  const creator = data.creators.find((item) => item.id === id);
  if (!creator) {
    if (!data.cloudLive && data.syncState === "loading") return <div className="dashboard-skeleton"><i /><i /><i /></div>;
    return <EmptyState title="Influencer not found" text="This record may have been archived or removed." action={<Button onClick={() => navigate("/app/influencers")}>Back to influencers</Button>} />;
  }
  // Keyed by id: every local field (notes, drafts, action text) starts fresh
  // per influencer instead of leaking from the previous profile.
  return <CreatorProfile key={creator.id} creator={creator} />;
}

const RAIL_STAGES: EntityStatus[] = ["new", "contacted", "replied", "negotiating", "roster", "signed"];

function CreatorProfile({ creator }: { creator: Creator }) {
  const data = useData();
  const benchActs = useBenchActions();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [editOpen, setEditOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [kitOpen, setKitOpen] = useState(false);
  const [mergeId, setMergeId] = useState("");
  const [notes, setNotes] = useState(creator.notes || "");
  const [notesBase, setNotesBase] = useState(creator.notes || "");
  // Notes typed here are kept; notes that change elsewhere (cloud load,
  // another tab) flow in as long as nothing unsaved is in the box.
  useEffect(() => {
    if (notes === notesBase) setNotes(creator.notes || "");
    setNotesBase(creator.notes || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creator.notes]);
  const notesDirty = notes !== (creator.notes || "");
  const weights = data.profile.rating_weights;
  const shares = weightShares(weights);
  const score = creatorScore(creator, weights);
  const verdict = verdictOf(creator, useCriteria());
  const noContact = hasNoContact(creator);
  const linkedCampaigns = data.campaigns.filter((item) => !item.archived_at && item.creator_ids.includes(creator.id));
  const meetings = data.meetings.filter((item) => item.related_type === "creator" && item.related_id === creator.id).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const upcomingMeetings = meetings.filter((m) => new Date(m.ends_at).getTime() >= Date.now()).reverse();
  const pastMeetings = meetings.filter((m) => new Date(m.ends_at).getTime() < Date.now());
  const activities = data.activities.filter((item) => item.entity_id === creator.id);
  const archive = () => { if (confirm(`Archive ${creator.name}? Linked campaigns remain intact.`)) { data.archive("creator", [creator.id]); toast("Influencer moved to Archive"); navigate("/app/influencers"); } };
  const merge = async (merged: Record<string, unknown>) => { if (!mergeId) return; if (!(await data.mergeCreators(mergeId, creator.id, merged as Partial<Creator>))) { toast("Couldn't merge — nothing was changed. Check your connection and try again.", "error"); return; } toast("Merged. Emails, files, campaigns and follow-ups moved to the kept profile."); navigate(`/app/influencers/${mergeId}`); };
  const moveTo = (stage: EntityStatus) => {
    if (stage === creator.pipeline_status) return;
    data.updateCreator(creator.id, { pipeline_status: stage });
    const stamped = OUTREACH_STAGES.includes(stage) && !creator.date_contacted;
    toast(stamped ? `Moved to ${STATUS_LABELS[stage]} · contacted ${dateLabel(today())}` : `Moved to ${STATUS_LABELS[stage]}`);
  };
  const saveNotes = () => { data.updateCreator(creator.id, { notes }, { activity: `Notes updated for ${creator.name}` }); setNotesBase(notes); toast("Notes saved"); };
  useSaveOnLeave(notesDirty, () => data.updateCreator(creator.id, { notes }, { activity: `Notes updated for ${creator.name}` }));
  // A clean summary to paste into a brand email or chat: who, reach, results, prices.
  const copyPitch = async () => {
    const followers = (creator.socials || []).reduce((sum, social) => sum + (social.followers || 0), 0);
    const rates = { ...EMPTY_RATES, ...(creator.rates || {}) };
    const priced = RATE_FIELDS.filter((f) => rates[f.key] > 0);
    const lines = [
      `${creator.name}${creator.niche ? ` — ${creator.niche}` : ""} creator${creator.country ? ` · ${creator.country}` : ""}`,
      ...(creator.socials || []).map((social) => `${SOCIAL_META[social.platform]?.label || social.platform}: ${social.url}${social.followers ? ` (${compact(social.followers)} followers)` : ""}`),
      [followers ? `${compact(followers)} total followers` : "", creator.avg_views ? `${compact(creator.avg_views)} avg views` : "", creator.engagement_rate ? `${creator.engagement_rate}% engagement` : ""].filter(Boolean).join(" · "),
      ...(priced.length ? ["", "Rates:", ...priced.map((f) => `• ${f.label}: ${f.group === "addon" ? "+" : ""}${money(rates[f.key])}${f.group !== "addon" && creator.avg_views ? ` (CPM ${money(cpm(rates[f.key], creator.avg_views))})` : ""}`)] : []),
    ].filter((line, index, all) => line !== "" || (index > 0 && all[index - 1] !== ""));
    const ok = await copyText(lines.join("\n").trim());
    toast(ok ? "Pitch copied — paste it into your brand email" : "Copy failed — your browser blocked the clipboard", ok ? "success" : "error");
  };
  const stageIndex = ENTITY_STATUSES.indexOf(creator.pipeline_status);
  const closed = creator.pipeline_status === "denied" || creator.pipeline_status === "no_reply";

  return <div className="detail-page"><Link to={isBenched(creator) ? "/app/influencers?bench=1" : "/app/influencers"} className="back-link"><ArrowLeft size={15} /> {isBenched(creator) ? "The Bench" : "Influencers"}</Link>{creator.archived_at && <ArchivedBanner noun="influencer" archivedAt={creator.archived_at} onRestore={() => { data.archive("creator", [creator.id], true); toast("Restored"); }} />}<header className="detail-header"><div className="detail-identity"><AvatarButton name={creator.name} path={creator.avatar_path} kind="creator" onSave={(avatar_path) => data.updateCreator(creator.id, { avatar_path })} /><div><span className="eyebrow">Influencer profile</span><h1>{creator.name}</h1><div><StatusBadge status={creator.pipeline_status} /><BenchTag creator={creator} /><AutopilotTag id={creator.id} /><span>{creator.platform}</span><span>{creator.niche || "No niche"}{creator.niche && creator.youtube?.sub_niche && creator.youtube.niche?.toLowerCase() === creator.niche.toLowerCase() ? ` · ${creator.youtube.sub_niche}` : ""}</span><CountryLine country={creator.country} youtube={creator.youtube?.country} onAdd={() => setEditOpen(true)} onUse={(country) => { const was = creator.country || ""; data.updateCreator(creator.id, { country }); toast(`Country set to ${country}, from their YouTube channel`, "success", { label: "Undo", run: () => data.updateCreator(creator.id, { country: was }) }); }} /><Stars value={score} showValue />{creator.pipeline_status === "denied" && creator.lost_at ? <button className="lost-inline" onClick={() => data.reviewLoss("creator", creator.id)} title="Edit loss reason"><span>Lost · {lossReasonLabel(creator.lost_reason)} · {dateLabel(creator.lost_at)}</span></button> : creator.pipeline_status === "denied" ? <span className="muted">Closed early — no active deal</span> : null}</div></div></div><div className="page-actions"><YouTubeRefreshOne creator={creator} /><Button variant="secondary" onClick={() => setKitOpen(true)} title="A public page to send brands"><Link2 size={15} /> Media kit</Button><Button variant="secondary" onClick={() => void copyPitch()} title="Copy a ready-to-send summary for brands"><ClipboardCopy size={15} /> Copy pitch</Button><Button variant="secondary" onClick={() => setMergeOpen(true)}><Merge size={15} /> Merge</Button><Button variant="secondary" onClick={() => setEditOpen(true)}><Pencil size={15} /> Edit profile</Button>{!isBenched(creator) && !creator.archived_at && <button className="icon-btn bench-icon-btn" onClick={() => benchActs.bench([creator.id])} aria-label="Move to the Bench" title="Move to the Bench — off your pipeline, follow-ups and Autopilot until they hit your criteria. Replies still reach you."><BenchGlyph size={17} /></button>}<button className="icon-btn danger" onClick={archive} aria-label="Archive influencer" title="Archive"><Archive size={17} /></button></div></header><BenchProfileStrip creator={creator} /><DuplicateStrip kind="creator" id={creator.id} /><NoVerdictStrip kind="creator" id={creator.id} /><BounceStrip id={creator.id} onEdit={() => setEditOpen(true)} /><MarkedReplyStrip id={creator.id} />
    <section className="detail-stats"><div><span>Average views</span><strong>{compact(creator.avg_views)}</strong><small>per post</small></div><div><span>Engagement rate</span><strong>{creator.engagement_rate}%</strong><small>{erContext(creator.engagement_rate, creator.platform).replace(" — reference only", "").replace(/^\S+% is /, "")}</small></div><div><span>Campaign value</span><strong>{money(linkedCampaigns.reduce((sum, item) => sum + item.agreed_payment, 0))}</strong><small>{linkedCampaigns.length} linked campaign{linkedCampaigns.length === 1 ? "" : "s"}</small></div><div><span>Last status change</span><strong className="date-stat">{relativeTime(creator.status_updated_at)}</strong><small>{STATUS_LABELS[creator.pipeline_status]}{creator.date_contacted ? ` · first contact ${dateLabel(creator.date_contacted)}` : ""}</small></div></section>
    {verdict.level !== "none" && <CriteriaCard verdict={verdict} compact={verdict.level === "fits"} />}
    <div className="detail-grid"><main>
      <section className={`detail-section${noContact ? " is-nocontact" : ""}`}><div className="detail-section-head"><div><span>Contact</span><h2>Reach {firstName(creator.name)}</h2></div>{noContact && <NoContactMark big />}</div>{noContact && <p className="nocontact-help">No email, manager or DM-able profile yet. Add an email, or an Instagram, TikTok or WhatsApp under <b>Edit profile → Socials</b> — any one is enough to reach {firstName(creator.name)}.</p>}<OwnAddressHint creator={creator} /><div className="contact-block"><div><small>Email</small><strong className="contact-email" title={creator.contact_email || undefined}>{creator.contact_email ? <Addr email={creator.contact_email} /> : "Not added"}</strong>{creator.contact_email && <WriteEmail to={creator.contact_email} recordId={creator.id} />}{creator.secondary_email && <span className="second-email"><Mail size={12} /><em>{creator.secondary_email_label || "Second email"}</em><a href={`mailto:${creator.secondary_email}`}>{creator.secondary_email}</a></span>}<EarlierEmails creator={creator} /></div><div><small>{creator.pipeline_status === "inbound" ? "Reached out to you" : "Date contacted"}</small><strong>{creator.date_contacted ? dateLabel(creator.date_contacted) : "Not contacted yet"}</strong><span className="contact-sub">{creator.date_contacted ? daysAgoLabel(creator.date_contacted) : ""}{creator.status_source === "gmail" ? " · status set by Gmail" : ""}</span></div><div className="contact-socials"><small>Socials{(creator.socials || []).length > 1 ? ` · ${creator.socials.length}` : ""}</small>{(creator.socials || []).length ? <SocialList socials={creator.socials} /> : <><strong>None added</strong><button type="button" className="contact-add" onClick={() => setEditOpen(true)}>Add Instagram, TikTok, YouTube… <ExternalLink size={13} /></button></>}</div><CreatorTeam creator={creator} /></div></section>
      <ChannelsSection creator={creator} onEdit={() => setEditOpen(true)} />
      <section className="detail-section"><div className="detail-section-head"><div><span>Next step</span><h2>Action & due date</h2></div></div><NextActionEditor recordId={creator.id} kind="creator" action={creator.next_action || ""} due={creator.next_action_date} onChange={(value) => { data.updateCreator(creator.id, value, { activity: value.next_action_date ? `Next action for ${creator.name}: ${value.next_action || "Action"} · due ${dateLabel(value.next_action_date)}` : `Next action for ${creator.name}: ${value.next_action || "cleared"}` }); if (value.next_action_date && value.next_action_date !== creator.next_action_date) toast(`On your calendar · ${dueLabel(value.next_action_date)}`); }} onComplete={() => { data.completeAction("creator", creator.id); toast("Action completed and logged"); }} /></section>
      <ConversationSection type="creator" record={creator} />
      <section className="detail-section"><div className="detail-section-head"><div><span>Evaluation</span><h2>Creator scorecard</h2></div><span className="overall-stars" title="Weighted average of the factors you rated"><Stars value={score} /> <b>{score > 0 ? score.toFixed(1) : "—"}</b><em>{scoreLabel(score)}</em></span></div><div className="rating-rows">{RATING_DIMS.map((dim) => (<div className="rating-row" key={dim.key}><div><strong>{dim.label} <i className="weight-chip" title="Share of the overall score">{shares[dim.weight]}%</i></strong><small>{dim.key === "stars_engagement" ? erContext(creator.engagement_rate, creator.platform) : dim.hint}</small></div><StarInput size={18} value={creator[dim.key] || 0} onChange={(v) => data.updateCreator(creator.id, { [dim.key]: v } as Partial<Creator>, { activity: `${creator.name} rated ${v}/5 on ${dim.short.toLowerCase()}` })} /></div>))}</div><p className="rating-explain">Overall = weighted average of the factors you rated ({ratingBreakdown(creator, shares)}). Unrated factors are left out, so one missing rating never drags the score. <Link to="/app/settings#scoring">Adjust weights</Link></p></section>
      <RateCardSection creator={creator} avgViews={creator.avg_views} />
      <YouTubePanel creator={creator} />
      <AudienceProof creator={creator} />
      <CreatorInsights creator={creator} />
      <section className="detail-section"><div className="detail-section-head"><div><span>Campaigns</span><h2>Linked work</h2></div><Link to={`/app/campaigns?new=1&creator=${creator.id}`}>New campaign <Plus size={14} /></Link></div>{linkedCampaigns.length ? <div className="linked-list">{linkedCampaigns.map((campaign) => { const brand = data.brands.find((item) => item.id === campaign.brand_id); return <Link to={`/app/campaigns?id=${campaign.id}`} key={campaign.id}><span className="linked-icon"><LayoutGrid /></span><div><strong>{campaign.name}</strong><small>{brand?.name || "No brand"} / Due {dateLabel(campaign.due_date)}</small></div><StatusBadge status={campaign.status} /><b>{money(campaign.agreed_payment)}</b><ArrowRight /></Link>; })}</div> : <EmptyState title="No linked campaigns" text="Assign this influencer when creating your next campaign." />}</section>
      <section className="detail-section"><div className="detail-section-head"><div><span>Notes</span><h2>Relationship context</h2></div><Button size="sm" variant={notesDirty ? "primary" : "secondary"} disabled={!notesDirty} onClick={saveNotes}>{notesDirty ? "Save notes" : "Saved"}</Button></div><Textarea value={notes} onChange={(event) => setNotes(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); if (notesDirty) saveNotes(); } }} rows={6} placeholder="Capture rates, preferences, context, and next steps..." /></section></main>
      <aside><section className="detail-side-section"><span>Pipeline</span><h2>Status journey</h2><button type="button" className={`rail-inbound${creator.pipeline_status === "inbound" ? " on" : ""}`} onClick={() => moveTo("inbound")} aria-pressed={creator.pipeline_status === "inbound"}><Inbox size={14} /><span><strong>Inbound</strong><small>{creator.pipeline_status === "inbound" ? `Came to you${creator.date_contacted ? ` · ${daysAgoLabel(creator.date_contacted)}` : ""}` : "They reached out to you"}</small></span></button><div className="status-rail">{RAIL_STAGES.map((stage) => <button key={stage} className={stage === creator.pipeline_status ? "current" : !closed && ENTITY_STATUSES.indexOf(stage) < stageIndex ? "passed" : ""} onClick={() => moveTo(stage)} aria-pressed={stage === creator.pipeline_status}><i /><span><strong>{STATUS_LABELS[stage]}</strong>{stage === creator.pipeline_status ? <small>Current stage</small> : stage === "contacted" && creator.date_contacted && creator.pipeline_status !== "inbound" ? <small className="rail-date">{dateLabel(creator.date_contacted)}</small> : null}</span></button>)}</div><div className="rail-exits"><button className={creator.pipeline_status === "no_reply" ? "active" : ""} onClick={() => moveTo("no_reply")}>No reply</button><button className={creator.pipeline_status === "denied" ? "active danger" : ""} onClick={() => moveTo("denied")}>Denied</button></div><div className="priority-seg"><span>Priority</span><Tabs active={creator.priority} onChange={(value) => { data.updateCreator(creator.id, { priority: value as Priority }); toast(value === "none" ? "Priority cleared" : `Priority: ${PRIORITY_LABELS[value]}`); }} tabs={[{ value: "none", label: "None" }, { value: "soon", label: "Soon" }, { value: "urgent", label: "Urgent" }]} /></div></section><CreatorMatchPanel creator={creator} /><section className="detail-side-section"><span>Calendar</span><h2>Meetings & tasks</h2><div className="side-links"><Link to={`/app/calendar?new=1&type=creator&id=${creator.id}`}><Plus size={13} /> Meeting</Link><Link to={`/app/calendar?new=1&kind=task&type=creator&id=${creator.id}`}><Plus size={13} /> Task</Link></div>{meetings.length ? <div className="mini-meetings">{[...upcomingMeetings, ...pastMeetings].slice(0, 8).map((meeting) => <Link to={`/app/calendar?open=${meeting.id}`} key={meeting.id} className={new Date(meeting.ends_at).getTime() < Date.now() ? "past" : ""}><i>{new Date(meeting.starts_at).getDate()}</i><span><strong>{meeting.title}</strong><small>{dateLabel(meeting.starts_at)} at {new Date(meeting.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small></span></Link>)}</div> : <p className="muted-copy">No meetings or tasks linked yet.</p>}</section><section className="detail-side-section"><span>Activity</span><h2>Audit trail</h2><div className="mini-activity">{activities.slice(0, 30).map((activity) => <p key={activity.id}>{activity.text}<small>{relativeTime(activity.at)}</small></p>)}{!activities.length && <p className="muted-copy">No activity yet.</p>}</div></section></aside></div>
    <MediaKitDialog creator={creator} open={kitOpen} onClose={() => setKitOpen(false)} />
    <Modal open={editOpen} onClose={() => setEditOpen(false)} title={`Edit ${creator.name}`} wide><CreatorEdit creator={creator} onClose={() => setEditOpen(false)} /></Modal>
    <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Merge duplicate influencer" description="Choose the profile to keep, then select the winning value field by field." wide><div className="merge-picker"><div className="merge-current"><Avatar name={creator.name} path={creator.avatar_path} /><span><strong>Duplicate: {creator.name}</strong><small>{creator.contact_email}</small></span></div><ArrowDownAZ /><Select label="Keep this influencer" value={mergeId} onChange={(event) => setMergeId(event.target.value)}><option value="">Select a matching record</option>{data.creators.filter((item) => item.id !== creator.id && !item.archived_at).map((item) => <option key={item.id} value={item.id}>{item.name} / {item.contact_email}</option>)}</Select>{mergeId && <FieldMergeReview keep={data.creators.find((item) => item.id === mergeId) as unknown as Record<string, unknown>} remove={creator as unknown as Record<string, unknown>} fields={CREATOR_MERGE_FIELDS} onConfirm={merge} />}</div></Modal>
  </div>;
}

const ratingBreakdown = (creator: Creator, shares: Record<string, number>) => {
  const rated = RATING_DIMS.filter((dim) => (creator[dim.key] || 0) > 0);
  if (!rated.length) return "nothing rated yet";
  return rated.map((dim) => `${dim.short} ${creator[dim.key]}★ × ${shares[dim.weight]}%`).join(" · ");
};

function CreatorEdit({ creator, onClose }: { creator: Creator; onClose: () => void }) {
  const data = useData(); const { toast } = useToast(); const youtube = useYouTube();
  const [draft, setDraft] = useState<CreatorDraft>(() => creatorToDraft(creator));
  // Changing the main email: the old one is kept as an earlier email unless it bounced (or you untick it).
  const bounced = useWrongEmails().get(creator.id)?.address?.toLowerCase() === (creator.contact_email || "").trim().toLowerCase();
  const [keepOld, setKeepOld] = useState(!bounced);
  // A status picked here saves on the spot, like everywhere else; the rest
  // of the form still waits for "Save changes".
  const setDraftLive = (next: CreatorDraft) => {
    if (next.pipeline_status !== draft.pipeline_status) data.updateCreator(creator.id, { pipeline_status: next.pipeline_status });
    setDraft(next);
  };
  const canSave = !!draft.name.trim() && isValidEmail(draft.contact_email) && !draftHasErrors(draft);
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const links = draftSocials(draft).map((item) => item.url);
    const dup = data.findCreatorDuplicates(draft.name, links[0] || "", creator.id, links);
    if (dup.length) { toast(`Possible duplicate: ${dup[0].label}. Use Merge instead.`, "error"); return; }
    // Notes are edited on the profile itself; keep whatever is there now.
    const { notes: _notes, ...fields } = draftToCreator(draft);
    const old = (creator.contact_email || "").trim().toLowerCase();
    const moved = !!old && !!fields.contact_email && fields.contact_email.toLowerCase() !== old;
    // A new main email: the old one becomes an earlier email (or is dropped), the new one leaves the team list.
    const value = moved ? { ...fields, ...switchMain({ ...creator, secondary_email: fields.secondary_email, secondary_email_label: fields.secondary_email_label }, fields.contact_email, { keepOld, why: "Changed by you" }) } : fields;
    data.updateCreator(creator.id, value, moved ? { activity: `${creator.name}: main email is now ${value.contact_email} (was ${old}${keepOld ? " — kept as an earlier email" : ""})` } : undefined); toast(moved ? `Influencer updated — emails now go to ${value.contact_email}` : "Influencer updated"); onClose();
    // A YouTube channel added or changed: read it now (everything but the stars).
    if (youtube.enabled && youtube.channelOf(value.socials) && youtube.channelOf(value.socials) !== youtube.channelOf(creator.socials)) window.setTimeout(() => void youtube.refresh([creator.id], { quiet: true }), 50);
  };
  return <form onSubmit={save} className="entity-form creator-form" onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.requestSubmit(); } }}><CreatorFields draft={draft} setDraft={setDraftLive} mode="edit" emailNote={<MainEmailNote creator={creator} next={draft.contact_email} keep={keepOld} onKeep={setKeepOld} bounced={bounced} />} /><div className="modal-actions cf-actions"><small className="cf-kbd">Ctrl + Enter to save</small><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!canSave}>Save changes</Button></div></form>;
}
