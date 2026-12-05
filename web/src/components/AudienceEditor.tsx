import { BadgeCheck, ClipboardPaste, Eye, Globe2, MessageSquareQuote, Plus, RotateCcw, Sparkles, Trash2, Users, Wand2, X, Youtube } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { AGE_BUCKETS, cleanAudience, emptyAudience, FOLLOWER_PLATFORMS, hasNumbers, mergePaste, parseAudience, pasteSummary, shareTotal, type AudienceDraft } from "../lib/audience";
import { findCountry } from "../lib/countries";
import { SOCIAL_META } from "../lib/socials";
import { compact, dateLabel, pctText } from "../lib/utils";
import type { Creator, ManualAudience, SocialPlatform } from "../types";
import { AudienceCard } from "./AudienceCard";
import { CountryPicker } from "./CountryPicker";
import { SocialGlyph } from "./SocialIcon";
import { Button, Modal } from "./ui";

// "Enter numbers" / "Edit" on Audience & proof. Start from what the CRM already has (their kit, their email,
// YouTube) or blank, paste a block of numbers (YouTube Studio, TikTok / Instagram insights, a media kit) and
// watch it fill in, then fine-tune: drag the age bars and the gender split, type exact shares. The card on the
// right is exactly what the profile will show. A draft survives closing the window and reloading the page.

export type StartFrom = "mine" | "verified" | "claimed" | "youtube" | "blank";
type Stored = { draft: AudienceDraft; basedOn: ManualAudience["based_on"]; at: number };
const draftKey = (id: string) => `if.aud-draft.${id}`;
const readStored = (id: string): Stored | null => { try { const s = JSON.parse(localStorage.getItem(draftKey(id)) || "null") as Stored | null; return s && s.draft && Date.now() - s.at < 30 * 86400000 ? s : null; } catch { return null; } };
const writeStored = (id: string, s: Stored | null) => { try { if (s) localStorage.setItem(draftKey(id), JSON.stringify(s)); else localStorage.removeItem(draftKey(id)); } catch { /* private mode: the draft lives until the window closes */ } };

const QUICK_COUNTRIES = ["United States", "United Kingdom", "Canada", "Germany", "Australia", "India", "France", "Brazil"];
const COMMON_PLATFORMS = ["YouTube", "TikTok", "Instagram", "Twitch"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const blankIfZero = (n: number) => (n ? String(n) : "");

function fromYouTube(c: Creator): AudienceDraft {
  const d = emptyAudience();
  d.avg_views = c.youtube?.avg_views || c.avg_views || 0;
  d.engagement_rate = c.youtube?.engagement_rate || c.engagement_rate || 0;
  const subs = c.youtube?.subscribers || 0;
  const social = (c.socials || []).filter((s) => (s.followers || 0) > 0 && (FOLLOWER_PLATFORMS as readonly string[]).includes(s.platform)).map((s) => ({ platform: s.platform as string, count: s.followers || 0 }));
  d.followers = [...(subs ? [{ platform: "YouTube", count: subs }] : []), ...social.filter((s) => !(subs && s.platform === "YouTube"))];
  return d;
}
const copyOf = (s: { top_countries: { country: string; pct: number }[]; age_ranges: { range: string; pct: number }[]; gender_female_pct: number; gender_male_pct?: number; avg_views: number; followers: { platform: string; count: number }[]; engagement_rate: number }): AudienceDraft => ({
  top_countries: s.top_countries.map((x) => ({ ...x })), age_ranges: s.age_ranges.map((x) => ({ ...x })), gender_female_pct: s.gender_female_pct,
  ...(s.gender_male_pct ? { gender_male_pct: s.gender_male_pct } : {}), avg_views: s.avg_views, followers: s.followers.map((x) => ({ ...x })), engagement_rate: s.engagement_rate,
});

/** A bar you drag (or arrow-key) to set a share. Vertical for ages, horizontal for the gender split. */
function useDrag(onValue: (v: number) => void, vertical: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const f = vertical ? 1 - (e.clientY - box.top) / box.height : (e.clientX - box.left) / box.width;
    onValue(Math.round(Math.min(1, Math.max(0, f)) * 200) / 2);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); at(e); };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e); };
  return { ref, onPointerDown, onPointerMove };
}
const stepKeys = (value: number, set: (v: number) => void) => (e: KeyboardEvent<HTMLDivElement>) => {
  const step = e.shiftKey ? 5 : 1;
  const next = e.key === "ArrowUp" || e.key === "ArrowRight" ? value + step : e.key === "ArrowDown" || e.key === "ArrowLeft" ? value - step : e.key === "Home" ? 0 : e.key === "End" ? 100 : null;
  if (next === null) return;
  e.preventDefault();
  set(Math.min(100, Math.max(0, r2(next))));
};

