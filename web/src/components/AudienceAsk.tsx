import { ArrowRight, Check, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { approveKit, autoApply, compareAudience, declineKit, type Review } from "../lib/audience";
import { useAudienceAsks, type AudienceAsk } from "../hooks/useAudienceAsks";
import { freeStage, stageBusy, STAGE_FREE, takeStage } from "../lib/popupStage";
import { dateLabel, pctText } from "../lib/utils";
import type { AudienceSnapshot, Creator } from "../types";

// "New media kit — use it?" A kit that arrives while your own audience numbers are on file waits for your yes or
// no: here as a popup (once per kit, per browser — "Later" leaves it on the profile and in Needs attention), on the
// profile itself, and on the dashboard. Also here, for every influencer: after you pressed "Check emails" or
// "Add file", the kit that turns up replaces your numbers without asking (lib/audience.ts → autoApply).

const ID = "audience-ask";
const seenKey = (uid: string) => `if.aud-asked.${uid}`;
const readSeen = (uid: string): string[] => { try { return JSON.parse(localStorage.getItem(seenKey(uid)) || "[]"); } catch { return []; } };
const writeSeen = (uid: string, keys: string[]) => { try { localStorage.setItem(seenKey(uid), JSON.stringify(keys.slice(-200))); } catch { /* private mode */ } };
const kitWord = (k?: string) => (k === "stats_screenshot" ? "stats screenshot" : "media kit");
const askId = (c: Creator, r: Review) => `${c.id}|${r.key}`;

export function AudienceLayer() {
  const data = useData();
  const { toast } = useToast();
  const asks = useAudienceAsks();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState<AudienceAsk[] | null>(null);
  const [turn, setTurn] = useState(0);
  const uid = data.profile.id || "";
  const applied = useRef(new Set<string>());

  // You asked for their numbers (Check emails / Add file): the kit that turns up replaces yours — no question.
  useEffect(() => {
    if (!data.ready) return;
    for (const c of data.creators) {
      const a = c.audience;
      if (!a?.manual || !a.apply_next) continue;
      const next = autoApply(a);
      const key = `${c.id}|${a.verified?.file_id || a.verified?.at || ""}`;
      if (!next || applied.current.has(key)) continue;
      applied.current.add(key);
      data.updateCreator(c.id, { audience: next }, { activity: `${c.name}: their ${kitWord(a.verified?.kind)} replaced your audience numbers (you asked)` });
      toast(`${c.name}'s ${kitWord(a.verified?.kind)} replaced your numbers, as you asked`, "success", { label: "Undo", run: () => data.updateCreator(c.id, { audience: a }, { quiet: true }) });
    }
  }, [data.ready, data.creators]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const again = () => setTurn((t) => t + 1); window.addEventListener(STAGE_FREE, again); return () => window.removeEventListener(STAGE_FREE, again); }, []);
  useEffect(() => {
    if (!data.ready || !uid || open || !pathname.startsWith("/app")) return;
    const seen = new Set(readSeen(uid));
    // Not while you're on that influencer's profile — the choice is right there.
    const fresh = asks.filter((x) => !seen.has(askId(x.creator, x.review)) && !pathname.endsWith(`/influencers/${x.creator.id}`));
    if (!fresh.length) return;
    const t = window.setTimeout(() => { if (!stageBusy(ID) && takeStage(ID)) setOpen(fresh); }, 900);
    return () => window.clearTimeout(t);
  }, [asks, data.ready, uid, open, pathname, turn]);

  const done = useCallback((list: AudienceAsk[]) => {
    writeSeen(uid, [...readSeen(uid), ...list.map((x) => askId(x.creator, x.review))]);
  }, [uid]);
  const later = useCallback(() => { if (open) done(open); setOpen(null); freeStage(ID); }, [open, done]);
  const next = (rest: AudienceAsk[]) => { if (rest.length) setOpen(rest); else { setOpen(null); freeStage(ID); } };
  if (!open?.length) return null;
  const [cur, ...rest] = open;
  const decide = (yes: boolean) => {
    const c = data.creators.find((x) => x.id === cur.creator.id);
    const a = c?.audience;
    done([cur]);
    if (!c || !a) return next(rest);
    data.updateCreator(c.id, { audience: yes ? approveKit(a) : declineKit(a) }, { activity: yes ? `${c.name}: their ${kitWord(cur.review.snap.kind)} replaced your audience numbers` : `${c.name}: kept your audience numbers over their ${kitWord(cur.review.snap.kind)}` });
    toast(yes ? `Using ${c.name}'s ${kitWord(cur.review.snap.kind)} — yours are kept to bring back` : `Kept your numbers for ${c.name} — you won't be asked about this kit again`, "success", { label: "Undo", run: () => data.updateCreator(c.id, { audience: a }, { quiet: true }) });
    next(rest);
  };
  return <AudiencePopup ask={cur} more={rest.length} onYes={() => decide(true)} onNo={() => decide(false)} onLater={later} onOpen={() => { done(open); setOpen(null); freeStage(ID); navigate(`/app/influencers/${cur.creator.id}#audience`); }} />;
}

