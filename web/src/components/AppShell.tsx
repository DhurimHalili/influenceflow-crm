import { browserZone } from "./WeeklyReport";
import { AnimatePresence, motion } from "framer-motion";
import { Sheet,
  Archive, BarChart3, Building2, CalendarDays, Check, ChevronRight, CircleDollarSign, Clock3, Cloud, CloudOff, Command, HelpCircle, Inbox, LoaderCircle,
  Keyboard, LayoutDashboard, Compass, LogOut, UserCheck, Menu, MessageCircle, MonitorX, Moon, Palette, Plus, Search, SearchX, Settings, ShieldCheck, Sun,
  Sparkles, TrendingUp, UserX, Users, Wallet, X,
  Receipt, Handshake, PlaneTakeoff,
} from "lucide-react";
import { AutopilotProvider, useAutopilot, useAutopilotPrefs } from "../contexts/AutopilotContext";
import { useInbound } from "../lib/inbound";
import { FillAsk } from "./FillAsk";
import { LimitBanner } from "./LimitGuard";
import { dayStartIn } from "../lib/zones";
import { minutesOf } from "../lib/autopilot";
import { useInvoicesToChase } from "./Money";
import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useAccess } from "../contexts/AccessContext";
import { supabase } from "../lib/supabase";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { useExcelCrm } from "./ExcelCrm";
import { Avatar, Button, Logo, LogoMark, Modal } from "./ui";
import { useChase } from "../hooks/useChase";
import { CoachLayer, CoachRing } from "./Coach";
import { DayBriefLayer } from "./DayBrief";
import { KeysNoticeLayer } from "./KeysNotice";
import { SauceDropLayer } from "./SauceDrop";
import { FillWarnLayer } from "./FillWarn";
import { GoalRampLayer } from "./GoalRamp";
import { BootScreen } from "./BootScreen";
import { BounceLayer } from "./Bounces";
import { AudienceLayer } from "./AudienceAsk";
import { BenchGlyph, BenchLayer, openBenchBulk, useBench } from "./Bench";
import { SauceTicker } from "./SauceTicker";
import { YouTubeProgress } from "./YouTubeStats";
import { isPastDay, isTodayDay, LOSS_REASONS } from "../lib/utils";
import type { SearchResult, ThemeName } from "../types";

const lossIcons: Record<string, typeof CircleDollarSign> = {
  pricing: CircleDollarSign,
  rejected_creators: UserX,
  no_match: SearchX,
  too_slow: Clock3,
  low_pay: Wallet,
  competitor: Building2,
};

const navSections = [
  { label: "Overview", items: [{ to: "/app", label: "Dashboard", icon: LayoutDashboard, end: true }, { to: "/app/reports", label: "Reports", icon: TrendingUp }] },
  { label: "Manage", items: [
    { to: "/app/influencers", label: "Influencers", icon: Users },
    { to: "/app/brands", label: "Brands", icon: Building2 },
    { to: "/app/autopilot", label: "Autopilot", icon: PlaneTakeoff },
    { to: "/app/inbound", label: "Inbound", icon: Inbox },
    { to: "/app/match", label: "Match", icon: Handshake },
    { to: "/app/campaigns", label: "Campaigns", icon: BarChart3 },
    { to: "/app/invoices", label: "Invoices", icon: Receipt },
    { to: "/app/calendar", label: "Calendar", icon: CalendarDays },
  ] },
  { label: "Workspace", items: [
    { to: "/app/themes", label: "Themes", icon: Palette },
    { to: "/app/settings", label: "Settings", icon: Settings },
    { to: "/app/members", label: "Members", icon: UserCheck, owner: true },
    { to: "/app/help", label: "Guide", icon: Compass },
    { to: "/app/deleted", label: "Archive", icon: Archive },
  ] },
];

const themeOptions: { value: ThemeName; label: string }[] = [
  { value: "agency", label: "Agency" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "honey", label: "Honey" }, { value: "ocean", label: "Ocean" }, { value: "sauce", label: "Sauce" },
];

const LockIcon = () => <ShieldCheck size={15} />;
const ShieldIcon = () => <ShieldCheck size={17} />;

export default function AppShell() {
  return <WorkspaceGate><AutopilotProvider><Shell /></AutopilotProvider></WorkspaceGate>;
}

