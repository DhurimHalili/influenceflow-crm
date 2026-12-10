import { AlertTriangle, Bell, Building, CalendarDays, ChevronRight, CornerUpLeft, Database, EyeOff, FileText, Gauge, KeyRound, Layers, LockKeyhole, Mail, Search, Send, Sparkles, Target, UserRound, Users, UsersRound, Wallet, X, Youtube, type LucideIcon } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { readiness, usable, useKeyStatus } from "../lib/apiKeys";
import { readAiClaude, readAiSpend } from "../lib/prefs";
import { readFinder } from "../lib/peopleFinder";
import { hasSupabase } from "../lib/supabase";
import { useSessionState } from "../hooks/useSessionState";

// Settings, organised (owner, Dec 1 2026: "easy to find, not overwhelming, every setting I think of easy to find").
// Six groups — only one is on screen at a time — and a search that knows the words inside each section ("goal",
// "Hunter", "weekend", "billing"…). Sections stay mounted while hidden, so a half-typed edit survives switching.
// Deep links (/app/settings#ai-spend) open the right group and scroll to the section.

type Section = { id: string; label: string; icon: LucideIcon; words: string };
export const SETTINGS_SECTIONS: Section[] = [
  { id: "profile", label: "Profile & agency", icon: UserRound, words: "name photo avatar agency currency signature display time zone timezone theme" },
  { id: "security", label: "Account & security", icon: LockKeyhole, words: "password email sign out devices sessions login security two factor" },
  { id: "workspace", label: "Workspace", icon: Building, words: "workspace theme look colours colors dark light sauce honey ocean agency" },
  { id: "gmail", label: "Gmail", icon: Mail, words: "gmail mailbox mailboxes connect inbox sync tracking scheduled send" },
  { id: "coach", label: "Daily goal & coach", icon: Target, words: "goal daily emails a day ramp coach target mailbox limit guard" },
  { id: "followups", label: "Follow-up rules", icon: CalendarDays, words: "follow up rules days business calendar new thread cap reach back denied brands influencers gap" },
  { id: "weekend", label: "Weekends", icon: CalendarDays, words: "weekend saturday sunday light scout day off briefing" },
  { id: "follow-templates", label: "Follow-up templates", icon: Layers, words: "templates follow-up autopilot words 1st 2nd 3rd 4th answers brands" },
  { id: "first-email", label: "First email to brands", icon: Send, words: "first email template brands write hi there kind regards p.s. sponsorships greeting sign off name on off" },
  { id: "reply", label: "Reply template", icon: CornerUpLeft, words: "reply template draft hi there gmail reply" },
  { id: "templates", label: "Email templates", icon: FileText, words: "email templates outreach first email starter tokens" },
  { id: "youtube", label: "YouTube stats", icon: Youtube, words: "youtube stats refresh views engagement criteria min views subscribers auto" },
  { id: "scoring", label: "Creator scoring", icon: Gauge, words: "scoring stars rating weights score" },
  { id: "keys", label: "Your API keys", icon: KeyRound, words: "api keys claude anthropic haiku youtube gemini groq cloudflare openrouter apollo hunter clay brave pay as you go paid key" },
  { id: "ai-spend", label: "AI spending", icon: Wallet, words: "ai spending claude anthropic haiku team key share gemini cost money billing pay as you go free tier cap budget flash decision model" },
  { id: "ai-privacy", label: "AI privacy", icon: EyeOff, words: "ai privacy training train data google claude anthropic gemini free paid groq cloudflare openrouter switch off turn off private emails" },
  { id: "team", label: "Team", icon: Users, words: "team teammates leaderboard invite members" },
  { id: "reminders", label: "Notifications", icon: Bell, words: "notifications weekly report email sunday monday backup reminders alerts" },
  { id: "data", label: "Data & backup", icon: Database, words: "data backup export import excel csv json workbook download restore" },
  { id: "version", label: "App version", icon: Sparkles, words: "version update app latest" },
  { id: "danger", label: "Danger zone", icon: AlertTriangle, words: "delete account danger erase workspace" },
];
const ALIAS: Record<string, string> = { lookups: "keys", weekly: "reminders" };

