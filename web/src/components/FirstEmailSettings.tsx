import { AlertTriangle, PenLine, RotateCcw, Save, Send, Sparkles, UserRound, UserX } from "lucide-react";
import { Fragment, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { useSessionState } from "../hooks/useSessionState";
import { cleanName, fillParts, FIRST_EMAIL_MAX, FIRST_STARTER, FIRST_SUBJECT_MAX, firstValues, readFirstEmail, unknownTokens, writeSpot, type FirstEmail, type FirstToken, type FirstVars } from "../lib/firstEmail";
import { Button } from "./ui";

// Settings → First email (#first-email). The words Write email starts with when you write to someone at a brand for
// the first time (rules in lib/firstEmail.ts). Left: the words, with the {tokens} lit up as you type. Right: the
// email Gmail will open, filled for a real person from your CRM — switch people to see their names land, and
// "No name in the CRM" to see the "there" fallback. Edits survive a reload (session draft) until saved or discarded.

const TOKENS: { token: FirstToken; label: string; who: "them" | "you" }[] = [
  { token: "{first_name}", label: "First name", who: "them" },
  { token: "{name}", label: "Full name", who: "them" },
  { token: "{company}", label: "Company", who: "them" },
  { token: "{my_first_name}", label: "Your first name", who: "you" },
  { token: "{my_name}", label: "Your full name", who: "you" },
  { token: "{agency}", label: "Your agency", who: "you" },
];
const LABEL = new Map<string, string>(TOKENS.map((t) => [t.token, t.label]));
type Who = { key: string; first: string; last: string; email: string; company: string };
const SAMPLE: Who = { key: "sample", first: "Maya", last: "Chen", email: "maya.c@lumenaudio.com", company: "Lumen Audio" };
const TOKEN_RE = /\{[a-z_]{1,30}\}/gi;
const KNOWN = new Set<string>(TOKENS.map((t) => t.token));

/** The words behind the textarea: same letters, invisible, with each {token} marked — so they light up as you type. */
function Mirror({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    const i = m.index ?? 0;
    if (i > at) out.push(text.slice(at, i));
    out.push(<mark key={i} className={KNOWN.has(m[0]) ? "fe-tok" : "fe-tok bad"}>{m[0]}</mark>);
    at = i + m[0].length;
  }
  out.push(text.slice(at), "\n​");
  return <div className="fe-mirror" aria-hidden="true">{out}</div>;
}

export function FirstEmailSettings() {
  const data = useData();
  const { toast } = useToast();
  const navigate = useNavigate();
  const prefs = data.profile.preferences;
  const saved = readFirstEmail(prefs?.brand_first_email);
  const [draft, setDraft] = useSessionState<{ subject: string; text: string } | null>(`first-email.${data.profile.id}`, null);
  const subject = draft?.subject ?? saved.subject;
  const text = draft?.text ?? saved.text;
  const dirty = draft !== null && (draft.subject !== saved.subject || draft.text !== saved.text);
  const body = useRef<HTMLTextAreaElement>(null);
  const subj = useRef<HTMLInputElement>(null);
  const last = useRef<"subject" | "text">("text");
  const edit = (next: Partial<{ subject: string; text: string }>) => setDraft({ subject, text, ...next });
  const write = (next: FirstEmail, message: string, undo?: FirstEmail) => {
    data.updateProfile({ preferences: { ...prefs, brand_first_email: next } });
    toast(message, "success", undo ? { label: "Undo", run: () => data.updateProfile({ preferences: { ...prefs, brand_first_email: undo } }) } : undefined);
  };

  // Real people from your brands for the preview — the newest few with a name the CRM really holds.
  const people = useMemo<Who[]>(() => {
    const brands = new Map(data.brands.map((b) => [b.id, b.name]));
    const real = [...data.contacts]
      .filter((c) => brands.has(c.brand_id) && cleanName(c.first_name) && c.email)
      .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
      .slice(0, 3)
      .map((c) => ({ key: c.id, first: c.first_name, last: c.last_name, email: c.email, company: brands.get(c.brand_id) || "" }));
    return real.length ? real : [SAMPLE];
  }, [data.contacts, data.brands]);
  const [pick, setPick] = useState(0);
  const noName = pick === people.length;
  const who = noName ? { ...people[0], key: "none", first: "", last: "" } : people[Math.min(pick, people.length - 1)];
  const vars: FirstVars = { first_name: who.first, last_name: who.last, company: who.company, my_name: data.profile.display_name, agency: prefs?.agency_name };
  const vals = firstValues(vars);
  const parts = fillParts(text, vars);
  const subjectParts = fillParts(subject, vars);
  const spot = writeSpot(text);
  const unknown = unknownTokens(subject, text);
  const usesMe = /\{my_(first_)?name\}/.test(subject + text) && !vals.my_name;
  const usesAgency = /\{agency\}/.test(subject + text) && !vals.agency;

  const insert = (token: string) => {
    const field = last.current;
    const el = field === "subject" ? subj.current : body.current;
    const value = field === "subject" ? subject : text;
    const max = field === "subject" ? FIRST_SUBJECT_MAX : FIRST_EMAIL_MAX;
    const at = el?.selectionStart ?? value.length, end = el?.selectionEnd ?? value.length;
    const next = (value.slice(0, at) + token + value.slice(end)).slice(0, max);
    edit(field === "subject" ? { subject: next } : { text: next });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length); });
  };
  const save = () => {
    const next = { subject: subject.replace(/\s+/g, " ").trim(), text: text.replace(/\s+$/, "") };
    const empty = !next.text.trim();
    const firstTime = !saved.text.trim();
    // A brand-new template switches itself on (you just wrote it to use it); after that the switch stays as you set it.
    const on = empty ? false : firstTime ? true : saved.on;
    write({ ...next, on }, empty ? "First email cleared — Write email opens blank" : firstTime ? "Saved and on — Write email to someone new at a brand starts with it" : on ? "First email saved" : "Saved — it's off, switch it on above to use it", firstTime && !empty ? saved : undefined);
    setDraft(null);
  };
  const canOn = !!saved.text.trim();
  const flip = (on: boolean) => write({ ...saved, on }, on ? "On — Write email to someone new at a brand starts with your first email" : "Off — Write email opens blank", saved);
  const keys = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); if (dirty) save(); } };

  // The preview's lines, with the line you write on marked.
  const lines: ReactNode[][] = [[]];
  parts.forEach((p, i) => {
    const bits = p.text.split("\n");
    bits.forEach((bit, j) => {
      if (j > 0) lines.push([]);
      if (!bit && !p.empty) return;
      const row = lines[lines.length - 1];
      if (p.unknown) row.push(<mark key={`${i}.${j}`} className="fe-fill bad" title="The CRM doesn't know this one — it goes out exactly as typed">{bit}</mark>);
      else if (p.empty) row.push(<mark key={`${i}.${j}`} className="fe-fill gone" title={`${LABEL.get(p.token || "")} is empty — this part stays blank`}>{LABEL.get(p.token || "")}</mark>);
      else if (p.token) row.push(<mark key={`${i}.${j}`} className="fe-fill" title={`${LABEL.get(p.token)} · from ${p.token.startsWith("{my_") || p.token === "{agency}" ? "your profile" : "the CRM"}`}>{bit}</mark>);
      else row.push(<Fragment key={`${i}.${j}`}>{bit}</Fragment>);
    });
  });
  while (lines.length > 1 && !lines[lines.length - 1].length) lines.pop();
  const greet = noName ? "there" : vals.first_name;

  return <section id="first-email" className="settings-section fe"><div className="settings-heading"><span><Send /></span><div><h2>First email to brands</h2><p>What Write email starts with when you write to someone at a brand for the first time. Their name comes from the brand's people in the CRM — never from their email address.</p></div></div><div className="settings-body">
    <label className={`toggle-row fe-power${canOn ? "" : " is-locked"}${canOn && saved.on ? " is-on" : ""}`}>
      <i aria-hidden="true" />
      <span><strong>{!canOn ? "Off — write it and save it first" : saved.on ? "On — Write email opens with your first email" : "Off — Write email opens blank"}</strong><small>{canOn ? "Only for someone you've never emailed. Reply and Write new email are never touched. Also in the Write email menu." : "An empty template never shows. Start from yours below."}</small></span>
      <input type="checkbox" role="switch" aria-label="Use my first email" disabled={!canOn} checked={canOn && saved.on} onChange={(e) => flip(e.target.checked)} />
    </label>

    <div className="fe-grid">
      <div className="fe-edit">
        <div className="fe-row">
          <label className="fe-label" htmlFor="fe-subject">Subject <em>optional</em></label>
          <input id="fe-subject" ref={subj} className="fe-subject" value={subject} maxLength={FIRST_SUBJECT_MAX} placeholder="Blank — you write it in Gmail" onFocus={() => { last.current = "subject"; }} onChange={(e) => edit({ subject: e.target.value.replace(/[\r\n]+/g, " ") })} onKeyDown={keys} />
        </div>
        <div className="fe-row">
          <label className="fe-label" htmlFor="fe-text">Email</label>
          <div className="fe-field">
            <Mirror text={text} />
            <textarea id="fe-text" ref={body} className="fe-text" value={text} maxLength={FIRST_EMAIL_MAX} spellCheck placeholder={"Hi {first_name},\n\n\n\nKind regards,\n{my_first_name}"} onFocus={() => { last.current = "text"; }} onChange={(e) => edit({ text: e.target.value })} onKeyDown={keys} />
          </div>
          {!text.trim() && <button type="button" className="fe-starter" onClick={() => { edit({ text: FIRST_STARTER.text }); requestAnimationFrame(() => body.current?.focus()); }}>
            <Sparkles size={15} aria-hidden="true" />
            <span><b>Start from yours</b><small>Hi {"{first_name}"}, a line to write on, Kind regards, {"{my_first_name}"}, and “P.S. If someone else handles sponsorships, could you point me their way?”</small></span>
          </button>}
        </div>
        <div className="fe-tokens" role="group" aria-label="Insert a name">
          {(["them", "you"] as const).map((side) => <div key={side} className="fe-token-set">
            <span>{side === "them" ? "Them" : "You"}</span>
            <div>{TOKENS.filter((t) => t.who === side).map((t) => { const v = vals[t.token.slice(1, -1) as keyof typeof vals]; return <button type="button" key={t.token} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(t.token)} title={`Insert ${t.token} at the cursor`}>
              <b>{t.label}</b><small>{v || "empty"}</small>
            </button>; })}</div>
          </div>)}
        </div>
        {(unknown.length > 0 || usesMe || usesAgency) && <ul className="fe-warn" role="status">
          {unknown.length > 0 && <li><AlertTriangle size={14} aria-hidden="true" /><span>{unknown.join(", ")} {unknown.length === 1 ? "isn't a name the CRM knows" : "aren't names the CRM knows"} — {unknown.length === 1 ? "it goes" : "they go"} out exactly as typed. Use the buttons above.</span></li>}
          {(usesMe || usesAgency) && <li><UserX size={14} aria-hidden="true" /><span>{usesMe && usesAgency ? "Your name and agency are" : usesMe ? "Your name is" : "Your agency is"} empty, so {usesMe && usesAgency ? "those parts stay" : "that part stays"} blank.</span><button type="button" onClick={() => navigate("/app/settings#profile")}>Add {usesMe ? "your name" : "it"}</button></li>}
        </ul>}
        <div className="fe-save">
          <Button size="sm" disabled={!dirty} onClick={save}><Save size={14} /> Save</Button>
          {dirty && <Button size="sm" variant="ghost" onClick={() => setDraft(null)}><RotateCcw size={14} /> Discard</Button>}
          <span className="fe-count">{dirty ? "Unsaved — kept if you reload" : saved.text.trim() ? "Saved" : "Empty"} · {text.length}/{FIRST_EMAIL_MAX}</span>
        </div>
      </div>

      <figure className="fe-preview" aria-label="The email Gmail opens">
        <figcaption>
          <span>Gmail opens</span>
          <span className="fe-people" role="radiogroup" aria-label="Preview for">
            {people.map((p, i) => <button key={p.key} type="button" role="radio" aria-checked={pick === i} className={pick === i ? "on" : ""} onClick={() => setPick(i)} title={`${p.first} ${p.last} · ${p.company}`.trim()}><UserRound size={12} aria-hidden="true" />{cleanName(p.first)}</button>)}
            <button type="button" role="radio" aria-checked={noName} className={noName ? "on" : ""} onClick={() => setPick(people.length)} title="Someone the CRM has no first name for"><UserX size={12} aria-hidden="true" />No name</button>
          </span>
        </figcaption>
        <div className="fe-mail">
          <div className="fe-mail-bar"><span>New message</span><i aria-hidden="true" /><i aria-hidden="true" /></div>
          <div className="fe-mail-to"><span>To</span><b className="fe-chip">{noName ? who.email : `${vals.name}`}</b>{!noName && <small>{who.email}</small>}</div>
          <div className={`fe-mail-subj${subject.trim() ? "" : " is-empty"}`}>{subject.trim() ? subjectParts.map((p, i) => (p.token && !p.unknown ? <mark key={i} className={`fe-fill${p.empty ? " gone" : ""}`}>{p.empty ? LABEL.get(p.token) : p.text}</mark> : p.unknown ? <mark key={i} className="fe-fill bad">{p.text}</mark> : <Fragment key={i}>{p.text}</Fragment>)) : "Subject — you write it"}</div>
          <div className={`fe-mail-body${text.trim() ? "" : " is-empty"}`}>
            {text.trim() ? lines.map((row, i) => (i === spot ? <div key={i} className="fe-spot"><PenLine size={12} aria-hidden="true" /> You write here</div> : <div key={i} className="fe-line">{row.length ? row : " "}</div>)) : "Blank — you start typing"}
          </div>
          <div className="fe-mail-sig">Your Gmail signature, if you use one, goes below</div>
        </div>
        <p className="fe-source">{noName ? <>No first name in the CRM → <b>“Hi there,”</b> — never a guess from the address.</> : <><b>“{greet}”</b> comes from the CRM{who.first.trim() !== greet ? ` (saved as “${who.first.trim()}”)` : ""} — not from {who.email.split("@")[0]}@….</>}</p>
      </figure>
    </div>
  </div></section>;
}
