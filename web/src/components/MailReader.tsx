import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowDownLeft, ArrowUpRight, CalendarClock, ChevronDown, ChevronsUpDown, CloudOff, ExternalLink, Loader2, Mail, MessagesSquare, Paperclip, RotateCcw, Search, Unplug, X } from "lucide-react";
import { createPortal } from "react-dom";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { gmailThreadUrl, invoke } from "../contexts/GmailContext";
import { linkPieces, shortLink, sizeWords, threadsOf, THREADS_MAX, type MailMsg, type MailThread } from "../lib/mailRead";
import type { EmailEvent } from "../types";

// Reading whole emails (owner, Dec 8 2026 — "see the entire email, not half of it; and the whole email history in a
// popup, for influencers and each brand person, without opening the conversation"). Emails come straight from Gmail
// when you open them (gmail-sync `read_mail`), are kept in memory for this visit only, and are never stored. Until
// they arrive, what sync already knows (subject, first lines, who, when) shows at once — the reader never starts blank.

// ----- loading -------------------------------------------------------------------------------------------

type Entry = { thread: MailThread; stamp: string };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const inflight = new Map<string, Promise<void>>();
const ping = () => listeners.forEach((l) => l());
const NONE: EmailEvent[] = [];

/** A thread's newest activity as sync knows it: a cached read older than that is read again. */
const stampOf = (events: EmailEvent[], id: string) => events.reduce((m, e) => (e.thread_id === id && e.at > m ? e.at : m), "");

async function fetchThreads(entityId: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += THREADS_MAX) {
    const part = ids.slice(i, i + THREADS_MAX);
    const res = await invoke<{ threads?: MailThread[] }>("gmail-sync", { action: "read_mail", entityId, threadIds: part });
    if (res.error || !res.data?.threads) throw new Error(res.status === 0 || !navigator.onLine ? "offline" : res.error || "Couldn't read these emails.");
    for (const t of res.data.threads) cache.set(t.id, { thread: t, stamp: "" });
  }
}