/** Up to three bars of one audience: the countries, else the ages. */
const barsOf = (s: Pick<AudienceSnapshot, "top_countries" | "age_ranges">) => (s.top_countries.length ? s.top_countries.map((c) => ({ name: c.country, pct: c.pct })) : [...s.age_ranges].sort((a, b) => b.pct - a.pct).map((x) => ({ name: x.range, pct: x.pct }))).slice(0, 3);

function MiniCard({ title, bars, tone }: { title: string; bars: { name: string; pct: number }[]; tone: "mine" | "theirs" }) {
  const max = Math.max(1, ...bars.map((b) => b.pct));
  return <span className={`ap-mini ${tone}`}>
    <b>{title}</b>
    {bars.length ? bars.map((b, i) => <span key={b.name} className="ap-mini-row"><em>{b.name}</em><i><s style={{ width: `${(b.pct / max) * 100}%`, animationDelay: `${0.35 + i * 0.08}s` }} /></i><strong>{pctText(b.pct)}%</strong></span>) : <span className="ap-mini-row empty"><em>Views and reach</em></span>}
  </span>;
}

function AudiencePopup({ ask, more, onYes, onNo, onLater, onOpen }: { ask: AudienceAsk; more: number; onYes: () => void; onNo: () => void; onLater: () => void; onOpen: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const { creator, review } = ask;
  const mine = creator.audience?.manual;
  const diff = mine ? compareAudience(mine, review.snap) : [];
  useEffect(() => {
    primary.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onLater(); return; }
      if (e.key !== "Tab" || !card.current) return;
      const f = Array.from(card.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onLater, review.key]);
  return <div className="bp-scrim ap-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onLater(); }}>
    <div ref={card} key={review.key} className="bp ap" role="alertdialog" aria-modal="true" aria-labelledby="ap-title" aria-describedby="ap-lead">
      <div className="ap-stage" aria-hidden="true">
        <MiniCard title="Yours" bars={mine ? barsOf(mine) : []} tone="mine" />
        <span className="ap-swap"><ArrowRight size={18} /></span>
        <MiniCard title={`Their ${kitWord(review.snap.kind)}`} bars={barsOf(review.snap)} tone="theirs" />
        <button type="button" className="bp-x" onClick={onLater} aria-label="Decide later"><X size={17} /></button>
      </div>
      <div className="bp-body">
        <span className="bp-eyebrow ap-eyebrow">New {kitWord(review.snap.kind)}{more ? ` · ${more} more waiting` : ""}</span>
        <h2 id="ap-title">{creator.name} sent new audience numbers.</h2>
        <p id="ap-lead" className="bp-lead">You entered your own numbers{mine?.at ? ` on ${dateLabel(mine.at)}` : ""}, so they stay until you choose. Their {kitWord(review.snap.kind)}{review.snap.filename ? <> (<b>{review.snap.filename}</b>)</> : null} from {dateLabel(review.snap.at)} says:</p>
        {diff.length > 0 && <div className="aud-diff ap-diff" role="table" aria-label="Your numbers next to theirs">
          <div role="row" className="aud-diff-head"><span role="columnheader">What changes</span><span role="columnheader">Yours</span><span role="columnheader">Theirs</span></div>
          {diff.slice(0, 5).map((d) => <div role="row" key={d.label}><span role="cell">{d.label}</span><span role="cell" className="mine">{d.mine}</span><span role="cell" className="theirs"><ArrowRight size={11} aria-hidden="true" />{d.theirs}</span></div>)}
        </div>}
        <div className="bp-actions">
          <button ref={primary} type="button" className="bp-go ap-go" onClick={onYes}><Check size={16} /> Use theirs</button>
          <button type="button" className="bp-later" onClick={onNo}>Keep mine</button>
          <span className="ap-links"><button type="button" className="aed-link" onClick={onOpen}>Open profile</button><button type="button" className="aed-link" onClick={onLater}>Decide later</button></span>
        </div>
        <p className="bp-foot">Keep mine = you won't be asked about this kit again. “Check emails” or “Add file” on the profile brings their numbers in any time.</p>
      </div>
    </div>
  </div>;
}
