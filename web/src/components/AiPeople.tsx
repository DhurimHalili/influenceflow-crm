import { AlertTriangle, ArrowRight, Check, ClipboardPaste, Copy, ExternalLink, Linkedin, Loader2, Mail, Sparkles, UserCheck, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useMatch } from "../contexts/MatchContext";
import { useToast } from "../contexts/ToastContext";
import { useEmailFinder } from "../hooks/useEmailFinder";
import { useSessionState } from "../hooks/useSessionState";
import { aiPrompt, GEMINI_URL, linkedinFor, matchSaved, readAiPeople, sameBrand, type AiPerson, type AiRead } from "../lib/aiPeople";
import { copyText } from "../lib/clipboard";
import type { StoredPlan } from "../lib/reachPlan";
import type { Brand, BrandContact } from "../types";
import { useCompanies } from "./CompanyLens";
import { Avatar } from "./ui";

// People for a brand, the simple way (owner, Dec 3 2026): copy the CRM's AI prompt, run it in Gemini / ChatGPT / any
// AI, paste the answer back. The CRM reads it (lib/aiPeople.ts), shows who goes where, adds them, then finds each new
// person's work email (Apollo, then Hunter — brand-match `people_email`). Nothing is looked up until you add them.

// ---- the AI card ------------------------------------------------------------------------------------------------
const GROUP: Record<AiPerson["group"], { label: string; tone: string }> = { top: { label: "Top", tone: "top" }, backup: { label: "Backup", tone: "backup" }, undecided: { label: "Undecided", tone: "undecided" } };
const ROLE_OF = { top: "lead", backup: "backup", undecided: "skip" } as const;
const FROM: Record<string, string> = { apollo: "Apollo", linkedin: "LinkedIn", both: "Apollo + LinkedIn", web: "Web" };
const AUTO_FIND = 12;

type Row = { p: AiPerson; key: string; saved?: BrandContact; fills: string[] };

/** What adding this answer would fill on someone already saved (only empty fields — nothing is overwritten). */
function fillsOf(p: AiPerson, c: BrandContact): string[] {
  const out: string[] = [];
  if (p.email && !c.email.trim()) out.push("email");
  if (p.linkedin && !c.linkedin_url.trim()) out.push("LinkedIn");
  if (p.title && !c.title.trim()) out.push("title");
  if (p.country && !(c.country || "").trim()) out.push("country");
  if (p.covers && !(c.scope || "").trim()) out.push("region");
  if (!p.masked && /^\p{Lu}[.\-*…]*$/u.test(c.last_name.trim()) && p.last) out.push("full name");
  return out;
}

