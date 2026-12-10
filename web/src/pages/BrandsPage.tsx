import { movedNote, splitTitle } from "../lib/titleParts";
import { arrange, planPeople, ROLE_LABEL, type Role, type StoredPlan } from "../lib/reachPlan";
import { PlanPick } from "../components/ReachPlan";
import { CountryPicker } from "../components/CountryPicker";
import Papa from "papaparse";
import { Archive, Building2, Sparkles, ArrowDownAZ, CalendarX, CirclePause, MessageCircleX, Globe2, Inbox, Mail, Reply, Send, Wallet, ArrowLeft, ArrowRight, Columns3, Download, Filter, Flag, LayoutGrid, List, Merge, Pencil, MoreHorizontal, Plus, RotateCcw, Upload, Users } from "lucide-react";
import { copyText, emailList } from "../lib/clipboard";
import { useChase } from "../hooks/useChase";
import { BulkBar } from "../components/BulkBar";
import { MailboxFilter, MailboxTag } from "../components/MailboxBits";
import { mailboxCounts, matchesMailbox } from "../lib/mailboxOf";
import { useMailboxOrder } from "../hooks/useOutreach";
import { ConversationSection, FollowFlag } from "../components/Conversation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { EmailDraftPanel } from "../components/EmailDraft";
import { KanbanBoard } from "../components/KanbanBoard";
import { ImportReport, SmartImport, type ImportSummary } from "../components/SmartImport";
import { ExportDialog } from "../components/ExportDialog";
import { BRAND_HEADERS, brandRow } from "../lib/exports";
import { NextActionEditor } from "../components/NextAction";
import { blankBrand, BrandFields, brandDraftErrors, brandToDraft, brandValue, cleanDomain, draftPeople, withStatus, type BrandDraft } from "../components/BrandForm";
import { rowsToSocials, socialRow } from "../components/FormKit";
import { SocialGlyph } from "../components/SocialIcon";
import { BrandBriefCard } from "../components/BrandPanels";
import { BrandMatchPanel } from "../components/MatchPanels";
import { BrandCompany } from "../components/BrandCompany";
import { AiPeopleCard } from "../components/AiPeople";
import { BrandPeople } from "../components/BrandPeople";
import { TierBar, TierTag, useBrandTiers } from "../components/BrandTiers";
import { tierScore } from "../lib/brandTier";
import { CompanyLens, CompanyLine, CountryTag, lensCount, lensMatches, NO_LENS, useBrandHomes, useCompanies, type LensPick } from "../components/CompanyLens";
import { countryName } from "../lib/match";
import { CountryChips, RegionChips } from "../components/PlaceChips";
import { isRegion, regionCounts, regionLabel, regionOf } from "../lib/regions";
import { cityOnly, zoneName, zoneOfPlace } from "../lib/placeZone";
import { countryOfPlace } from "../lib/placeCountry";
import { countryCode, timeIn, zonesOf } from "../lib/zones";
import { findCountry } from "../lib/countries";
import { budgetLabel, budgetValue, emptyBrief, mergeBriefs, normalizeBrief } from "../lib/brandBrief";
import { extractFromText, mergeSocialLists, parseFollowers, SOCIAL_META, SOCIAL_ORDER } from "../lib/socials";
import { ArchivedBanner, Avatar, Button, EmptyState, FieldMergeReview, Input, Modal, PageHeader, SearchInput, Select, StatusBadge, Tabs, Textarea } from "../components/ui";
import { BRAND_MERGE_FIELDS, DuplicateAlert, DuplicateStrip, DupTag, useDuplicates } from "../components/Duplicates";
import { NoTag, NoVerdictStrip } from "../components/SaidNo";
import { BounceAlert, BounceStrip, BounceTag } from "../components/Bounces";
import { FamilyAlert, FamilyStrip } from "../components/BrandFamily";
import { CheckStrip, CheckTag, useBrandChecks } from "../components/BrandChecks";
import { FoundTag } from "../components/FoundTag";
import { NOT_INTERESTED_ORDER } from "../lib/saidNo";
import { AvatarButton } from "../components/AvatarEditor";
import { ArchivedHits } from "../components/ArchivedHits";
import { useSaveOnLeave } from "../hooks/useSaveOnLeave";
import { useScrollMemory, useSessionState } from "../hooks/useSessionState";
import { useProgressive } from "../hooks/useProgressive";
import { useData } from "../contexts/DataContext";
import { shared } from "../lib/shared";
import { useToast } from "../contexts/ToastContext";
import { CSV_BOM, currencySymbol, dateLabel, daysAgoLabel, download, dueLabel, isPastDay, isTodayDay, isValidEmail, isValidUrl, lossReasonLabel, money, normalize, OUTREACH_STAGES, parsePriorityCell, parseStatusCell, PRIORITY_LABELS, relativeTime, today, headerKey, looksLikeHeader, unguard } from "../lib/utils";
import { BRAND_LABELS, BRAND_STATUSES, type Brand, type BrandContact, type EmailEvent, type EntityStatus, type Priority } from "../types";
import { BrandJourney, RoadStrip, roadMatches, useBrandJourneys } from "../components/BrandRoad";
import { brandRank, BRAND_STAGE, daysBetween } from "../lib/brandStages";

import { notAReply } from "../lib/replyReader";
import { ownKind } from "../lib/ownAddress";
import { useOwnAddresses } from "../hooks/useOwnAddresses";
import { SoonChips } from "../components/SoonChips";
import { firstAt } from "../lib/comingUp";

// Who you emailed at each brand and whether anyone there answered — one pass over the mail, shared by every row.
const brandTalk = shared((events: EmailEvent[]) => { const m = new Map<string, { emailed: Set<string>; answered: boolean }>(); for (const e of events) { if (e.entity_type !== "brand") continue; let t = m.get(e.entity_id); if (!t) { t = { emailed: new Set(), answered: false }; m.set(e.entity_id, t); } if (e.direction === "out") t.emailed.add((e.counterpart || "").toLowerCase()); else if (!notAReply(e.reply_kind)) t.answered = true; } return m; });
// People per brand, counted once per change of the contact list (not once per row).
const peopleCount = shared((contacts: BrandContact[]) => { const m = new Map<string, number>(); for (const c of contacts) m.set(c.brand_id, (m.get(c.brand_id) || 0) + 1); return m; });
// The person each brand is reached through first: a Top pick with an email, else anyone with one (your order first).
const ROLE_RANK = { lead: 0, backup: 1, skip: 2 } as const;
const firstPerson = shared((contacts: BrandContact[]) => {
  const m = new Map<string, BrandContact>();
  const key = (c: BrandContact) => [c.email ? 0 : 1, ROLE_RANK[c.plan?.role || "backup"], c.plan?.order ?? 999] as const;
  const before = (a: BrandContact, b: BrandContact) => { const x = key(a), y = key(b); return (x[0] - y[0] || x[1] - y[1] || x[2] - y[2]) < 0; };
  for (const c of contacts) { const had = m.get(c.brand_id); if (!had || before(c, had)) m.set(c.brand_id, c); }
  return m;
});

const readView = () => { try { return localStorage.getItem("if.brand-view") || "table"; } catch { return "table"; } };

