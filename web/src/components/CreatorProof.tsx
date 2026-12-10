import { AlertTriangle, ArrowRight, BadgeCheck, Check, Clock3, Download, ExternalLink, FileImage, FileText, Hourglass, Link2, LoaderCircle, MailSearch, PenLine, RefreshCcw, RotateCcw, ScanSearch, Sparkles, Trash2, Undo2, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useData } from "../contexts/DataContext";
import { useGmail } from "../contexts/GmailContext";
import { useToast } from "../contexts/ToastContext";
import { applyNextLive, approveKit, compareAudience, declineKit, hasNumbers, removeMine, restoreMine, reviewOf, saveManual, wantTheirs, type AudienceDraft } from "../lib/audience";
import { hasSupabase, supabase } from "../lib/supabase";
import { dateKeep, relativeTime } from "../lib/utils";
import type { Creator, CreatorAudience, CreatorFile, ManualAudience } from "../types";
import { AudienceCard } from "./AudienceCard";
import { AudienceEditor, type StartFrom } from "./AudienceEditor";
import { Button } from "./ui";

// Audience & proof: numbers from a media kit or stats screenshot are
// "Verified"; numbers the creator only typed in an email are "Their words"
// and carry a caution; numbers you entered yourself are "Your numbers" and
// win (lib/audience.ts). A newer kit waits for your yes or no here, in a popup
// and on the dashboard. Below, every file they sent (or you uploaded) —
// downloadable, with what the AI check made of it.

const KIND_LABEL: Record<CreatorFile["kind"], string> = { media_kit: "Media kit", rate_card: "Rate card", stats_screenshot: "Stats screenshot", other: "Not a media kit", unknown: "Not checked yet" };
const MAX = 10 * 1024 * 1024;
const MAGIC: [string, number[]][] = [["application/pdf", [0x25, 0x50, 0x44, 0x46]], ["image/png", [0x89, 0x50, 0x4e, 0x47]], ["image/jpeg", [0xff, 0xd8, 0xff]]];
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const sniff = (b: Uint8Array) => {
  for (const [mime, sig] of MAGIC) if (sig.every((x, i) => b[i] === x)) return mime;
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
};
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Fresh audience slots from the server for one influencer (a few hundred bytes), on top of your own fields. */
async function freshAudience(id: string, local: CreatorAudience): Promise<CreatorAudience | null> {
  const { data, error } = await supabase.from("creators").select("audience").eq("id", id).maybeSingle();
  if (error || !data) return null;
  const a = (data.audience || {}) as CreatorAudience;
  return { ...local, verified: a.verified || local.verified, claimed: a.claimed || local.claimed };
}

const kitWord = (k?: string) => (k === "stats_screenshot" ? "stats screenshot" : "media kit");