export type GroupId = "you" | "email" | "find" | "keys" | "team" | "data";
type Group = { id: GroupId; label: string; icon: LucideIcon; blurb: string; sections: string[] };
export const SETTINGS_GROUPS: Group[] = [
  { id: "you", label: "You", icon: UserRound, blurb: "Name, agency, password, look", sections: ["profile", "security", "workspace"] },
  { id: "email", label: "Email & follow-ups", icon: Mail, blurb: "Gmail, daily goal, follow-up rules and words", sections: ["gmail", "coach", "followups", "weekend", "follow-templates", "first-email", "reply", "templates"] },
  { id: "find", label: "Finding creators", icon: UsersRound, blurb: "YouTube stats and scoring", sections: ["youtube", "scoring"] },
  { id: "keys", label: "Keys & AI", icon: KeyRound, blurb: "Your API keys and what the AI may spend", sections: ["keys", "ai-spend", "ai-privacy"] },
  { id: "team", label: "Team & alerts", icon: Bell, blurb: "Teammates and the weekly report", sections: ["team", "reminders"] },
  { id: "data", label: "Data & safety", icon: Database, blurb: "Excel, backup, import, version, delete", sections: ["data", "version", "danger"] },
];
const groupOf = (section: string) => SETTINGS_GROUPS.find((g) => g.sections.includes(ALIAS[section] || section))?.id;
const sectionById = new Map(SETTINGS_SECTIONS.map((s) => [s.id, s]));

/** Sections whose name or words hold every typed word ("ai cost", "hunter", "week"). */
export function searchSettings(query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9-]/g, "")).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_SECTIONS.filter((s) => { const hay = `${s.label} ${s.words}`.toLowerCase(); return words.every((w) => hay.includes(w)); }).map((s) => s.id);
}

type View = { visible: (id: string) => boolean };
const ViewCtx = createContext<View>({ visible: () => true });

/** One settings section: always mounted (edits survive), shown only when its group is open or it matches a search. */
export function Slot({ id, children }: { id: string; children: ReactNode }) {
  const { visible } = useContext(ViewCtx);
  return <div className="set-slot" data-section={id} hidden={!visible(id)}>{children}</div>;
}