export default function BrandsPage() {
  const data = useData(); const { toast } = useToast(); const [params, setParams] = useSearchParams(); const navigate = useNavigate();
  const [query, setQuery] = useSessionState("brands.query", ""); const [view, setView] = useState(readView);
  const [status, setStatus] = useSessionState("brands.status", "all"); const [type, setType] = useSessionState("brands.type", "all"); const [sort, setSort] = useSessionState("brands.sort", "newest"); const [filters, setFilters] = useSessionState("brands.filtersOpen", false); const [priorityFilter, setPriorityFilter] = useSessionState("brands.priority", "all");
const [market, setMarket] = useSessionState("brands.market", "all"); const [source, setSource] = useSessionState<"all" | "videos">("brands.source", "all"); const [followFilter, setFollowFilter] = useSessionState("brands.followup", "all"); const chase = useChase();
  // Emailed from: one of your mailboxes (where the conversation runs now) or "none".
  const [boxPick, setBoxFilter] = useSessionState("brands.mailbox", "all"); const boxOrder = useMailboxOrder(); const boxFilter = boxPick === "none" || boxOrder.includes(boxPick) ? boxPick : "all"; const [wantsPlatform, setWantsPlatform] = useSessionState("brands.wants", "all"); const [budgetFilter, setBudgetFilter] = useSessionState("brands.budget", "all"); const [nicheFilter, setNicheFilter] = useSessionState("brands.niche", "all");
  const [lens, setLens] = useSessionState<LensPick>("brands.lens", NO_LENS);
  const [based, setBased] = useSessionState("brands.country", "all");
  const [regionPick, setRegion] = useSessionState("brands.region", "all");
  const region = isRegion(regionPick) ? regionPick : "all";
  const [tierPick, setTierPick] = useSessionState("brands.tier", "all");
  const [peopleFilter, setPeopleFilter] = useSessionState("brands.people", "all"); const [talkFilter, setTalkFilter] = useSessionState("brands.talk", "all"); const [reachFilter, setReachFilter] = useSessionState("brands.reach", "all");
  const journeys = useBrandJourneys(); const people = peopleCount(data.contacts); const talk = brandTalk(data.emailEvents || []);
  const [lensOpen, setLensOpen] = useSessionState("brands.lens.open", false);
  const clearFilters = () => { setPeopleFilter("all"); setTalkFilter("all"); setReachFilter("all"); setRegion("all"); setBased("all"); setStatus("all"); setType("all"); setPriorityFilter("all"); setWantsPlatform("all"); setBudgetFilter("all"); setNicheFilter("all"); setMarket("all"); setFollowFilter("all"); setBoxFilter("all"); setSource("all"); setLens(NO_LENS); setTierPick("all"); };
  const activeFilters = [peopleFilter !== "all", talkFilter !== "all", reachFilter !== "all", region !== "all", based !== "all", status !== "all", type !== "all", priorityFilter !== "all", wantsPlatform !== "all", budgetFilter !== "all", nicheFilter !== "all", market !== "all", followFilter !== "all", boxFilter !== "all", source !== "all", lensCount(lens) > 0, tierPick !== "all"].filter(Boolean).length;
  const narrowed = activeFilters > 0 || !!query || sort !== "newest";
  const [selected, setSelected] = useState<string[]>([]); const [open, setOpen] = useSessionState("brands.add.open", false); const [draft, setDraft] = useSessionState<BrandDraft>("brands.add.draft", blankBrand); const [duplicates, setDuplicates] = useState<string[]>([]); const [importOpen, setImportOpen] = useState(false);
  // ?new=1 opens the form; ?new=inbound opens it already marked Inbound.
  useEffect(() => { const mode = params.get("new"); if (!mode) return; if (mode === "inbound") setDraft((current) => ({ ...current, pipeline_status: "inbound", date_contacted: current.date_contacted || today() }));
    // From the tracking check: someone you already emailed — Gmail fills in the history once they're added.
    const email = (params.get("email") || "").trim().toLowerCase();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254) setDraft((current) => ({ ...current, people: [...new Set([...(current.people || []), email])], pipeline_status: current.pipeline_status === "new" ? "contacted" : current.pipeline_status, date_contacted: current.date_contacted || today() }));
    setOpen(true); }, [params]);
  // ?stage=interested|negotiating|signed|stalled|lost|denied (from Reports / the dashboard): open the list on that stage.
  // Autopilot / the coach link to ?follow=due (Follow up now), ?follow=reply …
  useEffect(() => { const f = params.get("follow"); if (!f || !/^(?:due|reply|attention|reach|cancel|parked|no|waiting|later|next)$/.test(f)) return; setFollowFilter(f); setStatus("all"); setParams((current) => { current.delete("follow"); return current; }, { replace: true }); }, [params]);
  useEffect(() => { const st = params.get("stage"); if (!st || !/^(?:new|inbound|contacted|no_reply|replied|interested|negotiating|signed|denied|stalled|lost|not_interested)$/.test(st)) return; setStatus(st); setParams((current) => { current.delete("stage"); return current; }, { replace: true }); }, [params]);
  const close = () => { setOpen(false); setDraft(blankBrand); setDuplicates([]); setParams((current) => { current.delete("new"); return current; }, { replace: true }); };
  const types = Array.from(new Set(data.brands.filter((item) => !item.archived_at).map((item) => item.brand_type).filter(Boolean))).sort();
  const wantedNiches = Array.from(new Map(data.brands.filter((item) => !item.archived_at).flatMap((item) => item.brief?.niches || []).map((n) => [n.toLowerCase(), n])).values()).sort();
  const wantedPlatforms = Array.from(new Set(data.brands.filter((item) => !item.archived_at).flatMap((item) => item.brief?.platforms || [])));
  // Markets in use, busiest first.
  // With one mailbox picked, every count on the page is that mailbox's share — never the whole workspace.
  const inBox = (id: string) => matchesMailbox(boxFilter, chase.boxes.get(id));
  const markets = (() => { const counts = new Map<string, [string, number]>(); data.brands.filter((item) => !item.archived_at && inBox(item.id)).forEach((item) => (item.brief?.markets || []).forEach((m) => { const k = m.toLowerCase(); const prev = counts.get(k); counts.set(k, [prev?.[0] || m, (prev?.[1] || 0) + 1]); })); return Array.from(counts.values()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); })();
  const inboundCount = data.brands.filter((item) => !item.archived_at && inBox(item.id) && item.pipeline_status === "inbound").length;
  // Brands Match found in creators' videos (added by the CRM or by you from Match).
  const fromVideos = data.brands.filter((item) => !item.archived_at && inBox(item.id) && !!item.discovered).length;
  const prioRank = (p: string) => (p === "urgent" ? 0 : p === "soon" ? 1 : 2);
  const cyclePriority = (brand: Brand) => {
    const next = brand.priority === "none" ? "soon" : brand.priority === "soon" ? "urgent" : ("none" as Priority);
    data.updateBrand(brand.id, { priority: next });
    toast(next === "none" ? `Priority cleared for ${brand.name}` : next === "urgent" ? `${brand.name} marked urgent — pinned to top` : `${brand.name} — follow up soon`);
  };
  // The contact date is stamped centrally (DataContext) for every status
  // change, so cards, table, kanban, bulk and profile all behave the same.
  const setCardStatus = (id: string, pipeline_status: EntityStatus) => {
    data.updateBrand(id, { pipeline_status });
    toast(`Moved to ${BRAND_LABELS[pipeline_status]}`);
  };
  // Archived brands are hidden from the list — but a search for one says so.
  const archivedHits = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, "");
    return q ? data.brands.filter((item) => item.archived_at && [item.name, item.domain].some((value) => (value || "").toLowerCase().includes(q))) : [];
  }, [data.brands, query]);
  const restoreHit = (item: { id: string; name: string }) => { data.archive("brand", [item.id], true); toast(`${item.name} restored from the archive`); };
  const dups = useDuplicates("brand");
  // Company lens: size, revenue, age, prices, listing, group, creator program — from the research already loaded.
  const lensBase = useMemo(() => data.brands.filter((b) => !b.archived_at), [data.brands]);
  const companies = useCompanies(lensBase);
  const homes = useBrandHomes(lensBase, companies);
  // Big / Medium / Small: company size + the sponsorship record with your creators (lib/brandTier.ts).
  const tiers = useBrandTiers(lensBase, companies);
  const basedIn = useMemo(() => { const n = new Map<string, number>(); let none = 0; for (const b of lensBase) { if (!inBox(b.id)) continue; const c = homes.get(b.id)?.code; if (c) n.set(c, (n.get(c) || 0) + 1); else none++; } return { list: [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), none }; }, [lensBase, homes, boxFilter, chase.boxes]);
  // Where the company is based, by region first ("Europe 41"); picking one narrows the country chips to it.
  const regions = useMemo(() => regionCounts(basedIn.list), [basedIn]);
  const regionCountries = useMemo(() => (region === "all" ? basedIn.list : basedIn.list.filter(([c]) => regionOf(c) === region)), [basedIn, region]);
  const pickRegion = (key: string) => { const next = region === key ? "all" : key; setRegion(next); if (next !== "all" && based !== "all" && (based === "unknown" || regionOf(based) !== next)) setBased("all"); };
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, "");
    const now = Date.now();
    const soonOrder = followFilter === "later" ? firstAt(chase.soon.later) : followFilter === "next" ? firstAt(chase.soon.next) : null;
    // People saved at the brand: none / 1 / 2–4 / 5 or more.
    const peopleOk = (n: number) => peopleFilter === "all" || (peopleFilter === "0" ? n === 0 : peopleFilter === "1" ? n === 1 : peopleFilter === "2-4" ? n >= 2 && n <= 4 : n >= 5);
    // How the conversation stands: emailed several people, someone answered, nobody yet, never emailed.
    const talkOk = (id: string) => { if (talkFilter === "all") return true; const t = talk.get(id); const n = t?.emailed.size || 0; return talkFilter === "many" ? n >= 2 : talkFilter === "answered" ? !!t?.answered : talkFilter === "silent" ? n > 0 && !t?.answered : n === 0; };
    // Their people's addresses, once per pass: search finds a brand by any of them, "Reach them via" by whether there is one.
    const mails = new Map<string, string[]>();
    for (const c of data.contacts) if (c.email) { const l = mails.get(c.brand_id); if (l) l.push(c.email); else mails.set(c.brand_id, [c.email]); }
    const reachOk = (item: Brand) => { if (reachFilter === "all" || reachFilter === "general") return true; const withMail = mails.has(item.id); return reachFilter === "people" ? withMail : !withMail; };
    const budgetOk = (item: Brand) => {
      if (budgetFilter === "all") return true;
      const top = item.brief?.budget_max || item.brief?.budget_min || 0;
      return budgetFilter === "unknown" ? !top : top >= Number(budgetFilter);
    };
    return data.brands.filter((item) => !item.archived_at).filter((item) => {
      const brief = item.brief;
      const haystack = [item.name, item.domain, ...(mails.get(item.id) || []), item.brand_type, ...(brief?.niches || []), ...(brief?.markets || []), ...(brief?.goals || []), ...(item.socials || []).map((x) => x.handle)];
      return (!q || haystack.some((value) => (value || "").toLowerCase().includes(q)))
        && roadMatches(status, item, journeys.get(item.id), now) && (type === "all" || item.brand_type === type) && (priorityFilter === "all" || item.priority === priorityFilter)
        && (wantsPlatform === "all" || (brief?.platforms || []).includes(wantsPlatform as never))
        && (nicheFilter === "all" || (brief?.niches || []).some((n) => n.toLowerCase() === nicheFilter.toLowerCase()))
        && (market === "all" || (brief?.markets || []).some((m) => m.toLowerCase() === market.toLowerCase()))
        && budgetOk(item)
        && (source === "all" || !!item.discovered)
        && matchesMailbox(boxFilter, chase.boxes.get(item.id))
        && lensMatches(companies.get(item.id), lens)
        && (region === "all" || regionOf(homes.get(item.id)?.code) === region)
        && (based === "all" || (based === "unknown" ? !homes.get(item.id) : homes.get(item.id)?.code === based))
        && (tierPick === "all" || (tierPick === "sponsors" ? (tiers.get(item.id)?.sp.creators || 0) > 0 : tiers.get(item.id)?.tier === tierPick))
        && peopleOk(people.get(item.id) || 0) && talkOk(item.id) && reachOk(item)
        && (followFilter === "all" || (() => { const k = chase.byId.get(item.id)?.state.kind; return followFilter === "no" ? chase.no.has(item.id) : followFilter === "parked" ? chase.parkedIds.has(item.id) : followFilter === "due" ? k === "due" : followFilter === "reply" ? k === "reply-needed" : followFilter === "attention" ? k === "due" || k === "reply-needed" : followFilter === "reach" ? k === "reach-back" : followFilter === "cancel" ? !!chase.byId.get(item.id)?.state.cancel : followFilter === "later" ? chase.soon.laterIds.has(item.id) : followFilter === "next" ? chase.soon.nextIds.has(item.id) : k === "waiting"; })());
    }).sort((a, b) => {
      // Possible duplicates are pinned to the top, side by side, until they're fixed.
      const dupKey = (id: string) => { const g = dups.byId.get(id); return g?.strong ? g.key : ""; };
      const da = dupKey(a.id), db = dupKey(b.id); if (da !== db) return !da ? 1 : !db ? -1 : da < db ? -1 : 1;
      // Not interested: the maybes that need your call first, then the latest no.
      if (followFilter === "no") { const ea = chase.no.get(a.id), eb = chase.no.get(b.id); const r = NOT_INTERESTED_ORDER[ea?.group || "denied"] - NOT_INTERESTED_ORDER[eb?.group || "denied"]; if (r !== 0) return r; const ta = ea?.verdict?.event.at || a.lost_at || "", tb = eb?.verdict?.event.at || b.lost_at || ""; if (ta !== tb) return tb.localeCompare(ta); }
      // Coming up: in the order they turn due (a brand by its earliest person).
      if (soonOrder) { const r = (soonOrder.get(a.id) ?? Infinity) - (soonOrder.get(b.id) ?? Infinity); if (r !== 0) return r; }
      const pr = prioRank(a.priority) - prioRank(b.priority); if (pr !== 0) return pr;
      if (sort === "budget") return budgetValue(b.brief) - budgetValue(a.brief);
      // Biggest / richest first; brands with nothing on record go last.
      if (sort === "size" || sort === "revenue") { const val = (id: string) => (sort === "size" ? companies.get(id)?.employees?.v : companies.get(id)?.revenue?.v) || -1; const d = val(b.id) - val(a.id); if (d) return d; return a.name.localeCompare(b.name); }
      if (sort === "sponsor") { const ta = tiers.get(a.id), tb = tiers.get(b.id); const d = (tb ? tierScore(tb, tb.sp, tb.size) : 0) - (ta ? tierScore(ta, ta.sp, ta.size) : 0); if (d) return d; return a.name.localeCompare(b.name); }
      if (sort === "country") { const ca = homes.get(a.id)?.code ? countryName(homes.get(a.id)!.code) : "", cb = homes.get(b.id)?.code ? countryName(homes.get(b.id)!.code) : ""; if (!ca !== !cb) return ca ? -1 : 1; return ca.localeCompare(cb) || a.name.localeCompare(b.name); }
      if (sort === "market") { const ma = (a.brief?.markets || [])[0] || ""; const mb = (b.brief?.markets || [])[0] || ""; if (!ma !== !mb) return ma ? -1 : 1; return ma.localeCompare(mb) || a.name.localeCompare(b.name); }
      return sort === "name" ? a.name.localeCompare(b.name) : sort === "status" ? brandRank(b.pipeline_status) - brandRank(a.pipeline_status) || a.name.localeCompare(b.name) : sort === "stuck" ? (() => { const da = brandRank(a.pipeline_status) > 0 ? daysBetween(journeys.get(a.id)?.since || a.status_updated_at, now) : -1, db = brandRank(b.pipeline_status) > 0 ? daysBetween(journeys.get(b.id)?.since || b.status_updated_at, now) : -1; return db - da || a.name.localeCompare(b.name); })() : sort === "contacted" ? (b.date_contacted || "").localeCompare(a.date_contacted || "") : sort === "oldest" ? a.created_at.localeCompare(b.created_at) : b.created_at.localeCompare(a.created_at);
    });
  }, [data.brands, query, status, type, priorityFilter, sort, wantsPlatform, budgetFilter, nicheFilter, market, followFilter, boxFilter, source, chase, dups.byId, companies, lens, homes, region, based, journeys, people, talk, peopleFilter, talkFilter, reachFilter, data.contacts, tiers, tierPick]);
  // First rows at once, the rest right after — and the scroll position comes back once all are in.
  const [shownRows, allShown] = useProgressive(rows);
  useScrollMemory("brands", data.ready && allShown);
  const ours = (c: { type: string; id: string }) => c.type === "brand" && inBox(c.id);
  const brandDue = chase.due.filter(ours).length;
  const brandParked = [...chase.parked.due, ...chase.parked.reply].filter(ours).length;
  const brandReply = chase.reply.filter(ours).length;
  // Coming up: per person (each has their own clock) — later today at a clock time, and on the next follow-up day.
  const soonLater = chase.soon.later.filter(ours);
  const soonNext = chase.soon.next.filter(ours);
  const brandReach = chase.reach.filter(ours).length;
  const brandNoList = [...chase.no.entries()].filter(([id, e]) => e.type === "brand" && inBox(id)).map(([, e]) => e);
  const brandNo = brandNoList.length;
  const liveBrands = useMemo(() => data.brands.filter((b) => !b.archived_at), [data.brands]);
  const boxCounts = useMemo(() => mailboxCounts(liveBrands.map((b) => b.id), chase.boxes), [liveBrands, chase.boxes]);
  const brandMaybe = brandNoList.filter((e) => e.group === "maybe").length;
  const brandCancel = chase.cancel.filter(ours).length;
  const formRef = useRef<HTMLFormElement>(null);
  const addAnother = useRef(false);
  const canSubmit = !brandDraftErrors(draft);
  const create = (event: FormEvent) => {
    event.preventDefault();
    const another = addAnother.current; addAnother.current = false;
    if (!canSubmit) return;
    const found = data.findBrandDuplicates(draft.name, cleanDomain(draft.domain), undefined, rowsToSocials(draft.socials).map((x) => x.url));
    if (found.length) { setDuplicates(found.map((item) => item.id)); return; }
    const made = data.addBrand(brandValue(draft)); const folks = draftPeople(draft, made.id); folks.forEach((person) => data.addContact(person));
    toast(`${draft.name.trim()} added to brands${folks.length ? ` with ${folks.length === 1 ? folks[0].email : `${folks.length} people`}` : ""}`, "success", { label: "Open", run: () => navigate(`/app/brands/${made.id}#people`) });
    if (another) { setDraft(blankBrand); setDuplicates([]); requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>("input[required]")?.focus()); return; }
    close();
  };
  const mergeDraft = (id: string) => {
    const value = brandValue(draft);
    const existing = data.brands.find((item) => item.id === id);
    // Untouched form defaults never overwrite the record; the brief and socials are combined.
    const skip = new Set<string>(["brief", "socials", ...(draft.pipeline_status === "new" ? ["pipeline_status", "date_contacted"] : []), ...(draft.priority === "none" ? ["priority"] : [])]);
    const fields = Object.fromEntries(Object.entries(value).filter(([key, field]) => !skip.has(key) && field !== "" && field !== null)) as Partial<Brand>;
    data.updateBrand(id, { ...fields, brief: mergeBriefs(existing?.brief, value.brief), socials: mergeSocialLists(existing?.socials, value.socials) }, { activity: "Duplicate brand submission reviewed and merged" });
    // Addresses from the form join the brand's people (never twice).
    const have = new Set(data.contacts.filter((c) => c.brand_id === id).map((c) => c.email.trim().toLowerCase()));
    draftPeople(draft, id).filter((person) => !have.has(person.email)).forEach((person) => data.addContact(person));
    toast("Brand merged. Contacts and campaigns remain connected."); close();
  };
  const picked = selected.filter((id) => rows.some((item) => item.id === id));
  // Ticks on rows that a search/filter hides are dropped, not kept for later.
  useEffect(() => {
    setSelected((current) => {
      const visible = current.filter((id) => rows.some((item) => item.id === id));
      return visible.length === current.length ? current : visible;
    });
  }, [rows]);
  const bulkStatus = (value: EntityStatus) => { const before = picked.map((id) => ({ id, status: data.brands.find((item) => item.id === id)?.pipeline_status })); picked.forEach((id) => data.updateBrand(id, { pipeline_status: value })); toast(`${picked.length} brands moved to ${BRAND_LABELS[value]}`, "success", { label: "Undo", run: () => before.forEach((row) => row.status && data.updateBrand(row.id, { pipeline_status: row.status })) }); setSelected([]); };
  const [exportOpen, setExportOpen] = useState(false);

  const changeView = (value: string) => { setView(value); try { localStorage.setItem("if.brand-view", value); } catch { /* private mode: view stays for this session */ } };

  return <div className="entity-page"><PageHeader eyebrow="Partnership CRM" title="Brands" description="Keep companies, decision-makers and every active opportunity connected." actions={<><Button variant="secondary" onClick={() => setImportOpen(true)}><Upload size={15} /> Import</Button><Button variant="secondary" onClick={() => setExportOpen(true)}><Download size={15} /> Export</Button><Button onClick={() => setOpen(true)}><Plus size={16} /> Add brand</Button></>} /><BounceAlert kind="brand" />
    <DuplicateAlert kind="brand" />
    <FamilyAlert />
    <div className="entity-toolbar"><SearchInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search company, niche wanted, market, email..." /><div className="toolbar-filters"><button className={filters ? "active" : ""} onClick={() => setFilters(!filters)}><Filter size={15} /> Filters{activeFilters > 0 && <b>{activeFilters}</b>}</button><button className={`lens-toggle${lensOpen ? " active" : ""}`} onClick={() => setLensOpen(!lensOpen)} aria-expanded={lensOpen} title="See your brands as companies: size, revenue, age, prices, public or part of a group"><Building2 size={15} /> Company{lensCount(lens) > 0 && <b>{lensCount(lens)}</b>}</button><label className="inline-select"><ArrowDownAZ size={15} /><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Company A-Z</option><option value="status">Furthest along first</option><option value="stuck">Longest in their stage</option><option value="contacted">Date contacted</option><option value="budget">Budget (high first)</option><option value="sponsor">Biggest sponsor first</option><option value="size">Biggest company first</option><option value="revenue">Highest revenue first</option><option value="market">Market A-Z</option><option value="country">Country A-Z</option></select></label><div className="view-toggle"><button className={view === "table" ? "active" : ""} onClick={() => changeView("table")} aria-label="Table view"><List size={15} /></button><button className={view === "kanban" ? "active" : ""} onClick={() => changeView("kanban")} aria-label="Board view"><Columns3 size={15} /></button><button className={view === "cards" ? "active" : ""} onClick={() => changeView("cards")} aria-label="Card view"><LayoutGrid size={15} /></button></div></div></div>
    {filters && <div className="filter-drawer brand-filters"><Select label="Stage" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Every stage</option>{BRAND_STATUSES.filter((item) => item !== "denied").map((item) => <option key={item} value={item}>{BRAND_LABELS[item]}</option>)}<option value="stalled">Stalled 10+ days</option><option value="not_interested">Not interested</option><option value="lost">Lost (after interest)</option></Select><Select label="People saved" value={peopleFilter} onChange={(event) => setPeopleFilter(event.target.value)}><option value="all">Any number</option><option value="0">Nobody yet</option><option value="1">1 person</option><option value="2-4">2–4 people</option><option value="5+">5 or more</option></Select><Select label="Conversation" value={talkFilter} onChange={(event) => setTalkFilter(event.target.value)}><option value="all">Any</option><option value="answered">Someone there answered</option><option value="silent">Emailed, nobody answered yet</option><option value="many">Emailed 2+ people there</option><option value="never">Never emailed</option></Select><Select label="Reach them via" value={reachFilter} onChange={(event) => setReachFilter(event.target.value)}><option value="all">Anything</option><option value="people">Someone with an email</option><option value="none">Nobody with an email yet</option></Select><Select label="Industry" value={type} onChange={(event) => setType(event.target.value)}><option value="all">All industries</option>{types.map((item) => <option key={item}>{item}</option>)}</Select><Select label="Priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}><option value="all">Any priority</option><option value="urgent">Urgent</option><option value="soon">Follow up soon</option><option value="none">No priority</option></Select><Select label="Wants platform" value={wantsPlatform} onChange={(event) => setWantsPlatform(event.target.value)}><option value="all">Any platform</option>{wantedPlatforms.map((p) => <option key={p} value={p}>{SOCIAL_META[p].label}</option>)}</Select><Select label="Creator niche wanted" value={nicheFilter} onChange={(event) => setNicheFilter(event.target.value)}><option value="all">Any niche</option>{wantedNiches.map((n) => <option key={n} value={n}>{n}</option>)}</Select><Select label="Follow-ups" value={followFilter} onChange={(event) => setFollowFilter(event.target.value)}><option value="all">Any</option><option value="attention">Needs you now ({brandDue + brandReply})</option><option value="due">Follow up now ({brandDue})</option><option value="reply">Reply needed ({brandReply})</option><option value="later">Due later today — not yet ({new Set(soonLater.map((x) => x.id)).size})</option><option value="next">Due {chase.soon.nextWord} ({new Set(soonNext.map((x) => x.id)).size})</option><option value="waiting">Waiting on them</option><option value="cancel">Scheduled email to cancel ({brandCancel})</option><option value="reach">Reach back ({brandReach})</option><option value="no">Said no ({brandNo})</option></Select>{regions.length > 1 && <Select label="Based in — region" value={region} onChange={(event) => pickRegion(event.target.value === "all" ? region : event.target.value)}><option value="all">Every region</option>{regions.map((r) => <option key={r.key} value={r.key}>{r.label} ({r.count})</option>)}</Select>}<Select label="Based in" value={based} onChange={(event) => setBased(event.target.value)}><option value="all">{region === "all" ? "Any country" : `Anywhere in ${regionLabel(region)}`}</option>{regionCountries.map(([c, n]) => <option key={c} value={c}>{countryName(c)} ({n})</option>)}{basedIn.none > 0 && region === "all" && <option value="unknown">Not known yet ({basedIn.none})</option>}</Select><Select label="Market" value={market} onChange={(event) => setMarket(event.target.value)}><option value="all">Any market</option>{markets.map(([m, count]) => <option key={m} value={m}>{m} ({count})</option>)}</Select><Select label="Budget" value={budgetFilter} onChange={(event) => setBudgetFilter(event.target.value)}><option value="all">Any budget</option><option value="1000">{currencySymbol()}1K+</option><option value="5000">{currencySymbol()}5K+</option><option value="20000">{currencySymbol()}20K+</option><option value="50000">{currencySymbol()}50K+</option><option value="unknown">Not known yet</option></Select>{boxOrder.length > 1 && <Select label="Emailed from" value={boxFilter} onChange={(event) => setBoxFilter(event.target.value)}><option value="all">Any mailbox</option>{boxOrder.map((m) => <option key={m} value={m}>{m} ({boxCounts.counts.get(m) || 0})</option>)}<option value="none">Not emailed from a mailbox ({boxCounts.none})</option></Select>}<Button variant="ghost" onClick={clearFilters}>Clear filters</Button></div>}
    {lensOpen && <CompanyLens brands={lensBase.filter((b) => inBox(b.id))} views={companies} pick={lens} onChange={setLens} shown={rows.length} />}
    <MailboxFilter value={boxFilter} onChange={setBoxFilter} order={boxOrder} counts={boxCounts.counts} none={boxCounts.none} total={liveBrands.length} />
    {liveBrands.length > 0 && <RoadStrip brands={liveBrands.filter((b) => inBox(b.id))} pick={status} onPick={setStatus} />}
    {liveBrands.length > 0 && <TierBar tiers={tiers} ids={liveBrands.filter((b) => inBox(b.id)).map((b) => b.id)} pick={tierPick} onPick={setTierPick} />}
    {(inboundCount > 0 || fromVideos > 0 || markets.length > 1 || brandNo > 0 || brandReach > 0 || brandCancel > 0 || brandDue > 0 || brandReply > 0 || brandParked > 0 || soonLater.length > 0 || soonNext.length > 0 || regions.length > 1 || basedIn.list.length > 1) && <div className="quick-chips" aria-label="Quick filters">
      {brandParked > 0 && <button type="button" className={`qchip qchip-parked${followFilter === "parked" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "parked" ? "all" : "parked")} aria-pressed={followFilter === "parked"} title={`No follow-ups today — first on ${chase.today.resume}'s list`}><CirclePause size={13} /> Waiting for {chase.today.resume} <b>{brandParked}</b></button>}
      {brandDue > 0 && <button type="button" className={`qchip qchip-due${followFilter === "due" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "due" ? "all" : "due")} aria-pressed={followFilter === "due"}><Send size={13} /> Follow up now <b>{brandDue}</b></button>}
      {brandReply > 0 && <button type="button" className={`qchip qchip-reply${followFilter === "reply" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "reply" ? "all" : "reply")} aria-pressed={followFilter === "reply"}><Reply size={13} /> Reply needed <b>{brandReply}</b></button>}
      <SoonChips later={soonLater} next={soonNext} nextDay={chase.soon.nextDay} nextWord={chase.soon.nextWord} filter={followFilter} onFilter={setFollowFilter} />
      {brandCancel > 0 && <button type="button" className={`qchip qchip-due${followFilter === "cancel" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "cancel" ? "all" : "cancel")} aria-pressed={followFilter === "cancel"} title="They replied, but a follow-up is still scheduled in Gmail"><CalendarX size={13} /> Cancel scheduled <b>{brandCancel}</b></button>}
      {brandReach > 0 && <button type="button" className={`qchip qchip-reach${followFilter === "reach" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "reach" ? "all" : "reach")} aria-pressed={followFilter === "reach"} title="They said no a month or more ago — worth another try"><RotateCcw size={13} /> Reach back <b>{brandReach}</b></button>}
      {brandNo > 0 && <button type="button" className={`qchip qchip-no${followFilter === "no" ? " on" : ""}`} onClick={() => setFollowFilter(followFilter === "no" ? "all" : "no")} aria-pressed={followFilter === "no"} title={`Said no by email or marked Denied${brandMaybe ? ` · ${brandMaybe} only maybe — your call` : ""}`}><MessageCircleX size={13} /> Said no <b>{brandNo}</b>{brandMaybe > 0 && <em className="qchip-maybe">{brandMaybe} maybe</em>}</button>}
      {inboundCount > 0 && <button type="button" className={`qchip qchip-inbound${status === "inbound" ? " on" : ""}`} onClick={() => setStatus(status === "inbound" ? "all" : "inbound")} aria-pressed={status === "inbound"}><Inbox size={13} /> Inbound <b>{inboundCount}</b></button>}
      {fromVideos > 0 && <button type="button" className={`qchip qchip-found${source === "videos" ? " on" : ""}`} onClick={() => setSource(source === "videos" ? "all" : "videos")} aria-pressed={source === "videos"} title="Brands found in creators' videos — added by the CRM or by you from Match"><Sparkles size={13} /> From videos <b>{fromVideos}</b></button>}
      {(inboundCount > 0 || fromVideos > 0) && markets.length > 1 && <span className="qchip-sep" aria-hidden="true" />}
      {markets.length > 1 && markets.slice(0, 5).map(([m, count]) => <button type="button" key={m} className={`qchip${market.toLowerCase() === m.toLowerCase() ? " on" : ""}`} onClick={() => setMarket(market.toLowerCase() === m.toLowerCase() ? "all" : m)} aria-pressed={market.toLowerCase() === m.toLowerCase()} title={`Brands that want creators in ${m}`}><Globe2 size={12} /> {m} <b>{count}</b></button>)}
      {(regions.length > 1 || regionCountries.length > 1) && <><span className="qchip-sep" aria-hidden="true" /><span className="qchip-label">Based in</span></>}
      {regions.length > 1 && <RegionChips regions={regions} region={region} onPick={pickRegion} />}
      {(region !== "all" || regions.length <= 1) && regionCountries.length > 1 && <CountryChips countries={regionCountries} country={based} onPick={setBased} more={6} label={countryName} />}
    </div>}
    <div className="results-meta"><span><strong>{rows.length}</strong> brands</span>{narrowed && <button type="button" className="reset-view" onClick={() => { clearFilters(); setQuery(""); setSort("newest"); }} title="Clear search, filters and sort"><RotateCcw size={12} /> Reset</button>}</div>
    {picked.length > 0 && <BulkBar kind="brand" noun="brands" count={picked.length} total={rows.length} onSelectAll={() => setSelected(rows.map((item) => item.id))} onClear={() => setSelected([])} onStatus={bulkStatus} onArchive={() => { const ids = [...picked]; data.archive("brand", ids); toast(`${ids.length} brands moved to Archive`, "success", { label: "Undo", run: () => data.archive("brand", ids, true) }); setSelected([]); }} actions={[
      { key: "emails", label: "Copy emails", icon: Mail, title: "Copy the email of every person at these brands", onClick: () => { const ids = new Set(picked); const list = emailList(data.contacts.filter((c) => ids.has(c.brand_id)).map((c) => c.email)); if (!list) { toast("Nobody at these brands has an email yet", "error"); return; } void copyText(list).then((ok) => toast(ok ? `${list.split(", ").length} emails copied` : "Copy failed", ok ? "success" : "error")); } },
      { key: "export", label: "Export", icon: Download, onClick: () => setExportOpen(true), title: "Export the selected brands" },
    ]} />}
    {rows.length > 0 && <ArchivedHits items={archivedHits} query={query.trim()} noun="brand" to={(id) => `/app/brands/${id}`} onRestore={restoreHit} />}
    {!rows.length ? <EmptyState icon={archivedHits.length ? "archive" : narrowed ? "search" : "inbox"} title={archivedHits.length ? `No active brand matches “${query.trim()}”` : narrowed ? "No brands match this view" : "No brands yet"} text={narrowed ? "Your search and filters are kept while you move around — reset them to see every brand." : "Add a company and keep every contact, campaign, and note in one place."} action={<>{narrowed ? <Button variant="secondary" onClick={() => { clearFilters(); setQuery(""); setSort("newest"); }}><RotateCcw size={15} /> Reset filters</Button> : <Button onClick={() => setOpen(true)}>Add brand</Button>}<ArchivedHits items={archivedHits} query={query.trim()} noun="brand" to={(id) => `/app/brands/${id}`} onRestore={restoreHit} /></>} /> : view === "kanban" ? <BrandKanban brands={shownRows} boxOrder={boxOrder} /> : view === "cards" ? <BrandCards brands={shownRows} cyclePriority={cyclePriority} setStatus={setCardStatus} boxOrder={boxOrder} /> : <BrandTable brands={shownRows} selected={selected} setSelected={setSelected} cyclePriority={cyclePriority} setStatus={setCardStatus} boxOrder={boxOrder} />}
    <Modal open={open} onClose={close} title="Add brand" description="Start with the company — the brief can grow as you learn what they want." wide><form ref={formRef} className="entity-form creator-form" onSubmit={create} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.requestSubmit(); } }}><BrandFields draft={draft} setDraft={setDraft} mode="add" />{duplicates.length > 0 && <div className="duplicate-warning"><div><Merge size={19} /><span><strong>Possible duplicate company</strong><p>Company names and domains are normalized before comparison.</p></span></div>{duplicates.map((id) => { const item = data.brands.find((brand) => brand.id === id); return item && <div className="duplicate-record" key={id}><Avatar name={item.name} path={item.avatar_path} /><span><strong>{item.name}</strong><small>{item.domain}</small></span><Button type="button" variant="secondary" size="sm" onClick={() => mergeDraft(id)}>Review & merge</Button></div>; })}<Button type="button" variant="ghost" size="sm" onClick={() => setDuplicates([])}>Go back and edit</Button></div>}<div className="modal-actions cf-actions"><small className="cf-kbd">Ctrl + Enter to add</small><Button type="button" variant="ghost" onClick={close}>Cancel</Button><Button type="button" variant="secondary" disabled={!canSubmit} onClick={() => { addAnother.current = true; formRef.current?.requestSubmit(); }}>Add & next</Button><Button type="submit" disabled={!canSubmit}>Check & add brand</Button></div></form></Modal>
    <ImportBrands open={importOpen} onClose={() => setImportOpen(false)} />
    <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} noun="brands" fileBase="influenceflow-brands" all={data.brands.filter((item) => !item.archived_at)} view={rows} selected={rows.filter((item) => selected.includes(item.id))} archived={data.brands.filter((item) => item.archived_at)} toRow={(item) => brandRow(item, data.contacts)} headers={BRAND_HEADERS} />
  </div>;
}

