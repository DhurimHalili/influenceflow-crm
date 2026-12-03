import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { hasSupabase, supabase } from "../lib/supabase";
import { decodeEntities } from "../lib/entities";
import { useAuth } from "./AuthContext";
import { useData } from "./DataContext";

// Gmail connections for this account — one or several mailboxes. The server
// holds the (encrypted) tokens; the app only ever sees status. Syncs run when
// the app opens, when you come back to the tab, every 3 minutes while it's on
// screen, right after you send — and every 10 minutes in the background on
// the server even when the app is closed.

/** What you are answering, read from the Gmail thread (Reply written in the CRM). */
export type ReplyPeek = { ok: true; mailbox: string; from: string; to: string[]; subject: string; lead: string; latestId: string; theirs: { who: string; at: string; text: string; mine: boolean } } | { ok: false; code: string; message: string; url: string; mailbox: string };
export type ReplyDraft = { ok: true; url: string; reused: boolean; mailbox: string; template: boolean } | { ok: false; url: string; mailbox: string; code: string; message: string };

export type Mailbox = {
  /** Granted "manage drafts and send": the CRM can cancel a scheduled send. */
  canModify?: boolean;
  id: string;
  email: string;
  canRead: boolean;
  canSend: boolean;
  lastSyncAt: string | null;
  error: string;
  connectedAt: string | null;
  sentToday: number;
  /** Tracking check from the last sync: what you sent vs what the CRM tracks (null until a sync measured it). */
  coverage: Coverage | null;
};

/** Emails in Gmail's Sent folder over the last `days` days vs what the CRM tracks. */
export type Coverage = { at: string; days: number; sent: number; tracked: number; pending: number; warmup: number; untracked: { id: string; to: string[]; at: string; subject: string }[] };

const toCoverage = (v: unknown): Coverage | null => {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  if (typeof c.at !== "string" || !c.at) return null;
  const untracked = (Array.isArray(c.untracked) ? c.untracked : [])
    .filter((u): u is Record<string, unknown> => !!u && typeof u === "object" && typeof (u as { id?: unknown }).id === "string")
    .map((u) => ({ id: String(u.id), to: (Array.isArray(u.to) ? u.to : []).map(String).slice(0, 5), at: String(u.at || ""), subject: decodeEntities(String(u.subject || "")) }));
  return { at: c.at, days: Number(c.days) || 2, sent: Number(c.sent) || 0, tracked: Number(c.tracked) || 0, pending: Number(c.pending) || 0, warmup: Number(c.warmup) || 0, untracked };
};

export type GmailStatus = {
  loaded: boolean;
  configured: boolean;
  connected: boolean;
  mailboxes: Mailbox[];
  maxMailboxes: number;
  /** The server can read media kits / emails with AI (Gemini keys or ANTHROPIC_API_KEY set). */
  ai: boolean;
  aiProvider?: AiProviderName | null;
  aiModel?: string;
  /** Every AI provider the server can use, in the order it tries them. */
  aiChain?: AiLink[];
  /** How many API keys the server rotates through. */
  aiKeys?: number;
  /** Every key is out of quota until this time (null = ready now). */
  aiReadyAt?: string | null;
  /** Convenience: true when at least one mailbox can read / send. */
  canRead: boolean;
  canSend: boolean;
  lastSyncAt: string | null;
  error: string;
};

