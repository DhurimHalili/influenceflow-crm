import { AlertTriangle, ArrowRight, Check, ClipboardPaste, Copy, ExternalLink, Hand, Linkedin, Loader2, Mail, MessageSquareText, Plus, RefreshCw, Sparkles, Trash2, UserCheck, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useMatch } from "../contexts/MatchContext";
import { useToast } from "../contexts/ToastContext";
import { useEmailFinder } from "../hooks/useEmailFinder";
import { useSessionState } from "../hooks/useSessionState";
import { aiPrompt, GEMINI_URL, linkedinFor, listAgain, looksProse, readAiPeople, sameBrand, type AiPerson, type AiRead } from "../lib/aiPeople";
import { isAiPerson, planSync, type SyncRow } from "../lib/aiSync";
import { copyText } from "../lib/clipboard";
import type { Brand, BrandContact } from "../types";
import { useCompanies } from "./CompanyLens";
import { AiFoundTag } from "./AiFoundTag";
import { Avatar } from "./ui";

// People for a brand, the simple way (owner, Dec 3 2026): copy the CRM's AI prompt, run it in Gemini / ChatGPT / any
// AI, paste the answer back. The CRM reads it (lib/aiPeople.ts), shows who goes where, adds them, then finds each new
// person's work email (Apollo, then Hunter — brand-match `people_email`). Nothing is looked up until you add them.

// ---- the AI card ------------------------------------------------------------------------------------------------
// Each pasted answer is the brand's whole list (lib/aiSync.ts): the AI's people it keeps are updated in place (emails
// and your own edits stay), the ones it leaves out are removed, new ones come in. People you added by hand are never
// touched. The review shows all of it before anything changes; one Undo puts it all back.
const GROUP: Record<AiPerson["group"], { label: string; tone: string }> = { top: { label: "Top", tone: "top" }, backup: { label: "Backup", tone: "backup" }, undecided: { label: "Undecided", tone: "undecided" } };
const FROM: Record<string, string> = { apollo: "Apollo", linkedin: "LinkedIn", both: "Apollo + LinkedIn", web: "Web" };
const AUTO_FIND = 12;
const KEPT: Record<string, string> = { title: "title", country: "country", region: "region", LinkedIn: "LinkedIn", name: "name", email: "email", "your place": "place" };
/** A brand person who wrote back: the conversation is real, so an answer never removes them unless you tick them. */
const ANSWERED = new Set(["replied", "interested", "negotiating", "signed"]);
const low = (s: string | undefined | null) => String(s || "").trim().toLowerCase();
/** "October 2026", "Dec 3" never break across lines in the AI's reasons. */
const glueDates = (s: string) => s.replace(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? (\d{1,4})\b/g, "$1\u00a0$2");