type BrandImportRow = BrandDraft & { row: number; errors: string[]; duplicate: boolean };

const BRIEF_IMPORT_HEADERS = ["email_2", "email2", "secondary_email", "email_2_is", "secondary_email_label", "contacts", "socials", "creator_niches", "niches", "niches_wanted", "platforms", "platforms_wanted", "creator_size", "creator_sizes", "tiers", "formats", "budget", "budget_min", "budget_max", "budget_per", "budget_period", "goals", "markets", "audience_age", "ages", "audience_gender", "gender", "payment_terms", "usage_rights", "exclusivity", "gifting", "avoid", "next_launch", "instagram", "tiktok", "youtube", "linkedin", "x", "twitter", "facebook"];

/** Brief + socials from an imported row; `column` reads a cell by header names. */
const briefFromRow = (column: (names: string[]) => string) => {
  const list = (names: string[]) => column(names).split(/[;|,\n]/).map((t) => t.trim()).filter(Boolean);
  const range = column(["budget"]).split(/\s*[-–]\s*/);
  const platform = (value: string) => SOCIAL_ORDER.find((p) => p.toLowerCase() === value.toLowerCase() || (value.toLowerCase() === "twitter" && p === "X"));
  const brief = normalizeBrief({
    niches: list(["creator_niches", "niches", "niches_wanted"]),
    platforms: list(["platforms", "platforms_wanted"]).map(platform).filter(Boolean),
    tiers: list(["creator_size", "creator_sizes", "tiers"]).map((t) => t.toLowerCase().split(/\s/)[0]),
    formats: list(["formats"]),
    budget_min: parseFollowers(column(["budget_min"]) || (range.length > 1 ? range[0] : "")),
    budget_max: parseFollowers(column(["budget_max"]) || range[range.length - 1] || ""),
    budget_period: column(["budget_per", "budget_period"]).toLowerCase(),
    goals: list(["goals"]), markets: list(["markets"]), ages: list(["audience_age", "ages"]).map((a) => a.replace(/-/g, "–")),
    gender: column(["audience_gender", "gender"]).toLowerCase(),
    payment_terms: column(["payment_terms"]), usage_rights: column(["usage_rights"]), exclusivity: column(["exclusivity"]),
    gifting: /^(y|yes|true|1|ok)$/i.test(column(["gifting"])), avoid: list(["avoid"]), next_launch: column(["next_launch"]),
  });
  const socials = extractFromText([column(["socials"]), column(["instagram"]), column(["tiktok"]), column(["youtube"]), column(["linkedin"]), column(["x", "twitter"]), column(["facebook"])].join(" ")).socials.filter((x) => x.platform !== "Website");
  return { brief, socials: socials.map((x) => socialRow(x.platform, x.handle ? `@${x.handle}` : x.url)) };
};