/** signature = add your Gmail signature (a new email written in the CRM). */
type SendInput = { to: string[]; cc?: string[]; subject: string; body: string; threadId?: string; mailboxId?: string; signature?: boolean };
type GmailValue = GmailStatus & {
  syncing: boolean;
  connect: (reconnectEmail?: string) => Promise<void>;
  /** Step 3 of connecting: this browser confirms Google's answer with the secret it kept. */
  finishConnect: (pending: string) => Promise<{ result: string; email: string }>;
  disconnect: (id: string, clearHistory?: boolean) => Promise<void>;
  syncNow: (force?: boolean) => Promise<{ ok: boolean; message?: string }>;
  send: (input: SendInput) => Promise<{ ok: boolean; message?: string; statusChanges?: number; from?: string }>;
  /** Cancels one of your scheduled sends in Gmail (it goes to Trash). */
  cancelScheduled: (gmailId: string) => Promise<{ ok: boolean; message?: string; needsModify?: boolean }>;
  /** A reply draft in that Gmail thread (like Gmail's Reply). `url` opens the thread — also when the draft couldn't be made. */
  replyDraft: (threadId: string) => Promise<ReplyDraft>;
  /** Reply written in the CRM: what you answer, then your words sent in that thread (stops if something newer came in). */
  replyPeek: (threadId: string) => Promise<ReplyPeek>;
  replySend: (threadId: string, text: string, latestId: string) => Promise<{ ok: true; to: string[]; from: string } | { ok: false; code: string; message: string }>;
  refreshStatus: () => Promise<void>;
  /** Marks a still-new lead as added — false when another tab or device got there first. */
};

const empty: GmailStatus = { loaded: false, configured: false, connected: false, mailboxes: [], maxMailboxes: 5, ai: false, canRead: false, canSend: false, lastSyncAt: null, error: "" };
const GmailContext = createContext<GmailValue | null>(null);
const AUTO_SYNC_MS = 2 * 60 * 1000;
// Back from Gmail after sending something: track again right away.
const FOCUS_SYNC_AFTER_MS = 20 * 1000;
// The server syncs every mailbox every minute on its own; this notices what it stored.
const FRESH_CHECK_MS = 20 * 1000;

// Edge-function errors carry a JSON body with a friendly message.
export type AiProviderName = "claude" | "gemini" | "groq" | "cloudflare" | "openrouter";
export type AiLink = { provider: AiProviderName; models: string[]; keys: number; readyAt: string | null; can: ("text" | "image" | "pdf")[] };

export async function invoke<T>(name: string, body: Record<string, unknown>): Promise<{ data?: T; error?: string; status?: number; body?: Record<string, unknown> }> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return { data: data as T };
  const response = (error as { context?: Response }).context;
  let message = error.message || "Request failed";
  let status: number | undefined;
  let parsedBody: Record<string, unknown> | undefined;
  if (response && typeof response.json === "function") {
    status = response.status;
    try {
      const parsed = (await response.clone().json()) as { error?: string };
      if (parsed?.error) message = parsed.error;
      parsedBody = parsed as Record<string, unknown>;
    } catch {
      // keep the generic message
    }
  }
  return { error: message, status, body: parsedBody };
}

// "Connect Gmail" is bound to this browser: a random secret kept here (localStorage, so the tab Google
// returns to on the same device finds it), only its SHA-256 goes to the server. 30 minutes, then useless.
const CONNECT_KEY = "if.gmail.connect";
const connectSecret = () => {
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  try { localStorage.setItem(CONNECT_KEY, JSON.stringify({ secret, at: Date.now() })); } catch { /* private mode: the confirm step will say so */ }
  return secret;
};
const readConnectSecret = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(CONNECT_KEY) || "null") as { secret?: string; at?: number } | null;
    return saved?.secret && Date.now() - (saved.at || 0) < 30 * 60 * 1000 ? saved.secret : "";
  } catch { return ""; }
};
const clearConnectSecret = () => { try { localStorage.removeItem(CONNECT_KEY); } catch { /* nothing kept */ } };
const sha256Hex = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), (b) => b.toString(16).padStart(2, "0")).join("");

const text = (v: unknown) => (typeof v === "string" ? v : "");
const toMailbox = (m: Record<string, unknown>): Mailbox => ({ id: text(m.id), email: text(m.email).toLowerCase(), canRead: !!m.canRead, canSend: !!m.canSend, canModify: !!m.canModify, lastSyncAt: text(m.lastSyncAt) || null, error: text(m.error), connectedAt: text(m.connectedAt) || null, sentToday: Number(m.sentToday) || 0, coverage: toCoverage(m.coverage) });