/** The whole threads, read once per visit (again when a newer email arrived). */
function useMailThreads(entityId: string, ids: string[], enabled = true) {
  const data = useData();
  const events = data.emailEvents || NONE;
  // `tick` moves on every finished read, so what's still stale is worked out again (a done read isn't "reading" forever).
  const [tick, force] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { const l = () => force((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  const key = ids.join(",");
  const stale = useMemo(() => ids.filter((id) => { const c = cache.get(id); return !c || (c.stamp && c.stamp < stampOf(events, id)); }), [key, events, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(async (which: string[]) => {
    if (!which.length) return;
    const k = `${entityId}:${which.join(",")}`;
    if (!inflight.has(k)) inflight.set(k, (async () => {
      try {
        await fetchThreads(entityId, which);
        for (const id of which) { const c = cache.get(id); if (c) c.stamp = stampOf(events, id); }
      } finally { inflight.delete(k); ping(); }
    })());
    setBusy(true); setError("");
    try { await inflight.get(k); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't read these emails."); } finally { setBusy(false); }
  }, [entityId, events]);
  useEffect(() => { if (enabled && stale.length) void load(stale); }, [enabled, stale.join(","), load]); // eslint-disable-line react-hooks/exhaustive-deps
  const threads = new Map(ids.map((id) => [id, cache.get(id)?.thread]));
  const retry = () => { for (const id of ids) { const c = cache.get(id); if (c && "error" in c.thread) cache.delete(id); } setError(""); void load(ids.filter((id) => !cache.has(id) || stale.includes(id))); };
  // Offline: the whole emails load by themselves once the connection is back (as the note promises).
  const retryRef = useRef(retry); retryRef.current = retry;
  useEffect(() => { if (error !== "offline") return; const back = () => retryRef.current(); window.addEventListener("online", back); return () => window.removeEventListener("online", back); }, [error]);
  return { threads, busy: busy || (enabled && stale.length > 0 && !error), error, retry };
}

// ----- one email -------------------------------------------------------------------------------------------

const when = (at: number) => {
  const d = new Date(at);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) })}, ${time}`;
};
const full = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
const initials = (name: string, email: string) => ((name || email).replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("") || "?").toUpperCase();

/** Text with clickable links (http, https, mailto only), long links shortened for reading. */
function Rich({ text, mark }: { text: string; mark?: string }) {
  const q = (mark || "").trim().toLowerCase();
  const hi = (s: string, key: string | number): ReactNode => {
    if (!q || q.length < 2) return s;
    const parts: ReactNode[] = [];
    let i = 0, n = 0;
    const low = s.toLowerCase();
    for (let at = low.indexOf(q); at >= 0; at = low.indexOf(q, at + q.length)) { parts.push(s.slice(i, at), <mark key={`${key}-${n++}`}>{s.slice(at, at + q.length)}</mark>); i = at + q.length; }
    parts.push(s.slice(i));
    return parts;
  };
  return <>{linkPieces(text).map((p, i) => p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow" title={p.href}>{hi(shortLink(p.t), i)}</a> : <Fragment key={i}>{hi(p.t, i)}</Fragment>)}</>;
}

const LONG_LINES = 16, LONG_CHARS = 1400;

/** One email: who, when, the whole text (a long one opens with one tap), the quote under it, attachments. */
export function MailMessage({ msg, mailbox, threadId, open = true, onToggle, mark, focus }: { msg: MailMsg; mailbox: string; threadId: string; open?: boolean; onToggle?: () => void; mark?: string; focus?: boolean }) {
  const long = msg.text.split("\n").length > LONG_LINES || msg.text.length > LONG_CHARS;
  const [whole, setWhole] = useState(!long || !!(mark && msg.text.toLowerCase().includes(mark.toLowerCase())));
  const [quote, setQuote] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focus) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [focus]);
  const who = msg.mine ? "You" : msg.from.name || msg.from.email;
  const recipients = [...msg.to, ...msg.cc];
  return <article ref={ref} className={`mr-msg${msg.mine ? " is-mine" : " is-theirs"}${open ? " is-open" : ""}${focus ? " is-focus" : ""}`} aria-label={`${who}, ${full(msg.at)}`}>
    <header className="mr-msg-head" onClick={onToggle} role={onToggle ? "button" : undefined} tabIndex={onToggle ? 0 : undefined} aria-expanded={onToggle ? open : undefined} onKeyDown={(e) => { if (onToggle && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onToggle(); } }}>
      <span className="mr-avatar" aria-hidden="true">{msg.mine ? <ArrowUpRight size={14} /> : initials(msg.from.name, msg.from.email)}</span>
      <span className="mr-who">
        <b><span className="mr-name" title={who}>{who}</span>{!msg.mine && msg.from.name && <small title={msg.from.email}>{msg.from.email}</small>}</b>
        {open ? (recipients.length || msg.mine ? <small className="mr-to">{recipients.length ? `to ${recipients.slice(0, 3).join(", ")}${recipients.length > 3 ? ` +${recipients.length - 3}` : ""}` : ""}{msg.mine && mailbox ? `${recipients.length ? " · " : ""}from ${mailbox}` : ""}</small> : null) : <small className="mr-peek">{msg.text.replace(/\s+/g, " ").slice(0, 160) || "(no text)"}</small>}
      </span>
      <span className="mr-when" title={full(msg.at)}>{msg.auto && <em className="mr-tag">Auto-reply</em>}{msg.scheduled && <em className="mr-tag is-sched"><CalendarClock size={11} aria-hidden="true" /> Not sent yet</em>}{msg.attachments.length > 0 && !open && <Paperclip size={12} aria-label={`${msg.attachments.length} attachment${msg.attachments.length === 1 ? "" : "s"}`} />}<time dateTime={new Date(msg.at).toISOString()}>{when(msg.at)}</time></span>
    </header>
    <div className="mr-fold" aria-hidden={!open}><div className="mr-fold-in">
      {open && <>
        <div className={`mr-body${whole ? "" : " is-clamped"}`}>{msg.text ? <Rich text={msg.text} mark={mark} /> : <span className="mr-empty-text">No text — only {msg.attachments.length ? "attachments" : "formatting"}.</span>}</div>
        {!whole && <button type="button" className="mr-whole" onClick={() => setWhole(true)}><ChevronDown size={14} aria-hidden="true" /> Read the whole email<small>{msg.text.split("\n").length} lines</small></button>}
        {msg.cut && <a className="mr-cut" href={gmailThreadUrl(mailbox, threadId)} target="_blank" rel="noopener noreferrer">This email is very long — the rest is in Gmail <ExternalLink size={11} aria-hidden="true" /></a>}
        {msg.attachments.length > 0 && <ul className="mr-files" aria-label="Attachments">{msg.attachments.map((f, i) => <li key={i}><Paperclip size={12} aria-hidden="true" /><span title={f.name}>{f.name}</span>{f.size > 0 && <small>{sizeWords(f.size)}</small>}</li>)}</ul>}
        {msg.quoted && <>
          <button type="button" className={`mr-quote-btn${quote ? " on" : ""}`} onClick={() => setQuote(!quote)} aria-expanded={quote} aria-label={quote ? "Hide the earlier mail" : "Show the earlier mail quoted under it"}><span aria-hidden="true">•••</span>{quote ? "Hide earlier mail" : "Earlier mail"}</button>
          {quote && <div className="mr-quoted"><Rich text={msg.quoted} mark={mark} /></div>}
        </>}
      </>}
    </div></div>
  </article>;
}

// ----- a thread ----------------------------------------------------------------------------------------------

/** The emails sync knows of, shown at once while Gmail answers (subject, first lines, who, when). */
/** Threads in the rail at first, and how many more each "Show older" adds. */
const RAIL_FIRST = 60;
const RAIL_MORE = 100;

function previewOf(events: EmailEvent[], threadId: string, name: string | ((email: string) => string)): MailMsg[] {
  return events.filter((e) => e.thread_id === threadId).sort((a, b) => (a.at < b.at ? -1 : 1)).map((e) => ({
    id: e.gmail_id, at: Date.parse(e.at), from: { name: e.direction === "out" ? "" : typeof name === "function" ? name(e.counterpart || "") : name, email: e.direction === "out" ? e.mailbox || "" : e.counterpart || "" }, to: [], cc: [],
    subject: e.subject || "", mine: e.direction === "out", text: e.snippet || "", quoted: "", attachments: [], ...(e.scheduled ? { scheduled: true } : {}),
  }));
}

function ThreadBody({ thread, preview, loading, mark, focusId, mailbox }: { thread?: MailThread; preview: MailMsg[]; loading: boolean; mark: string; focusId?: string; mailbox: string }) {
  const msgs = thread && "messages" in thread ? thread.messages : preview;
  const real = !!thread && "messages" in thread;
  const lastId = msgs[msgs.length - 1]?.id;
  // The newest email and the one you came for open; older ones are one line each — tap to read.
  const [opened, setOpened] = useState<Set<string>>(() => new Set([lastId, focusId].filter(Boolean) as string[]));
  useEffect(() => { setOpened((s) => new Set([...s, ...([lastId, focusId].filter(Boolean) as string[])])); }, [lastId, focusId]);
  const q = mark.trim().toLowerCase();
  const hit = (m: MailMsg) => q.length >= 2 && `${m.text}\n${m.quoted}\n${m.from.name} ${m.from.email}`.toLowerCase().includes(q);
  const allOpen = msgs.every((m) => opened.has(m.id));
  const toggle = (id: string) => setOpened((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const reduce = useReducedMotion();
  return <div className={`mr-thread${real ? "" : " is-preview"}`} aria-busy={loading}>
    {msgs.length > 2 && <button type="button" className="mr-expand-all" onClick={() => setOpened(allOpen ? new Set([lastId!]) : new Set(msgs.map((m) => m.id)))}><ChevronsUpDown size={13} aria-hidden="true" />{allOpen ? "Fold older emails" : `Open all ${msgs.length}`}</button>}
    {msgs.map((m, i) => <motion.div key={m.id || i} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16, ease: "easeOut", delay: reduce ? 0 : Math.min(i, 8) * 0.025 }}>
      <MailMessage msg={m} mailbox={mailbox} threadId={thread?.id || ""} open={opened.has(m.id) || hit(m)} onToggle={msgs.length > 1 ? () => toggle(m.id) : undefined} mark={mark} focus={m.id === focusId} />
    </motion.div>)}
    {!real && loading && <p className="mr-loading"><Loader2 size={13} className="spin" aria-hidden="true" /> Reading the whole emails from Gmail…</p>}
  </div>;
}

function ThreadProblem({ thread, onRetry }: { thread: Extract<MailThread, { error: string }>; onRetry: () => void }) {
  return <div className={`mr-problem code-${thread.code || "x"}`} role="status">
    {thread.code === "not_connected" ? <Unplug size={15} aria-hidden="true" /> : thread.code === "gone" ? <MessagesSquare size={15} aria-hidden="true" /> : <CloudOff size={15} aria-hidden="true" />}
    <span>{thread.error}{thread.code !== "gone" && thread.code !== "not_connected" ? "" : " What sync saw is below."}</span>
    {thread.code === "not_connected" ? <Link to="/app/settings#gmail">Open Settings</Link> : thread.code === "retry" ? <button type="button" onClick={onRetry}><RotateCcw size={12} aria-hidden="true" /> Try again</button> : null}
  </div>;
}

// ----- inline, in the Conversation ---------------------------------------------------------------------------

/** The whole email under a row of the Conversation (its thread is read once, then every row in it opens at once). */
export function InlineMail({ entityId, threadId, gmailId, name }: { entityId: string; threadId: string; gmailId: string; name: string }) {
  const data = useData();
  const { threads, busy, error, retry } = useMailThreads(entityId, [threadId]);
  const t = threads.get(threadId);
  const msg = t && "messages" in t ? t.messages.find((m) => m.id === gmailId) : undefined;
  const preview = previewOf((data.emailEvents || NONE), threadId, name).find((m) => m.id === gmailId);
  if (msg) return <div className="mr-inline"><MailMessage msg={msg} mailbox={t!.mailbox} threadId={threadId} /></div>;
  return <div className="mr-inline">
    {t && "error" in t ? <ThreadProblem thread={t} onRetry={retry} /> : error ? <div className="mr-problem" role="status"><CloudOff size={15} aria-hidden="true" /><span>{error === "offline" ? "You're offline — the whole email loads when you're back." : error}</span><button type="button" onClick={retry}><RotateCcw size={12} aria-hidden="true" /> Try again</button></div> : t && "messages" in t ? <p className="mr-loading">This email isn't in the Gmail thread any more.</p> : null}
    {preview && !(t && "messages" in t) && <div className="mr-ghost"><p>{preview.text || "(no text)"}</p>{busy && <span className="mr-shimmer" aria-hidden="true"><i /><i /><i /></span>}</div>}
    {busy && <p className="mr-loading"><Loader2 size={13} className="spin" aria-hidden="true" /> Reading the whole email…</p>}
  </div>;
}

// ----- the popup: the whole history with someone --------------------------------------------------------------

/** threads = exactly these (a brand person's own conversations); else every thread of the record (or of `person`). */
type HistoryProps = { open: boolean; onClose: () => void; entityId: string; name: string; person?: string; sub?: string; threads?: string[]; focus?: { threadId: string; gmailId?: string } };

/** Every email with this influencer (or this person at a brand), thread by thread — read only, nothing to send. */
export function MailHistory(props: HistoryProps) {
  return createPortal(<AnimatePresence>{props.open && <HistorySheet key="mh" {...props} />}</AnimatePresence>, document.body);
}

function HistorySheet({ onClose, entityId, name, person, sub, threads: only, focus }: HistoryProps) {
  const data = useData();
  const events = data.emailEvents || NONE;
  const onlyKey = only?.join(",") || "";
  const ids = useMemo(() => (only ? threadsOf(events.filter((e) => !!e.thread_id && only.includes(e.thread_id)), entityId) : threadsOf(events, entityId, person)), [events, entityId, person, onlyKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [active, setActive] = useState(focus?.threadId && ids.includes(focus.threadId) ? focus.threadId : ids[0] || "");
  // Whole emails from Gmail: the newest threads (one read) and the one you open — never hundreds at once. Older ones
  // show what sync saw until you open them.
  const wanted = useMemo(() => (ids.length <= THREADS_MAX ? ids : Array.from(new Set([...ids.slice(0, THREADS_MAX), active, focus?.threadId || ""].filter((id) => !!id && ids.includes(id))))), [ids, active, focus?.threadId]);
  const { threads, busy, error, retry } = useMailThreads(entityId, wanted);
  // This record's emails, grouped by thread once (not every thread against every email).
  const byThread = useMemo(() => {
    const want = new Set(ids);
    const m = new Map<string, EmailEvent[]>();
    for (const e of events) {
      if (!e.thread_id || !want.has(e.thread_id)) continue;
      const l = m.get(e.thread_id); if (l) l.push(e); else m.set(e.thread_id, [e]);
    }
    for (const l of m.values()) l.sort((a, b) => (a.at < b.at ? -1 : 1));
    return m;
  }, [events, ids]);
  const evOf = (id: string) => byThread.get(id) || NONE;
  const [railShown, setRailShown] = useState(RAIL_FIRST);
  const [query, setQuery] = useState("");
  const reduce = useReducedMotion();
  const sheet = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    const body = document.body.style.overflow; document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); closeRef.current(); }
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea");
      if (!typing && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "j" || e.key === "k") && ids.length > 1) {
        e.preventDefault();
        setActive((a) => { const i = ids.indexOf(a); const n = e.key === "ArrowDown" || e.key === "j" ? Math.min(ids.length - 1, i + 1) : Math.max(0, i - 1); return ids[n]; });
      }
      if (!typing && e.key === "/") { e.preventDefault(); sheet.current?.querySelector<HTMLInputElement>(".mr-search input")?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = body; prev?.focus?.(); };
  }, [ids]);
  // A brand's history spans its people: each thread says who it's with, and their emails carry their own name.
  const people = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of data.contacts || []) if (c.brand_id === entityId && c.email) m.set(c.email.toLowerCase(), [c.first_name, c.last_name].filter(Boolean).join(" "));
    return m;
  }, [data.contacts, entityId]);
  const brandWide = people.size > 0 && !person;
  const nameFor = brandWide ? (email: string) => people.get(email.toLowerCase()) || "" : name;
  const metaOf = (id: string) => {
    const evs = evOf(id);
    const withWho = evs.find((e) => e.counterpart)?.counterpart || "";
    const t = threads.get(id);
    const msgs = t && "messages" in t ? t.messages : null;
    const subject = (msgs?.[0]?.subject || evs[0]?.subject || "(no subject)").replace(/^(re|fwd?|aw|wg|tr|sv|vs):\s*/gi, "");
    const last = msgs ? msgs[msgs.length - 1]?.at : Date.parse(evs[evs.length - 1]?.at || "");
    const theirs = msgs ? msgs.some((m) => !m.mine) : evs.some((e) => e.direction === "in");
    return { subject, count: msgs?.length ?? evs.length, last, theirs, mailbox: (t?.mailbox || evs.find((e) => e.mailbox)?.mailbox || ""), lastMine: msgs ? !!msgs[msgs.length - 1]?.mine : evs[evs.length - 1]?.direction === "out", who: brandWide && withWho ? people.get(withWho.toLowerCase()) || withWho : "" };
  };
  const q = query.trim().toLowerCase();
  const matches = (id: string) => { if (q.length < 2) return true; const t = threads.get(id); const msgs = t && "messages" in t ? t.messages : previewOf(evOf(id), id, nameFor); return msgs.some((m) => `${m.subject}\n${m.text}\n${m.quoted}`.toLowerCase().includes(q)); };
  const shown = ids.filter(matches);
  const cur = shown.includes(active) ? active : shown[0] || "";
  // The rail lists threads in pages (the open one always shows), so thousands of threads stay one quick list.
  const railRows = shown.slice(0, railShown).concat(cur && shown.indexOf(cur) >= railShown ? [cur] : []);
  const meta = cur ? metaOf(cur) : null;
  const t = cur ? threads.get(cur) : undefined;
  const total = ids.reduce((n, id) => n + metaOf(id).count, 0);
  return <motion.div className="mr-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <motion.div ref={sheet} tabIndex={-1} className="mr-sheet" role="dialog" aria-modal="true" aria-labelledby="mr-title" initial={reduce ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.99 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}>
      <header className="mr-top">
        <span className="mr-top-ico" aria-hidden="true"><Mail size={18} /></span>
        <div className="mr-top-text"><span className="mr-eyebrow">Email history</span><h2 id="mr-title">{name}</h2><small>{sub ? `${sub} · ` : ""}{ids.length ? `${ids.length} thread${ids.length === 1 ? "" : "s"} · ${total} email${total === 1 ? "" : "s"}` : "No emails yet"}{busy ? " · reading from Gmail…" : ""}</small></div>
        {ids.length > 0 && <label className="mr-search"><Search size={14} aria-hidden="true" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in these emails" aria-label="Find in these emails" />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear"><X size={12} /></button>}</label>}
        <button type="button" className="icon-btn mr-close" onClick={onClose} aria-label="Close email history"><X size={18} /></button>
      </header>
      {!ids.length ? <div className="mr-none"><span aria-hidden="true"><MessagesSquare size={22} /></span><b>No emails with {person || name} yet</b><small>Once you write to them from a connected mailbox, every email shows here — whole, in order, with the replies.</small></div> : <div className={`mr-split${ids.length > 1 ? "" : " is-single"}`}>
        {ids.length > 1 && <nav className="mr-rail" aria-label="Threads">
          {railRows.map((id) => { const m = metaOf(id); return <button type="button" key={id} className={`mr-rail-item${id === cur ? " on" : ""}`} onClick={() => setActive(id)} aria-current={id === cur ? "true" : undefined}>
            <span className={`mr-dot${m.theirs ? " is-theirs" : ""}`} aria-hidden="true" />
            <span className="mr-rail-text"><b title={m.subject}>{m.subject}</b><small>{m.who && <span className="mr-rail-who">{m.who}</span>}{m.count} email{m.count === 1 ? "" : "s"} · {m.last ? when(m.last).split(",")[0] : "—"}{m.lastMine ? " · you wrote last" : m.theirs ? " · they wrote last" : ""}</small></span>
          </button>; })}
          {shown.length > railRows.length && <button type="button" className="mr-rail-more" onClick={() => setRailShown((n) => n + RAIL_MORE)}>Show {Math.min(RAIL_MORE, shown.length - railRows.length)} older · {shown.length - railRows.length} not shown</button>}
          {q.length >= 2 && ids.length > wanted.length && <p className="mr-rail-note">Older threads are searched by Gmail's preview until you open them.</p>}
          {!shown.length && <p className="mr-rail-none">No email here has “{query.trim()}”.</p>}
        </nav>}
        <section className="mr-main" aria-label={meta?.subject || "Thread"}>
          {meta && <div className="mr-subject"><h3>{meta.subject}</h3><span>{meta.mailbox && <small>{meta.mailbox}</small>}<a href={gmailThreadUrl(meta.mailbox, cur)} target="_blank" rel="noopener noreferrer" className="mr-gmail">Open in Gmail <ExternalLink size={11} aria-hidden="true" /></a></span></div>}
          {t && "error" in t && <ThreadProblem thread={t} onRetry={retry} />}
          {!t && error && <div className="mr-problem" role="status"><CloudOff size={15} aria-hidden="true" /><span>{error === "offline" ? "You're offline — what sync saw is below; the whole emails load when you're back." : error}</span><button type="button" onClick={retry}><RotateCcw size={12} aria-hidden="true" /> Try again</button></div>}
          {cur ? <ThreadBody key={cur} thread={t} preview={previewOf(evOf(cur), cur, nameFor)} loading={busy} mark={query} focusId={cur === focus?.threadId ? focus?.gmailId : undefined} mailbox={meta?.mailbox || ""} /> : <p className="mr-rail-none">No email here has “{query.trim()}”.</p>}
        </section>
      </div>}
      <footer className="mr-foot"><span><ArrowUpRight size={12} aria-hidden="true" /> you</span><span><ArrowDownLeft size={12} aria-hidden="true" /> them</span><span className="mr-keys">{ids.length > 1 ? "↑ ↓ threads · " : ""}/ find · Esc close</span></footer>
    </motion.div>
  </motion.div>;
}
