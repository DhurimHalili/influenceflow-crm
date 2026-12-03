import { ArrowDown, ArrowUp, BadgeCheck, Check, ChevronDown, CircleAlert, ClipboardPaste, Copy, Globe, GripVertical, Linkedin, Loader2, Mail, MapPin, Plus, RefreshCw, Rocket, Search, SlidersHorizontal, Sparkles, UserPlus, UsersRound, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useMatch } from "../contexts/MatchContext";
import { useSessionState } from "../hooks/useSessionState";
import { countryOfPlace } from "../lib/placeCountry";
import { useToast } from "../contexts/ToastContext";
import { keysCall } from "../lib/apiKeys";
import { brandDomain } from "../lib/match";
import { emailGuesses, groupPeople, LEVELS, linkedinSearch, MAX_TITLES, MIN_LEVEL, parsePasted, POWER_LABEL, readFinder, shownName, sizeClass, TITLE_IDEAS, type FinderPrefs, type Power, type Ranked, type SeniorityFilter } from "../lib/peopleFinder";
import { planPeople, type PlanOut, type StoredPlan } from "../lib/reachPlan";
import { useCompanies } from "./CompanyLens";
import { hasSupabase, supabase } from "../lib/supabase";
import { dateLabel } from "../lib/utils";
import type { Brand, BrandContact } from "../types";
import { Avatar, Button } from "./ui";
import { announceSearch } from "./ReachPlan";
import { splitTitle } from "../lib/titleParts";
import { looksGemini } from "../lib/geminiPeople";
import { GeminiBar, GeminiImport } from "./GeminiPeople";

// People finder (owner's rule): the titles you rank in Settings → Finding people decide who comes first at a
// brand. "Find people" asks Apollo (free) for everyone at the brand's website with those titles, ranked here
// (your #1 title, then the most senior). Add anyone to the brand's people for free — with a LinkedIn search to
// check them — and "Get email" unlocks their full name, LinkedIn profile and work email (1 Apollo credit;
// Hunter steps in when Apollo has none). Rows live in brand_people, read only when a brand profile opens.

export type PersonRow = {
  id: string; brand_id: string; source: "apollo" | "hunter" | "clay" | "web"; ext_id: string; first_name: string; middle_name?: string; last_name: string; last_hint: string; title: string;
  seniority: number; has_email: boolean; email: string; email_status: string; linkedin_url: string; location?: string; power?: string; power_why?: string; found_via?: string; evidence?: string;
  guesses?: { email: string; status: string; at: string }[]; contact_id: string | null; found_at: string; unlocked_at: string | null; unlock_via: string;
};
const COLS = "id, brand_id, source, ext_id, first_name, middle_name, last_name, last_hint, title, seniority, has_email, email, email_status, linkedin_url, location, power, power_why, found_via, evidence, guesses, contact_id, found_at, unlocked_at, unlock_via";
const VIA: Record<string, string> = { apollo: "Apollo", hunter: "Hunter", clay: "Clay", brave: "LinkedIn · Brave", gemini: "LinkedIn · Google" };
/** "Lausanne, Vaud, Switzerland" → "Switzerland" when it's a listed country (for the contact's country). */
const countryIn = (location = "") => countryOfPlace(location);
const SENIORITY: { id: SeniorityFilter; label: string; hint: string }[] = [
  { id: "all", label: "Everyone", hint: "Every level" },
  { id: "manager", label: "Manager+", hint: "Managers and up" },
  { id: "director", label: "Director+", hint: "Directors, heads, VPs, C-suite" },
  { id: "head", label: "Heads only", hint: "Heads, VPs, founders, C-suite" },
];
const STATUS_LABEL: Record<string, string> = { verified: "Verified", likely: "Likely", accept_all: "Catch-all · best guess", guessed: "Guessed", extrapolated: "Guessed", unavailable: "Unverified", invalid: "Bounces" };