function ImportBrands({ open, onClose: close }: { open: boolean; onClose: () => void }) {
  const data = useData();
  const { toast } = useToast();
  const [rows, setRows] = useState<BrandImportRow[]>([]);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const onClose = () => { setRows([]); setSummary(null); close(); };
  const preview = (raw: string) => {
    const parsed = Papa.parse<string[]>(raw.trim(), { skipEmptyLines: true }).data;
    const hasHeader = looksLikeHeader(parsed[0], ["company", "name", "brand", "domain", "website", "url", "email", "contact_email", "type", "brand_type", "category", "status", "pipeline_status", "date_contacted", "contacted", "date", "priority", "action_due", "due", "due_date", "next_action", "notes", "people", "added_on", "archived", ...BRIEF_IMPORT_HEADERS]);
    const headers = (hasHeader ? parsed[0] : []).map(headerKey);
    const column = (cells: string[], names: string[]) => {
      const index = headers.findIndex((header) => names.includes(header));
      return index >= 0 ? cells[index]?.trim() || "" : "";
    };
    const values = hasHeader ? parsed.slice(1) : parsed;
    const seen = new Set<string>();
    const seenDomains = new Set<string>();
    const next = values.map((cells, index) => {
      const trimmed = cells.map((cell) => unguard(cell?.trim() || ""));
      const domainIndex = trimmed.findIndex((cell) => /^[\w.-]+\.[a-z]{2,}/i.test(cell) && !cell.includes("@") && !cell.includes(" "));
      const emailIndex = trimmed.findIndex((cell) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cell));
      const name = hasHeader ? column(trimmed, ["company", "name", "brand"]) : trimmed[0] || "";
      const domain = (hasHeader ? column(trimmed, ["domain", "website", "url"]) : domainIndex >= 0 ? trimmed[domainIndex] : "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
      const email = hasHeader ? column(trimmed, ["email", "contact_email"]) : emailIndex >= 0 ? trimmed[emailIndex] : "";
      const typeValue = hasHeader ? column(trimmed, ["type", "brand_type", "category"]) : trimmed.find((cell, i) => i > 0 && i !== domainIndex && i !== emailIndex && cell) || "";
      const statusValue = hasHeader ? parseStatusCell(column(trimmed, ["status", "pipeline_status"])) : "new";
      const dateValue = hasHeader ? column(trimmed, ["date_contacted", "contacted", "date"]) : "";
      const priorityValue = hasHeader ? parsePriorityCell(column(trimmed, ["priority"])) : "";
      const secondEmail = hasHeader ? column(trimmed, ["email_2", "email2", "secondary_email"]) : "";
      // Every address in the row becomes one of the brand's people: the email columns and any in "People".
      const peopleCell = hasHeader ? column(trimmed, ["people", "contacts"]) : "";
      const found = [email, secondEmail, ...(peopleCell.match(/[^\s@;,·<>()]+@[^\s@;,·<>()]+\.[a-z]{2,}/gi) || [])].map((e) => e.trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      const dueValue = hasHeader ? column(trimmed, ["action_due", "due", "due_date"]) : "";
      const nextActionValue = hasHeader ? column(trimmed, ["next_action"]) : "";
      const extra = hasHeader ? briefFromRow((names) => column(trimmed, names)) : { brief: emptyBrief(), socials: [] };
      const key = normalize(name);
      const domKey = normalize(domain);
      const errors = [...(!name ? ["Name required"] : []), ...(!isValidEmail(email) ? ["Invalid email"] : []), ...(!isValidEmail(secondEmail) ? ["Invalid email 2"] : []), ...(!isValidUrl(domain) ? ["Invalid domain"] : []), ...(statusValue && statusValue !== "roster" && !BRAND_STATUSES.includes(statusValue as EntityStatus) ? ["Invalid status"] : [])];
      const duplicate = seen.has(key) || Boolean(domKey && seenDomains.has(domKey)) || data.findBrandDuplicates(name, domain).length > 0;
      seen.add(key);
      if (domKey) seenDomains.add(domKey);
      return { ...blankBrand, row: index + 1 + (hasHeader ? 1 : 0), name, people: [...new Set(found)], domain, brand_type: typeValue, priority: (["none", "soon", "urgent"] as const).includes(priorityValue as Priority) ? (priorityValue as Priority) : "none", next_action_date: /^\d{4}-\d{2}-\d{2}$/.test(dueValue) ? dueValue : "", pipeline_status: (BRAND_STATUSES.includes(statusValue as EntityStatus) ? statusValue : statusValue === "roster" ? "signed" : "new") as EntityStatus, date_contacted: /^\d{4}-\d{2}-\d{2}$/.test(dateValue) ? dateValue : "", next_action: nextActionValue, notes: hasHeader ? column(trimmed, ["notes"]) : "", brief: extra.brief, socials: extra.socials, errors, duplicate };
    });
    setRows(next);
  };
  const confirm = () => { const valid = rows.filter((row) => !row.errors.length && !row.duplicate); const folks = valid.map((item) => draftPeople(item, "").map(({ brand_id: _b, ...person }) => person)); data.addBrands(valid.map(({ row: _row, errors: _errors, duplicate: _duplicate, ...item }) => brandValue(item)), folks); const n = folks.reduce((s, l) => s + l.length, 0); toast(`${valid.length} brands imported${n ? ` with ${n} ${n === 1 ? "person" : "people"}` : ""}. ${rows.length - valid.length} flagged rows skipped.`); setRows([]); setSummary(null); onClose(); };
  const template = () => download("influenceflow-brand-template.csv", CSV_BOM + "Company,Domain,Type,Email,Email 2,Creator niches,Platforms,Creator size,Budget min,Budget max,Budget per,Goals,Markets,Priority,Status,Date contacted,Action due,Next action,Notes\nNorthstar Labs,northstarlabs.com,Technology,partners@northstarlabs.com,anna@northstarlabs.com,Tech; Gaming,YouTube; TikTok,micro; mid,5000,20000,campaign,Awareness; Sales,United States; DACH,Urgent,New,2026-09-01,2026-09-05,Send intro deck,Annual program", "text/csv");
  return <Modal open={open} onClose={onClose} title="Import brands" description="Bring any sheet — Excel, Google Sheets or CSV, your own columns and words. You check the plan, nothing is imported until you confirm." wide><div className="import-flow"><div hidden={rows.length > 0}><SmartImport kind="brand" template={template} onReady={(csv, sum) => { setSummary(sum); preview(csv); }} /></div>{rows.length > 0 && <>{summary && <ImportReport summary={summary} youtube={0} />}<div className="import-summary"><span><b>{rows.length}</b> parsed</span><span className="valid"><b>{rows.filter((row) => !row.errors.length && !row.duplicate).length}</b> ready</span><span className="invalid"><b>{rows.filter((row) => row.errors.length).length}</b> invalid</span><span className="duplicate"><b>{rows.filter((row) => row.duplicate).length}</b> duplicates</span></div><div className="import-table-wrap"><table className="import-table"><thead><tr><th>Row</th><th>Company</th><th>Domain · people</th><th>Type</th><th>Result</th></tr></thead><tbody>{rows.map((row) => <tr key={row.row} className={row.errors.length || row.duplicate ? "row-invalid" : ""}><td>{summary?.rowNumbers[row.row - 2] ?? row.row}</td><td>{row.name || "Missing"}</td><td>{[row.domain, row.people.length ? `${row.people.length} ${row.people.length === 1 ? "person" : "people"}` : ""].filter(Boolean).join(" · ") || "Missing"}</td><td>{row.brand_type || "-"}</td><td>{row.errors.length ? row.errors.join(", ") : row.duplicate ? "Duplicate" : "Ready"}</td></tr>)}</tbody></table></div><div className="modal-actions"><Button variant="ghost" onClick={() => { setRows([]); setSummary(null); }}>Back</Button><Button onClick={confirm} disabled={!rows.some((row) => !row.errors.length && !row.duplicate)}>Import ready rows</Button></div></>}</div></Modal>;
}

// What a brand wants, in one glance: platform marks + niches.
function BrandWants({ brand, max = 2 }: { brand: Brand; max?: number }) {
  const brief = brand.brief;
  if (!brief || (!brief.platforms.length && !brief.niches.length)) return null;
  return <span className="brand-wants">{brief.platforms.slice(0, 4).map((p) => <i key={p} style={{ ["--tone" as string]: SOCIAL_META[p].color }} title={SOCIAL_META[p].label}><SocialGlyph platform={p} size={10} /></i>)}{brief.niches.length > 0 && <em>{brief.niches.slice(0, max).join(", ")}{brief.niches.length > max ? ` +${brief.niches.length - max}` : ""}</em>}</span>;
}

function BrandTable({ brands, selected, setSelected, cyclePriority, setStatus, boxOrder }: { brands: Brand[]; selected: string[]; setSelected: (value: string[]) => void; cyclePriority: (brand: Brand) => void; setStatus: (id: string, status: EntityStatus) => void; boxOrder: string[] }) { const data = useData(); const people = peopleCount(data.contacts); const first = firstPerson(data.contacts); const companies = useCompanies(brands); const homes = useBrandHomes(brands, companies); const tiers = useBrandTiers(brands, companies); const checks = useBrandChecks(brands); const chase = useChase(); const journeys = useBrandJourneys(); const dups = useDuplicates("brand"); const all = brands.length > 0 && brands.every((item) => selected.includes(item.id)); return <><div className="data-table-wrap"><table className="data-table"><thead><tr><th><input type="checkbox" checked={all} onChange={() => setSelected(all ? [] : brands.map((item) => item.id))} aria-label="Select all brands" /></th><th>Company</th><th>Looking for</th><th>Budget</th><th>Top person</th><th>Status</th><th>Contacted</th><th>People</th><th>Next action</th><th /></tr></thead><tbody>{brands.map((item) => <tr key={item.id} className={item.priority !== "none" ? item.priority : ""}><td><input type="checkbox" checked={selected.includes(item.id)} onChange={() => setSelected(selected.includes(item.id) ? selected.filter((id) => id !== item.id) : [...selected, item.id])} aria-label={`Select ${item.name}`} /></td><td><div className="person-first"><button className={`flag-btn ${item.priority}`} title={item.priority === "none" ? "Set priority" : `${PRIORITY_LABELS[item.priority]} — click to change`} aria-label={`Priority for ${item.name}: ${PRIORITY_LABELS[item.priority] || "none"}. Click to change`} onClick={() => cyclePriority(item)}><Flag size={14} /></button><Link to={`/app/brands/${item.id}`} className="person-cell"><Avatar name={item.name} path={item.avatar_path} /><span><strong>{item.name}</strong><small className="co-sub">{item.domain || "No domain"}<CountryTag home={homes.get(item.id)} /></small><CompanyLine view={companies.get(item.id)} /><TierTag t={tiers.get(item.id)} /><CheckTag checks={checks.get(item.id)} /><span className="flag-inline"><FollowFlag state={chase.byId.get(item.id)?.state} compact /><NoTag entry={chase.no.get(item.id)} /><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} /></span></span></Link>{item.discovered && <FoundTag brand={item} />}<BounceTag id={item.id} />{dups.byId.has(item.id) && <DupTag kind="brand" id={item.id} strong={!!dups.byId.get(item.id)?.strong} />}</div></td><td><span className="stacked-cell"><strong>{item.brand_type || <span className="muted">Uncategorized</span>}</strong><BrandWants brand={item} /></span></td><td>{budgetLabel(item.brief) ? <span className="budget-cell">{budgetLabel(item.brief)}</span> : <span className="muted">—</span>}</td><td>{(() => { const p = first.get(item.id); const n = people.get(item.id) || 0; if (!p) return <span className="muted">Nobody yet</span>; const name = `${p.first_name} ${p.last_name}`.trim(); return <span className="stacked-cell top-person"><strong title={name}>{name || p.email}</strong><small className="muted" title={p.email || undefined}>{p.email || "No email yet"}{n > 1 ? ` · +${n - 1}` : ""}</small></span>; })()}</td><td><label className={`status-select status-${item.pipeline_status}`} title={BRAND_STAGE[item.pipeline_status]?.what || "Change stage"}><StatusBadge status={item.pipeline_status} kind="brand" lost={journeys.get(item.id)?.closed?.kind === "lost"} /><select value={item.pipeline_status} onChange={(event) => setStatus(item.id, event.target.value as EntityStatus)} aria-label={`Stage for ${item.name}`}>{BRAND_STATUSES.map((status) => <option key={status} value={status}>{BRAND_LABELS[status]}</option>)}</select></label>{(() => { const j = journeys.get(item.id); const d = j && brandRank(item.pipeline_status) >= 3 && item.pipeline_status !== "signed" ? daysBetween(j.since, Date.now()) : -1; return d >= 0 ? <small className={`stage-age${d >= 10 ? " late" : ""}`}>{d === 0 ? "since today" : `${d}d in stage`}</small> : null; })()}</td><td>{item.date_contacted ? <span className="stacked-cell"><strong className="date-cell">{dateLabel(item.date_contacted)}</strong><><FollowFlag state={chase.byId.get(item.id)?.state} /><NoTag entry={chase.no.get(item.id)} wide /><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} /></></span> : chase.byId.get(item.id)?.state && chase.byId.get(item.id)?.state.kind !== "idle" ? <><FollowFlag state={chase.byId.get(item.id)?.state} /><NoTag entry={chase.no.get(item.id)} wide /><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} /></> : <span className="muted">—</span>}</td><td><span className="people-count"><Users size={14} />{(people.get(item.id) || 0)}</span></td><td><span className={item.next_action ? "next-action" : "muted"}>{item.next_action || (item.next_action_date ? "Action" : "None set")}</span>{item.next_action_date && <small className={isPastDay(item.next_action_date) ? "due-overdue" : isTodayDay(item.next_action_date) ? "due-today" : "muted"}>{dueLabel(item.next_action_date)}</small>}</td><td><Link to={`/app/brands/${item.id}`} className="row-action" aria-label={`Open ${item.name}`}><ArrowRight size={15} /></Link></td></tr>)}</tbody></table></div><div className="table-mobile-fallback"><BrandCards brands={brands} cyclePriority={cyclePriority} setStatus={setStatus} boxOrder={boxOrder} /></div></>; }

