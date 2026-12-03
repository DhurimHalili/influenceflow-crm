import { AlertTriangle, BadgeCheck, Check, ChevronDown, CircleMinus, ClipboardCopy, ExternalLink, Globe2, Hourglass, Linkedin, Mail, MapPin, Sparkles, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { GEMINI_URL, geminiPrompt, readGemini, sameBrand, trimWords, type GeminiPerson, type GeminiRole } from "../lib/geminiPeople";
import { brandDomain } from "../lib/match";
import { linkedinSearch, parsePasted } from "../lib/peopleFinder";
import { mergePlan, planPeople, ROLE_LABEL, type StoredPlan } from "../lib/reachPlan";
import { scopeOf, splitTitle } from "../lib/titleParts";
import type { Brand, BrandContact } from "../types";
import { Button } from "./ui";

// Find people with Gemini (owner, Dec 3 2026). Step 1 copies a prompt with everything the CRM knows; step 2 is
// Gemini; step 3 is pasting its whole answer back into the same box — the CRM reads it, checks it against its own
// rules and adds the people in Gemini's order: budget owners first, then Plan B.

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, " ").trim();
const ROLE_ICON = { lead: BadgeCheck, backup: Hourglass, skip: CircleMinus } as const;

/** Steps 1–2: copy the prompt (with whatever LinkedIn list is already in the box), open Gemini. */
export function GeminiBar({ brand, contacts, titles, employees, pasted, gemini }: { brand: Brand; contacts: BrandContact[]; titles: string[]; employees: number | null; pasted: string; gemini: boolean }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const raw = gemini ? [] : parsePasted(pasted, brand.name);
  const copy = () => {
    const text = geminiPrompt({
      company: brand.name, domain: brandDomain(brand), employees, industry: brand.brand_type,
      titles, saved: contacts.map((c) => ({ name: `${c.first_name} ${c.last_name}`.trim(), title: c.title || "" })),
      pasted: raw.length ? raw.map((p) => [p.name, p.title, p.location].filter(Boolean).join(" — ")).join("\n") : "",
    });
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2400); toast(`Prompt copied${raw.length ? ` with your ${raw.length} people` : ""} — paste it into Gemini, then copy Gemini's whole answer back here`, "success"); }, () => toast("Couldn't copy — your browser blocked the clipboard", "error"));
  };
  return <div className="gm-bar" role="group" aria-label="Find people with Gemini">
    <span className="gm-ico" aria-hidden="true"><Sparkles size={15} /></span>
    <div className="gm-text">
      <b>Let Gemini find them</b>
      <small>Gemini searches LinkedIn and the web for {brand.name}'s creator, social and marketing heads, ranks them by the CRM's rules and writes them in a block this box reads.</small>
    </div>
    <ol className="gm-steps">
      <li><Button size="sm" variant={copied ? "secondary" : "primary"} onClick={copy}>{copied ? <Check size={13} /> : <ClipboardCopy size={13} />} {copied ? "Copied" : raw.length ? `Copy prompt + your ${raw.length}` : "Copy prompt"}</Button></li>
      <li><a className="btn btn-secondary btn-sm" href={GEMINI_URL} target="_blank" rel="noopener noreferrer">Open Gemini <ExternalLink size={12} /></a></li>
      <li className="gm-step-3"><span>Copy its whole answer, paste it below</span></li>
    </ol>
  </div>;
}

type Row = GeminiPerson & { key: string; final: GeminiRole; kept: string; existing?: BrandContact; why2: string };