type Row = SyncRow & { key: string };
/** A visible change (the rest — the AI's order inside a group, its note — is saved quietly with them). */
const loud = (r: SyncRow) => r.kind === "new" || (r.kind === "update" && r.changes.length > 0);
/** "Add 2 · update 1 · remove 3" — what the button does, in the order you'd read it. */
function applyLabel(n: number, u: number, r: number, quiet: number): string {
  const parts = [n ? `add ${n}` : "", u ? `update ${u}` : "", r ? `remove ${r}` : ""].filter(Boolean);
  if (parts.length === 1 && n) return `Add ${n} ${n === 1 ? "person" : "people"}`;
  if (parts.length === 1 && r) return `Remove ${r} ${r === 1 ? "person" : "people"}`;
  const t = parts.join(" · ");
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : quiet ? "Save the new order" : "Nothing to change";
}
/** Who found them, as it will be saved: the answer's word for a new person, the first answer's for a saved one. */
const gotOfRow = (r: SyncRow) => (r.kind === "new" ? r.plan.got : r.kind === "update" ? r.patch.plan?.got ?? r.c.plan?.got : r.kind === "same" ? r.c.plan?.got : undefined);
/** Found by the AI's own search with no page to show it: not ticked until you check them. */
const unproven = (r: SyncRow) => r.kind === "new" && r.plan.got?.found === "search" && !r.plan.got.seen;
const listWords = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function AiPeopleCard({ brand, contacts }: { brand: Brand; contacts: BrandContact[] }) {
  const data = useData();
  const { toast } = useToast();
  const navigate = useNavigate();
  const m = useMatch();
  const emails = useEmailFinder();
  const companies = useCompanies(useMemo(() => [brand], [brand]));
  const view = companies.get(brand.id);
  const employees = view?.employees?.v ?? view?.estimate?.v ?? null;
  const prompt = useMemo(() => aiPrompt({ company: brand.name, domain: brand.domain, employees, industry: brand.brand_type, saved: contacts.map((c) => ({ name: `${c.first_name} ${c.last_name}`.trim(), title: c.title, email: !!c.email.trim(), mine: !isAiPerson(c), found: c.plan?.got?.found === "search" })) }), [brand.name, brand.domain, brand.brand_type, employees, contacts]);
  const [copied, setCopied] = useState(false);
  const [opened, setOpened] = useState(false);
  // The pasted answer survives a reload until it's applied or cleared.
  const [text, setText] = useSessionState(`ai-answer.${brand.id}`, "");
  const read: AiRead | null = useMemo(() => (text.trim() ? readAiPeople(text, brand) : null), [text, brand]);
  const other = read && !sameBrand(read, brand) ? read : null;
  const otherBrand = other ? data.brands.find((b) => !b.archived_at && b.id !== brand.id && sameBrand(other, b)) : undefined;
  // Addresses you've written with at this brand: those people are kept unless you tick them.
  const mail = useMemo(() => (data.emailEvents || []).filter((e) => e.entity_type === "brand" && e.entity_id === brand.id), [data.emailEvents, brand.id]);
  const wrote = useMemo(() => new Set(mail.map((e) => low(e.counterpart))), [mail]);
  const heard = useMemo(() => new Set(mail.filter((e) => e.direction === "in").map((e) => low(e.counterpart))), [mail]);
  const emailed = useCallback((c: BrandContact) => c.pipeline_status !== "new" || !!c.date_contacted || (!!c.email.trim() && wrote.has(low(c.email))), [wrote]);
  const answered = useCallback((c: BrandContact) => ANSWERED.has(c.pipeline_status) || (!!c.email.trim() && heard.has(low(c.email))), [heard]);
  const sync = useMemo(() => (read ? planSync(read, contacts, { brandName: brand.name, otherCompany: !!other, emailed, answered }) : null), [read, contacts, brand.name, other, emailed, answered]);
  // The AI answered in words (an analysis, "should I update the list?"): nothing to read — send it the reply that gets the list.
  const prose = !read && !!text.trim() && looksProse(text, brand);
  const [askCopied, setAskCopied] = useState(false);
  useEffect(() => { if (askCopied) { const t = window.setTimeout(() => setAskCopied(false), 2400); return () => window.clearTimeout(t); } }, [askCopied]);
  const copyAsk = () => void copyText(listAgain(brand.name)).then((ok) => { if (ok) setAskCopied(true); else toast("Couldn't copy — your browser blocked the clipboard", "error"); });
  const rows: Row[] = useMemo(() => (sync?.rows || []).map((r, i) => ({ ...r, key: `${i}:${r.p.name}` })), [sync]);
  // What you unticked in the answer, and which removals you flipped from their default.
  const [off, setOff] = useState<Set<string>>(new Set());
  const [flip, setFlip] = useState<Set<string>>(new Set());
  const applying = useRef(false);
  useEffect(() => { setOff(new Set()); setFlip(new Set()); applying.current = false; }, [text]);
  // `off` flips a row from its default: ticked, except an AI find with no page.
  const isOn = (r: Row) => loud(r) && unproven(r) === off.has(r.key);
  const leaveOn = (id: string, ask: boolean) => (!ask) !== flip.has(id);
  const leaving = sync?.leaving || [];
  const nNew = rows.filter((r) => r.kind === "new" && isOn(r)).length;
  const nUpd = rows.filter((r) => r.kind === "update" && r.changes.length && isOn(r)).length;
  const nRem = leaving.filter((l) => leaveOn(l.c.id, l.ask)).length;
  const quiet = rows.filter((r) => r.kind === "update" && !r.changes.length).length;
  const keysOk = !m.status || !!m.status.apollo?.configured || !!m.status.hunter?.configured;
  useEffect(() => { if (copied) { const t = window.setTimeout(() => setCopied(false), 2400); return () => window.clearTimeout(t); } }, [copied]);

  const copy = () => void copyText(prompt).then((ok) => { if (ok) setCopied(true); else toast("Couldn't copy — your browser blocked the clipboard", "error"); });
  const onPaste = (value: string) => setText(value.slice(0, 120_000));
  const toggle = (set: typeof setOff, key: string) => set((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const apply = () => {
    if (!sync || applying.current || (!nNew && !nUpd && !nRem && !quiet)) return;
    applying.current = true;
    const made: BrandContact[] = [];
    const before: { id: string; was: Partial<BrandContact> }[] = [];
    const updated: BrandContact[] = [];
    for (const r of rows) {
      if (r.kind === "new") {
        if (!isOn(r)) continue;
        const { p } = r;
        made.push(data.addContact({
          brand_id: brand.id, first_name: p.first, last_name: p.last, title: p.title, email: p.email, linkedin_url: r.plan.got?.linkedin || "",
          country: p.country, scope: p.covers.slice(0, 80), pipeline_status: "new", date_contacted: null,
          notes: [p.city ? `Works in ${p.city}.` : "", p.emailSource ? `Email published at ${p.emailSource}` : ""].filter(Boolean).join("\n"), plan: r.plan,
        }));
      } else if (r.kind === "update") {
        // Unticked: they stay exactly as they are.
        if (r.changes.length && !isOn(r)) continue;
        const patch = r.patch;
        const c = r.c as BrandContact;
        before.push({ id: c.id, was: Object.fromEntries(Object.keys(patch).map((k) => [k, c[k as keyof BrandContact] ?? (k === "plan" ? null : "")])) as Partial<BrandContact> });
        data.updateContact(c.id, patch);
        if (!c.email.trim() && !patch.email) updated.push(c);
      }
    }
    // The AI's people this answer leaves out. An address that wrote with you stays off the "Not saved" list.
    const gone = leaving.filter((l) => leaveOn(l.c.id, l.ask)).map((l) => l.c as BrandContact);
    const wasHidden = brand.people_hidden || [];
    const hideNow = gone.map((c) => low(c.email)).filter((e) => e && wrote.has(e));
    for (const c of gone) data.deleteContact(c.id);
    if (hideNow.length) data.updateBrand(brand.id, { people_hidden: [...wasHidden.filter((h) => !hideNow.includes(h.email)), ...hideNow.map((email) => ({ email, at: new Date().toISOString() }))].slice(-200) }, { quiet: true });
    setText("");
    const parts = [nNew ? `${nNew} added` : "", nUpd ? `${nUpd} updated` : "", gone.length ? `${gone.length} removed` : ""].filter(Boolean);
    toast(parts.length ? `${brand.name}: ${parts.join(" · ")}` : `${brand.name}: new order saved`, "success", { label: "Undo", run: () => {
      made.forEach((c) => data.deleteContact(c.id));
      before.forEach((b) => data.updateContact(b.id, b.was));
      gone.forEach((c) => data.restoreContact(c));
      if (hideNow.length) data.updateBrand(brand.id, { people_hidden: wasHidden }, { quiet: true });
    } });
    // Their work emails next (Apollo, then Hunter) — the first few on their own, the rest from each card.
    const need = [...made.filter((c) => !c.email), ...updated].slice(0, AUTO_FIND).map((c) => c.id);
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
      {text.trim() && !prose && <p className="aix-err" id={`aix-err-${brand.id}`} role="alert"><AlertTriangle size={14} aria-hidden="true" /><span>That isn't the AI's answer. Copy its whole reply — the block that starts with {"{"} — and paste it here.</span><button type="button" className="bpl-btn ghost" onClick={() => setText("")}>Clear</button></p>}
      {prose && <div className="aix-err prose" id={`aix-err-${brand.id}`} role="alert">
        <MessageSquareText size={15} aria-hidden="true" />
        <span><b>The AI answered in words, not the list</b><small>Nothing changes from this. Send it the reply below in the same chat, then paste its new answer here.</small><q>{listAgain(brand.name)}</q></span>
        <div className="aix-err-acts"><button type="button" className="bpl-btn primary" onClick={copyAsk} aria-live="polite">{askCopied ? <><Check size={14} aria-hidden="true" /> Copied</> : <><Copy size={14} aria-hidden="true" /> Copy reply</>}</button><button type="button" className="bpl-btn ghost" onClick={() => setText("")}>Clear</button></div>
      </div>}
    </div>}

    {read && <div className="aix-review">
      {other && <div className="aix-warn" role="alert"><AlertTriangle size={16} aria-hidden="true" /><span><b>This answer is for {other.company || other.domain}, not {brand.name}</b>{otherBrand ? <small>Add them where they belong, or here if it's the same company. Nobody here is removed.</small> : <small>Check it's the right brand before you add them. Nobody here is removed.</small>}</span>{otherBrand && <button type="button" className="bpl-btn" onClick={() => moveTo(otherBrand)}>Go to {otherBrand.name} <ArrowRight size={13} aria-hidden="true" /></button>}</div>}
      {read.noDecider && <div className="aix-warn soft" role="status"><AlertTriangle size={16} aria-hidden="true" /><span><b>No decision maker found at {read.company || brand.name}</b><small>Only support or assistant roles — they come in as Backup.</small></span></div>}
      {read.cut && <div className="aix-warn soft" role="status"><AlertTriangle size={16} aria-hidden="true" /><span><b>The answer was cut off</b><small>{rows.length} read, nobody removed. Ask the AI to “continue”, then paste the whole answer again.</small></span></div>}
      {groups.map(({ g, list }) => <div key={g} className={`aix-group g-${g}`}>
        <h3><span className={`aix-dot g-${g}`} aria-hidden="true" />{GROUP[g].label}<em>{list.length}</em></h3>
        <ul>{list.map((r) => {
          const live = loud(r);
          const on = isOn(r);
          const li = linkedinFor(r.p, brand.name);
          const kept = r.kind === "update" || r.kind === "same" ? r.kept.map((k) => KEPT[k] || k) : [];
          // What the card will say afterwards: your own name / title where they stay yours, else the answer's.
          const yours = r.kind === "mine" ? r.c : null;
          const keepsName = !!yours || ((r.kind === "update" || r.kind === "same") && r.kept.includes("name"));
          const keepsTitle = !!yours || ((r.kind === "update" || r.kind === "same") && r.kept.includes("title"));
          const c = r.kind === "new" ? null : r.c;
          const name = keepsName && c ? `${c.first_name} ${c.last_name}`.trim() || r.p.name : r.p.name;
          const title = keepsTitle && c ? c.title : r.p.title;
          const got = gotOfRow(r);
          const aiFound = got?.found === "search";
          return <li key={r.key} className={`aix-row${on ? " on" : ""}${live ? "" : " same"}${r.kind === "mine" ? " mine" : ""}`}>
            <label className="aix-pick">
              <input type="checkbox" checked={on || r.kind === "same" || (r.kind === "update" && !live)} disabled={!live} onChange={() => toggle(setOff, r.key)} aria-label={r.kind === "new" ? `Add ${r.p.name}` : r.kind === "update" && live ? `Update ${r.p.name}` : `${r.p.name}: no change`} />
              <Avatar name={name} size="sm" />
              <span className="aix-who"><b title={name}>{name}</b><small title={title}>{title || "No title"}</small></span>
            </label>
            <span className="aix-meta">
              {r.p.between && <em className="aix-tag between">{r.p.between === "top_or_backup" ? "Top or Backup?" : "Backup or delete?"}</em>}
              {r.kind === "new" && <em className="aix-tag new"><Plus size={11} aria-hidden="true" />New</em>}
              {r.kind === "update" && r.changes.length > 0 && <em className="aix-tag saved"><RefreshCw size={11} aria-hidden="true" />{`Saved · ${r.changes.join(" · ")}`}</em>}
              {(r.kind === "same" || (r.kind === "update" && !r.changes.length)) && <em className="aix-tag saved"><UserCheck size={11} aria-hidden="true" />Saved · no change</em>}
              {r.kind === "mine" && <em className="aix-tag mine" title="You added them by hand — an answer never changes or removes them"><Hand size={11} aria-hidden="true" />Added by you · not changed</em>}
              {kept.length > 0 && <em className="aix-tag mine" title="You changed these yourself — the answer doesn't overwrite them"><Hand size={11} aria-hidden="true" />Keeps your {listWords(kept)}</em>}
              {aiFound && <AiFoundTag page={got?.seen || ""} kind="aix" />}
              {FROM[r.p.titleFrom] && r.kind !== "mine" && !aiFound && <em className="aix-tag src" title="Where the title comes from">{FROM[r.p.titleFrom]}</em>}
              {r.kind !== "mine" && (r.kind === "new" ? r.p.email : r.c.email || r.p.email) ? <em className="aix-tag mail" title={r.kind === "new" ? r.p.emailSource : "Saved email — kept"}><Mail size={11} aria-hidden="true" />{r.kind === "new" ? r.p.email : r.c.email || r.p.email}</em> : null}
              <a className={`aix-li${li.exact ? "" : " search"}`} href={li.href} target="_blank" rel="noopener noreferrer" title={li.exact ? "Their LinkedIn profile" : "Search LinkedIn for them"} aria-label={`${r.p.name} on LinkedIn${li.exact ? "" : " (search)"}`}><Linkedin size={13} aria-hidden="true" /></a>
            </span>
            {r.p.why && r.kind !== "mine" && <p className="aix-why">{glueDates(r.p.why)}</p>}
            {unproven(r) && <p className="aix-why warn"><AlertTriangle size={12} aria-hidden="true" />No page shows they work there — check them before you tick.</p>}
          </li>;
        })}</ul>
      </div>)}
      {leaving.length > 0 && <div className="aix-group g-leave">
        <h3><span className="aix-dot g-leave" aria-hidden="true" />Not in this answer<em>{leaving.length}</em></h3>
        <ul>{leaving.map(({ c, emailed: wroteThem, answered: theyWrote, older, ask, why, named }) => {
          const on = leaveOn(c.id, ask);
          const name = `${c.first_name} ${c.last_name}`.trim() || c.email || "Unnamed";
          return <li key={c.id} className={`aix-row leave${on ? " on" : ""}`}>
            <label className="aix-pick">
              <input type="checkbox" checked={on} onChange={() => toggle(setFlip, c.id)} aria-label={`Remove ${name}`} />
              <Avatar name={name} size="sm" />
              <span className="aix-who"><b title={name}>{name}</b><small title={c.title}>{c.title || "No title"}</small></span>
            </label>
            <span className="aix-meta">
              <em className={`aix-tag ${on ? "out" : "stay"}`}>{on ? <><Trash2 size={11} aria-hidden="true" />Removed</> : <><Hand size={11} aria-hidden="true" />Stays</>}</em>
              {ask && <em className="aix-tag src">{older ? "Saved before the AI prompt — tick to remove" : theyWrote ? "They answered you — tick to remove" : wroteThem ? "You've emailed them — tick to remove" : ""}</em>}
              {!ask && named && wroteThem && <em className="aix-tag src">You emailed them · no answer</em>}
              {c.email && <em className="aix-tag mail"><Mail size={11} aria-hidden="true" />{c.email}</em>}
            </span>
            {named ? <p className="aix-why"><b className="aix-says">AI: </b>{why ? glueDates(why) : "taken off the list (no reason given)"}</p> : <p className="aix-why">Left out of this answer — the AI didn't say why.</p>}
          </li>;
        })}</ul>
      </div>}
      {read.dropped.length > 0 && <details className="aix-dropped"><summary>{read.dropped.length} not added</summary><ul>{read.dropped.map((d) => <li key={d}>{d}</li>)}</ul></details>}
      <div className="aix-foot">
        {!keysOk && <small className="aix-keys"><Mail size={12} aria-hidden="true" /> Add an Apollo or Hunter key to find their emails</small>}
        <button type="button" className="bpl-btn ghost" onClick={() => setText("")}><X size={14} aria-hidden="true" /> Clear</button>
        <button type="button" className={`bpl-btn primary${nRem && !nNew && !nUpd ? " danger" : ""}`} onClick={apply} disabled={!nNew && !nUpd && !nRem && !quiet}>{applyLabel(nNew, nUpd, nRem, quiet)}</button>
      </div>
    </div>}

    {busyCount > 0 && <p className="aix-finding" role="status"><Loader2 size={14} className="spin" aria-hidden="true" />Finding {busyCount === 1 ? "1 email" : `${busyCount} emails`} — Apollo, then Hunter</p>}
  </section>;
}