function BrandKanban({ brands, boxOrder }: { brands: Brand[]; boxOrder: string[] }) {
  const dups = useDuplicates("brand");
  const data = useData();
  const people = peopleCount(data.contacts);
  const chase = useChase();
  // Every brand stage gets a column; Roster is a creator stage, shown only if a brand is in it.
  // The brand road as columns; Inbound only when someone came to you.
  const stages = BRAND_STATUSES.filter((status) => status !== "inbound" || brands.some((item) => item.pipeline_status === "inbound")).map((status) => ({ status, count: brands.filter((item) => item.pipeline_status === status).length }));
  return <KanbanBoard stages={stages} renderColumn={(stage) => brands.filter((item) => item.pipeline_status === stage).map((item) => <article className={`kanban-item ${item.priority !== "none" ? item.priority : ""}`} key={item.id}><Link to={`/app/brands/${item.id}`}><div><Avatar name={item.name} path={item.avatar_path} size="sm" /><strong>{item.name}</strong></div><p>{[item.brand_type || "Uncategorized", budgetLabel(item.brief)].filter(Boolean).join(" · ")}</p><BrandWants brand={item} /><span><b>{item.domain || "No domain"}</b><em>{(people.get(item.id) || 0)} people</em></span><FollowFlag state={chase.byId.get(item.id)?.state} compact /><NoTag entry={chase.no.get(item.id)} /><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} /><FoundTag brand={item} /></Link><BounceTag id={item.id} />{dups.byId.has(item.id) && <DupTag kind="brand" id={item.id} strong={!!dups.byId.get(item.id)?.strong} />}<select value={item.pipeline_status} onChange={(event) => data.updateBrand(item.id, { pipeline_status: event.target.value as EntityStatus })} aria-label={`Stage for ${item.name}`}>{BRAND_STATUSES.map((status) => <option key={status} value={status}>{BRAND_LABELS[status]}</option>)}</select></article>)} kind="brand" />;
}