/** Step 3: Gemini's answer, read, checked and ready to add — Budget owners, Plan B, Leave out. */
export function GeminiImport({ brand, contacts, employees, text, onDone, onCancel }: { brand: Brand; contacts: BrandContact[]; employees: number | null; text: string; onDone: () => void; onCancel: () => void }) {
  const data = useData();
  const { toast } = useToast();
  const domain = brandDomain(brand);
  const read = useMemo(() => readGemini(text, { name: brand.name, domain }), [text, brand.name, domain]);
  const rows = useMemo<Row[]>(() => {
    if (!read) return [];
    const byName = new Map(contacts.map((c) => [fold(`${c.first_name} ${c.last_name}`), c]));
    const liKey = (u: string) => (/linkedin\.com\/in\/([^/?#]+)/i.exec(u || "")?.[1] || "").toLowerCase();
    const byLi = new Map(contacts.filter((c) => liKey(c.linkedin_url)).map((c) => [liKey(c.linkedin_url), c]));
    // The CRM's own rules over everyone (saved + Gemini's) — Gemini may move a person one step from them, never more.
    const plan = planPeople([...contacts.map((c) => ({ id: `c:${c.id}`, name: `${c.first_name} ${c.last_name}`, title: c.title || "", scope: c.scope || "" })), ...read.people.map((p, i) => ({ id: `g:${i}`, name: p.name, title: p.title, scope: p.covers }))], brand.name, { employees });
    const ruleOf = new Map(plan.map((x) => [x.id, x]));
    return read.people.map((p, i) => {
      const rule = ruleOf.get(`g:${i}`)!;
      const merged = mergePlan(rule, p.title, brand.name, { role: p.role, why: p.why, team: p.team });
      const kept = merged.role !== p.role ? `${ROLE_LABEL[merged.role]} by the CRM's rules — ${rule.why}` : "";
      return { ...p, key: `g:${i}`, final: merged.role, kept, existing: byName.get(fold(p.name)) || (p.linkedin ? byLi.get(liKey(p.linkedin)) : undefined), why2: merged.ai ? p.why || merged.why : merged.why };
    });
  }, [read, contacts, brand.name, employees]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [on, setOn] = useState<Set<string>>(new Set());
  const [anyway, setAnyway] = useState(false);
  const [showSkip, setShowSkip] = useState(false);
  const picked = (r: Row) => (r.final === "skip" || r.atCompany === "no" ? on.has(r.key) : !off.has(r.key));
  const toggle = (r: Row) => { const flip = (s: Set<string>) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; }; if (r.final === "skip" || r.atCompany === "no") setOn(flip); else setOff(flip); };

  if (!read) return <p className="pf-note gm-bad"><AlertTriangle size={13} aria-hidden="true" /><span>This looks like Gemini's answer, but the people block didn't come through whole. In Gemini press the copy button under the answer (not a selection), then paste again.</span></p>;

  const wrong = !sameBrand(read, { name: brand.name, domain });
  const chosen = rows.filter(picked);
  const fresh = chosen.filter((r) => !r.existing);
  const known = chosen.filter((r) => r.existing);
  const lanes: [GeminiRole, Row[]][] = [["lead", rows.filter((r) => r.final === "lead")], ["backup", rows.filter((r) => r.final === "backup")], ["skip", rows.filter((r) => r.final === "skip")]];

  const add = () => {
    if (!chosen.length || (wrong && !anyway)) return;
    const at = new Date().toISOString();
    const made: BrandContact[] = [];
    const undo: { id: string; before: Partial<BrandContact> }[] = [];
    chosen.forEach((r, order) => {
      const parts = splitTitle(r.title);
      const title = parts.title || r.title;
      const plan: StoredPlan = { role: r.final, by: "auto", why: r.why2 ? trimWords(`Gemini: ${r.why2}`, 160) : "Found with Gemini", team: r.team, order, at, title, ai: true, locked: false };
      if (!r.existing) {
        made.push(data.addContact({
          brand_id: brand.id, first_name: r.first, last_name: r.last, title, email: r.email, scope: r.covers || parts.scope,
          linkedin_url: r.linkedin || linkedinSearch({ first_name: r.first, last_name: r.last, title }, brand.name), country: r.country || parts.country,
          pipeline_status: "new", date_contacted: null, plan,
          notes: [`Found with Gemini${r.confidence !== "medium" ? ` (${r.confidence} confidence)` : ""}${r.atCompany === "unsure" ? " · still there? not checked" : ""}.`, r.why ? `Why: ${r.why}` : "", r.city ? `Lives in ${r.city}${r.country ? `, ${r.country}` : ""}.` : "", r.source ? `Source: ${r.source}` : "", r.email ? `Email seen on ${r.emailSource}` : ""].filter(Boolean).join("\n"),
        }));
        return;
      }
      // Already saved: only empty fields are filled, never one you typed; the place in the order follows Gemini unless you pinned it.
      const c = r.existing;
      const patch: Partial<BrandContact> = {};
      if (!c.title?.trim() && title) patch.title = title;
      if (!c.country?.trim() && r.country) patch.country = r.country;
      if (!c.scope?.trim() && r.covers) patch.scope = r.covers;
      if (!c.email?.trim() && r.email) patch.email = r.email;
      if (r.linkedin && (!c.linkedin_url || /linkedin\.com\/search\//.test(c.linkedin_url))) patch.linkedin_url = r.linkedin;
      if (!c.plan?.locked && c.plan?.by !== "you") patch.plan = { ...plan, title: patch.title || c.title };
      if (!Object.keys(patch).length) return;
      undo.push({ id: c.id, before: Object.fromEntries(Object.keys(patch).map((k) => [k, c[k as keyof BrandContact] ?? (k === "plan" ? null : "")])) as Partial<BrandContact> });
      data.updateContact(c.id, patch);
    });
    const leads = chosen.filter((r) => r.final === "lead").length;
    toast(`${made.length ? `${made.length} added` : "Nobody new"}${undo.length ? ` · ${undo.length} updated` : ""} at ${brand.name} — ${leads} budget owner${leads === 1 ? "" : "s"} first, in Gemini's order`, "success", {
      label: "Undo", run: () => { for (const c of made) data.deleteContact(c.id); for (const u of undo) data.updateContact(u.id, u.before); },
    });
    onDone();
  };

  return <div className="gm-import" aria-label="Gemini's answer">
    <header className="gm-head">
      <span className="gm-ico" aria-hidden="true"><Sparkles size={14} /></span>
      <div><b>From Gemini · {rows.length} {rows.length === 1 ? "person" : "people"}</b><small>{read.notes || "Checked against the CRM's own rules — Gemini can move someone one step, never more."}</small></div>
    </header>
    {wrong && <div className="gm-warn" role="alert"><AlertTriangle size={14} aria-hidden="true" /><span>This answer is for <b>{read.brand || read.domain}</b>, not {brand.name} — check you pasted the right one.</span><label className="gm-anyway"><input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /> Add them here anyway</label></div>}
    {read.cut && <p className="pf-note gm-bad"><AlertTriangle size={13} aria-hidden="true" /><span>Gemini's answer was cut off — {rows.length} complete {rows.length === 1 ? "person came" : "people came"} through. Ask Gemini to “continue the JSON”, then paste the whole answer again.</span></p>}
    {lanes.map(([role, list]) => {
      if (!list.length) return null;
      const Icon = ROLE_ICON[role];
      const hidden = role === "skip" && !showSkip;
      return <section key={role} className={`gm-lane r-${role}`} aria-label={ROLE_LABEL[role]}>
        <h4>{role === "skip" ? <button type="button" className="gm-fold" onClick={() => setShowSkip(!showSkip)} aria-expanded={showSkip}><Icon size={13} aria-hidden="true" /> {ROLE_LABEL[role]} · {list.length}<ChevronDown size={13} aria-hidden="true" className={showSkip ? "up" : ""} /></button> : <><Icon size={13} aria-hidden="true" /> {role === "lead" ? "Budget owners — email first" : "Plan B — if they go quiet"} · {list.length}</>}</h4>
        {!hidden && <ol>{list.map((r) => {
          const n = rows.indexOf(r) + 1;
          const sc = scopeOf(r.covers, r.title);
          return <li key={r.key} className={`gm-row${picked(r) ? " on" : ""}`}>
            <label className="pf-check"><input type="checkbox" checked={picked(r)} onChange={() => toggle(r)} aria-label={`Add ${r.name}`} /><span aria-hidden="true" /></label>
            <span className="gm-n" aria-hidden="true">{n}</span>
            <span className="gm-who">
              <strong>{r.name}</strong>
              <small>{r.title || "Role not listed"}</small>
              <span className="gm-tags">
                {r.team && <span className="bpl-tag team">{r.team}</span>}
                {sc.label && <span className={`bpl-tag scope ${sc.kind}`} title={sc.full}><Globe2 size={10} aria-hidden="true" />{sc.label}</span>}
                {(r.country || r.city) && <span className="bpl-tag place"><MapPin size={10} aria-hidden="true" />{[r.city, r.country].filter(Boolean).join(", ")}</span>}
                {r.existing && <span className="bpl-tag in" title="Already saved — only their empty fields are filled">Already saved</span>}
                {r.atCompany !== "yes" && <span className="bpl-tag warn" title="Gemini couldn't confirm they still work there">{r.atCompany === "no" ? "Left the company" : "Still there?"}</span>}
                {r.confidence === "low" && <span className="bpl-tag warn">Low confidence</span>}
              </span>
              {(r.why2 || r.kept) && <em className="pf-why">{r.kept || r.why2}</em>}
              {r.email && <span className="gm-email"><Mail size={11} aria-hidden="true" />{r.email} <a href={r.emailSource} target="_blank" rel="noopener noreferrer">seen here</a></span>}
            </span>
            <span className="gm-acts">
              {r.linkedin ? <a className="pf-li exact" href={r.linkedin} target="_blank" rel="noopener noreferrer" aria-label={`${r.name}'s LinkedIn profile`} title="LinkedIn profile"><Linkedin size={14} /></a>
                : r.source ? <a className="pf-li" href={r.source} target="_blank" rel="noopener noreferrer" aria-label={`Where Gemini found ${r.name}`} title="Where Gemini found them"><ExternalLink size={13} /></a> : null}
            </span>
          </li>;
        })}</ol>}
      </section>;
    })}
    {read.dropped.length > 0 && <details className="gm-dropped"><summary>{read.dropped.length} left out by the CRM</summary><ul>{read.dropped.map((d) => <li key={d}>{d}</li>)}</ul></details>}
    <div className="pf-paste-foot">
      <span aria-live="polite"><b>{chosen.length}</b> selected{fresh.length ? ` · ${fresh.length} new` : ""}{known.length ? ` · ${known.length} already in the CRM` : ""}</span>
      <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button size="sm" disabled={!chosen.length || (wrong && !anyway)} onClick={add}><UserPlus size={13} /> {fresh.length ? `Add ${fresh.length}${known.length ? ` + update ${known.length}` : ""}, ranked` : known.length ? `Update ${known.length}` : "Add"}</Button>
    </div>
  </div>;
}