/**
 * First open on a browser with no saved copy: wait for the cloud instead of showing an empty CRM ("Connect Gmail",
 * "Add your first influencer") for a few seconds. A saved copy shows at once; after 12 s (offline) the app opens anyway.
 */
function WorkspaceGate({ children }: { children: React.ReactNode }) {
  const data = useData();
  const blank = !data.creators.length && !data.brands.length && !(data.emailEvents || []).length && !data.profile.onboarding_done;
  const waiting = blank && !data.cloudLive && data.syncState === "loading";
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => setGaveUp(true), 12_000);
    return () => window.clearTimeout(t);
  }, [waiting]);
  if (waiting && !gaveUp) return <BootScreen />;
  return <>{children}</>;
}

/** "Fill the last N too?" on every page while it matters (night fill on, past its start, held back by your ceiling). */
function FillBanner() {
  const auto = useAutopilot();
  const ap = useAutopilotPrefs();
  const d = auto.day;
  if (!ap.fill || !d || d.short <= 0 || d.declined || d.extra_ok || d.day !== auto.todayKey) return null;
  if (Date.now() < dayStartIn(auto.zone, Date.now()) + minutesOf(ap.start) * 60_000) return null;
  return <FillAsk short={d.short} banner />;
}

/** The Inbound nav item's count: people who want to work with you (sure + to check). */
function InboundCount() {
  const data = useData();
  const cloud = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(data.profile.id || "") && !data.demoSeeded;
  const rows = useInbound(cloud);
  const sure = (rows || []).filter((r) => r.status === "new").length, check = (rows || []).filter((r) => r.status === "unsure").length;
  const n = sure + check;
  return n > 0 ? <b className={`nav-due ${sure ? "nav-leads" : "nav-follow"}`} title={`${sure} want to work with you${check ? ` · ${check} to check` : ""}`}>{n}</b> : null;
}

/** The Autopilot nav item's count: follow-ups waiting to go today. */
function AutopilotCount() {
  const auto = useAutopilot();
  const n = auto.today.filter((i) => i.status === "pending" || i.status === "sending").length;
  return n > 0 ? <b className="nav-due nav-auto" title={`${n} follow-up${n === 1 ? "" : "s"} waiting to go today`}>{n}</b> : null;
}