// ---- the ranked list of titles (Settings and the brand panel) ------------------------------------------
export function TitleRanker({ titles, onChange, idPrefix }: { titles: string[]; onChange: (next: string[]) => void; idPrefix: string }) {
  const [typed, setTyped] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const items = useRef<(HTMLLIElement | null)[]>([]);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= titles.length || from === to) return;
    const next = [...titles];
    const [t] = next.splice(from, 1);
    next.splice(to, 0, t);
    onChange(next);
    requestAnimationFrame(() => items.current[to]?.querySelector<HTMLButtonElement>(".pf-grip")?.focus());
  };
  const add = (raw: string) => {
    const t = raw.replace(/\s+/g, " ").trim().slice(0, 60);
    if (t.length < 2 || titles.length >= MAX_TITLES || titles.some((x) => x.toLowerCase() === t.toLowerCase())) return;
    onChange([...titles, t]);
    setTyped("");
  };
  const submit = (e: FormEvent) => { e.preventDefault(); add(typed); };
  const keys = (i: number) => (e: KeyboardEvent) => {
    if (e.key === "ArrowUp" && (e.altKey || e.metaKey || e.ctrlKey)) { e.preventDefault(); move(i, i - 1); }
    if (e.key === "ArrowDown" && (e.altKey || e.metaKey || e.ctrlKey)) { e.preventDefault(); move(i, i + 1); }
  };
  const drop = (i: number) => (e: DragEvent) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); setOver(null); };
  const ideas = TITLE_IDEAS.filter((t) => !titles.some((x) => x.toLowerCase() === t.toLowerCase())).slice(0, 8);

  return <div className="pf-ranker">
    <ol className="pf-titles" aria-label="Job titles, most wanted first">
      {titles.map((t, i) => <li key={t} ref={(el) => { items.current[i] = el; }} className={`${drag === i ? "dragging" : ""}${over === i && drag !== i ? " over" : ""}`}
        draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t); }} onDragEnd={() => { setDrag(null); setOver(null); }}
        onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDrop={drop(i)}>
        <button type="button" className="pf-grip" aria-label={`${t}, number ${i + 1}. Alt + arrow keys move it.`} onKeyDown={keys(i)}><GripVertical size={14} aria-hidden="true" /></button>
        <span className={`pf-rank r${Math.min(i, 3)}`} aria-hidden="true">{i + 1}</span>
        <span className="pf-title">{t}</span>
        <span className="pf-moves">
          <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${t} up`}><ArrowUp size={13} /></button>
          <button type="button" onClick={() => move(i, i + 1)} disabled={i === titles.length - 1} aria-label={`Move ${t} down`}><ArrowDown size={13} /></button>
          <button type="button" className="pf-x" onClick={() => onChange(titles.filter((x) => x !== t))} disabled={titles.length === 1} aria-label={`Remove ${t}`}><X size={13} /></button>
        </span>
      </li>)}
    </ol>
    {titles.length < MAX_TITLES && <form className="pf-add" onSubmit={submit}>
      <label className="sr-only" htmlFor={`${idPrefix}-add`}>Add a job title</label>
      <input id={`${idPrefix}-add`} value={typed} onChange={(e) => setTyped(e.target.value.slice(0, 60))} placeholder="Add a title — e.g. Creator partnerships" autoComplete="off" />
      <Button size="sm" variant="secondary" disabled={typed.trim().length < 2}><Plus size={13} /> Add</Button>
    </form>}
    {ideas.length > 0 && titles.length < MAX_TITLES && <div className="pf-ideas" aria-label="Quick add"><small>Quick add</small>{ideas.map((t) => <button type="button" key={t} onClick={() => add(t)}><Plus size={11} aria-hidden="true" />{t}</button>)}</div>}
  </div>;
}

function SeniorityPick({ value, onChange, name }: { value: SeniorityFilter; onChange: (v: SeniorityFilter) => void; name: string }) {
  return <div className="pf-seg" role="radiogroup" aria-label="How senior">
    {SENIORITY.map((s) => <label key={s.id} className={value === s.id ? "on" : ""} title={s.hint}><input type="radio" name={name} value={s.id} checked={value === s.id} onChange={() => onChange(s.id)} />{s.label}</label>)}
  </div>;
}

/** Settings → Finding people. */
export function PeopleFinderSettings() {
  const data = useData();
  const { toast } = useToast();
  const prefs = data.profile.preferences;
  const saved = readFinder(prefs?.people_finder);
  const save = (next: FinderPrefs, msg: string) => {
    const before = prefs?.people_finder;
    data.updateProfile({ preferences: { ...prefs, people_finder: next } });
    toast(msg, "success", { label: "Undo", run: () => data.updateProfile({ preferences: { ...data.profile.preferences, people_finder: before ? readFinder(before) : readFinder(undefined) } }) });
  };
  return <section id="people" className="settings-section"><div className="settings-heading"><span><UsersRound /></span><div><h2>Finding people</h2><p>Who you want at a brand, best first. “Find people” on a brand looks for everyone with these titles and puts your #1 at the top — the most senior first inside each title.</p></div></div><div className="settings-body">
    <div className="pf-settings">
      <div className="pf-settings-main">
        <h3 className="pf-h">Job titles, in your order</h3>
        <p className="pf-sub">Drag to reorder, or use the arrows. Similar titles count too — “CMO” is Marketing, “Co-founder” is Founder, “Creator partnerships” is Influencer.</p>
        <TitleRanker titles={saved.titles} idPrefix="pf-set" onChange={(titles) => save({ ...saved, titles }, "People finder order saved")} />
      </div>
      <aside className="pf-settings-side">
        <h3 className="pf-h">How senior</h3>
        <SeniorityPick name="pf-set-sen" value={saved.seniority} onChange={(seniority) => save({ ...saved, seniority }, `Looking for ${SENIORITY.find((s) => s.id === seniority)?.hint.toLowerCase()}`)} />
        <ol className="pf-how">
          <li><b>Find</b> — free with Apollo: everyone at the brand's website with your titles.</li>
          <li><b>Add</b> — free: they join the brand's people, with a LinkedIn search to check them.</li>
          <li><b>Get email</b> — 1 Apollo credit: full name, LinkedIn profile and work email. Hunter steps in when Apollo has none.</li>
        </ol>
        <Link to="/app/settings#keys" className="text-link">Apollo key in Your API keys →</Link>
      </aside>
    </div>
  </div></section>;
}

// ---- the brand panel ------------------------------------------------------------------------------------
const cache = new Map<string, PersonRow[]>();
function useBrandPeople(brandId: string) {
  const [rows, setRows] = useState<PersonRow[] | null>(() => cache.get(brandId) ?? null);
  const [error, setError] = useState("");
  const put = useCallback((next: PersonRow[]) => { cache.set(brandId, next); setRows(next); }, [brandId]);
  useEffect(() => {
    if (!hasSupabase || cache.has(brandId)) { setRows(cache.get(brandId) ?? []); return; }
    let live = true;
    void (async () => {
      const { data, error: e } = await supabase.from("brand_people").select(COLS).eq("brand_id", brandId).order("found_at", { ascending: false }).limit(600);
      if (!live) return;
      if (e) { setError("Couldn't load the people on file — they're still there. Try again in a moment."); setRows([]); return; }
      if (data && data.length) { put(data as PersonRow[]); return; }
      // Nothing yet: an older Hunter / Clay search kept on the brand moves in once (server side).
      const r = await keysCall<{ ok: boolean; people: PersonRow[] }>({ action: "people_list", id: brandId });
      if (live) put(r.data?.people || []);
    })();
    return () => { live = false; };
  }, [brandId, put]);
  const merge = useCallback((one: PersonRow) => { const cur = cache.get(brandId) || []; put(cur.some((r) => r.id === one.id) ? cur.map((r) => (r.id === one.id ? one : r)) : [one, ...cur]); }, [brandId, put]);
  return { rows, error, put, merge };
}

type Searched = { titles: string[]; seniority: SeniorityFilter; total: number; source: string; notes: string[] };

export function PeopleFinder({ brand, contacts }: { brand: Brand; contacts: BrandContact[] }) {
  const data = useData();
  const m = useMatch();
  const { toast } = useToast();
  const prefs = readFinder(data.profile.preferences?.people_finder);
  const domain = brandDomain(brand);
  const { rows, error, put, merge } = useBrandPeople(brand.id);
  const [titles, setTitles] = useState(prefs.titles);
  const [seniority, setSeniority] = useState<SeniorityFilter>(prefs.seniority);
  useEffect(() => { setTitles(prefs.titles); setSeniority(prefs.seniority); }, [prefs.titles.join("|"), prefs.seniority]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tuning, setTuning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<{ text: string; setup?: boolean } | null>(null);
  const [last, setLast] = useState<Searched | null>(null);
  const [filter, setFilter] = useState("");
  const [emailOnly, setEmailOnly] = useState(false);
  const [deciders, setDeciders] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [unlocking, setUnlocking] = useState<Set<string>>(new Set());
  const apollo = m.status?.apollo;
  const other = !!(m.status?.hunter?.configured || m.status?.clay?.configured);
  const web = m.status?.web;
  const ready = !!apollo?.configured || other || !!web?.brave || !!web?.gemini;
  const contactOf = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);
  // A person you added from here whose country is still empty takes it from where the search found them
  // (Autopilot needs it for their working hours). Only empty fields are filled — never one you typed.
  const filled = useRef(new Set<string>());
  useEffect(() => {
    for (const p of rows || []) {
      const c = p.contact_id ? contactOf.get(p.contact_id) : undefined;
      if (!c || (c.country || "").trim() || filled.current.has(c.id)) continue;
      const country = countryIn(p.location || "");
      if (!country) continue;
      filled.current.add(c.id);
      data.updateContact(c.id, { country });
    }
  }, [rows, contactOf]); // eslint-disable-line react-hooks/exhaustive-deps
  const added = (p: PersonRow) => !!p.contact_id && contactOf.has(p.contact_id);

  const lanes = useMemo(() => {
    const min = MIN_LEVEL[seniority];
    const q = filter.trim().toLowerCase();
    const shown = (rows || []).filter((p) => p.seniority >= min && (!emailOnly || p.has_email || !!p.email) && (!q || `${p.first_name} ${p.last_name} ${p.title}`.toLowerCase().includes(q)));
    const grouped = groupPeople(shown, titles, brand.name);
    return deciders ? grouped.map((l) => ({ ...l, people: l.people.filter((p) => p.clout === "budget" || p.clout === "decides") })).filter((l) => l.people.length) : grouped;
  }, [rows, titles, seniority, filter, emailOnly, deciders, brand.name]);
  const count = lanes.reduce((n, l) => n + l.people.length, 0);
  // Company size decides who comes first: the founder / CEO at a small company, the marketing heads at a big one.
  const companies = useCompanies(useMemo(() => [brand], [brand]));
  const view = companies.get(brand.id);
  const employees = view?.employees?.v ?? view?.estimate?.v ?? null;
  // "Email these first" = the same plan the brand's People section uses (owner, Dec 2 2026: "add top contacts —
  // the top ones and the backups, ranked"): everyone found here and everyone already saved, planned together, so a
  // brand that already has its budget owners doesn't get a third one.
  const pick = useMemo(() => {
    const ranked = groupPeople((rows || []).filter((p) => p.title.trim()), titles, brand.name).flatMap((l) => l.people);
    const keyOf = (p: PersonRow) => (p.contact_id && contactOf.has(p.contact_id) ? `c:${p.contact_id}` : `p:${p.id}`);
    const byKey = new Map(ranked.map((p) => [keyOf(p), p]));
    const people = [
      ...contacts.map((c) => ({ id: `c:${c.id}`, name: `${c.first_name} ${c.last_name}`.trim(), title: c.title || "", scope: c.scope || "", status: c.pipeline_status })),
      ...ranked.filter((p) => !byKey.has(`c:${p.contact_id}`) || keyOf(p) === `p:${p.id}`).map((p) => ({ id: keyOf(p), name: shownName(p), title: p.title })),
    ].filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i);
    const plan = planPeople(people, brand.name, { employees });
    const take = (role: "lead" | "backup", max: number) => plan.filter((x) => x.role === role && byKey.has(x.id)).slice(0, max).map((x) => ({ p: byKey.get(x.id)!, plan: x }));
    return { leads: take("lead", 5), backups: take("backup", 4), size: sizeClass(employees) };
  }, [rows, titles, employees, brand.name, contacts, contactOf]);
  // What you pasted but haven't saved yet survives a reload / app update (sessionStorage, this tab only).
  const [pasteOpen, setPasteOpen] = useSessionState(`people-paste-open.${brand.id}`, false);
  const [pasteText, setPasteText] = useSessionState(`people-paste.${brand.id}`, "");
  const [pasting, setPasting] = useState(false);
  // Gemini's whole answer pasted into the same box is read as Gemini's list, not as a LinkedIn copy.
  const fromGemini = useMemo(() => looksGemini(pasteText), [pasteText]);
  const parsed = useMemo(() => (fromGemini ? [] : parsePasted(pasteText, brand.name)), [pasteText, brand.name, fromGemini]);
  const savePaste = async () => {
    if (!parsed.length || pasting) return;
    setPasting(true);
    const r = await keysCall<{ ok: boolean; people: PersonRow[]; added: number; updated: number; skipped: number; ai: boolean }>({ action: "people_paste", id: brand.id, people: parsed });
    setPasting(false);
    if (!r.data) { toast(r.error || "Couldn't save them — nothing changed. Try again.", "error"); return; }
    put(r.data.people);
    setPasteText(""); setPasteOpen(false);
    announceSearch(brand.id);
    toast(`${r.data.added} new ${r.data.added === 1 ? "person" : "people"}${r.data.updated ? ` · ${r.data.updated} updated` : ""}${r.data.skipped ? ` · ${r.data.skipped} already on file` : ""} · ranked by ${r.data.ai ? "the AI and the rules" : "the rules"}`, "success");
  };
  const keyless = !apollo?.configured && !m.status?.hunter?.configured;
  const deciderCount = useMemo(() => groupPeople(rows || [], titles, brand.name).reduce((n, l) => n + l.people.filter((p) => p.clout === "budget" || p.clout === "decides").length, 0), [rows, titles, brand.name]);
  const searchedAt = (rows || []).reduce((m0, r) => (r.found_at > m0 ? r.found_at : m0), "");
  const changed = !!last && (last.titles.join("|") !== titles.join("|") || last.seniority !== seniority);

  const search = async (override?: { titles: string[] }) => {
    if (busy) return;
    setBusy(true); setFail(null);
    const r = await keysCall<{ ok: boolean; people: PersonRow[]; total: number; source: string; titles: string[]; seniority: SeniorityFilter; notes: string[] }>({ action: "people_search", id: brand.id, titles: override?.titles || titles, seniority });
    setBusy(false);
    if (!r.data) { setFail({ text: r.error || "The search didn't answer — try again in a minute.", setup: /Settings/.test(r.error || "") }); return; }
    put(r.data.people);
    setLast({ titles: override?.titles || titles, seniority, total: r.data.total, source: r.data.source, notes: r.data.notes || [] });
    setPicked(new Set());
    void m.refreshStatus();
    announceSearch(brand.id);
    const n = r.data.people.length;
    const fromWeb = r.data.people.filter((p) => p.source === "web").length;
    toast(n ? `${n} ${n === 1 ? "person" : "people"} at ${brand.name}${r.data.source === "apollo" ? " · free with Apollo" : ""}${fromWeb ? ` · ${fromWeb} from LinkedIn` : ""}` : `No one at ${domain} with those titles yet`, n ? "success" : "info");
  };

  const addPeople = (list: PersonRow[], plans?: Map<string, StoredPlan>) => {
    const fresh = list.filter((p) => !added(p));
    if (!fresh.length) return;
    const made: { person: PersonRow; contact: BrandContact }[] = [];
    for (const p of fresh) {
      const unlocked = !!p.last_name;
      // A pasted / found title stays the job title: a place or scope after a " | " goes to Based in / Covers.
      const parts = splitTitle(p.title);
      const contact = data.addContact({
        brand_id: brand.id, first_name: p.first_name, last_name: p.last_name || (p.last_hint ? `${p.last_hint.charAt(0).toUpperCase()}.` : ""), title: parts.title || p.title, email: p.email, scope: parts.scope,
        linkedin_url: p.linkedin_url || linkedinSearch(p, brand.name), country: countryIn(p.location) || parts.country, pipeline_status: "new", date_contacted: null, ...(plans?.get(p.id) ? { plan: { ...plans.get(p.id)!, title: parts.title || p.title } } : {}),
        notes: `Found with ${VIA[p.found_via || p.source] || "a search"} · ${p.title || "role not listed"}${p.power ? ` · ${POWER_LABEL[p.power as Power] || ""}` : ""}${p.location ? ` · ${p.location}` : ""}.${p.email ? "" : unlocked ? "" : " The LinkedIn link is a search until you press Get email."}`,
      });
      made.push({ person: p, contact });
      merge({ ...p, contact_id: contact.id });
      void keysCall({ action: "people_mark", person: p.id, contact: contact.id });
    }
    setPicked(new Set());
    const leadsIn = plans ? made.filter((x) => plans.get(x.person.id)?.role === "lead").length : 0;
    toast(plans ? `${made.length} added to ${brand.name}: ${leadsIn} budget owner${leadsIn === 1 ? "" : "s"} and ${made.length - leadsIn} plan B, in order — see People below` : made.length === 1 ? `${shownName(made[0].person)} added to ${brand.name}'s people` : `${made.length} people added to ${brand.name}`, "success", {
      label: "Undo", run: () => { for (const x of made) { data.deleteContact(x.contact.id); merge({ ...x.person, contact_id: null }); void keysCall({ action: "people_mark", person: x.person.id, contact: null }); } },
    });
  };

  // One tap: the budget owners and Plan B from "Email these first", saved in that order with their roles.
  const addTop = () => {
    const at = new Date().toISOString();
    const rows2 = [...pick.leads, ...pick.backups].filter((x) => !added(x.p));
    const plans = new Map<string, StoredPlan>(rows2.map((x, i) => [x.p.id, { role: x.plan.role, by: "auto", why: x.plan.why, team: x.plan.team, order: i, at, title: x.p.title, ai: false, locked: false }]));
    addPeople(rows2.map((x) => x.p), plans);
  };

  const unlock = async (p: PersonRow) => {
    if (unlocking.has(p.id)) return;
    setUnlocking((s) => new Set(s).add(p.id));
    const r = await keysCall<{ ok: boolean; person: PersonRow; notes?: string[] }>({ action: "people_unlock", person: p.id });
    setUnlocking((s) => { const n = new Set(s); n.delete(p.id); return n; });
    if (!r.data) { toast(r.error || "Couldn't get the email — no credit was used. Try again in a minute.", "error"); if (/Nothing unlocked/.test(r.error || "")) merge({ ...p, unlocked_at: p.unlocked_at || new Date().toISOString() }); return; }
    const q = r.data.person;
    merge(q);
    void m.refreshStatus();
    const c = q.contact_id ? contactOf.get(q.contact_id) : undefined;
    if (c) data.updateContact(c.id, { ...(q.last_name ? { last_name: q.last_name } : {}), ...(q.email ? { email: q.email } : {}), ...(q.linkedin_url ? { linkedin_url: q.linkedin_url } : {}), ...(q.title ? { title: q.title } : {}) });
    toast(q.email ? `${shownName(q)} · ${q.email}${q.email_status === "accept_all" ? " (catch-all server — a best guess)" : q.unlock_via === "guess" ? " · checked with Hunter" : ""}` : `${shownName(q)} — no work email found${r.data.notes?.length ? ` (${r.data.notes.join("; ")})` : ""}. Try LinkedIn or Apollo from their row.`, q.email ? "success" : "info");
  };

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickedRows = (rows || []).filter((p) => picked.has(p.id) && !added(p));

  const noSearch = !domain || (!!m.status && !ready);


  return <div className="pf-panel">
    <Head brand={brand} meta={searchedAt ? `${rows?.length || 0} on file · searched ${dateLabel(searchedAt)}` : ""}>
      <button type="button" className={`pf-tune${pasteOpen ? " on" : ""}`} onClick={() => setPasteOpen(!pasteOpen)} aria-expanded={pasteOpen} aria-controls={`pf-paste-${brand.id}`}><ClipboardPaste size={14} aria-hidden="true" /> Paste people</button>
      {!noSearch && <button type="button" className={`pf-tune${tuning ? " on" : ""}`} onClick={() => setTuning(!tuning)} aria-expanded={tuning} aria-controls={`pf-tune-${brand.id}`}><SlidersHorizontal size={14} aria-hidden="true" /> Titles</button>}
      {!noSearch && <Button size="sm" variant={rows?.length ? "secondary" : "primary"} loading={busy} onClick={() => void search()}>{rows?.length ? <><RefreshCw size={13} /> Search again</> : <><Search size={13} /> Find people</>}</Button>}
    </Head>

    {pasteOpen && <div id={`pf-paste-${brand.id}`} className="pf-paste">
      <GeminiBar brand={brand} contacts={contacts} titles={titles} employees={employees} pasted={pasteText} gemini={fromGemini} />
      <label htmlFor={`pf-paste-box-${brand.id}`}><b>Paste the people you copied</b><small>Gemini's whole answer, or a list from LinkedIn (company page → People, or a people search) or Apollo — as much as you like. Names, titles and places are read; buttons and “2nd · Connect” lines are skipped. Works without any keys.</small></label>
      <textarea id={`pf-paste-box-${brand.id}`} value={pasteText} onChange={(e) => setPasteText(e.target.value.slice(0, 200_000))} rows={7} placeholder={"Jane Doe\nHead of Influencer Marketing at " + brand.name + "\nLausanne, Switzerland\n…"} spellCheck={false} />
      {fromGemini ? <GeminiImport brand={brand} contacts={contacts} employees={employees} text={pasteText} onDone={() => { setPasteText(""); setPasteOpen(false); }} onCancel={() => setPasteText("")} /> : <><div className="pf-paste-foot">
        <span aria-live="polite">{pasteText.trim() ? (parsed.length ? <><b>{parsed.length}</b> {parsed.length === 1 ? "person" : "people"} found{parsed.filter((x) => x.title).length < parsed.length ? ` · ${parsed.length - parsed.filter((x) => x.title).length} without a title` : ""}</> : "No names found yet — copy the list itself, not the page header") : "Nothing pasted yet"}</span>
        <Button size="sm" variant="ghost" onClick={() => { setPasteOpen(false); setPasteText(""); }}>Cancel</Button>
        <Button size="sm" loading={pasting} disabled={!parsed.length} onClick={() => void savePaste()}><UserPlus size={13} /> Add {parsed.length || ""} and rank them</Button>
      </div>
      {parsed.length > 0 && <ul className="pf-paste-preview" aria-label="What was read">{parsed.slice(0, 8).map((x) => <li key={x.name}><b>{x.name}</b><span>{x.title || "no title"}{x.location ? ` · ${x.location}` : ""}</span></li>)}{parsed.length > 8 && <li className="more">and {parsed.length - 8} more</li>}</ul>}</>}
    </div>}

    {noSearch && <div className="pf-connect"><span className="pf-connect-ico" aria-hidden="true">{domain ? <Rocket size={18} /> : <Search size={18} />}</span><div><b>{domain ? `Search ${brand.name} by job title` : "Add their website to search"}</b><p>{domain ? "Add an Apollo key (searching is free), a Brave Search key (public LinkedIn profiles, ~1,000 free searches a month) or a Gemini key (Google Search). Until then, paste the people you copy from LinkedIn or Apollo — they're ranked the same way." : "People are searched by the company's own website, never by name. Meanwhile, paste the people you copy from LinkedIn or Apollo."}</p></div>{domain ? <Link className="btn btn-secondary btn-sm" to="/app/settings#keys">Add a key</Link> : null}</div>}

    {!noSearch && <div className="pf-looking" aria-label="Looking for">
      {titles.map((t, i) => <span key={t} className={`pf-chip r${Math.min(i, 3)}`}><b>{i + 1}</b>{t}</span>)}
      <span className="pf-chip sen">{SENIORITY.find((s) => s.id === seniority)?.label}</span>
    </div>}

    {tuning && <div id={`pf-tune-${brand.id}`} className="pf-tune-box">
      <TitleRanker titles={titles} idPrefix={`pf-${brand.id}`} onChange={setTitles} />
      <div className="pf-tune-foot">
        <SeniorityPick name={`pf-sen-${brand.id}`} value={seniority} onChange={setSeniority} />
        <span className="pf-tune-actions">
          {(titles.join("|") !== prefs.titles.join("|") || seniority !== prefs.seniority) && <button type="button" className="text-link" onClick={() => { data.updateProfile({ preferences: { ...data.profile.preferences, people_finder: { titles, seniority } } }); toast("Saved as your default for every brand"); }}>Save as my default</button>}
          <Button size="sm" loading={busy} onClick={() => { setTuning(false); void search(); }}><Search size={13} /> Search with these</Button>
        </span>
      </div>
    </div>}

    {fail && <div className="pf-fail" role="alert"><CircleAlert size={15} aria-hidden="true" /><span>{fail.text}</span>{fail.setup ? <Link to="/app/settings#keys" className="text-link">Open Your API keys</Link> : <button type="button" className="text-link" onClick={() => void search()}>Try again</button>}</div>}
    {error && <p className="pf-fail" role="alert"><CircleAlert size={15} aria-hidden="true" /><span>{error}</span></p>}
    {last?.notes.length ? <p className="pf-note"><CircleAlert size={13} aria-hidden="true" />{last.notes.join(" · ")}{last.source === "hunter+clay" ? " — searched Hunter and Clay instead." : ""}</p> : null}
    {changed && rows?.length ? <p className="pf-note"><RefreshCw size={13} aria-hidden="true" />The list is ranked by your new order. <button type="button" className="text-link" onClick={() => void search()}>Search again</button> to find people with the new titles too.</p> : null}

    {rows === null ? <div className="pf-skel" aria-busy="true" aria-label="Loading people">{[0, 1, 2].map((i) => <i key={i} />)}</div>
      : !rows.length ? (busy ? <div className="pf-skel" aria-busy="true" aria-label="Searching">{[0, 1, 2].map((i) => <i key={i} />)}</div>
        : last ? <div className="pf-empty"><UsersRound size={18} aria-hidden="true" /><div><b>No one at {domain} with those titles{seniority !== "all" ? " at that level" : ""}.</b><p>Apollo doesn't know everyone — try more titles, or everyone in marketing and leadership.</p><span className="pf-empty-actions"><Button size="sm" variant="secondary" onClick={() => void search({ titles: TITLE_IDEAS })}><Sparkles size={13} /> Try broader titles</Button>{seniority !== "all" && <Button size="sm" variant="ghost" onClick={() => setSeniority("all")}>Every level</Button>}</span></div></div>
          : noSearch ? null : <div className="pf-empty first"><BadgeCheck size={18} aria-hidden="true" /><div><b>Who decides on creator deals at {brand.name}?</b><p>Find everyone with your titles — {titles.slice(0, 3).join(", ")}{titles.length > 3 ? "…" : ""} — best first.{apollo?.configured ? " Free with Apollo." : ""} Or paste the people you copied from LinkedIn / Apollo.</p></div></div>)
        : <>
          {(pick.leads.length > 0 || pick.backups.length > 0) && <Shortlist pick={pick} brand={brand} added={added} onAdd={(p) => addPeople([p])} onAddTop={addTop} unlocking={unlocking} onUnlock={(p) => void unlock(p)} keyless={keyless} employees={employees} />}
          <div className="pf-tools">
            <label className="pf-search"><Search size={13} aria-hidden="true" /><span className="sr-only">Filter people</span><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${rows.length} people`} /></label>
            <label className={`pf-toggle${deciders ? " on" : ""}`} title="Only people who hold the budget or decide on creators — no assistants or roles outside marketing"><input type="checkbox" checked={deciders} onChange={(e) => setDeciders(e.target.checked)} /><BadgeCheck size={12} aria-hidden="true" /> Decision makers{deciderCount ? ` · ${deciderCount}` : ""}</label>
            <label className={`pf-toggle${emailOnly ? " on" : ""}`}><input type="checkbox" checked={emailOnly} onChange={(e) => setEmailOnly(e.target.checked)} /><Mail size={12} aria-hidden="true" /> Has an email</label>
            <SeniorityPick name={`pf-flt-${brand.id}`} value={seniority} onChange={setSeniority} />
          </div>
          {pickedRows.length > 0 && <div className="pf-bulk" role="status"><span><b>{pickedRows.length}</b> selected</span><Button size="sm" onClick={() => addPeople(pickedRows)}><UserPlus size={13} /> Add {pickedRows.length} to {brand.name}</Button><button type="button" className="text-link" onClick={() => setPicked(new Set())}>Clear</button></div>}
          {!count && <p className="pf-note">Nobody matches that filter — {rows.length} on file in all.</p>}
          {rows.some((p) => !p.last_name && p.last_hint) && <p className="pf-hint">Apollo's free search shows first names and an initial — <b>Get email</b> brings the full name, LinkedIn profile and work email.</p>}
          {rows.some((p) => p.source === "web" && !p.email) && <p className="pf-hint with-icon"><Globe size={12} aria-hidden="true" /><span>People from LinkedIn come without an email. <b>Get email</b> asks Apollo, then Hunter, then checks the brand's own address pattern (first.last@…) with Hunter — or look them up yourself from their row.</span></p>}
          <div className="pf-lanes">{lanes.map((lane) => {
            const all = open.has(lane.rank) || lane.people.length <= 6 || !!filter;
            const list = all ? lane.people : lane.people.slice(0, 5);
            const fresh = lane.people.filter((p) => !added(p));
            return <section key={lane.rank} className={`pf-lane r${Math.min(lane.rank, 3)}${lane.rank >= titles.length ? " other" : ""}`} aria-label={lane.label}>
              <header>
                <span className="pf-lane-name">{lane.rank < titles.length ? <b className="pf-lane-n">{lane.rank + 1}</b> : null}{lane.label}<small>{lane.people.length}</small></span>
                {fresh.length > 1 && <button type="button" className="text-link" onClick={() => setPicked((s) => { const n = new Set(s); const every = fresh.every((p) => n.has(p.id)); for (const p of fresh) if (every) n.delete(p.id); else n.add(p.id); return n; })}>{fresh.every((p) => picked.has(p.id)) ? "Unselect all" : `Select all ${fresh.length}`}</button>}
              </header>
              <ul>{list.map((p) => <PersonLine key={p.id} p={p} brand={brand} added={added(p)} picked={picked.has(p.id)} onPick={() => toggle(p.id)} onAdd={() => addPeople([p])} unlocking={unlocking.has(p.id)} onUnlock={() => void unlock(p)} keyless={keyless} />)}</ul>
              {!all && <button type="button" className="pf-more" onClick={() => setOpen((s) => new Set(s).add(lane.rank))}><ChevronDown size={14} aria-hidden="true" /> Show all {lane.people.length}</button>}
            </section>;
          })}</div>
        </>}

    <p className="pf-foot">{busy ? <Loader2 size={11} className="spin" aria-hidden="true" /> : <BadgeCheck size={11} aria-hidden="true" />}
      {apollo?.configured ? <>Searching is free with Apollo · Get email = 1 credit{apollo.used ? ` · ${apollo.used} used this month` : ""}{m.status?.hunter?.configured ? " · Hunter steps in when Apollo has no email" : ""}{apollo.paused ? " · Apollo is paused after an error" : ""}</> : other ? <>Searching Hunter and Clay (credits apply) · <Link to="/app/settings#keys">add Apollo to search for free</Link></> : null}
      {web?.brave ? " · LinkedIn profiles via Brave Search" : web?.gemini ? " · LinkedIn profiles via Google Search (Gemini)" : ""}
    </p>
  </div>;
}

function Head({ brand, meta, children }: { brand: Brand; meta?: string; children?: ReactNode }) {
  return <div className="pf-head">
    <span className="pf-head-ico" aria-hidden="true"><UsersRound size={16} /></span>
    <div className="pf-head-txt"><b>People at {brand.name}</b><small>{meta || "Ranked by the titles you set in Settings → Finding people"}</small></div>
    {children && <div className="pf-head-actions">{children}</div>}
  </div>;
}

function Level({ n }: { n: number }) {
  return n >= 2 ? <span className={`pf-level l${n}`}>{LEVELS[n]}</span> : null;
}

/** Who they are for a creator deal: holds the budget / decides / runs it / passes you on / not their area. */
function Clout({ p }: { p: { clout: Power; power_why?: string; cloutWhy?: string } }) {
  if (p.clout === "other") {
    // Someone at another company (their title or their own profile says so) — say it, so nobody emails them by mistake.
    const why = p.cloutWhy || p.power_why || "";
    const away = /^(Works at (.+?), not |Their profile says (.+?), not )/.exec(why);
    return away ? <span className="pf-clout c-away" title={why}>At {(away[2] || away[3]).slice(0, 40)}</span> : null;
  }
  return <span className={`pf-clout c-${p.clout}`} title={p.cloutWhy || p.power_why || POWER_LABEL[p.clout]}>{p.clout === "budget" && <BadgeCheck size={10} aria-hidden="true" />}{POWER_LABEL[p.clout]}</span>;
}

/** An address that wraps at its natural points (after "@" and dots), never in the middle of a name. */
const breakable = (email: string) => email.split(/(?<=[@.])/).flatMap((part, i) => (i ? [<wbr key={i} />, part] : [part]));

/** Where they are and where they were found. */
function Where({ p }: { p: PersonRow }) {
  const via = VIA[p.found_via || p.source];
  if (!p.location && !via) return null;
  return <span className="pf-where">{p.location && <span><MapPin size={10} aria-hidden="true" />{p.location}</span>}{via && <span className="pf-via" title={p.evidence || undefined}>{via}</span>}</span>;
}

/** No email (yet): the addresses already checked, and where to look yourself. */
function FindYourself({ p, brand, keyless }: { p: PersonRow; brand: Brand; keyless?: boolean }) {
  const { toast } = useToast();
  const name = [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(" ") || shownName(p);
  const tried = (p.guesses || []).filter((g) => g.status !== "valid");
  // No keys: the likely addresses (common company patterns, middle names tried) to copy and check yourself.
  const likely = keyless && p.last_name ? emailGuesses({ first: p.first_name, middle: (p.middle_name || "").split(/\s+/).filter(Boolean), last: p.last_name }, brandDomain(brand), "", 3) : [];
  const google = `https://www.google.com/search?q=${encodeURIComponent(`"${name}" "${brand.name}" email`)}`;
  const apollo = `https://app.apollo.io/#/people?qKeywords=${encodeURIComponent(`${name} ${brand.name}`)}`;
  return <span className="pf-self">
    {likely.length > 0 && <span className="pf-likely" aria-label="Likely addresses">{likely.map((e) => <button type="button" key={e} title="Copy — then check it in Hunter's Email Verifier" aria-label={`Copy ${e}`} onClick={() => void navigator.clipboard?.writeText(e).then(() => toast(`${e} copied — check it before you write`), () => toast("Couldn't copy", "error"))}><span>{breakable(e)}</span><Copy size={10} aria-hidden="true" /></button>)}<a href="https://hunter.io/email-verifier" target="_blank" rel="noopener noreferrer">Verify</a></span>}
    {tried.length > 0 && <small className="pf-tried" title={tried.map((g) => `${g.email} — ${g.status === "invalid" ? "no such inbox" : g.status === "accept_all" ? "catch-all" : "no answer"}`).join("\n")}>{tried.length} address{tried.length === 1 ? "" : "es"} checked · none real</small>}
    <a href={apollo} target="_blank" rel="noopener noreferrer" title="Look them up in Apollo">Apollo</a>
    <a href={google} target="_blank" rel="noopener noreferrer" title="Search the web for their email">Google</a>
    <button type="button" onClick={() => void navigator.clipboard?.writeText(`${name} ${brand.name}`).then(() => toast("Name and company copied"), () => toast("Couldn't copy", "error"))} title="Copy name and company"><Copy size={11} aria-hidden="true" /> Copy</button>
  </span>;
}