function summarize(mailboxes: Mailbox[]) {
  const synced = mailboxes.map((m) => m.lastSyncAt).filter(Boolean).sort() as string[];
  return {
    connected: mailboxes.length > 0,
    canRead: mailboxes.some((m) => m.canRead),
    canSend: mailboxes.some((m) => m.canSend),
    lastSyncAt: synced[synced.length - 1] || null,
    error: mailboxes.map((m) => (m.error ? `${m.email}: ${m.error}` : "")).filter(Boolean).join(" · "),
  };
}

function readCachedStatus(key: string): GmailStatus | null {
  if (!key) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null") as GmailStatus | null;
    if (!raw || !Array.isArray(raw.mailboxes)) return null;
    const mailboxes = raw.mailboxes.map((m) => toMailbox(m as unknown as Record<string, unknown>));
    return { ...empty, ...raw, loaded: true, mailboxes, ...summarize(mailboxes) };
  } catch {
    return null;
  }
}

export function GmailProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const data = useData();
  // The last good answer for this account, so a reload shows your mailboxes at once (never a "Connect Gmail"
  // screen while the server answers), and a failed check keeps them instead of looking disconnected.
  const cacheKey = user ? `if.gmail.status.${user.id}` : "";
  const [status, setStatus] = useState<GmailStatus>(() => readCachedStatus(cacheKey) || empty);
  const shownFor = useRef(cacheKey);
  if (shownFor.current !== cacheKey) { shownFor.current = cacheKey; setStatus(readCachedStatus(cacheKey) || empty); }
  const retryTimer = useRef<number | undefined>(undefined);
  const [syncing, setSyncing] = useState(false);
  const busy = useRef(false);
  const lastSync = useRef(0);
  const refresh = useRef(data.refresh);
  refresh.current = data.refresh;

  const refreshStatus = useCallback(async () => {
    if (!hasSupabase || !user) return setStatus(empty);
    const res = await invoke<{ configured?: boolean; mailboxes?: Record<string, unknown>[]; maxMailboxes?: number; ai?: boolean; aiProvider?: AiProviderName | null; aiModel?: string; aiKeys?: number; aiReadyAt?: string | null; aiChain?: AiLink[] }>("gmail-sync", { action: "status" });
    window.clearTimeout(retryTimer.current);
    if (res.data) {
      const mailboxes = (res.data.mailboxes || []).map(toMailbox);
      const next: GmailStatus = { ...empty, loaded: true, configured: !!res.data.configured, mailboxes, maxMailboxes: res.data.maxMailboxes || 5, ai: !!res.data.ai, aiProvider: res.data.aiProvider ?? null, aiModel: res.data.aiModel || "", aiKeys: Number(res.data.aiKeys) || 0, aiReadyAt: res.data.aiReadyAt || null, aiChain: Array.isArray(res.data.aiChain) ? res.data.aiChain : [], ...summarize(mailboxes) };
      setStatus(next);
      try { localStorage.setItem(`if.gmail.status.${user.id}`, JSON.stringify(next)); } catch { /* storage full or blocked */ }
    } else {
      // A hiccup (token refreshing, network) never makes connected mailboxes look gone: keep them and ask again.
      setStatus((prev) => (prev.mailboxes.length ? { ...prev, loaded: true } : { ...empty, loaded: true, error: res.status === 404 ? "" : res.error || "" }));
      if (res.status !== 404) retryTimer.current = window.setTimeout(() => { void refreshStatusRef.current(); }, 8_000);
    }
  }, [user]);
  const refreshStatusRef = useRef(refreshStatus);
  refreshStatusRef.current = refreshStatus;

  // What the server last stored for you (new mail, a cancelled send, a status Gmail moved).
  // When it changes, the workspace reloads — whoever ran the sync.
  const lastPulse = useRef("");
  const checkFresh = useCallback(async () => {
    if (!hasSupabase || !user) return;
    const [ev, act] = await Promise.all([
      supabase.from("email_events").select("created_at", { count: "exact" }).eq("user_id", user.id).order("created_at", { ascending: false }).limit(1),
      supabase.from("activities").select("at").eq("user_id", user.id).like("text", "Gmail:%").order("at", { ascending: false }).limit(1),
    ]);
    if (ev.error) return;
    const pulse = `${ev.count ?? 0}|${(ev.data?.[0] as { created_at?: string } | undefined)?.created_at || ""}|${(act.data?.[0] as { at?: string } | undefined)?.at || ""}`;
    if (lastPulse.current && pulse !== lastPulse.current) {
      refresh.current();
    }
    lastPulse.current = pulse;
  }, [user]);

  const syncNow = useCallback(async (force = false) => {
    if (busy.current) return { ok: true };
    busy.current = true;
    setSyncing(true);
    try {
      const res = await invoke<{ ok?: boolean; skipped?: boolean; events?: number; statusChanges?: number; scheduledChanges?: number; mailboxes?: number; deferred?: number; errors?: { mailbox: string; error: string }[] }>("gmail-sync", { action: "sync", force });
      lastSync.current = Date.now();
      if (res.error) {
        await refreshStatus();
        return { ok: false, message: res.error };
      }
      const deferred = res.data?.deferred || 0;
      const waiting = deferred > 0
        ? `${deferred} more mailbox${deferred === 1 ? "" : "es"} will sync automatically in the next window — Gmail limits how much one account can read at a time.`
        : "";
      if (res.data?.skipped) return { ok: true, message: waiting || undefined };
      await refreshStatus();
      // New mail or a moved status: bring the fresh rows in right away.
      if (res.data && ((res.data.events || 0) > 0 || (res.data.statusChanges || 0) > 0 || (res.data.scheduledChanges || 0) > 0)) refresh.current();
      void checkFresh();
      const partial = res.data?.errors?.[0];
      return partial ? { ok: false, message: `${partial.mailbox}: ${partial.error}` } : { ok: true, message: waiting || undefined };
    } finally {
      busy.current = false;
      setSyncing(false);
    }
  }, [refreshStatus, checkFresh]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (!hasSupabase || !user) return;
    void checkFresh();
    const tick = window.setInterval(() => { if (document.visibilityState === "visible") void checkFresh(); }, FRESH_CHECK_MS);
    return () => window.clearInterval(tick);
  }, [user, checkFresh]);

  // Automatic syncs while the app is open.
  const active = status.connected && status.canRead;
  useEffect(() => {
    if (!active) return;
    void syncNow();
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void syncNow();
    }, AUTO_SYNC_MS);
    const onShow = () => {
      if (document.visibilityState === "visible" && Date.now() - lastSync.current > FOCUS_SYNC_AFTER_MS) {
        void syncNow();
      }
    };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [active, syncNow]);

  const connect = useCallback(async (reconnectEmail?: string) => {
    // This device keeps a secret; the server only sees its hash. Google's answer is saved as a mailbox only
    // when THIS browser confirms with it (finishConnect) — a forwarded consent link can't attach anyone's inbox.
    const secret = connectSecret();
    const browser = await sha256Hex(secret);
    const res = await invoke<{ url?: string }>("gmail-oauth-start", { browser, ...(reconnectEmail ? { reconnect: reconnectEmail } : {}) });
    if (res.data?.url && /^https:\/\/accounts\.google\.com\//.test(res.data.url)) {
      window.location.assign(res.data.url);
      return;
    }
    throw new Error(res.error || "Couldn't start the Gmail connection.");
  }, []);

  const finishConnect = useCallback<GmailValue["finishConnect"]>(async (pending) => {
    const secret = readConnectSecret();
    if (!secret) return { result: "other-browser", email: "" };
    const res = await invoke<{ result?: string; email?: string; code?: string }>("gmail-oauth-start", { action: "confirm", pending, secret });
    clearConnectSecret();
    if (res.data?.result) return { result: res.data.result, email: res.data.email || "" };
    return { result: res.data?.code === "other_browser" ? "other-browser" : res.data?.code === "expired" ? "expired" : "failed", email: "" };
  }, []);

  const disconnect = useCallback(async (id: string, clearHistory = false) => {
    const res = await invoke("gmail-sync", { action: "disconnect", id, clearHistory });
    if (res.error) throw new Error(res.error);
    await refreshStatus();
    if (clearHistory) refresh.current();
  }, [refreshStatus]);

  const send = useCallback(async (input: SendInput) => {
    const res = await invoke<{ ok?: boolean; statusChanges?: number; from?: string }>("gmail-sync", { action: "send", ...input });
    if (res.error) return { ok: false, message: res.error };
    refresh.current();
    return { ok: true, statusChanges: res.data?.statusChanges || 0, from: res.data?.from };
  }, []);

  const cancelScheduled = useCallback<GmailValue["cancelScheduled"]>(async (gmailId) => {
    const res = await invoke<{ ok?: boolean; code?: string }>("gmail-sync", { action: "cancel_scheduled", gmailId });
    if (res.error) return { ok: false, message: res.error, needsModify: res.status === 403 };
    refresh.current();
    return { ok: true };
  }, []);

  const replyDraft = useCallback<GmailValue["replyDraft"]>(async (threadId) => {
    const res = await invoke<{ ok?: boolean; url?: string; reused?: boolean; mailbox?: string; template?: boolean }>("gmail-sync", { action: "reply_draft", threadId });
    if (res.data?.ok && res.data.url) return { ok: true, url: res.data.url, reused: !!res.data.reused, mailbox: text(res.data.mailbox), template: !!res.data.template };
    const b = res.body || {};
    return { ok: false, url: text(b.url), mailbox: text(b.mailbox), code: text(b.code), message: res.error || "The reply couldn't be made." };
  }, []);

  const replyPeek = useCallback<GmailValue["replyPeek"]>(async (threadId) => {
    const res = await invoke<Extract<ReplyPeek, { ok: true }>>("gmail-sync", { action: "reply_peek", threadId });
    if (res.data?.ok) return res.data;
    const b = res.body || {};
    return { ok: false, code: text(b.code), url: text(b.url), mailbox: text(b.mailbox), message: res.error || "Couldn't read that conversation." };
  }, []);
  const replySend = useCallback<GmailValue["replySend"]>(async (threadId, words, latestId) => {
    const res = await invoke<{ ok?: boolean; to?: string[]; from?: string }>("gmail-sync", { action: "reply_send", threadId, text: words, latestId });
    if (res.data?.ok) { refresh.current(); return { ok: true, to: res.data.to || [], from: text(res.data.from) }; }
    return { ok: false, code: text(res.body?.code), message: res.error || "Couldn't send it." };
  }, []);

  const value = useMemo<GmailValue>(() => ({ ...status, syncing, connect, finishConnect, disconnect, syncNow, send, refreshStatus, cancelScheduled, replyDraft, replyPeek, replySend }), [status, syncing, connect, finishConnect, disconnect, syncNow, send, refreshStatus, cancelScheduled, replyDraft, replyPeek, replySend]);
  return <GmailContext.Provider value={value}>{children}</GmailContext.Provider>;
}

export const useGmail = () => {
  const value = useContext(GmailContext);
  if (!value) throw new Error("useGmail must be used inside GmailProvider");
  return value;
};

/** Open one conversation in Gmail on the web, signed in as the mailbox that holds it (thread ids belong to one mailbox). */
export const gmailThreadUrl = (mailbox: string, threadId: string) => `https://mail.google.com/mail/?authuser=${encodeURIComponent(mailbox)}#all/${threadId}`;

/** Open Gmail's composer in a specific mailbox (browser Gmail picks the account by authuser). */
export const gmailComposeUrl = (to: string, mailbox?: string, subject = "", body = "") => {
  const params = new URLSearchParams({ view: "cm", fs: "1", to });
  if (subject) params.set("su", subject);
  if (body) params.set("body", body.slice(0, 1800));
  if (mailbox) params.set("authuser", mailbox);
  return `https://mail.google.com/mail/?${params}`;
};