function BrandCards({ brands, cyclePriority, setStatus, boxOrder }: { brands: Brand[]; cyclePriority: (brand: Brand) => void; setStatus: (id: string, status: EntityStatus) => void; boxOrder: string[] }) { const data = useData(); const people = peopleCount(data.contacts); const companies = useCompanies(brands); const homes = useBrandHomes(brands, companies); const tiers = useBrandTiers(brands, companies); const checks = useBrandChecks(brands); const chase = useChase(); return <div className="mobile-card-grid">{brands.map((item) => <Link to={`/app/brands/${item.id}`} className={`entity-mobile-card ${item.priority !== "none" ? item.priority : ""}`} key={item.id}><header><Avatar name={item.name} path={item.avatar_path} /><div><strong>{item.name}</strong><span>{item.domain || "No domain"}</span><span className="card-country"><CountryTag home={homes.get(item.id)} /><CompanyLine view={companies.get(item.id)} /></span><TierTag t={tiers.get(item.id)} /><CheckTag checks={checks.get(item.id)} /></div><button className={`flag-btn ${item.priority}`} title={item.priority === "none" ? "Set priority" : `${PRIORITY_LABELS[item.priority]} — click to change`} aria-label={`Priority for ${item.name}: ${PRIORITY_LABELS[item.priority] || "none"}. Click to change`} onClick={(event) => { event.preventDefault(); cyclePriority(item); }}><Flag size={14} /></button><MoreHorizontal /></header><div><span><small>Budget</small><b>{budgetLabel(item.brief) || "—"}</b></span><span><small>Industry</small><b>{item.brand_type || "-"}</b></span><span><small>People</small><b>{(people.get(item.id) || 0)}</b></span></div><BrandWants brand={item} max={3} /><footer><select className="inline-status" value={item.pipeline_status} onClick={(event) => event.preventDefault()} onChange={(event) => setStatus(item.id, event.target.value as EntityStatus)} aria-label={`Change status for ${item.name}`}>{BRAND_STATUSES.map((status) => <option key={status} value={status}>{BRAND_LABELS[status]}</option>)}</select><FollowFlag state={chase.byId.get(item.id)?.state} compact /><NoTag entry={chase.no.get(item.id)} /><MailboxTag box={chase.boxes.get(item.id)} order={boxOrder} /><FoundTag brand={item} /><span>{item.next_action || "No next action"}</span></footer></Link>)}</div>; }

type ContactDraft = { first_name: string; last_name: string; title: string; email: string; linkedin_url: string; country: string; city: string; pipeline_status: EntityStatus; date_contacted: string; notes: string; scope: string; plan_role: "" | Role };
const blankContact: ContactDraft = { first_name: "", last_name: "", title: "", email: "", linkedin_url: "", country: "", city: "", pipeline_status: "new", date_contacted: "", notes: "", scope: "", plan_role: "" };
/** Under the Role field: what saving will move out of it ("Shenzhen, China → Based in · Global / US → Covers"). */
function titleHint(title: string): string | undefined {
  const p = splitTitle(title);
  if (!p.changed) return undefined;
  return `On save: ${[p.title ? `role “${p.title}”` : "", p.place ? `${p.place} → Based in` : "", p.scope ? `${p.scope} → Covers` : "", p.notes.length ? "the rest → Notes" : ""].filter(Boolean).join(" · ")}`;
}
/** A city to show as the example, from the country picked: the US example is the owner's own (Dec 10 2026). */
function cityExample(country: string): string {
  const code = countryCode(country);
  return code === "US" ? "Anchorage, Alaska" : code === "CA" ? "Calgary, Alberta" : code === "AU" ? "Perth, Western Australia" : code === "MX" ? "Tijuana, Baja California" : code === "GB" ? "Manchester" : code === "DE" ? "Berlin" : "City, state or region";
}
/** Under the City field: the time zone it gives Autopilot, or why it's worth adding. */
function cityHint(city: string, country: string): string {
  const place = city.trim();
  const named = country.trim() || countryOfPlace(place);
  const all = zonesOf(named);
  const zone = zoneOfPlace(place, named);
  if (place && zone) return `Their time now: ${timeIn(zone, Date.now())}, ${zoneName(zone)} — Autopilot emails inside their working hours.`;
  if (place && all.length > 1) return `Can't tell which of ${findCountry(named)?.name || named}'s time zones this is — add the state (“Springfield, Illinois”).`;
  if (all.length > 1) return `${findCountry(named)?.name || named} has several time zones — the city or state lets Autopilot email at their hour.`;
  return "Where they work, if a source shows it. Optional.";
}
/**
 * Where a person goes in the brand's email order, from the Add / Edit form: Top or Backup is yours; "From their title"
 * keeps the AI's placement (or, for a place you'd set by hand, hands it back to the CRM's rules).
 */
function planFromDraft(d: ContactDraft, before: StoredPlan | null | undefined): StoredPlan | null {
  if (!d.plan_role) return before?.by === "you" || before?.locked ? null : before ?? null;
  if (before && before.role === d.plan_role && before.by === "you") return { ...before, title: d.title.trim(), locked: false };
  return { role: d.plan_role, by: "you", why: "", team: before?.team || "", order: before && before.role === d.plan_role ? before.order : null, at: new Date().toISOString(), title: d.title.trim(), ai: false, locked: false };
}

export function BrandDetailPage() {
  const { id } = useParams();
  const data = useData();
  const navigate = useNavigate();
  const brand = data.brands.find((item) => item.id === id);
  if (!brand) {
    if (!data.cloudLive && data.syncState === "loading") return <div className="dashboard-skeleton"><i /><i /><i /></div>;
    return <EmptyState title="Brand not found" text="This record may have been archived or removed." action={<Button onClick={() => navigate("/app/brands")}>Back to brands</Button>} />;
  }
  // Keyed by id: every local field (notes, contact form, merge picker) starts
  // fresh per brand instead of leaking from the previous profile.
  return <BrandProfile key={brand.id} brand={brand} />;
}