export function AiPeopleCard({ brand, contacts }: { brand: Brand; contacts: BrandContact[] }) {
  const data = useData();
  const { toast } = useToast();
  const navigate = useNavigate();
  const m = useMatch();
  const emails = useEmailFinder();
  const companies = useCompanies(useMemo(() => [brand], [brand]));
  const view = companies.get(brand.id);
  const employees = view?.employees?.v ?? view?.estimate?.v ?? null;
  const prompt = useMemo(() => aiPrompt({ company: brand.name, domain: brand.domain, employees, industry: brand.brand_type, saved: contacts.map((c) => ({ name: `${c.first_name} ${c.last_name}`.trim(), title: c.title })) }), [brand.name, brand.domain, brand.brand_type, employees, contacts]);
  const [copied, setCopied] = useState(false);
  const [opened, setOpened] = useState(false);
  // The pasted answer survives a reload until it's added or cleared.
  const [text, setText] = useSessionState(`ai-answer.${brand.id}`, "");
  const read: AiRead | null = useMemo(() => (text.trim() ? readAiPeople(text, brand) : null), [text, brand]);
  const rows: Row[] = useMemo(() => (read?.people || []).map((p, i) => { const saved = matchSaved(p, contacts); return { p, key: `${i}:${p.name}`, saved, fills: saved ? fillsOf(p, saved) : [] }; }), [read, contacts]);
  const [off, setOff] = useState<Set<string>>(new Set());
  useEffect(() => { setOff(new Set()); }, [text]);
  const picked = rows.filter((r) => !off.has(r.key) && (!r.saved || r.fills.length));
  const other = read && !sameBrand(read, brand) ? read : null;
  const otherBrand = other ? data.brands.find((b) => !b.archived_at && b.id !== brand.id && sameBrand(other, b)) : undefined;
  const keysOk = !m.status || !!m.status.apollo?.configured || !!m.status.hunter?.configured;
  useEffect(() => { if (copied) { const t = window.setTimeout(() => setCopied(false), 2400); return () => window.clearTimeout(t); } }, [copied]);

  const copy = () => void copyText(prompt).then((ok) => { if (ok) setCopied(true); else toast("Couldn't copy — your browser blocked the clipboard", "error"); });
  const onPaste = (value: string) => setText(value.slice(0, 120_000));

  const add = () => {
    if (!picked.length) return;
    const at = new Date().toISOString();
    const order: Record<string, number> = { top: 0, backup: 0, undecided: 0 };
    const made: BrandContact[] = [];
    const before: { id: string; was: Partial<BrandContact> }[] = [];
    for (const { p, saved, fills } of picked) {
      const plan: StoredPlan = { role: ROLE_OF[p.group], by: "auto", why: p.why, team: "", order: order[p.group]++, at, title: p.title, ai: true, locked: false, ...(p.group === "undecided" ? { between: p.between === "backup_or_drop" ? "drop" as const : "top" as const } : {}) };
      const li = linkedinFor(p, brand.name);
      if (saved) {
        // Only what's empty is filled; a place you chose by hand stays yours.
        const patch: Partial<BrandContact> = {};
        if (fills.includes("email")) patch.email = p.email;
        if (fills.includes("LinkedIn") && li.exact) patch.linkedin_url = li.href;
        if (fills.includes("title")) patch.title = p.title;
        if (fills.includes("country")) patch.country = p.country;
        if (fills.includes("region")) patch.scope = p.covers.slice(0, 80);
        if (fills.includes("full name")) patch.last_name = p.last;
        if (saved.plan?.by !== "you") patch.plan = plan;
        before.push({ id: saved.id, was: Object.fromEntries(Object.keys(patch).map((k) => [k, saved[k as keyof BrandContact] ?? null])) as Partial<BrandContact> });
        data.updateContact(saved.id, patch);
        continue;
      }
      made.push(data.addContact({
        brand_id: brand.id, first_name: p.first, last_name: p.last, title: p.title, email: p.email, linkedin_url: li.exact ? li.href : "",
        country: p.country, scope: p.covers.slice(0, 80), pipeline_status: "new", date_contacted: null,
        notes: [p.city ? `Works in ${p.city}.` : "", p.emailSource ? `Email published at ${p.emailSource}` : ""].filter(Boolean).join("\n"), plan,
      }));
    }
    setText("");
    const n = made.length, u = before.length;
    toast(`${n ? `${n} ${n === 1 ? "person" : "people"} added` : ""}${n && u ? " · " : ""}${u ? `${u} updated` : ""}`, "success", { label: "Undo", run: () => { made.forEach((c) => data.deleteContact(c.id)); before.forEach((b) => data.updateContact(b.id, b.was)); } });
    // Their work emails next (Apollo, then Hunter) — the first few on their own, the rest from each card.
    const need = [...made.filter((c) => !c.email), ...picked.filter((r) => r.saved && !r.saved.email.trim() && !r.p.email).map((r) => r.saved!)].slice(0, AUTO_FIND).map((c) => c.id);
    if (need.length && keysOk) void emails.find(need, { quiet: true });
    requestAnimationFrame(() => document.getElementById("people-list")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
  };

  const moveTo = (b: Brand) => {
    try { sessionStorage.setItem(`if.session.ai-answer.${b.id}`, JSON.stringify(text)); } catch { /* the paste stays here */ }
    setText("");
    navigate(`/app/brands/${b.id}#people`);
  };

  const busyCount = contacts.filter((c) => emails.busy(c.id)).length;
  const groups = (["top", "backup", "undecided"] as const).map((g) => ({ g, list: rows.filter((r) => r.p.group === g) })).filter((x) => x.list.length);

  return <section className={`aix${read ? " has-answer" : ""}${contacts.length ? " has-people" : ""}`} aria-label="AI prompt">
    <div className="aix-rail">
      <span className="aix-mark" aria-hidden="true"><Sparkles size={18} /></span>
      <div className="aix-title"><strong>AI prompt</strong><small>Gemini, ChatGPT or any AI</small></div>
      <ol className="aix-steps">
        <li className={copied ? "done" : ""}><button type="button" className="aix-step primary" onClick={copy} aria-live="polite">
          <b aria-hidden="true">{copied ? <Check size={13} /> : 1}</b>{copied ? "Copied" : "Copy AI prompt"}<Copy size={14} aria-hidden="true" />
        </button></li>
        <li className={opened ? "done" : ""}><a className="aix-step" href={GEMINI_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>
          <b aria-hidden="true">{opened ? <Check size={13} /> : 2}</b>Open Gemini<ExternalLink size={13} aria-hidden="true" />
        </a></li>
        <li className={read ? "done" : ""}><label className="aix-step paste" htmlFor={`aix-in-${brand.id}`}>
          <b aria-hidden="true">{read ? <Check size={13} /> : 3}</b>Paste the answer<ClipboardPaste size={14} aria-hidden="true" />
        </label></li>
      </ol>
    </div>

    {!read && <div className={`aix-drop${text.trim() ? " bad" : ""}`}>
      <textarea id={`aix-in-${brand.id}`} value={text} onChange={(e) => onPaste(e.target.value)} rows={text.trim() ? 4 : 2} spellCheck={false} placeholder="Paste the AI's answer here" aria-describedby={text.trim() ? `aix-err-${brand.id}` : undefined} />
      {text.trim() && <p className="aix-err" id={`aix-err-${brand.id}`} role="alert"><AlertTriangle size={14} aria-hidden="true" /><span>That isn't the AI's answer. Copy its whole reply — the block that starts with {"{"} — and paste it here.</span><button type="button" className="bpl-btn ghost" onClick={() => setText("")}>Clear</button></p>}
    </div>}

    {read && <div className="aix-review">
      {other && <div className="aix-warn" role="alert"><AlertTriangle size={16} aria-hidden="true" /><span><b>This answer is for {other.company || other.domain}, not {brand.name}</b>{otherBrand ? <small>Add them where they belong, or here if it's the same company.</small> : <small>Check it's the right brand before you add them.</small>}</span>{otherBrand && <button type="button" className="bpl-btn" onClick={() => moveTo(otherBrand)}>Go to {otherBrand.name} <ArrowRight size={13} aria-hidden="true" /></button>}</div>}
      {read.noDecider && <div className="aix-warn soft" role="status"><AlertTriangle size={16} aria-hidden="true" /><span><b>No decision maker found at {read.company || brand.name}</b><small>Only support or assistant roles — they come in as Backup.</small></span></div>}
      {read.cut && <div className="aix-warn soft" role="status"><AlertTriangle size={16} aria-hidden="true" /><span><b>The answer was cut off</b><small>{rows.length} read. Ask the AI to “continue”, then paste the whole answer again.</small></span></div>}
      {groups.map(({ g, list }) => <div key={g} className={`aix-group g-${g}`}>
        <h3><span className={`aix-dot g-${g}`} aria-hidden="true" />{GROUP[g].label}<em>{list.length}</em></h3>
        <ul>{list.map((r) => {
          const on = !off.has(r.key) && (!r.saved || r.fills.length > 0);
          const li = linkedinFor(r.p, brand.name);
          const disabled = !!r.saved && !r.fills.length;
          return <li key={r.key} className={`aix-row${on ? " on" : ""}${disabled ? " same" : ""}`}>
            <label className="aix-pick">
              <input type="checkbox" checked={on} disabled={disabled} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })} aria-label={`Add ${r.p.name}`} />
              <Avatar name={r.p.name} size="sm" />
              <span className="aix-who"><b title={r.p.name}>{r.p.name}</b><small title={r.p.title}>{r.p.title || "No title"}</small></span>
            </label>
            <span className="aix-meta">
              {r.p.between && <em className="aix-tag between">{r.p.between === "top_or_backup" ? "Top or Backup?" : "Backup or delete?"}</em>}
              {r.saved ? <em className="aix-tag saved"><UserCheck size={11} aria-hidden="true" />{r.fills.length ? `Saved · adds ${r.fills.join(", ")}` : "Already saved"}</em> : null}
              {FROM[r.p.titleFrom] && <em className="aix-tag src" title="Where the title comes from">{FROM[r.p.titleFrom]}</em>}
              {r.p.email && <em className="aix-tag mail" title={r.p.emailSource}><Mail size={11} aria-hidden="true" />{r.p.email}</em>}
              <a className={`aix-li${li.exact ? "" : " search"}`} href={li.href} target="_blank" rel="noopener noreferrer" title={li.exact ? "Their LinkedIn profile" : "Search LinkedIn for them"} aria-label={`${r.p.name} on LinkedIn${li.exact ? "" : " (search)"}`}><Linkedin size={13} aria-hidden="true" /></a>
            </span>
            {r.p.why && <p className="aix-why">{r.p.why}</p>}
          </li>;
        })}</ul>
      </div>)}
      {read.dropped.length > 0 && <details className="aix-dropped"><summary>{read.dropped.length} not added</summary><ul>{read.dropped.map((d) => <li key={d}>{d}</li>)}</ul></details>}
      <div className="aix-foot">
        {!keysOk && <small className="aix-keys"><Mail size={12} aria-hidden="true" /> Add an Apollo or Hunter key to find their emails</small>}
        <button type="button" className="bpl-btn ghost" onClick={() => setText("")}><X size={14} aria-hidden="true" /> Clear</button>
        <button type="button" className="bpl-btn primary" onClick={add} disabled={!picked.length}>{picked.length ? `Add ${picked.length} ${picked.length === 1 ? "person" : "people"}` : "Nothing new to add"}</button>
      </div>
    </div>}

    {busyCount > 0 && <p className="aix-finding" role="status"><Loader2 size={14} className="spin" aria-hidden="true" />Finding {busyCount === 1 ? "1 email" : `${busyCount} emails`} — Apollo, then Hunter</p>}
  </section>;
}