function Shell() {
  const { user, signOut } = useAuth();
  const data = useData();
  const chase = useChase();
  const bench = useBench();
  // The weekly report counts days in your time zone: remember it once the workspace is loaded.
  const zoneMissing = data.cloudLive && !data.profile.preferences.timezone;
  useEffect(() => { if (zoneMissing) data.updateProfile({ preferences: { ...data.profile.preferences, timezone: browserZone() } }); }, [zoneMissing]); // eslint-disable-line react-hooks/exhaustive-deps
  const invoicesDue = useInvoicesToChase().length;
  const { toast } = useToast();
  const navigate = useNavigate();
  const { isOwner } = useAccess();
  // The owner sees how many sign-ups are waiting for approval.
  const [waitingMembers, setWaitingMembers] = useState(0);
  useEffect(() => {
    if (!isOwner) return;
    const check = () => void supabase.rpc("admin_members").then(({ data }) => setWaitingMembers(((data || []) as { access: string }[]).filter((m) => m.access === "pending").length));
    check();
    const id = window.setInterval(check, 120_000);
    return () => window.clearInterval(id);
  }, [isOwner]);
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [commandOpen, setCommandOpen] = useState(false);
  const excel = useExcelCrm();
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(true);
  const [onboardingStep, setOnboardingStep] = useState(0);
  const [displayName, setDisplayName] = useState(data.profile.display_name);
  const [theme, setTheme] = useState<ThemeName>(data.profile.theme);
  // Only someone who really hasn't set up gets the welcome: wait for the cloud
  // copy (after sign-in the local snapshot is blank, so it would read "not done"
  // on every login), and never for a workspace that already has records.
  const setupDone = data.profile.onboarding_done || data.creators.length > 0 || data.brands.length > 0;
  const setupKnown = data.ready && (data.cloudLive || data.syncState === "local");
  useEffect(() => {
    if (setupDone) setOnboardingOpen(false);
    if (!setupKnown || setupDone) return;
    try {
      if (sessionStorage.getItem("if.welcomed")) return;
      sessionStorage.setItem("if.welcomed", "1");
    } catch {
      // private mode: show it anyway
    }
    setOnboardingStep(0);
    setOnboardingOpen(true);
  }, [setupKnown, setupDone]);
  // Loss-reason picker: opens automatically only when a live deal just died.
  const lossIds = data.pendingLoss.map((l) => `${l.kind}:${l.id}`).join(",");
  const [lossReason, setLossReason] = useState("");
  useEffect(() => {
    setLossReason("");
  }, [lossIds]);
  const searchRef = useRef<HTMLInputElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const agencyName = data.profile.preferences?.agency_name?.trim();
  const accountName = data.profile.display_name || user?.email?.split("@")[0] || "Your workspace";

  // Sign out only after pending edits reached the cloud, so nothing typed in
  // the last seconds is lost.
  const logout = async (opts?: { everywhere?: boolean; clearDevice?: boolean }) => {
    setSigningOut(true);
    const synced = await data.flushAndWait();
    if (!synced && !confirm("Some recent changes haven't reached the cloud yet (you look offline). Sign out anyway? They stay on this device unless you clear it.")) {
      setSigningOut(false);
      return;
    }
    await signOut(opts);
    setSigningOut(false);
    setSignOutOpen(false);
    navigate("/login", { replace: true });
    toast(opts?.everywhere ? "Signed out on every device" : "Signed out — see you soon");
  };

  // Close the account menu on outside click.
  useEffect(() => {
    if (!accountOpen) return;
    const close = (event: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(event.target as Node)) setAccountOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [accountOpen]);

  // Optional start page (Settings → Workspace), once per browser session.
  useEffect(() => {
    const start = data.profile.preferences?.start_page;
    if (!start || start === "dashboard" || location.pathname !== "/app") return;
    try {
      if (sessionStorage.getItem("if.start-page-used")) return;
      sessionStorage.setItem("if.start-page-used", "1");
    } catch {
      return;
    }
    navigate(`/app/${start}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.profile.preferences?.start_page]);

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
    setCommandOpen(false);
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
      if (event.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes((event.target as HTMLElement).tagName)) {
        event.preventDefault();
        setQuery(""); setSearchOpen(true);
        requestAnimationFrame(() => searchRef.current?.focus());
      }
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes((event.target as HTMLElement).tagName) || (event.target as HTMLElement).isContentEditable;
      if (event.key === "?" && !typing) {
        event.preventDefault();
        setShortcutsOpen(true);
      }
      // g then i / b / c / k / d / s — jump between sections.
      if (!typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const w = window as unknown as { __ifG?: number };
        if (event.key === "g") w.__ifG = Date.now();
        else if (w.__ifG && Date.now() - w.__ifG < 1200) {
          const to = { d: "/app", i: "/app/influencers", b: "/app/brands", c: "/app/campaigns", k: "/app/calendar", s: "/app/settings" }[event.key];
          w.__ifG = 0;
          if (to) {
            event.preventDefault();
            navigate(to);
          }
        }
      }
      if (event.key === "Escape") {
        setQuery(""); setSearchOpen(false); setCommandOpen(false); setAccountOpen(false);
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Browser reminders: meeting/task alerts at their reminder time, plus one
  // morning summary per day for action due dates (today + overdue).
  const { meetings, creators, brands, updateMeeting } = data;
  const chaseRef = useRef(0);
  chaseRef.current = chase.due.length + chase.reply.length;
  const reminderPrefs = data.profile.reminder_prefs;
  useEffect(() => {
    if (!("Notification" in window) || reminderPrefs === "off" || reminderPrefs === "email") return;
    const check = () => {
      const now = Date.now();
      meetings
        .filter((meeting) => !meeting.reminder_sent && !meeting.done && meeting.remind_at && new Date(meeting.remind_at).getTime() <= now && new Date(meeting.ends_at).getTime() > now)
        .forEach((meeting) => {
          if (Notification.permission === "granted") new Notification(`InfluenceFlow · ${meeting.kind === "task" ? "Task" : meeting.kind === "reminder" ? "Reminder" : "Meeting"}`, { body: `${meeting.title} — ${new Date(meeting.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`, icon: "./favicon.svg", tag: meeting.id });
          updateMeeting(meeting.id, { reminder_sent: true });
        });
      const todayKey = new Date().toDateString();
      const due = [...creators, ...brands].filter((item) => !item.archived_at && item.next_action_date && (isTodayDay(item.next_action_date) || isPastDay(item.next_action_date)));
      let lastDigest = "";
      try {
        lastDigest = localStorage.getItem("if.action-digest") || "";
      } catch {
        lastDigest = todayKey;
      }
      const chasing = chaseRef.current;
      if (data.profile.preferences?.action_digest !== false && (due.length || chasing) && lastDigest !== todayKey && new Date().getHours() >= 8 && Notification.permission === "granted") {
        const overdueCount = due.filter((item) => isPastDay(item.next_action_date)).length;
        new Notification("InfluenceFlow · Today's actions", { body: [due.length ? `${due.length} action${due.length === 1 ? "" : "s"} due${overdueCount ? ` (${overdueCount} overdue)` : ""}: ${due.slice(0, 3).map((item) => item.name).join(", ")}${due.length > 3 ? "…" : ""}` : "", chasing ? `${chasing} follow-up${chasing === 1 ? "" : "s"} or replies waiting on you` : ""].filter(Boolean).join(" · "), icon: "./favicon.svg", tag: "action-digest" });
        try {
          localStorage.setItem("if.action-digest", todayKey);
        } catch {
          // ignore
        }
      }
    };
    check();
    const timer = window.setInterval(check, 30000);
    return () => window.clearInterval(timer);
    // updateMeeting is recreated each render; meetings/creators/brands cover real changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetings, creators, brands, reminderPrefs]);

  const dueToday = [...data.creators, ...data.brands].filter((item) => !item.archived_at && item.next_action_date && (isTodayDay(item.next_action_date) || isPastDay(item.next_action_date))).length +
    data.meetings.filter((m) => m.kind !== "meeting" && !m.done && (isTodayDay(m.starts_at) || new Date(m.ends_at).getTime() < Date.now())).length;
  const sync = data.syncState;
  // Counts from this device's saved copy can be hours old (mail that came in, follow-ups Autopilot sent): the nav
  // shows them once the cloud answered — or the cloud can't be reached, and the copy is all there is.
  const countsFresh = data.cloudLive || sync === "local" || sync === "offline";

  // Results follow what is typed right now (Enter must open the match for
  // the current text, not the previous one); the list is small enough.
  const results = useMemo<SearchResult[]>(() => {
    const term = query.trim().toLowerCase().replace(/^@(?=\S)/, "");
    if (!term) return [];
    // Rank: name starts with the term > name contains it > other fields.
    const rank = (title: string, others: string[]) => {
      const t = title.toLowerCase();
      if (t.startsWith(term)) return 0;
      if (t.split(/\s+/).some((w) => w.startsWith(term))) return 1;
      if (t.includes(term)) return 2;
      return others.some((v) => (v || "").toLowerCase().includes(term)) ? 3 : -1;
    };
    const scored: { r: number; item: SearchResult }[] = [];
    data.creators.forEach((item) => { if (item.archived_at) return; const r = rank(item.name, [item.contact_email, item.niche, item.channel_link, ...(item.socials || []).map((social) => social.handle)]); if (r >= 0) scored.push({ r, item: { id: item.id, type: "Influencer", title: item.name, subtitle: `${item.benched_at ? "On the Bench · " : ""}${item.platform} / ${item.contact_email || item.niche}`, to: `/app/influencers/${item.id}` } }); });
    // A brand is found by its people's addresses too (it has people, not one email).
    const mails = new Map<string, string[]>();
    for (const c of data.contacts) if (c.email) { const l = mails.get(c.brand_id); if (l) l.push(c.email); else mails.set(c.brand_id, [c.email]); }
    data.brands.forEach((item) => { if (item.archived_at) return; const r = rank(item.name, [item.domain, item.brand_type, ...(mails.get(item.id) || [])]); if (r >= 0) scored.push({ r, item: { id: item.id, type: "Brand", title: item.name, subtitle: item.domain, to: `/app/brands/${item.id}` } }); });
    data.campaigns.forEach((item) => { if (item.archived_at) return; const r = rank(item.name, [data.brands.find((b) => b.id === item.brand_id)?.name || ""]); if (r >= 0) scored.push({ r, item: { id: item.id, type: "Campaign", title: item.name, subtitle: item.status, to: `/app/campaigns?id=${item.id}` } }); });
    return scored.sort((a, b) => a.r - b.r).slice(0, 10).map((s) => s.item);
  }, [query, data.creators, data.brands, data.campaigns, data.contacts]);

  const completeOnboarding = () => {
    data.updateProfile({ display_name: displayName.trim() || "InfluenceFlow user", theme, onboarding_done: true });
    setOnboardingOpen(false);
    toast("Workspace ready. Welcome to InfluenceFlow.");
  };

  const sidebar = (
    <aside className="sidebar">
      <div className="sidebar-top"><Logo /><button className="mobile-close" onClick={() => setMobileOpen(false)}><X size={19} /></button></div>
      <nav className="side-nav">
        {navSections.map((section) => (
          <div className="nav-section" key={section.label}><span className="nav-label">{section.label}</span>{section.items.filter((item) => !("owner" in item) || isOwner).map((item) => <NavLink key={item.to} to={item.to} end={"end" in item ? item.end : false} className={({ isActive }) => isActive ? "active" : ""}><item.icon size={17} strokeWidth={1.8} /><span>{item.label}</span>{item.label === "Autopilot" && <AutopilotCount />}{item.label === "Inbound" && <InboundCount />}{countsFresh && item.label === "Calendar" && dueToday > 0 && <b className="nav-due" title={`${dueToday} due today or overdue`}>{dueToday}</b>}{countsFresh && (item.label === "Influencers" || item.label === "Brands") && (() => { const kind = item.label === "Influencers" ? "creator" : "brand"; const n = chase.due.filter((c) => c.type === kind).length + chase.reply.filter((c) => c.type === kind).length; return n > 0 ? <b className="nav-due nav-follow" title={`${n} need a follow-up or a reply`}>{n}</b> : null; })()}{countsFresh && item.label === "Invoices" && invoicesDue > 0 && <b className="nav-due" title={`${invoicesDue} invoice${invoicesDue === 1 ? "" : "s"} to chase today`}>{invoicesDue}</b>}{item.label === "Members" && waitingMembers > 0 && <b className="nav-due nav-leads" title={`${waitingMembers} ${waitingMembers === 1 ? "person is" : "people are"} waiting for your approval`}>{waitingMembers}</b>}{countsFresh && item.label === "Archive" && <b>{data.creators.filter((x) => x.archived_at).length + data.brands.filter((x) => x.archived_at).length + data.campaigns.filter((x) => x.archived_at).length || ""}</b>}</NavLink>)}</div>
        ))}
      </nav>
      <SauceTicker />
      <div className="user-footer">
        <Avatar name={data.profile.display_name || user?.email || "IF"} path={data.profile.avatar_path} size="sm" />
        <div><strong>{accountName}</strong><span><i /> {agencyName || "Private workspace"}</span></div>
        <NavLink to="/app/settings" aria-label="Settings" title="Settings"><Settings size={16} /></NavLink>
        <button onClick={() => setSignOutOpen(true)} aria-label="Sign out" title="Sign out"><LogOut size={16} /></button>
      </div>
    </aside>
  );

  // New page opens at the top; list pages restore their own position after.
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  return (
    <div className="app-shell">
      {sidebar}
      <AnimatePresence>{mobileOpen && <motion.div className="mobile-sidebar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><motion.div initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }}>{sidebar}</motion.div><button className="sidebar-scrim" onClick={() => setMobileOpen(false)} /></motion.div>}</AnimatePresence>
      <div className="app-frame">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <button className="global-search" onClick={() => { setQuery(""); setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); }}><Search size={16} /><span>Search your workspace</span><kbd>/</kbd></button>
          <div className="topbar-actions">
            <CoachRing />
            <button className={`sync-pill sync-${sync}`} onClick={() => data.syncNow()} title={sync === "synced" ? "All changes saved to the cloud" : sync === "saving" ? "Saving your latest changes…" : sync === "offline" ? "Your latest changes haven't reached the cloud yet. They are kept on this device and retried automatically. Click to retry now." : sync === "loading" ? "Loading your workspace…" : "Local workspace"}>{sync === "offline" ? <CloudOff size={14} /> : sync === "saving" || sync === "loading" ? <LoaderCircle size={14} className="spin" /> : <Cloud size={14} />}<span>{sync === "synced" ? "Saved" : sync === "saving" ? "Saving…" : sync === "offline" ? (navigator.onLine ? "Not saved · retrying" : "Offline · retrying") : sync === "loading" ? "Syncing…" : "Local"}</span></button>
            <button className="command-trigger" onClick={() => setCommandOpen(true)}><Command size={15} /><span>Quick actions</span><kbd>Ctrl K</kbd></button>
            <button className="top-add" onClick={() => navigate("/app/influencers?new=1")}><Plus size={17} /><span>Add new</span></button>
            <div className="account-menu" ref={accountRef}>
              <button className={`account-trigger${accountOpen ? " open" : ""}`} onClick={() => setAccountOpen((open) => !open)} aria-haspopup="menu" aria-expanded={accountOpen} aria-label="Account menu"><Avatar name={accountName} path={data.profile.avatar_path} size="sm" /><ChevronRight size={14} className="account-caret" /></button>
              <AnimatePresence>{accountOpen && <motion.div className="account-dropdown" role="menu" initial={{ opacity: 0, y: -6, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: .98 }} transition={{ duration: .14 }}>
                <div className="account-head"><Avatar name={accountName} path={data.profile.avatar_path} /><div><strong>{accountName}</strong><span>{user?.email}</span>{agencyName && <em>{agencyName}</em>}</div></div>
                <div className="account-group">
                  <NavLink role="menuitem" to="/app/settings"><Settings size={15} /> Settings</NavLink>
                  <NavLink role="menuitem" to="/app/settings#security"><LockIcon /> Account & security</NavLink>
                  <button role="menuitem" onClick={() => { const next = data.profile.theme === "dark" ? "agency" : "dark"; data.updateProfile({ theme: next }); toast(next === "dark" ? "Dark theme on" : "Agency theme on"); }}>{data.profile.theme === "dark" ? <Sun size={15} /> : <Moon size={15} />} {data.profile.theme === "dark" ? "Light mode" : "Dark mode"}</button>
                  <NavLink role="menuitem" to="/app/themes"><Palette size={15} /> All themes</NavLink>
                  <button role="menuitem" onClick={() => { setAccountOpen(false); setShortcutsOpen(true); }}><Keyboard size={15} /> Keyboard shortcuts <kbd>?</kbd></button>
                  <NavLink role="menuitem" to="/app/help"><Compass size={15} /> Guide</NavLink>
                </div>
                <div className="account-group">
                  <button role="menuitem" className="danger" onClick={() => { setAccountOpen(false); void logout(); }} disabled={signingOut}><LogOut size={15} /> {signingOut ? "Signing out…" : "Sign out"}</button>
                </div>
              </motion.div>}</AnimatePresence>
            </div>
          </div>
        </header>
        {setupKnown && !setupDone && bannerVisible && (
          <div className="onboarding-banner"><div><Sparkles size={16} /><span><strong>Your workspace is almost ready.</strong> Take the 30-second setup and start with your real workspace.</span></div><div><Button size="sm" onClick={() => { setOnboardingStep(0); setOnboardingOpen(true); }}>Finish setup</Button><button onClick={() => setBannerVisible(false)} aria-label="Dismiss"><X size={16} /></button></div></div>
        )}
        <main className="app-main"><FillBanner /><LimitBanner /><motion.div key={location.pathname} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}><Outlet /></motion.div></main>
      </div>

      <AnimatePresence>
        {searchOpen && <motion.div className="search-popover" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
          <div className="search-popover-input"><Search size={18} /><input ref={searchRef} autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search influencers, brands, campaigns..." onKeyDown={(event) => { if (event.key === "Enter" && results[0]) { navigate(results[0].to); setSearchOpen(false); setQuery(""); } }} /><kbd>Esc</kbd></div>
          <div className="search-results">{results.map((result) => <button key={`${result.type}-${result.id}`} onClick={() => { navigate(result.to); setSearchOpen(false); setQuery(""); }}><span className={`result-icon result-${result.type.toLowerCase()}`}>{result.type[0]}</span><span><strong>{result.title}</strong><small>{result.subtitle}</small></span><em>{result.type}</em></button>)}{query.trim() && !results.length && <div className="search-empty"><HelpCircle size={20} /><span>No matches. Try a name, email, domain, or campaign.</span></div>}{!query.trim() && <div className="search-hint"><span>Search is private to your workspace</span><span><kbd>Enter</kbd> open first result</span></div>}</div>
        </motion.div>}
      </AnimatePresence>
      {searchOpen && <button className="popover-scrim" onClick={() => setSearchOpen(false)} aria-label="Close search" />}

      <Modal open={commandOpen} onClose={() => setCommandOpen(false)} title="Command center" description="Jump anywhere or start a new workflow.">
        <div className="command-list">
          {[{ label: "Add influencer", to: "/app/influencers?new=1", icon: Users }, { label: "Add brand", to: "/app/brands?new=1", icon: Building2 }, { label: "New inbound brand", to: "/app/brands?new=inbound", icon: Inbox }, { label: "New inbound influencer", to: "/app/influencers?new=inbound", icon: Inbox }, { label: "Create campaign", to: "/app/campaigns?new=1", icon: BarChart3 }, { label: "Schedule meeting", to: "/app/calendar?new=1", icon: CalendarDays }, ...(bench.below.length ? [{ label: `Bench everyone below criteria (${bench.below.length})`, action: () => openBenchBulk("bench"), icon: BenchGlyph as unknown as typeof Search }] : []), ...(bench.benched.length ? [{ label: `Bring everyone back from the Bench (${bench.benched.length})`, action: () => openBenchBulk("back"), icon: BenchGlyph as unknown as typeof Search }, { label: `Open the Bench (${bench.benched.length})`, to: "/app/influencers?bench=1", icon: BenchGlyph as unknown as typeof Search }] : []), { label: "Search workspace", action: () => setSearchOpen(true), icon: Search }, { label: excel.busy ? "Building the Excel file…" : "Download the CRM as Excel", action: () => void excel.run(), icon: Sheet }, { label: "Settings", to: "/app/settings", icon: Settings }, { label: "Keyboard shortcuts", action: () => setShortcutsOpen(true), icon: Keyboard }, { label: "Sign out", action: () => setSignOutOpen(true), icon: LogOut }].map((command) => <button key={command.label} onClick={() => { setCommandOpen(false); if (command.to) navigate(command.to); else command.action?.(); }}><command.icon size={17} /><span>{command.label}</span><ChevronRight size={15} /></button>)}
        </div>
      </Modal>

      <Modal open={signOutOpen} onClose={() => setSignOutOpen(false)} title="Sign out" description={`Signed in as ${user?.email || "your account"}. Your workspace stays safe in the cloud.`}>
        <div className="signout-options">
          <button onClick={() => void logout()} disabled={signingOut}><LogOut size={17} /><span><strong>Sign out</strong><small>Leave this device. Your local copy stays for a fast next login.</small></span><ChevronRight size={15} /></button>
          <button onClick={() => void logout({ clearDevice: true })} disabled={signingOut}><MonitorX size={17} /><span><strong>Sign out & clear this device</strong><small>Best on a shared or borrowed computer — removes the cached workspace.</small></span><ChevronRight size={15} /></button>
          <button className="danger" onClick={() => void logout({ everywhere: true })} disabled={signingOut}><ShieldIcon /><span><strong>Sign out everywhere</strong><small>Ends every session on every device — use it if a device was lost.</small></span><ChevronRight size={15} /></button>
        </div>
        <div className="modal-actions"><Button variant="ghost" onClick={() => setSignOutOpen(false)}>Cancel</Button></div>
      </Modal>

      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts" description="Move through your workspace without the mouse.">
        <div className="shortcut-grid">{[
          ["Search workspace", ["/"]], ["Quick actions", ["Ctrl", "K"]], ["Show shortcuts", ["?"]], ["Save notes / draft", ["Ctrl", "S"]], ["Close dialogs", ["Esc"]],
          ["Go to dashboard", ["g", "d"]], ["Go to influencers", ["g", "i"]], ["Go to brands", ["g", "b"]], ["Go to campaigns", ["g", "c"]], ["Go to calendar", ["g", "k"]], ["Go to settings", ["g", "s"]],
        ].map(([label, keys]) => <div key={label as string}><span>{label as string}</span><span>{(keys as string[]).map((k) => <kbd key={k}>{k}</kbd>)}</span></div>)}</div>
      </Modal>

      <Modal open={data.pendingLoss.length > 0} onClose={() => data.resolveLoss(null)} title="Deal lost" description={data.pendingLoss.length === 1 ? `${data.pendingLoss[0].name} — what happened? One tap, optional.` : `${data.pendingLoss.length} lost deals — one shared reason? One tap, optional.`}>
        <div className="reminder-options loss-pick">
          {LOSS_REASONS.map((reason) => {
            const Icon = lossIcons[reason.value] || MessageCircle;
            return (
              <button key={reason.value} className={lossReason === reason.value ? "selected" : ""} onClick={() => setLossReason(reason.value)}>
                <Icon size={15} />
                <span>{reason.label}</span>
                {lossReason === reason.value && <Check size={14} />}
              </button>
            );
          })}
        </div>
        <div className="modal-actions"><Button variant="ghost" onClick={() => data.resolveLoss(null)}>Skip</Button><Button onClick={() => data.resolveLoss(lossReason || null)}>Save reason</Button></div>
      </Modal>

      <Modal open={onboardingOpen} onClose={() => setOnboardingOpen(false)} title={onboardingStep === 0 ? "Welcome to InfluenceFlow" : "Set up your workspace"} description={onboardingStep === 0 ? "Your agency's new home base" : `Step ${onboardingStep} of 2 / About 30 seconds`}>
        <div className="setup-progress"><span className="done" /><span className={onboardingStep >= 1 ? "done" : ""} /><span className={onboardingStep >= 2 ? "done" : ""} /></div>
        {onboardingStep === 0 && <div className="setup-step welcome-step"><span className="welcome-mark"><LogoMark size={44} /></span><h3>Every signed creator starts with one email.</h3><p>The agencies that win aren't the ones with the biggest lists — they're the ones that follow up, every time. InfluenceFlow makes sure you never drop one.</p><ul className="welcome-promises"><li><b>1</b><span><strong>Reach out</strong>Add influencers and brands, write in Gmail — the pipeline moves by itself.</span></li><li><b>2</b><span><strong>Follow up</strong>A yellow flag tells you exactly who to chase, and when.</span></li><li><b>3</b><span><strong>Close</strong>Track deals, your margin and your roster growing week by week.</span></li></ul></div>}
        {onboardingStep === 1 && <div className="setup-step"><span className="setup-icon"><Users /></span><h3>What should we call you?</h3><p>This name is only visible inside your private workspace.</p><label className="field-wrap"><span className="field-label">Display name</span><input className="field" autoFocus value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Alex Morgan" /></label></div>}
        {onboardingStep === 2 && <div className="setup-step"><span className="setup-icon"><Palette /></span><h3>Choose your atmosphere</h3><p>You can switch themes instantly at any time.</p><div className="theme-mini-grid">{themeOptions.map((item) => <button key={item.value} className={theme === item.value ? "selected" : ""} onClick={() => { setTheme(item.value); document.documentElement.dataset.theme = item.value; }}><i className={`theme-swatch swatch-${item.value}`} />{item.label}{theme === item.value && <Check size={14} />}</button>)}</div></div>}
        <div className="modal-actions">{onboardingStep > 0 && <Button variant="ghost" onClick={() => setOnboardingStep((step) => step - 1)}>Back</Button>}<Button onClick={() => onboardingStep < 2 ? setOnboardingStep((step) => step + 1) : completeOnboarding()} disabled={onboardingStep === 1 && !displayName.trim()}>{onboardingStep === 2 ? "Open my workspace" : onboardingStep === 0 ? "Let's build it" : "Continue"}<ChevronRight size={16} /></Button></div>
      </Modal>
    <CoachLayer />
    <DayBriefLayer />
    <KeysNoticeLayer />
    <SauceDropLayer />
    <GoalRampLayer />
    <BounceLayer />
    <AudienceLayer />
    <BenchLayer />
    <FillWarnLayer />
    <YouTubeProgress />
    </div>
  );
}