export function AudienceProof({ creator }: { creator: Creator }) {
  const { user } = useAuth();
  const data = useData();
  const { toast } = useToast();
  const { hash } = useLocation();
  const [files, setFiles] = useState<CreatorFile[] | null>(null);
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<StartFrom | null>(null);
  const [showTheirs, setShowTheirs] = useState(false);
  const [peek, setPeek] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const first = creator.name.split(" ")[0] || creator.name;
  const a: CreatorAudience = creator.audience || {};
  const mine = a.manual && hasNumbers(a.manual) ? a.manual : undefined;
  const verified = a.verified && hasNumbers(a.verified) ? a.verified : undefined;
  const claimed = a.claimed && hasNumbers(a.claimed) ? a.claimed : undefined;
  const review = reviewOf(a);
  const waitingForKit = !!mine && applyNextLive(a);
  const gmail = useGmail();
  const waiting = (f: CreatorFile) => gmail.ai && f.status === "stored" && f.storage !== "link" && (f.ai_attempts || 0) < 3 && !f.verdict;

  // Opened from the popup or the dashboard: land on this section.
  useEffect(() => { if (hash === "#audience") section.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }, [hash]);

  const write = (next: CreatorAudience, activity: string) => data.updateCreator(creator.id, { audience: next }, { activity });
  const withUndo = (before: CreatorAudience, text: string) => toast(text, "success", { label: "Undo", run: () => data.updateCreator(creator.id, { audience: before }, { quiet: true }) });

  const saveMine = (draft: AudienceDraft, basedOn: ManualAudience["based_on"]) => {
    const before = a;
    write(saveManual(a, draft, basedOn), `${creator.name}: audience numbers set by you`);
    setEditing(null);
    withUndo(before, mine ? "Your numbers are updated" : `Saved — your numbers are used for ${creator.name} everywhere now`);
  };
  const useTheirs = () => {
    if (!review) return;
    const before = a;
    write(approveKit(a), `${creator.name}: their ${kitWord(review.snap.kind)} replaced your audience numbers`);
    setPeek(false);
    withUndo(before, `Using their ${kitWord(review.snap.kind)} — yours are kept, “Bring mine back” any time`);
  };
  const keepMine = () => {
    if (!review) return;
    const before = a;
    write(declineKit(a), `${creator.name}: kept your audience numbers over their ${kitWord(review.snap.kind)}`);
    setPeek(false);
    withUndo(before, "Kept yours — you won't be asked about this kit again");
  };
  const bringBack = () => { const before = a; write(restoreMine(a), `${creator.name}: your audience numbers are back`); withUndo(before, "Your numbers are back"); };
  const stopMine = () => { const before = a; write(removeMine(a), `${creator.name}: stopped using your audience numbers`); withUndo(before, verified ? `Using their ${kitWord(verified.kind)} again` : "Your numbers are put away — “Bring mine back” any time"); };
  const cancelWait = () => { const { apply_next: _x, ...rest } = a; data.updateCreator(creator.id, { audience: rest }, { quiet: true }); };

  /** After Check emails / Add file / Check it with AI: their newest kit comes in — over yours, since you asked. */
  const takeFresh = async (asked: CreatorAudience) => {
    const fresh = await freshAudience(creator.id, asked);
    if (!fresh) return "";
    const changed = JSON.stringify(fresh.verified) !== JSON.stringify(asked.verified) || JSON.stringify(fresh.claimed) !== JSON.stringify(asked.claimed);
    if (fresh.manual && applyNextLive(fresh) && reviewOf(fresh)) {
      data.updateCreator(creator.id, { audience: approveKit(fresh) }, { activity: `${creator.name}: their ${kitWord(fresh.verified?.kind)} replaced your audience numbers (you asked)` });
      return "replaced";
    }
    if (changed) data.updateCreator(creator.id, { audience: fresh }, { quiet: true });
    return changed ? "new" : "";
  };
  const askForTheirs = () => {
    if (!mine) return a;
    const next = wantTheirs(a);
    data.updateCreator(creator.id, { audience: next }, { quiet: true });
    return next;
  };

  const load = useCallback(async () => {
    if (!hasSupabase) return setFiles([]);
    const { data: rows, error } = await supabase.from("creator_files").select("id, creator_id, path, filename, mime, size, source, mailbox, received_at, kind, status, verdict, storage, url, ai_attempts").eq("creator_id", creator.id).order("received_at", { ascending: false }).limit(50);
    setFiles(error ? [] : ((rows || []) as CreatorFile[]));
  }, [creator.id]);
  useEffect(() => { void load(); }, [load]);

  const download = async (file: CreatorFile) => {
    if (file.storage === "link") {
      if (/^https:\/\//.test(file.url || "")) window.open(file.url, "_blank", "noopener,noreferrer");
      return;
    }
    setBusy(`dl:${file.id}`);
    if (file.storage === "gmail") {
      // Big files stay in Gmail (no storage used) — the server fetches it for you.
      const { data: blob, error } = await supabase.functions.invoke("gmail-sync", { body: { action: "download_file", id: file.id } });
      setBusy("");
      if (error || !(blob instanceof Blob)) return toast("Couldn't get the file from Gmail — is that mailbox still connected?", "error");
      const url = URL.createObjectURL(new Blob([blob], { type: file.mime }));
      const link = document.createElement("a");
      link.href = url; link.download = file.filename || "file"; link.rel = "noopener";
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return;
    }
    const { data: signed, error } = await supabase.storage.from("creator-files").createSignedUrl(file.path, 60, { download: file.filename || true });
    setBusy("");
    if (error || !signed?.signedUrl) return toast("Couldn't open the file", "error");
    window.open(signed.signedUrl, "_blank", "noopener");
  };
  const remove = async (file: CreatorFile) => {
    if (!confirm(`Delete “${file.filename}”? The audience numbers it filled in stay on the profile.`)) return;
    setBusy(`rm:${file.id}`);
    if ((file.storage || "bucket") === "bucket" && file.path) await supabase.storage.from("creator-files").remove([file.path]);
    const { error } = await supabase.from("creator_files").delete().eq("id", file.id);
    setBusy("");
    if (error) return toast("Couldn't delete", "error");
    setFiles((list) => (list || []).filter((f) => f.id !== file.id));
    toast("File deleted");
  };
  const analyze = async (file: CreatorFile, asked = askForTheirs()) => {
    setBusy(`ai:${file.id}`);
    const { data: res, error } = await supabase.functions.invoke("gmail-sync", { body: { action: "analyze_file", id: file.id } });
    setBusy("");
    const msg = (res as { error?: string; verdict?: string } | null)?.error || (error ? "Couldn't check the file" : "");
    if (msg) return toast(/GEMINI|ANTHROPIC|not set up|AI reading/i.test(msg) ? "AI reading isn't switched on yet — add a Claude key or a free Gemini key in Settings → Your API keys" : msg, /queued/i.test(msg) ? "info" : "error");
    const took = await takeFresh(asked);
    toast(took === "replaced" ? `Their ${kitWord(file.kind)} replaced your numbers — “Bring mine back” undoes it` : (res as { verdict?: string })?.verdict || "File checked");
    void load();
  };
  /** "It's theirs": a file the check left out (no name on it, a name read wrongly) — its numbers are used now. */
  const confirmTheirs = async (file: Pick<CreatorFile, "id" | "kind">, asked = askForTheirs()) => {
    setBusy(`ok:${file.id}`);
    const { data: res, error } = await supabase.functions.invoke("gmail-sync", { body: { action: "confirm_file", id: file.id } });
    setBusy("");
    const out = res as { error?: string; verdict?: string; updated?: boolean } | null;
    if (out?.error || error) return toast(out?.error || `Couldn't use the file — ${navigator.onLine ? "try again in a moment" : "you're offline"}`, "error");
    const took = await takeFresh(asked);
    toast(took === "replaced" ? `Their ${kitWord(file.kind)} replaced your numbers — “Bring mine back” undoes it` : out?.updated ? `Using it — ${creator.name}'s numbers from this ${kitWord(file.kind)} are in` : out?.verdict || "File checked");
    void load();
  };
  const canConfirm = (f: CreatorFile) => (f.status === "stored" || f.status === "rejected") && f.storage !== "link" && ["media_kit", "rate_card", "stats_screenshot"].includes(f.kind) && !!f.verdict && !/^(Not used|Too large|Couldn't open)/.test(f.verdict);

  const rescan = async () => {
    const asked = askForTheirs();
    setBusy("rescan");
    const { data: res0, error } = await supabase.functions.invoke("gmail-sync", { body: { action: "rescan_creator", id: creator.id } });
    setBusy("");
    const res = res0 as { files?: number; used?: number; emails?: number; left?: number; error?: string } | null;
    if (error || !res || res.error) return toast(res?.error || "Couldn't check their emails right now", "error");
    const took = await takeFresh(asked);
    const kit = took === "replaced" ? " Their kit replaced your numbers — “Bring mine back” undoes it." : mine && (res.files || 0) > 0 ? " Their kit replaces your numbers once it's read." : "";
    const usedNow = res.used ? `Now using ${res.used} of their file${res.used === 1 ? "" : "s"} that ${res.used === 1 ? "was" : "were"} left unchecked. ` : "";
    toast(usedNow + (res.files ? `Found ${res.files} new file${res.files === 1 ? "" : "s"} in ${res.emails} email${res.emails === 1 ? "" : "s"}${res.left ? ` — ${res.left} more checked on the next sync` : ""}` : res.emails ? `Checked ${res.emails} email${res.emails === 1 ? "" : "s"} — no new kit${res.left ? `, ${res.left} more on the next sync` : ""}` : "No emails from them yet. If they wrote from another address, add it as their second email.") + kit);
    void load();
  };
  const upload = async (picked: File | undefined) => {
    if (!picked || !user) return;
    if (picked.size > MAX) return toast("That file is over 10 MB", "error");
    const bytes = new Uint8Array(await picked.arrayBuffer());
    const mime = sniff(bytes);
    if (!mime) return toast("Only PDFs and images (PNG, JPG, WEBP) can be added", "error");
    setBusy("upload");
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (x) => x.toString(16).padStart(2, "0")).join("");
    const path = `${user.id}/${creator.id}/${hash.slice(0, 16)}.${EXT[mime]}`;
    // The path is the file's own fingerprint: the same file again is already stored (fine, not an error).
    const up = await supabase.storage.from("creator-files").upload(path, bytes, { contentType: mime, upsert: false });
    if (up.error && !/exists|duplicate/i.test(up.error.message)) {
      setBusy("");
      return toast(/quota|size|exceed|row-level/i.test(up.error.message) ? "Storage is full (300 MB) — delete old files first, then add this one" : `Upload failed — ${navigator.onLine ? "try again in a moment" : "you're offline"}. The file wasn't added.`, "error");
    }
    const { data: row, error } = await supabase.from("creator_files").insert({ user_id: user.id, creator_id: creator.id, path, filename: picked.name.replace(/[^\w.\- ()]+/g, "_").slice(0, 120), mime, size: bytes.length, sha256: hash, source: "upload" }).select("id, kind").maybeSingle();
    setBusy("");
    if (error && !/duplicate/i.test(error.message)) return toast("Couldn't save the file", "error");
    if (error) {
      // The same file is already on their profile (often from their email). You added it again: that says it's theirs.
      const { data: same } = await supabase.from("creator_files").select("id, kind, status").eq("creator_id", creator.id).eq("sha256", hash).maybeSingle();
      const was = same as Pick<CreatorFile, "id" | "kind" | "status"> | null;
      if (was && was.status !== "analyzed") { toast("That file is already here — using it as theirs"); await confirmTheirs(was, askForTheirs()); return; }
      toast(was?.status === "analyzed" ? "That file is already here and its numbers are in use" : "That file is already here");
      return void load();
    }
    // You added it: read it now, and its numbers replace yours without asking.
    const asked = askForTheirs();
    if (row?.id && gmail.ai) { toast("File added — reading it now"); await analyze({ ...(row as { id: string; kind: CreatorFile["kind"] }) } as CreatorFile, asked); return; }
    toast(mine ? "File added — once it's read, its numbers replace yours" : "File added");
    void load();
  };

  const diff = review && mine ? compareAudience(mine, review.snap) : [];
  const kitName = review ? (review.snap.filename || kitWord(review.snap.kind)) : "";

  return <section id="audience" ref={section} className="detail-section proof-section">
    <div className="detail-section-head"><div><span>Audience & proof</span><h2>Who watches {first}</h2></div><div className="proof-head-actions">{gmail.connected && <Button size="sm" variant="ghost" onClick={() => void rescan()} loading={busy === "rescan"} title={mine ? "Look through their emails again — a kit found replaces your numbers" : "Look through their emails again for media kits, links and prices"}><RefreshCcw size={14} /> Check emails</Button>}<Button size="sm" variant="ghost" onClick={() => input.current?.click()} loading={busy === "upload"} title={mine ? "Add their kit — once read, its numbers replace yours" : "Add a media kit or a stats screenshot"}><Upload size={14} /> Add file</Button></div><input ref={input} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" hidden onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} /></div>

    {review && !review.declined && !waitingForKit && mine && <div className="aud-review" role="region" aria-label="New audience to review">
      <div className="aud-review-head">
        <span className="aud-review-icon" aria-hidden="true"><Sparkles size={17} /></span>
        <div><b>{creator.name} sent a new {kitWord(review.snap.kind)}</b><small>{kitName} · {dateKeep(review.snap.at)} · your numbers stay until you choose</small></div>
      </div>
      {diff.length > 0 && <div className="aud-diff" role="table" aria-label="Your numbers next to theirs">
        <div role="row" className="aud-diff-head"><span role="columnheader">What changes</span><span role="columnheader">Yours</span><span role="columnheader">Their kit</span></div>
        {diff.map((d) => <div role="row" key={d.label}><span role="cell">{d.label}</span><span role="cell" className="mine">{d.mine}</span><span role="cell" className="theirs"><ArrowRight size={11} aria-hidden="true" />{d.theirs}</span></div>)}
      </div>}
      {peek && <AudienceCard snap={review.snap} variant="verified" />}
      <div className="aud-review-actions"><Button size="sm" onClick={useTheirs}><Check size={14} /> Use theirs</Button><Button size="sm" variant="secondary" onClick={keepMine}>Keep mine</Button><button type="button" className="aed-link" aria-expanded={peek} onClick={() => setPeek((v) => !v)}>{peek ? "Hide their kit" : "See their whole kit"}</button></div>
    </div>}
    {review?.declined && !waitingForKit && <p className="aud-line"><Undo2 size={13} aria-hidden="true" /><span>You kept your numbers over their {kitWord(review.snap.kind)} of {dateKeep(review.snap.at)}.</span><button type="button" className="aed-link" onClick={useTheirs}>Use theirs instead</button></p>}
    {waitingForKit && <p className="aud-line is-wait"><Hourglass size={13} aria-hidden="true" /><span>You asked for their numbers — the next kit found replaces yours.</span><button type="button" className="aed-link" onClick={cancelWait}>Keep mine instead</button></p>}
    {!mine && a.replaced && <p className="aud-line"><RotateCcw size={13} aria-hidden="true" /><span>{verified ? `Their ${kitWord(verified.kind)} replaced your numbers` : "Your numbers are put away"} on {dateKeep(a.replaced.replaced_at)}.</span><button type="button" className="aed-link" onClick={bringBack}>Bring mine back</button></p>}

    {mine ? <div className="aud-stack">
      <AudienceCard snap={mine} variant="mine" actions={<><Button size="sm" variant="secondary" onClick={() => setEditing("mine")}><PenLine size={13} /> Edit</Button><button type="button" className="icon-btn" title={verified ? `Stop using yours — show their ${kitWord(verified.kind)}` : "Put your numbers away"} aria-label="Stop using your numbers" onClick={stopMine}><Undo2 size={14} /></button></>} />
      {(verified || claimed) && <div className="aud-theirs">
        <button type="button" className="aud-theirs-toggle" aria-expanded={showTheirs} onClick={() => setShowTheirs((v) => !v)}><span>{[verified && `Their ${kitWord(verified.kind)} · ${dateKeep(verified.at)}`, claimed && `their email · ${dateKeep(claimed.at)}`].filter(Boolean).join(" · ")}</span><em>{showTheirs ? "Hide" : "Compare"}</em></button>
        {showTheirs && <div className="aud-grid">{verified && <AudienceCard snap={verified} variant="verified" sub={`Not in use — your numbers win · ${dateKeep(verified.at)}`} />}{claimed && <AudienceCard snap={claimed} variant="claimed" />}</div>}
      </div>}
    </div>
      : verified || claimed ? <div className="aud-grid">{verified && <AudienceCard snap={verified} variant="verified" actions={<Button size="sm" variant="ghost" onClick={() => setEditing("verified")}><PenLine size={13} /> Edit</Button>} />}{claimed && <AudienceCard snap={claimed} variant="claimed" actions={<Button size="sm" variant="ghost" onClick={() => setEditing("claimed")}><PenLine size={13} /> Make mine</Button>} />}</div>
      : <div className="aud-empty">
        <p>No audience numbers for {creator.name} yet. A media kit or analytics screenshot they email is read automatically — or don't wait:</p>
        <div className="aud-empty-tiles">
          <button type="button" className="aud-tile is-main" onClick={() => setEditing("youtube")}><span aria-hidden="true"><PenLine size={18} /></span><b>Enter numbers</b><small>Type or paste them — countries, ages, gender, views</small></button>
          <button type="button" className="aud-tile" onClick={() => input.current?.click()}><span aria-hidden="true"><Upload size={18} /></span><b>Add their file</b><small>A media kit or stats screenshot — read for you</small></button>
          {gmail.connected && <button type="button" className="aud-tile" onClick={() => void rescan()} disabled={busy === "rescan"}><span aria-hidden="true">{busy === "rescan" ? <LoaderCircle size={18} className="spin" /> : <MailSearch size={18} />}</span><b>Check their emails</b><small>Look for a kit or a link they sent</small></button>}
        </div>
      </div>}

    <div className="proof-files">
      <span className="proof-files-label">Files {files && files.length > 0 ? `· ${files.length}` : ""}</span>
      {files === null ? <p className="muted-copy"><LoaderCircle size={13} className="spin" /> Loading…</p>
        : !files.length ? <p className="muted-copy">Media kits, rate cards and stats screenshots they email you appear here, ready to download.</p>
        : <ul>{files.map((f) => <li key={f.id} className={`pf-${f.status}`}>
          <span className="pf-icon">{f.storage === "link" ? <Link2 size={16} /> : f.mime === "application/pdf" ? <FileText size={16} /> : <FileImage size={16} />}</span>
          <div className="pf-main"><strong title={f.filename}>{f.filename || "file"}</strong><small><em className={`pf-kind kind-${f.kind}`}>{f.status === "rejected" ? <AlertTriangle size={10} /> : f.status === "analyzed" ? <BadgeCheck size={10} /> : null}{f.storage === "link" ? "Kit link" : KIND_LABEL[f.kind]}</em>{waiting(f) && <em className="pf-kind kind-queue"><Clock3 size={10} />Waiting for AI</em>}{f.source === "gmail" ? `from Gmail${f.mailbox ? ` (${f.mailbox})` : ""}` : "uploaded"} · {relativeTime(f.received_at)}{f.storage !== "link" ? ` · ${kb(f.size)}` : ""}{f.storage === "gmail" ? " · kept in Gmail" : ""}</small>{f.verdict && <p>{f.verdict}</p>}{canConfirm(f) && <button type="button" className="aed-link pf-confirm" title={`Use this file's audience numbers and prices for ${creator.name}`} onClick={() => void confirmTheirs(f)} disabled={!!busy}>{busy === `ok:${f.id}` ? <LoaderCircle size={12} className="spin" aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}It's theirs — use it</button>}</div>
          <div className="pf-actions">{f.status === "stored" && f.storage !== "link" && <button type="button" className="icon-btn" title="Check it with AI" aria-label="Check it with AI" onClick={() => void analyze(f)} disabled={!!busy}>{busy === `ai:${f.id}` ? <LoaderCircle size={15} className="spin" /> : <ScanSearch size={15} />}</button>}<button type="button" className="icon-btn" title={f.storage === "link" ? "Open link" : "Download"} aria-label={`${f.storage === "link" ? "Open" : "Download"} ${f.filename}`} onClick={() => void download(f)} disabled={!!busy}>{busy === `dl:${f.id}` ? <LoaderCircle size={15} className="spin" /> : f.storage === "link" ? <ExternalLink size={15} /> : <Download size={15} />}</button><button type="button" className="icon-btn danger" title="Delete" aria-label={`Delete ${f.filename}`} onClick={() => void remove(f)} disabled={!!busy}><Trash2 size={15} /></button></div>
        </li>)}</ul>}
    </div>
    <AudienceEditor creator={creator} open={editing !== null} start={editing || undefined} onClose={() => setEditing(null)} onSave={saveMine} />
  </section>;
}