/** The whole settings frame: hub (search + group tiles) on top, grouped nav on the side, sections in <main>. */
export function SettingsShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [group, setGroup] = useSessionState<GroupId>("settings.group", "you");
  const [query, setQuery] = useState("");
  const matches = useMemo(() => (query.trim() ? searchSettings(query) : null), [query]);
  const view = useMemo<View>(() => ({ visible: (id) => (matches ? matches.includes(id) : groupOf(id) === group) }), [matches, group]);
  const top = useRef<HTMLDivElement>(null);

  // A deep link opens the right group, then scrolls to the section once it's shown.
  useEffect(() => {
    const id = location.hash.slice(1);
    if (!id) return;
    const g = groupOf(id);
    if (g) { setGroup(g); setQuery(""); }
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    return () => window.clearTimeout(t);
  }, [location.hash]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (g: GroupId) => { setGroup(g); setQuery(""); requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  const jump = (id: string) => { const g = groupOf(id); if (g && !matches) setGroup(g); requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  const active = SETTINGS_GROUPS.find((g) => g.id === group) || SETTINGS_GROUPS[0];

  return <ViewCtx.Provider value={view}>
    <SettingsHub group={group} onOpen={open} query={query} setQuery={setQuery} matches={matches} onJump={jump} />
    <div className="settings-layout set-layout" ref={top}>
      <nav className="settings-nav set-nav" aria-label="Settings">
        {SETTINGS_GROUPS.map((g) => <div key={g.id} className={`set-nav-group${!matches && g.id === group ? " open" : ""}`}>
          <button type="button" className="set-nav-head" aria-expanded={!matches && g.id === group} onClick={() => open(g.id)}><g.icon size={15} aria-hidden="true" /><span>{g.label}</span><ChevronRight size={12} aria-hidden="true" /></button>
          {!matches && g.id === group && <div className="set-nav-items">{g.sections.map((id) => { const s = sectionById.get(id)!; return <a key={id} href={`#${id}`} className={id === "danger" ? "danger" : ""} onClick={(e) => { e.preventDefault(); jump(id); }}><s.icon aria-hidden="true" /> {s.label}</a>; })}</div>}
        </div>)}
      </nav>
      <main aria-label={matches ? `Settings matching “${query}”` : active.label}>
        {matches && !matches.length && <div className="set-empty" role="status"><Search size={18} aria-hidden="true" /><div><b>Nothing matches “{query.trim()}”</b><span>Try a word like goal, Gmail, weekend, Hunter, billing or backup — or pick a group above.</span></div></div>}
        {children}
      </main>
    </div>
  </ViewCtx.Provider>;
}

function SettingsHub({ group, onOpen, query, setQuery, matches, onJump }: { group: GroupId; onOpen: (g: GroupId) => void; query: string; setQuery: (q: string) => void; matches: string[] | null; onJump: (id: string) => void }) {
  const status = useGroupStatus();
  const input = useRef<HTMLInputElement>(null);
  // "/" focuses the search from anywhere on the page (not while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || (t && (t.closest("input, textarea, select, [contenteditable='true']")))) return;
      e.preventDefault(); input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return <div className="set-hub">
    <label className="set-search">
      <Search size={17} aria-hidden="true" />
      <input ref={input} type="search" value={query} onChange={(e) => setQuery(e.target.value.slice(0, 60))} placeholder="Find a setting — goal, Gmail, Hunter…" aria-label="Find a setting" onKeyDown={(e) => { if (e.key === "Enter" && matches?.length) onJump(matches[0]); if (e.key === "Escape") setQuery(""); }} />
      {query ? <button type="button" className="set-search-clear" onClick={() => { setQuery(""); input.current?.focus(); }} aria-label="Clear search"><X size={14} /></button> : <kbd aria-hidden="true">/</kbd>}
    </label>
    {matches && matches.length > 0 && <div className="set-hits" role="status" aria-live="polite"><span>{matches.length} {matches.length === 1 ? "match" : "matches"}:</span>{matches.map((id) => { const s = sectionById.get(id)!; const g = SETTINGS_GROUPS.find((x) => x.id === groupOf(id))!; return <button key={id} type="button" onClick={() => onJump(id)}><s.icon size={13} aria-hidden="true" />{s.label}<small>{g.label}</small></button>; })}</div>}
    <div className="set-tiles" role="tablist" aria-label="Settings groups">
      {SETTINGS_GROUPS.map((g) => { const st = status[g.id]; return <button key={g.id} type="button" role="tab" aria-selected={!matches && g.id === group} className={`set-tile${!matches && g.id === group ? " on" : ""}${st?.tone ? ` tone-${st.tone}` : ""}`} onClick={() => onOpen(g.id)}>
        <span className="set-tile-ico"><g.icon size={17} aria-hidden="true" /></span>
        <span className="set-tile-text"><b>{g.label}</b><small>{g.blurb}</small>{st?.line && <em>{st.line}</em>}</span>
      </button>; })}
    </div>
  </div>;
}

/** One true line per group: what's set up now, and a warning tone when something needs you. */
function useGroupStatus(): Partial<Record<GroupId, { line: string; tone?: "ok" | "warn" }>> {
  const data = useData();
  const prefs = data.profile.preferences;
  const cloud = hasSupabase && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(data.profile.id || "") && !data.demoSeeded;
  const { status } = useKeyStatus(cloud);
  const ready = readiness(status);
  const spend = readAiSpend(prefs?.ai_spend);
  // Claude leads when there's a key to use (your own, or the owner's team key).
  const claudeRow = status?.rows.find((r) => r.service === "anthropic");
  const claudeLine = usable(claudeRow) ? (claudeRow?.claude?.team && !claudeRow.keys.length ? "Claude on the team key · " : `Claude, cap $${readAiClaude(prefs?.ai_claude).monthly} · `) : "";
  const titles = readFinder(prefs?.people_finder).titles.length;
  const tpl = Object.values(prefs?.followup_templates || {}).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0);
  const weekly = prefs?.weekly_report === "off" ? "Weekly report off" : prefs?.weekly_report === "monday" ? "Weekly report Mondays 08:00" : "Weekly report Sundays 18:00";
  return {
    you: { line: data.profile.display_name ? data.profile.display_name : "Add your name", tone: data.profile.display_name ? "ok" : "warn" },
    email: { line: `${prefs?.daily_email_goal || 0} emails a day · ${tpl} follow-up template${tpl === 1 ? "" : "s"}`, tone: tpl ? "ok" : "warn" },
    find: { line: `${titles} job title${titles === 1 ? "" : "s"} ranked · YouTube refresh ${prefs?.youtube_auto ? "on" : "off"}` },
    keys: status ? { line: `${ready.done} of 4 keys · ${claudeLine}${spend.paid ? `Gemini pay as you go, cap $${spend.monthly}` : "Gemini free tier"}`, tone: ready.all ? "ok" : "warn" } : { line: spend.paid ? `Gemini pay as you go, cap $${spend.monthly}` : "Gemini free tier" },
    team: { line: weekly },
    data: { line: prefs?.weekly_backup === false ? "Weekly Excel backup off" : "Weekly Excel backup on", tone: prefs?.weekly_backup === false ? "warn" : "ok" },
  };
}