function EmailBit({ p }: { p: PersonRow }) {
  const { toast } = useToast();
  if (!p.email) return null;
  const copy = () => { void navigator.clipboard?.writeText(p.email).then(() => toast("Email copied"), () => toast("Couldn't copy — select it instead", "error")); };
  return <span className="pf-email"><a href={`mailto:${p.email}`}>{breakable(p.email)}</a>{p.email_status && <small className={`pf-st ${p.email_status === "verified" ? "ok" : ""}`}>{STATUS_LABEL[p.email_status] || p.email_status}</small>}<button type="button" onClick={copy} aria-label={`Copy ${p.email}`} title="Copy"><Copy size={12} /></button></span>;
}

function Actions({ p, brand, added, onAdd, unlocking, onUnlock, keyless }: { p: PersonRow; brand: Brand; added: boolean; onAdd: () => void; unlocking: boolean; onUnlock: () => void; keyless?: boolean }) {
  const li = p.linkedin_url || linkedinSearch(p, brand.name);
  return <span className="pf-acts">
    <a className={`pf-li${p.linkedin_url ? " exact" : ""}`} href={li} target="_blank" rel="noopener noreferrer" aria-label={p.linkedin_url ? `${shownName(p)}'s LinkedIn profile` : `Look up ${shownName(p)} on LinkedIn`} title={p.linkedin_url ? "LinkedIn profile" : "Check them on LinkedIn (search)"}><Linkedin size={14} /></a>
    {!added ? <Button size="sm" variant="secondary" onClick={onAdd} aria-label={`Add ${shownName(p)} to ${brand.name}'s people`}><Plus size={12} /><span className="pf-btn-txt"> Add</span></Button>
      : p.email ? <span className="pf-in"><Check size={12} aria-hidden="true" /> In CRM</span>
        : p.unlocked_at && !p.email ? <span className="pf-in muted" title="Apollo, Hunter and the address checks found no work email — look them up yourself">No email found</span>
          : keyless ? <span className="pf-in muted" title="Add an Apollo or Hunter key to look emails up — or copy a likely address below">In CRM</span>
          : <Button size="sm" onClick={onUnlock} loading={unlocking} title="Full name, LinkedIn profile and work email — 1 Apollo credit (none if nothing is found)" aria-label={`Get ${shownName(p)}'s email — 1 credit`}><Mail size={12} /> Get<span className="pf-btn-txt"> email</span></Button>}
  </span>;
}