function AgeColumn({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const drag = useDrag(onChange, true);
  return <div className="aed-age">
    <span className="aed-age-val">{value ? `${pctText(value)}%` : "—"}</span>
    <div className="aed-age-track" {...drag} role="slider" tabIndex={0} aria-label={`Ages ${label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`${pctText(value)}%`} onKeyDown={stepKeys(value, onChange)}>
      <i style={{ height: `${Math.min(100, value)}%` }} />
    </div>
    <b>{label}</b>
    <input className="aed-num aed-num-xs" inputMode="decimal" aria-label={`Ages ${label}, percent`} value={blankIfZero(value)} placeholder="0" onChange={(e) => onChange(Math.min(100, Math.max(0, num(e.target.value))))} />
  </div>;
}

function GenderSplit({ female, onChange }: { female: number; onChange: (v: number) => void }) {
  const drag = useDrag(onChange, false);
  const known = female > 0;
  return <div className="aed-gender">
    <div className={`aed-gender-track${known ? "" : " unknown"}`} {...drag} role="slider" tabIndex={0} aria-label="Female share" aria-valuemin={0} aria-valuemax={100} aria-valuenow={female} aria-valuetext={known ? `Female ${pctText(female)}%, male ${pctText(r2(100 - female))}%` : "Not known"} onKeyDown={stepKeys(female, onChange)}>
      <i style={{ width: `${known ? female : 50}%` }} /><span className="aed-gender-knob" style={{ left: `${known ? female : 50}%` }} />
      {!known && <em>Drag or tap to set</em>}
    </div>
    <div className="aed-gender-nums">
      <label className="f">Female <input className="aed-num aed-num-sm" inputMode="decimal" value={blankIfZero(female)} placeholder="—" onChange={(e) => onChange(Math.min(100, Math.max(0, num(e.target.value))))} />%</label>
      {known && <button type="button" className="aed-link" onClick={() => onChange(0)}>Not known</button>}
      <label className="m">Male <input className="aed-num aed-num-sm" inputMode="decimal" value={known ? String(r2(100 - female)) : ""} placeholder="—" onChange={(e) => { const m = Math.min(100, Math.max(0, num(e.target.value))); onChange(e.target.value === "" ? 0 : r2(100 - m)); }} />%</label>
    </div>
  </div>;
}

function Meter({ rows, what }: { rows: { name: string; pct: number }[]; what: string }) {
  const total = shareTotal(rows);
  const over = total > 100.5;
  return <div className={`aed-meter${over ? " over" : ""}`}>
    <div className="aed-meter-bar" aria-hidden="true">{rows.filter((r) => r.pct > 0).map((r, i) => <i key={`${r.name}-${i}`} style={{ width: `${Math.min(100, r.pct)}%`, opacity: Math.max(0.35, 1 - i * 0.12) }} title={`${r.name} ${pctText(r.pct)}%`} />)}</div>
    <small role={over ? "alert" : undefined}>{over ? `${pctText(total)}% — more than 100%. Lower one of the ${what}.` : total ? `${pctText(total)}% listed · ${pctText(r2(100 - total))}% ${what === "countries" ? "elsewhere" : "other ages"}` : `No ${what} yet`}</small>
  </div>;
}

export function AudienceEditor({ creator, open, start, onClose, onSave }: { creator: Creator; open: boolean; start?: StartFrom; onClose: () => void; onSave: (draft: AudienceDraft, basedOn: ManualAudience["based_on"]) => void }) {
  const a = creator.audience;
  const sources = useMemo(() => {
    const yt = fromYouTube(creator);
    return [
      a?.manual && hasNumbers(a.manual) ? { id: "mine" as const, label: "Your numbers", sub: a.manual.at ? dateLabel(a.manual.at) : "", icon: <Sparkles size={13} />, draft: copyOf(a.manual), basedOn: (a.manual.based_on || "") as ManualAudience["based_on"] } : null,
      a?.verified && hasNumbers(a.verified) ? { id: "verified" as const, label: "Their media kit", sub: dateLabel(a.verified.at), icon: <BadgeCheck size={13} />, draft: copyOf(a.verified), basedOn: "verified" as const } : null,
      a?.claimed && hasNumbers(a.claimed) ? { id: "claimed" as const, label: "Their email", sub: dateLabel(a.claimed.at), icon: <MessageSquareQuote size={13} />, draft: copyOf(a.claimed), basedOn: "claimed" as const } : null,
      hasNumbers(yt) ? { id: "youtube" as const, label: "YouTube numbers", sub: "views, engagement, subscribers", icon: <Youtube size={13} />, draft: yt, basedOn: "youtube" as const } : null,
      { id: "blank" as const, label: "Blank", sub: "type everything", icon: <Plus size={13} />, draft: emptyAudience(), basedOn: "" as const },
    ].filter((s): s is NonNullable<typeof s> => !!s);
  }, [a, creator]);

  const [draft, setDraft] = useState<AudienceDraft>(emptyAudience);
  const [basedOn, setBasedOn] = useState<ManualAudience["based_on"]>("");
  const [from, setFrom] = useState<StartFrom>("blank");
  const [restored, setRestored] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [paste, setPaste] = useState("");
  const [note, setNote] = useState<{ text: string; undo?: AudienceDraft } | null>(null);
  const [morePlatforms, setMorePlatforms] = useState(false);

  // Opening: your saved draft first, else the start you asked for, else the best thing on file.
  useEffect(() => {
    if (!open) return;
    const stored = readStored(creator.id);
    if (stored) { setDraft(stored.draft); setBasedOn(stored.basedOn); setFrom("blank"); setRestored(true); setDirty(true); }
    else {
      const pick = sources.find((s) => s.id === start) || sources[0];
      setDraft(pick.draft); setBasedOn(pick.basedOn); setFrom(pick.id); setRestored(false); setDirty(false);
    }
    setPaste(""); setNote(null); setMorePlatforms(false);
  }, [open, creator.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every change is kept on this device until you save or discard it.
  useEffect(() => { if (open && dirty) writeStored(creator.id, { draft, basedOn, at: Date.now() }); }, [open, dirty, draft, basedOn, creator.id]);

  const change = (next: AudienceDraft) => { setDraft(next); setDirty(true); };
  const clean = useMemo(() => cleanAudience(draft), [draft]);
  const countryTotal = shareTotal(draft.top_countries);
  const ageTotal = shareTotal(draft.age_ranges);
  const problem = countryTotal > 100.5 ? "Countries add up to more than 100%." : ageTotal > 100.5 ? "Ages add up to more than 100%." : !hasNumbers(clean) ? "Add at least one number." : "";

  const startFrom = (id: StartFrom) => {
    const s = sources.find((x) => x.id === id);
    if (!s) return;
    const before = draft;
    setDraft(copyOf(s.draft)); setBasedOn(s.basedOn); setFrom(id); setDirty(true); setRestored(false);
    if (hasNumbers(before)) setNote({ text: `Started over from ${s.label.toLowerCase()}`, undo: before });
  };
  const fillFrom = (text: string) => {
    const got = parseAudience(text);
    const said = pasteSummary(got.found);
    if (!said) { setNote({ text: "No numbers found in that text — try copying the whole Audience tab, or type them below." }); return false; }
    const before = draft;
    change(mergePaste(draft, got));
    setNote({ text: said, undo: before });
    setPaste("");
    return true;
  };
  const undo = () => { if (note?.undo) { setDraft(note.undo); setNote(null); } };
  const discard = () => { writeStored(creator.id, null); setDirty(false); onClose(); };
  const save = () => { if (problem) return; writeStored(creator.id, null); setDirty(false); onSave(clean, basedOn); };

  // Countries
  const setCountry = (i: number, patch: Partial<{ country: string; pct: number }>) => change({ ...draft, top_countries: draft.top_countries.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const listed = new Set(draft.top_countries.map((c) => findCountry(c.country)?.name || c.country));
  const quick = QUICK_COUNTRIES.filter((c) => !listed.has(c)).slice(0, 5);
  const room = r2(Math.max(0, 100 - countryTotal));
  const addCountry = (country = "") => change({ ...draft, top_countries: [...draft.top_countries, { country, pct: country ? Math.min(room, 10) : 0 }] });

  // Ages: the standard groups plus any other range a kit used.
  const ageCols = useMemo(() => {
    const extra = draft.age_ranges.map((x) => x.range).filter((r) => !(AGE_BUCKETS as readonly string[]).includes(r));
    return [...AGE_BUCKETS, ...extra].sort((x, y) => Number(x.match(/\d+/)?.[0] ?? 999) - Number(y.match(/\d+/)?.[0] ?? 999));
  }, [draft.age_ranges]);
  const ageOf = (range: string) => draft.age_ranges.find((x) => x.range === range)?.pct || 0;
  const setAge = (range: string, pct: number) => change({ ...draft, age_ranges: [...draft.age_ranges.filter((x) => x.range !== range), ...(pct > 0 || !(AGE_BUCKETS as readonly string[]).includes(range) ? [{ range, pct }] : [])] });

  // Followers
  const used = new Set(draft.followers.map((f) => f.platform));
  const addable = (morePlatforms ? FOLLOWER_PLATFORMS : FOLLOWER_PLATFORMS.filter((p) => COMMON_PLATFORMS.includes(p))).filter((p) => !used.has(p));
  const setFollower = (platform: string, n: number) => change({ ...draft, followers: draft.followers.map((f) => (f.platform === platform ? { ...f, count: n } : f)) });

  const close = () => onClose(); // the draft stays on this device

  return <Modal open={open} onClose={close} wide title={`Audience numbers · ${creator.name}`} description="Yours are used everywhere (Match, pitch PDFs, media kits). A newer kit from them only replaces them when you say yes.">
    <div className="aed">
      <div className="aed-start" role="group" aria-label="Start from">
        <span className="aed-label">Start from</span>
        <div className="aed-chips">{sources.map((s) => <button key={s.id} type="button" className={`aed-chip${from === s.id && !restored ? " on" : ""}`} aria-pressed={from === s.id && !restored} onClick={() => startFrom(s.id)}>{s.icon}<span><b>{s.label}</b>{s.sub && <small>{s.sub}</small>}</span></button>)}</div>
      </div>
      {restored && <p className="aed-note"><RotateCcw size={13} /> Picked up where you left off — your draft was kept. <button type="button" className="aed-link" onClick={() => startFrom(sources[0].id)}>Start over</button></p>}

      <div className="aed-paste">
        <span className="aed-paste-head"><ClipboardPaste size={15} /><b>Paste numbers</b><small>From YouTube Studio, TikTok or Instagram insights, or a media kit — they fill in by themselves</small></span>
        <textarea rows={2} aria-label="Paste numbers" value={paste} placeholder={"United States 42%\nFemale 23% · 18–24 35% · Avg views 85K"} onChange={(e) => setPaste(e.target.value)} onPaste={(e) => { const t = e.clipboardData.getData("text"); if (t && fillFrom(t)) e.preventDefault(); }} />
        {paste.trim() && <Button size="sm" variant="secondary" onClick={() => fillFrom(paste)}><Wand2 size={13} /> Fill in</Button>}
      </div>
      {note && <p className="aed-note is-done" role="status"><Sparkles size={13} /> {note.text}{note.undo && <> · <button type="button" className="aed-link" onClick={undo}>Undo</button></>}<button type="button" className="aed-x" aria-label="Dismiss" onClick={() => setNote(null)}><X size={12} /></button></p>}

      <div className="aed-body">
        <div className="aed-form">
          <section className="aed-block">
            <h3><Eye size={14} /> Reach</h3>
            <div className="aed-pair">
              <label className="aed-field"><span>Avg views</span><span className="aed-input"><input className="aed-num" inputMode="numeric" value={blankIfZero(draft.avg_views)} placeholder="0" onChange={(e) => change({ ...draft, avg_views: Math.max(0, Math.round(num(e.target.value.replace(/[\s,]/g, "")))) })} />{draft.avg_views >= 1000 && <em>{compact(draft.avg_views)}</em>}</span></label>
              <label className="aed-field"><span>Engagement</span><span className="aed-input"><input className="aed-num" inputMode="decimal" value={blankIfZero(draft.engagement_rate)} placeholder="0" onChange={(e) => change({ ...draft, engagement_rate: Math.min(100, Math.max(0, num(e.target.value))) })} /><em>%</em></span></label>
            </div>
            <div className="aed-followers">
              {draft.followers.map((f) => <div key={f.platform} className="aed-follower">
                <span className="aed-plat" style={{ ["--tone" as string]: SOCIAL_META[f.platform as SocialPlatform]?.color || "var(--accent)" }}>{f.platform in SOCIAL_META ? <SocialGlyph platform={f.platform as SocialPlatform} size={13} /> : null}{f.platform}</span>
                <span className="aed-input"><input className="aed-num" inputMode="numeric" aria-label={`${f.platform} followers`} value={blankIfZero(f.count)} placeholder="Followers" onChange={(e) => setFollower(f.platform, Math.max(0, Math.round(num(e.target.value.replace(/[\s,]/g, "")))))} />{f.count >= 1000 && <em>{compact(f.count)}</em>}</span>
                <button type="button" className="icon-btn" aria-label={`Remove ${f.platform}`} onClick={() => change({ ...draft, followers: draft.followers.filter((x) => x.platform !== f.platform) })}><Trash2 size={14} /></button>
              </div>)}
              <div className="aed-add">{addable.map((p) => <button key={p} type="button" className="aed-pill" onClick={() => change({ ...draft, followers: [...draft.followers, { platform: p, count: 0 }] })}><Plus size={12} />{p in SOCIAL_META && <SocialGlyph platform={p as SocialPlatform} size={12} />}{p} followers</button>)}{!morePlatforms && <button type="button" className="aed-link" onClick={() => setMorePlatforms(true)}>More platforms</button>}</div>
            </div>
          </section>

          <section className="aed-block">
            <h3><Globe2 size={14} /> Where they watch from</h3>
            {draft.top_countries.map((c, i) => <div key={i} className="aed-country">
              <span className="aed-rank" aria-hidden="true">{i + 1}</span>
              <div className="aed-country-pick"><CountryPicker label="" value={c.country} onChange={(v) => setCountry(i, { country: v })} /></div>
              <span className="aed-input aed-pct"><input className="aed-num" inputMode="decimal" aria-label={`${c.country || "Country"} share, percent`} value={blankIfZero(c.pct)} placeholder="0" onChange={(e) => setCountry(i, { pct: Math.min(100, Math.max(0, num(e.target.value))) })} /><em>%</em></span>
              <button type="button" className="icon-btn" aria-label={`Remove ${c.country || "this country"}`} onClick={() => change({ ...draft, top_countries: draft.top_countries.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
              <i className="aed-country-bar" aria-hidden="true"><b style={{ width: `${Math.min(100, c.pct)}%` }} /></i>
            </div>)}
            {draft.top_countries.length < 8 && <div className="aed-add">{quick.map((q) => <button key={q} type="button" className="aed-pill" onClick={() => addCountry(q)}><Plus size={12} />{q}</button>)}<button type="button" className="aed-pill ghost" onClick={() => addCountry()}><Plus size={12} />Other country</button></div>}
            <Meter rows={draft.top_countries.map((c) => ({ name: c.country, pct: c.pct }))} what="countries" />
          </section>

          <section className="aed-block">
            <h3><Users size={14} /> Ages <small>drag a bar, or type</small></h3>
            <div className="aed-ages">{ageCols.map((label) => <AgeColumn key={label} label={label} value={ageOf(label)} onChange={(v) => setAge(label, v)} />)}</div>
            <Meter rows={draft.age_ranges.map((x) => ({ name: x.range, pct: x.pct }))} what="ages" />
          </section>

          <section className="aed-block">
            <h3><Users size={14} /> Gender</h3>
            <GenderSplit female={draft.gender_female_pct} onChange={(v) => { const { gender_male_pct: _m, ...rest } = draft; change({ ...rest, gender_female_pct: v }); }} />
          </section>
        </div>
        <aside className="aed-preview" aria-label="Preview">
          <span className="aed-label">How it shows on the profile</span>
          <AudienceCard snap={clean} variant="mine" sub={`Set by you · ${basedOn === "verified" ? "started from their media kit" : basedOn === "claimed" ? "started from their email" : basedOn === "youtube" ? "started from YouTube" : "typed in"}`} />
        </aside>
      </div>

      <div className="aed-foot">
        <p>{problem && !hasNumbers(clean) && !dirty ? "Type a number or paste a block to start." : problem ? <span className="aed-problem">{problem}</span> : dirty ? "Draft saved on this device — close any time." : "Nothing changed yet."}</p>
        <div>{dirty && <Button variant="ghost" onClick={discard}>Discard</Button>}<Button onClick={save} disabled={!!problem}>Save my numbers</Button></div>
      </div>
    </div>
  </Modal>;
}