function BrandProfile({ brand }: { brand: Brand }) {
  const data = useData(); const { toast } = useToast(); const navigate = useNavigate();
  const [contactOpen, setContactOpen] = useState(false); const [contactDraft, setContactDraft] = useState<ContactDraft>(blankContact); const [editing, setEditing] = useState<string | null>(null); const [editOpen, setEditOpen] = useState(false); const [editFocus, setEditFocus] = useState<string | undefined>(); const openEdit = (focus?: string) => { setEditFocus(focus); setEditOpen(true); }; const [mergeOpen, setMergeOpen] = useState(false); const [mergeId, setMergeId] = useState("");
  const [notes, setNotes] = useState(brand.notes || ""); const [notesBase, setNotesBase] = useState(brand.notes || "");
  // People | Company, in the address (…#people from the Autopilot brand desk, …#company): straight to that tab.
  const { hash } = useLocation();
  const tab = hash === "#company" ? "company" : "people";
  const setTab = (t: "people" | "company") => navigate({ hash: t }, { replace: true });
  // Arriving with a tab in the link scrolls to it once; switching tabs here keeps your place.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (hash === "#people" || hash === "#company") requestAnimationFrame(() => document.getElementById("brand-hub")?.scrollIntoView({ block: "start" })); }, []);
  // Notes typed here are kept; notes that change elsewhere (cloud load,
  // another tab) flow in as long as nothing unsaved is in the box.
  useEffect(() => {
    if (notes === notesBase) setNotes(brand.notes || "");
    setNotesBase(brand.notes || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brand.notes]);
  const notesDirty = notes !== (brand.notes || "");
  const contacts = data.contacts.filter((item) => item.brand_id === brand.id); const campaigns = data.campaigns.filter((item) => item.brand_id === brand.id && !item.archived_at);
  const meetings = data.meetings.filter((item) => item.related_type === "brand" && item.related_id === brand.id).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const upcomingMeetings = meetings.filter((m) => new Date(m.ends_at).getTime() >= Date.now()).reverse(); const pastMeetings = meetings.filter((m) => new Date(m.ends_at).getTime() < Date.now());
  const activities = data.activities.filter((item) => item.entity_id === brand.id);
  const saveNotes = () => { data.updateBrand(brand.id, { notes }, { activity: `Notes updated for ${brand.name}` }); setNotesBase(notes); toast("Notes saved"); };
  useSaveOnLeave(notesDirty, () => data.updateBrand(brand.id, { notes }, { activity: `Notes updated for ${brand.name}` }));
  const moveTo = (stage: EntityStatus) => {
    if (stage === brand.pipeline_status) return;
    data.updateBrand(brand.id, { pipeline_status: stage });
    const stamped = OUTREACH_STAGES.includes(stage) && !brand.date_contacted;
    toast(stamped ? `Moved to ${BRAND_LABELS[stage]} · contacted ${dateLabel(today())}` : `Moved to ${BRAND_LABELS[stage]}`);
  };
  const markSent = () => {
    if (brand.pipeline_status === "new") { data.updateBrand(brand.id, { pipeline_status: "contacted" }); toast(`${brand.name} moved to Contacted · ${dateLabel(today())}`); }
    else if (brand.pipeline_status === "inbound") { data.updateBrand(brand.id, { pipeline_status: "replied" }, { activity: `Replied to ${brand.name}'s inbound request` }); toast(`Reply to ${brand.name} logged · moved to Replied`); }
    else { data.logTouch({ type: "brand", id: brand.id }, { kind: "followup", channel: "email" }); toast(`Follow-up to ${brand.name} logged`); }
  };
  // The email draft goes to the first person in the email order with an address (the next one as the second choice).
  const own = useOwnAddresses();
  // Never your own address (or a teammate's): the draft goes to someone at the brand.
  const order = useMemo(() => { const at = new Map(arrange(contacts.map((c) => ({ id: c.id, name: `${c.first_name} ${c.last_name}`.trim(), title: c.title, status: c.pipeline_status, plan: c.plan, scope: c.scope, email: c.email })), brand.name, { own, domain: brand.domain }).map((a, i) => [a.id, (a.role === "skip" ? 2000 : a.role === "backup" ? 1000 : 0) + i])); return contacts.filter((c) => c.email.trim() && c.pipeline_status !== "denied" && !ownKind(c.email, own, brand.domain)).sort((a, b) => (at.get(a.id) ?? 9999) - (at.get(b.id) ?? 9999)); }, [contacts, brand.name, brand.domain, own]);
  const to1 = order[0], to2 = order[1];
  const vars = { first_name: to1?.first_name || contacts[0]?.first_name || "", name: brand.name, company: brand.name, niche: brand.brief?.niches?.join(", ") || brand.brand_type, platform: (brand.brief?.platforms || []).join(", "), channel: brand.domain, my_name: data.profile.display_name };
  // Your own address (or a teammate's) can't be one of the brand's people — a browser's autofill puts yours here.
  const ownHit = ownKind(contactDraft.email, own, brand.domain);
  const ownErr = ownHit === "you" ? `That's your own address — add someone who works at ${brand.name}` : ownHit === "team" ? `That's an address at your own company — add someone who works at ${brand.name}` : "";
  const closeContact = () => { setContactOpen(false); setEditing(null); setContactDraft(blankContact); };
  const saveContact = (event: FormEvent) => { event.preventDefault(); if (ownErr) return; const outreach = OUTREACH_STAGES.includes(contactDraft.pipeline_status); const parts = splitTitle(contactDraft.title); const typedCity = cityOnly(contactDraft.city, contactDraft.country); const country = contactDraft.country.trim() || (parts.changed ? parts.country : "") || countryOfPlace(typedCity); const city = typedCity || (parts.changed && parts.place ? cityOnly(parts.place, country) : ""); const value = { ...contactDraft, city, first_name: contactDraft.first_name.trim(), last_name: contactDraft.last_name.trim(), email: contactDraft.email.trim(), title: parts.changed ? parts.title : contactDraft.title.trim(), country: country.slice(0, 80), scope: (contactDraft.scope.trim() || (parts.changed ? parts.scope : "")).slice(0, 80), notes: parts.changed ? [contactDraft.notes.trim(), movedNote(contactDraft.title, parts)].filter(Boolean).join("\n") : contactDraft.notes, brand_id: brand.id, date_contacted: outreach ? contactDraft.date_contacted || (editing ? null : today()) : null }; const before = editing ? contacts.find((c) => c.id === editing)?.plan : null; const { plan_role: _r, ...fields } = value; const plan = planFromDraft(contactDraft, before); const placed = plan?.role || planPeople([...contacts.filter((c) => c.id !== editing).map((c) => ({ id: c.id, name: `${c.first_name} ${c.last_name}`, title: c.title, status: c.pipeline_status })), { id: "__draft", name: value.first_name, title: value.title, status: value.pipeline_status }], brand.name).find((r) => r.id === "__draft")?.role || "backup"; if (editing) data.updateContact(editing, { ...fields, plan }); else data.addContact({ ...fields, plan }); if (parts.changed) toast(`Title kept to the job — ${[parts.place ? `${parts.place} → Based in` : "", parts.scope ? `${parts.scope} → Covers` : "", parts.notes.length ? "notes → Notes" : ""].filter(Boolean).join(" · ")}`, "info"); toast(editing ? `${value.first_name} updated · ${ROLE_LABEL[placed]}` : `${value.first_name} added · ${ROLE_LABEL[placed]}`); closeContact(); };
  // An address you already wrote to is saved as Contacted; someone they pointed you to is New until you write.
  const addPerson = (prefill?: { email?: string }) => { const email = (prefill?.email || "").toLowerCase(); const wrote = !!email && (data.emailEvents || []).some((e) => e.entity_id === brand.id && e.direction === "out" && e.counterpart.toLowerCase() === email); setEditing(null); setContactDraft({ ...blankContact, email, ...(wrote ? { pipeline_status: "contacted" as EntityStatus, date_contacted: today() } : {}) }); setContactOpen(true); };
  const editContact = (contact: BrandContact) => { setEditing(contact.id); setContactDraft({ first_name: contact.first_name, last_name: contact.last_name, title: contact.title, email: contact.email, linkedin_url: contact.linkedin_url, country: contact.country || "", city: contact.city || "", pipeline_status: contact.pipeline_status, date_contacted: contact.date_contacted || "", notes: contact.notes, scope: contact.scope || "", plan_role: (contact.plan?.by === "you" || contact.plan?.locked) && contact.plan.role !== "skip" ? contact.plan.role : "" }); setContactOpen(true); };
  const journey = useBrandJourneys().get(brand.id);
  return <div className="detail-page"><Link to="/app/brands" className="back-link"><ArrowLeft size={15} /> Brands</Link>{brand.archived_at && <ArchivedBanner noun="brand" archivedAt={brand.archived_at} onRestore={() => { data.archive("brand", [brand.id], true); toast("Restored"); }} />}<header className="detail-header"><div className="detail-identity"><AvatarButton name={brand.name} path={brand.avatar_path} kind="brand" onSave={(avatar_path) => data.updateBrand(brand.id, { avatar_path })} /><div><span className="eyebrow">Brand account</span><h1>{brand.name}</h1><div><StatusBadge status={brand.pipeline_status} kind="brand" lost={journey?.closed?.kind === "lost"} /><span>{brand.brand_type || "Uncategorized"}</span><span>{brand.domain || "No domain"}</span><FoundTag brand={brand} wide />{budgetLabel(brand.brief) && <span className="budget-pill" title="Budget"><Wallet size={12} /> {budgetLabel(brand.brief)}</span>}{brand.pipeline_status === "denied" && brand.lost_at ? <button className="lost-inline" onClick={() => data.reviewLoss("brand", brand.id)} title="Edit loss reason"><span>Lost · {lossReasonLabel(brand.lost_reason)} · {dateLabel(brand.lost_at)}</span></button> : brand.pipeline_status === "denied" ? <span className="muted">Closed early — no active deal</span> : null}</div></div></div><div className="page-actions"><Button variant="secondary" onClick={() => setMergeOpen(true)}><Merge size={15} /> Merge</Button><Button variant="secondary" onClick={() => openEdit()}><Pencil size={15} /> Edit profile</Button><button className="icon-btn danger" onClick={() => { if (confirm(`Archive ${brand.name}?`)) { data.archive("brand", [brand.id]); toast("Brand moved to Archive"); navigate("/app/brands"); } }} aria-label="Archive brand" title="Archive"><Archive size={17} /></button></div></header><DuplicateStrip kind="brand" id={brand.id} /><FamilyStrip id={brand.id} /><CheckStrip brand={brand} /><NoVerdictStrip kind="brand" id={brand.id} /><BounceStrip id={brand.id} onEdit={() => openEdit()} />
    <section className="detail-stats"><div><span>Campaign value</span><strong>{money(campaigns.reduce((sum, item) => sum + item.agreed_payment, 0))}</strong><small>{campaigns.length} campaign{campaigns.length === 1 ? "" : "s"}</small></div><div><span>People</span><strong>{contacts.length}</strong><small>brand contacts</small></div><div><span>Active deals</span><strong>{campaigns.filter((item) => item.status === "active").length}</strong><small>in delivery</small></div><div><span>Last status change</span><strong className="date-stat">{brand.status_updated_at ? relativeTime(brand.status_updated_at) : "—"}</strong><small>{brand.pipeline_status === "denied" && journey?.closed?.kind === "lost" ? "Lost" : BRAND_LABELS[brand.pipeline_status]}{brand.date_contacted ? ` · first contact ${dateLabel(brand.date_contacted)}` : ""}</small></div></section>
    <BrandJourney brand={brand} />
    <div className="detail-grid"><main><section className="detail-section brand-hub" id="brand-hub">
        <div className="hub-tabs" role="tablist" aria-label={`${brand.name}: people or company`}>
          <button type="button" role="tab" id="hub-tab-people" aria-controls="hub-people" aria-selected={tab === "people"} tabIndex={tab === "people" ? 0 : -1} className={tab === "people" ? "on" : ""} onClick={() => setTab("people")} onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); setTab("company"); document.getElementById("hub-tab-company")?.focus(); } }}><Users size={15} aria-hidden="true" /> People <b>{contacts.length}</b></button>
          <button type="button" role="tab" id="hub-tab-company" aria-controls="hub-company" aria-selected={tab === "company"} tabIndex={tab === "company" ? 0 : -1} className={tab === "company" ? "on" : ""} onClick={() => setTab("company")} onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); setTab("people"); document.getElementById("hub-tab-people")?.focus(); } }}><Building2 size={15} aria-hidden="true" /> Company</button>
          {tab === "people" && <Button size="sm" variant="secondary" className="hub-add" onClick={() => addPerson()} aria-label="Add person" title="Add person"><Plus size={14} aria-hidden="true" /> <span>Add person</span></Button>}
          {tab === "company" && <Button size="sm" variant="secondary" className="hub-add" onClick={() => openEdit()} aria-label="Edit company" title="Edit company"><Pencil size={14} aria-hidden="true" /> <span>Edit</span></Button>}
        </div>
        {tab === "people" ? <div role="tabpanel" id="hub-people" aria-labelledby="hub-tab-people" className="hub-panel">
          <AiPeopleCard brand={brand} contacts={contacts} />
          <div id="people-list"><BrandPeople brand={brand} contacts={contacts} onAdd={addPerson} onEdit={editContact} /></div>
        </div> : <div role="tabpanel" id="hub-company" aria-labelledby="hub-tab-company" className="hub-panel"><BrandCompany brand={brand} onEdit={openEdit} /></div>}
      </section>
      <BrandBriefCard brand={brand} onEdit={openEdit} />
      <BrandMatchPanel brand={brand} />
      <section className="detail-section"><div className="detail-section-head"><div><span>Outreach</span><h2>Email draft</h2></div><span className="section-hint">Autosaves as you type · <kbd>Ctrl S</kbd></span></div><EmailDraftPanel recordId={brand.id} recipient={to1?.email || ""} secondary={to2 ? { email: to2.email, label: `${to2.first_name} ${to2.last_name}`.trim() || "Next person" } : undefined} recipientName={to1 ? `${to1.first_name} ${to1.last_name}`.trim() : brand.name} subject={brand.draft_subject || ""} body={brand.draft_body || ""} vars={vars} onSave={(subject, body, explicit) => data.updateBrand(brand.id, { draft_subject: subject, draft_body: body }, explicit ? { activity: `Email draft saved for ${brand.name}` } : { quiet: true })} onSent={markSent} sentLabel={brand.pipeline_status === "new" ? "Mark as sent → Contacted" : brand.pipeline_status === "inbound" ? "Mark as sent → Replied" : "Mark as sent → log it"} /></section>
      <ConversationSection type="brand" record={brand} />
      <section className="detail-section"><div className="detail-section-head"><div><span>Next step</span><h2>Action & due date</h2></div></div><NextActionEditor recordId={brand.id} kind="brand" action={brand.next_action || ""} due={brand.next_action_date ?? null} onChange={(value) => { data.updateBrand(brand.id, value, { activity: value.next_action_date ? `Next action for ${brand.name}: ${value.next_action || "Action"} · due ${dateLabel(value.next_action_date)}` : `Next action for ${brand.name}: ${value.next_action || "cleared"}` }); if (value.next_action_date && value.next_action_date !== brand.next_action_date) toast(`On your calendar · ${dueLabel(value.next_action_date)}`); }} onComplete={() => { data.completeAction("brand", brand.id); toast("Action completed and logged"); }} /></section>
      <section className="detail-section"><div className="detail-section-head"><div><span>Campaigns</span><h2>Linked opportunities</h2></div><Link to={`/app/campaigns?new=1&brand=${brand.id}`}>New campaign <Plus size={14} /></Link></div><div className="linked-list">{campaigns.map((campaign) => <Link to={`/app/campaigns?id=${campaign.id}`} key={campaign.id}><span className="linked-icon"><LayoutGrid /></span><div><strong>{campaign.name}</strong><small>{campaign.creator_ids.length} influencers / Due {dateLabel(campaign.due_date)}</small></div><StatusBadge status={campaign.status} /><b>{money(campaign.agreed_payment)}</b><ArrowRight /></Link>)}{!campaigns.length && <p className="muted-copy">No campaigns linked to this brand.</p>}</div></section>
      <section className="detail-section"><div className="detail-section-head"><div><span>Notes</span><h2>Account context</h2></div><Button size="sm" variant={notesDirty ? "primary" : "secondary"} disabled={!notesDirty} onClick={saveNotes}>{notesDirty ? "Save notes" : "Saved"}</Button></div><Textarea value={notes} onChange={(event) => setNotes(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); if (notesDirty) saveNotes(); } }} rows={6} placeholder="Capture decision makers, budgets, preferences, and next steps..." /></section></main>
      <aside><section className="detail-side-section"><span>Pipeline</span><h2>Source & priority</h2><button type="button" className={`rail-inbound${brand.pipeline_status === "inbound" ? " on" : ""}`} onClick={() => moveTo("inbound")} aria-pressed={brand.pipeline_status === "inbound"}><Inbox size={14} /><span><strong>Inbound</strong><small>{brand.pipeline_status === "inbound" ? `Came to you${brand.date_contacted ? ` · ${daysAgoLabel(brand.date_contacted)}` : ""}` : "They reached out to you"}</small></span></button><div className="priority-seg"><span>Priority</span><Tabs active={brand.priority} onChange={(value) => { data.updateBrand(brand.id, { priority: value as Priority }); toast(value === "none" ? "Priority cleared" : `Priority: ${PRIORITY_LABELS[value]}`); }} tabs={[{ value: "none", label: "None" }, { value: "soon", label: "Soon" }, { value: "urgent", label: "Urgent" }]} /></div></section><section className="detail-side-section"><span>Calendar</span><h2>Meetings & tasks</h2><div className="side-links"><Link to={`/app/calendar?new=1&type=brand&id=${brand.id}`}><Plus size={13} /> Meeting</Link><Link to={`/app/calendar?new=1&kind=task&type=brand&id=${brand.id}`}><Plus size={13} /> Task</Link></div>{meetings.length ? <div className="mini-meetings">{[...upcomingMeetings, ...pastMeetings].slice(0, 8).map((meeting) => <Link to={`/app/calendar?open=${meeting.id}`} key={meeting.id} className={new Date(meeting.ends_at).getTime() < Date.now() ? "past" : ""}><i>{new Date(meeting.starts_at).getDate()}</i><span><strong>{meeting.title}</strong><small>{dateLabel(meeting.starts_at)} at {new Date(meeting.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small></span></Link>)}</div> : <p className="muted-copy">No meetings or tasks linked yet.</p>}</section><section className="detail-side-section"><span>Activity</span><h2>Audit trail</h2><div className="mini-activity">{activities.slice(0, 30).map((activity) => <p key={activity.id}>{activity.text}<small>{relativeTime(activity.at)}</small></p>)}{!activities.length && <p className="muted-copy">No activity yet.</p>}</div></section></aside></div>
    <Modal open={editOpen} onClose={() => setEditOpen(false)} title={`Edit ${brand.name}`} wide>{editOpen && <BrandEdit key={editFocus || "all"} brand={brand} focus={editFocus} onClose={() => setEditOpen(false)} />}</Modal>
    <Modal open={contactOpen} onClose={closeContact} title={editing ? "Edit brand contact" : "Add brand contact"}><form className="entity-form" onSubmit={saveContact}><div className="form-grid"><Input label="First name" value={contactDraft.first_name} onChange={(e) => setContactDraft({ ...contactDraft, first_name: e.target.value })} required autoFocus autoComplete="off" /><Input label="Last name" value={contactDraft.last_name} onChange={(e) => setContactDraft({ ...contactDraft, last_name: e.target.value })} hint="Optional" autoComplete="off" /><Input label="Role" list="brand-roles" autoComplete="off" value={contactDraft.title} placeholder="Partnerships manager" hint={titleHint(contactDraft.title)} onChange={(e) => setContactDraft({ ...contactDraft, title: e.target.value })} /><datalist id="brand-roles">{["Partnerships manager", "Influencer marketing manager", "Creator partnerships lead", "Affiliate manager", "Head of marketing", "Brand manager", "Social media manager", "PR manager", "Founder", "CEO"].map((r) => <option key={r} value={r} />)}</datalist><Input label="Email" type="email" autoComplete="off" value={contactDraft.email} error={!isValidEmail(contactDraft.email) ? "Enter a valid email" : ownErr} onChange={(e) => setContactDraft({ ...contactDraft, email: e.target.value })} /><Input label="LinkedIn URL" value={contactDraft.linkedin_url} error={!isValidUrl(contactDraft.linkedin_url) ? "Enter a valid URL" : ""} onChange={(e) => setContactDraft({ ...contactDraft, linkedin_url: e.target.value })} /><CountryPicker label="Based in" value={contactDraft.country} onChange={(country) => setContactDraft({ ...contactDraft, country })} /><Input label="City" value={contactDraft.city} placeholder={cityExample(contactDraft.country)} autoComplete="off" maxLength={80} hint={cityHint(contactDraft.city, contactDraft.country)} onChange={(e) => setContactDraft({ ...contactDraft, city: e.target.value.slice(0, 80) })} /><Input label="Covers" list="brand-scopes" value={contactDraft.scope} placeholder="Global, Europe, US…" hint="What their job covers — not where they live. Leave empty if you don't know." onChange={(e) => setContactDraft({ ...contactDraft, scope: e.target.value.slice(0, 80) })} /><datalist id="brand-scopes">{["Global", "Global / US", "North America", "Europe", "EMEA", "APAC", "DACH", "UK & Ireland", "Latin America"].map((r) => <option key={r} value={r} />)}</datalist><Select label="Status" value={contactDraft.pipeline_status} onChange={(e) => setContactDraft(withStatus(contactDraft, e.target.value as EntityStatus))}>{BRAND_STATUSES.map((item) => <option key={item} value={item}>{BRAND_LABELS[item]}</option>)}</Select>{OUTREACH_STAGES.includes(contactDraft.pipeline_status) ? <Input label="Date contacted" type="date" max={today()} value={contactDraft.date_contacted} onChange={(e) => setContactDraft({ ...contactDraft, date_contacted: e.target.value })} hint="Defaults to today — change it if you reached out earlier." /> : <div className="field-wrap contact-date-note"><span className="field-label">Date contacted</span><p>Set automatically the moment you move them to Contacted.</p></div>}</div><PlanPick role={contactDraft.plan_role} onRole={(plan_role) => setContactDraft({ ...contactDraft, plan_role })} /><Textarea label="Notes" value={contactDraft.notes} onChange={(e) => setContactDraft({ ...contactDraft, notes: e.target.value })} /><div className="modal-actions"><Button type="button" variant="ghost" onClick={closeContact}>Cancel</Button><Button disabled={!contactDraft.first_name.trim() || !isValidEmail(contactDraft.email) || !!ownErr || !isValidUrl(contactDraft.linkedin_url)}>{editing ? "Save contact" : "Add contact"}</Button></div></form></Modal>
    <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Merge duplicate brand" description="Choose a company to keep, then select the winning value for every field." wide><div className="merge-picker"><div className="merge-current"><Avatar name={brand.name} path={brand.avatar_path} /><span><strong>Duplicate: {brand.name}</strong><small>{brand.domain}</small></span></div><Select label="Keep this brand" value={mergeId} onChange={(event) => setMergeId(event.target.value)}><option value="">Choose a company</option>{data.brands.filter((item) => item.id !== brand.id && !item.archived_at).map((item) => <option key={item.id} value={item.id}>{item.name} / {item.domain}</option>)}</Select>{mergeId && <FieldMergeReview keep={data.brands.find((item) => item.id === mergeId) as unknown as Record<string, unknown>} remove={brand as unknown as Record<string, unknown>} fields={BRAND_MERGE_FIELDS} onConfirm={async (merged) => { if (!(await data.mergeBrands(mergeId, brand.id, merged as Partial<Brand>))) { toast("Couldn't merge — nothing was changed. Check your connection and try again.", "error"); return; } toast("Merged. Contacts, emails, campaigns and follow-ups moved to the kept brand."); navigate(`/app/brands/${mergeId}`); }} />}</div></Modal>
  </div>;
}

function BrandEdit({ brand, onClose, focus }: { brand: Brand; onClose: () => void; focus?: string }) {
  const data = useData(); const { toast } = useToast();
  const [draft, setDraft] = useState<BrandDraft>(() => brandToDraft(brand));
  // A status picked here saves on the spot, like everywhere else; the rest
  // of the form still waits for "Save changes".
  const setDraftLive = (next: BrandDraft) => {
    if (next.pipeline_status !== draft.pipeline_status) data.updateBrand(brand.id, { pipeline_status: next.pipeline_status });
    setDraft(next);
  };
  const canSave = !brandDraftErrors(draft);
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const value = brandValue(draft);
    const dup = data.findBrandDuplicates(value.name, value.domain, brand.id, value.socials.map((x) => x.url));
    if (dup.length) { toast(`Possible duplicate: ${dup[0].label}. Use Merge instead.`, "error"); return; }
    // Notes and the next action text are edited in place on the profile.
    data.updateBrand(brand.id, { name: value.name, domain: value.domain, brand_type: value.brand_type, pipeline_status: value.pipeline_status, date_contacted: value.date_contacted, priority: value.priority, next_action_date: value.next_action_date, socials: value.socials, brief: value.brief }, { activity: `Profile updated for ${value.name}` });
    toast("Brand updated"); onClose();
  };
  return <form onSubmit={save} className="entity-form creator-form" onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.requestSubmit(); } }}><BrandFields draft={draft} setDraft={setDraftLive} mode="edit" focus={focus} /><div className="modal-actions cf-actions"><small className="cf-kbd">Ctrl + Enter to save</small><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!canSave}>Save changes</Button></div></form>;
}