type Pick = { leads: { p: Ranked<PersonRow>; plan: PlanOut }[]; backups: { p: Ranked<PersonRow>; plan: PlanOut }[]; size: ReturnType<typeof sizeClass> };
/** "Email these first": the budget owners, best first, then Plan B — the same plan as the brand's People section. */
function Shortlist({ pick, brand, added, onAdd, onAddTop, unlocking, onUnlock, keyless, employees }: { pick: Pick; brand: Brand; added: (p: PersonRow) => boolean; onAdd: (p: PersonRow) => void; onAddTop: () => void; unlocking: Set<string>; onUnlock: (p: PersonRow) => void; keyless: boolean; employees: number | null }) {
  const line = ({ p, plan }: Pick["leads"][number], i: number, backup: boolean) => <li key={p.id} className={`pf-sl-row${added(p) ? " added" : ""}`}>
    <span className={`pf-sl-n${backup ? " reg" : ""}`} aria-hidden="true">{i + 1}</span>
    <Avatar name={shownName(p)} size="sm" />
    <span className="pf-who">
      <strong>{shownName(p)}</strong>
      <small>{p.title || "Role not listed"} <Clout p={p} /></small>
      <em className="pf-why">{plan.why}</em>
      <Where p={p} />
      <EmailBit p={p} />
      {!p.email && (p.unlocked_at || keyless) && <FindYourself p={p} brand={brand} keyless={keyless} />}
    </span>
    <Actions p={p} brand={brand} added={added(p)} onAdd={() => onAdd(p)} unlocking={unlocking.has(p.id)} onUnlock={() => onUnlock(p)} keyless={keyless} />
  </li>;
  const sizeNote = pick.size === "small" ? `Small company${employees ? ` (~${employees.toLocaleString("en-US")} people)` : ""} — the founder / CEO usually decides` : pick.size === "big" ? `Big company${employees ? ` (~${employees.toLocaleString("en-US")} people)` : ""} — the creator, social or marketing heads decide; the CMO and CEO come later` : "";
  const fresh = [...pick.leads, ...pick.backups].filter((x) => !added(x.p));
  return <section className="pf-sl" aria-label="Who to email first">
    <header>
      <span className="pf-sl-ico" aria-hidden="true"><BadgeCheck size={14} /></span>
      <div><b>Email these first</b><small>{sizeNote || "Who holds the creator budget, then who's next in line — no assistants, no roles outside marketing"}</small></div>
      {fresh.length > 0 ? <Button size="sm" onClick={onAddTop} title="Saves them to this brand with their role and order — Budget owners first, then Plan B" aria-label={`Add the top ${fresh.length} to ${brand.name}, ranked`}><UserPlus size={13} /> Add top {fresh.length}</Button>
        : <span className="pf-in"><Check size={12} aria-hidden="true" /> All in the CRM</span>}
    </header>
    {pick.leads.length ? <>
      <h4 className="pf-sl-sub">Budget owners</h4>
      <ol>{pick.leads.map((x, i) => line(x, i, false))}</ol>
    </> : <p className="pf-note">No budget owner found yet — Plan B below is your best way in.</p>}
    {pick.backups.length > 0 && <>
      <h4 className="pf-sl-sub">Plan B · if they go quiet</h4>
      <ol className="reg">{pick.backups.map((x, i) => line(x, pick.leads.length + i, true))}</ol>
    </>}
  </section>;
}

function PersonLine({ p, brand, added, picked, onPick, onAdd, unlocking, onUnlock, keyless }: { p: Ranked<PersonRow>; brand: Brand; added: boolean; picked: boolean; onPick: () => void; onAdd: () => void; unlocking: boolean; onUnlock: () => void; keyless: boolean }) {
  return <li className={`pf-person${added ? " added" : ""}${picked ? " picked" : ""}`}>
    {added ? <span className="pf-check done" aria-hidden="true"><Check size={12} /></span> : <label className="pf-check"><input type="checkbox" checked={picked} onChange={onPick} aria-label={`Select ${shownName(p)}`} /><span aria-hidden="true" /></label>}
    <Avatar name={shownName(p)} size="sm" />
    <span className="pf-who">
      <strong title={!p.last_name && p.last_hint ? "The full name comes with Get email" : undefined}>{shownName(p)}</strong>
      <small>{p.title || "Role not listed"} <Level n={p.level} /> <Clout p={p} />{!p.email && (p.has_email ? <span className="pf-has" title="Apollo has a work email on file for them"><Mail size={10} aria-hidden="true" /> email on file</span> : <span className="pf-has no">no email known</span>)}</small>
      <Where p={p} />
      <EmailBit p={p} />
      {!p.email && (p.unlocked_at || keyless) && <FindYourself p={p} brand={brand} keyless={keyless} />}
    </span>
    <Actions p={p} brand={brand} added={added} onAdd={onAdd} unlocking={unlocking} onUnlock={onUnlock} keyless={keyless} />
  </li>;
}

