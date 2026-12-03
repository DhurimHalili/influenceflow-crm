import { AlertTriangle, ArrowUpRight, CornerUpLeft, Loader2, Send, WifiOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useGmail, type ReplyPeek } from "../contexts/GmailContext";
import { useToast } from "../contexts/ToastContext";
import { daysAgoLabel } from "../lib/utils";
import { Button, Modal } from "./ui";

// Write or reply without leaving the CRM (lib/mailApp.ts "here"; owner, Dec 3 2026: phone apps opened only their inbox).
// Reply = your words sent in the same Gmail thread from the mailbox that holds it — Gmail's own Reply (threading,
// your signature, the quote). New = a fresh email with your signature. What you type is kept on this device until it
// is sent, so closing the sheet, a reload or going offline never loses it.

export type SheetAsk =
  | { kind: "reply"; threadId: string; to: string; subject: string; name?: string; /** Finish it in Gmail instead (draft in the thread). */ elsewhere?: { label: string; run: () => void } }
  | { kind: "new"; to: string; cc?: string; subject?: string; body?: string; mailbox?: string; name?: string; elsewhere?: { label: string; run: () => void } };

const KEY = "if.sheet.";
const keyOf = (a: SheetAsk) => KEY + (a.kind === "reply" ? `r.${a.threadId}` : `n.${a.to.toLowerCase()}`);
type Saved = { subject?: string; body: string; at: string };
const load = (k: string): Saved | null => { try { const v = JSON.parse(localStorage.getItem(k) || "null") as Saved | null; return v && typeof v.body === "string" ? v : null; } catch { return null; } };
const save = (k: string, v: Saved | null) => { try { if (v && (v.body.trim() || v.subject?.trim())) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* this tab only */ } };

function useOnline() {
  const [on, setOn] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => { const up = () => setOn(true), down = () => setOn(false); window.addEventListener("online", up); window.addEventListener("offline", down); return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); }; }, []);
  return on;
}

export function MailSheet({ ask, onClose }: { ask: SheetAsk; onClose: () => void }) {
  const gmail = useGmail();
  const { toast } = useToast();
  const online = useOnline();
  // A keyboard hint only where there is a keyboard.
  const keys = typeof matchMedia !== "undefined" && matchMedia("(pointer: fine)").matches;
  const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl";
  const k = keyOf(ask);
  const kept = useRef(load(k));
  // What you typed here before wins; else what the button handed over (a draft's subject and words).
  const [body, setBody] = useState(kept.current?.body || (ask.kind === "new" ? ask.body || "" : ""));
  const [subject, setSubject] = useState(kept.current?.subject || (ask.kind === "new" ? ask.subject || "" : ""));
  const cc = ask.kind === "new" ? (ask.cc || "").split(/[,;]\s*/).map((x) => x.trim()).filter(Boolean) : [];
  const boxes = gmail.mailboxes;
  const [boxId, setBoxId] = useState(() => (ask.kind === "new" ? boxes.find((m) => m.email === ask.mailbox)?.id || boxes[0]?.id || "" : ""));
  const [peek, setPeek] = useState<ReplyPeek | null>(null);
  const [newer, setNewer] = useState(false);
  const [sending, setSending] = useState(false);
  const [full, setFull] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const threadId = ask.kind === "reply" ? ask.threadId : "";

  const read = useCallback(async () => {
    if (!threadId) return;
    const p = await gmail.replyPeek(threadId);
    setPeek(p);
    // Your reply template starts the reply — unless you already wrote something here.
    if (p.ok && p.lead.trim() && !kept.current?.body.trim()) setBody((b) => (b.trim() ? b : `${p.lead.trim()}\n\n`));
  }, [gmail, threadId]);
  useEffect(() => { void read(); }, [read]);
  // Every keystroke is kept on this device until it's sent.
  useEffect(() => { save(k, { body, subject, at: new Date().toISOString() }); }, [k, body, subject]);
  useEffect(() => { const t = window.setTimeout(() => { const a = area.current; if (a) { a.focus({ preventScroll: true }); a.setSelectionRange(a.value.length, a.value.length); } }, 200); return () => window.clearTimeout(t); }, [peek?.ok]);

  const box = boxes.find((m) => m.id === boxId);
  const ready = ask.kind === "new" ? !!box?.canSend : !!peek?.ok;
  const canSend = ready && online && !sending && !!body.trim();
  const send = async () => {
    if (!canSend) return;
    setSending(true);
    if (ask.kind === "reply" && peek?.ok) {
      const res = await gmail.replySend(ask.threadId, body, peek.latestId);
      setSending(false);
      if (!res.ok) {
        if (res.code === "newer") { setNewer(true); setFull(true); await read(); return; }
        toast(res.message, "error");
        return;
      }
      save(k, null);
      toast(`Reply sent to ${ask.name || res.to[0] || ask.to} — in the same conversation`, "success");
      onClose();
      return;
    }
    const res = await gmail.send({ to: [ask.to], cc, subject: subject.trim(), body, mailboxId: boxId, signature: true });
    setSending(false);
    if (!res.ok) { toast(res.message || "Couldn't send it", "error"); return; }
    save(k, null);
    toast(`Sent to ${ask.name || ask.to}${res.from ? ` from ${res.from}` : ""}`, "success");
    onClose();
  };
  const close = () => {
    const lead = peek?.ok ? peek.lead.trim() : "";
    if (body.trim() && body.trim() !== lead && !sending) toast("Kept what you wrote — it's here when you open this again", "info");
    onClose();
  };
  const onKey = (e: React.KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void send(); } };

  const who = ask.name || ask.to;
  const title = ask.kind === "reply" ? `Reply to ${who}` : `Email ${who}`;
  const from = ask.kind === "reply" ? (peek?.ok ? peek.from : "") : boxes.find((m) => m.id === boxId)?.email || "";
  const desc = ask.kind === "reply" ? `In “${(peek?.ok ? peek.subject.replace(/^re:\s*/i, "") : ask.subject) || "the conversation"}”${from ? ` · from ${from}` : ""}` : "A new email from your Gmail, with your signature";
  const theirs = peek?.ok ? peek.theirs : null;
  const failed = peek && !peek.ok ? peek : null;

  return <Modal open onClose={close} title={title} description={desc}>
    <div className="ms" onKeyDown={onKey}>
      {ask.kind === "reply" && !peek && <div className="ms-theirs is-loading" aria-busy="true"><Loader2 size={14} className="spin" aria-hidden="true" /> Reading the conversation…</div>}
      {newer && <p className="ms-note tone-warn" role="status"><AlertTriangle size={14} aria-hidden="true" /> A newer email came in — it's below. Read it, change your reply if needed, then send.</p>}
      {theirs && <figure className={`ms-theirs${full ? " full" : ""}`}>
        <figcaption><CornerUpLeft size={13} aria-hidden="true" /> {theirs.mine ? "Your last email" : `${theirs.who || "They"} wrote`} · {daysAgoLabel(theirs.at).toLowerCase()}</figcaption>
        <blockquote>{theirs.text || "(no text — maybe only an attachment or an image)"}</blockquote>
        {!full && theirs.text.length > 280 && <button type="button" className="text-link" onClick={() => setFull(true)}>Show all</button>}
      </figure>}
      {failed && <div className="ms-note tone-error" role="alert">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>{failed.message}{(failed.code === "needs_send" || failed.code === "reconnect" || failed.code === "not_connected") && <> <Link to="/app/settings#gmail" onClick={onClose}>Open Settings → Gmail</Link></>}</span>
      </div>}
      {ask.kind === "new" && box && !box.canSend && <div className="ms-note tone-error" role="alert">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>Sending wasn't allowed when {box.email} was connected. Reconnect it and tick “Send email on your behalf” — <Link to="/app/settings#gmail" onClick={onClose}>Settings → Gmail</Link>{ask.elsewhere ? ", or open it in Gmail below." : "."}</span>
      </div>}
      {ask.kind === "new" && <div className="ms-fields">
        <div className="ms-row"><span>To</span><b title={ask.to}>{ask.to}</b></div>
        {cc.length > 0 && <div className="ms-row"><span>Cc</span><b title={cc.join(", ")}>{cc.join(", ")}</b></div>}
        {boxes.length === 1 && <div className="ms-row"><span>From</span><b className="ms-from" title={boxes[0].email}>{boxes[0].email}</b></div>}
        {boxes.length > 1 && <label className="ms-row"><span>From</span><select value={boxId} onChange={(e) => setBoxId(e.target.value)}>{boxes.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}</select></label>}
        <label className="ms-row"><span>Subject</span><input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="What it's about" maxLength={300} /></label>
      </div>}
      <label className="ms-body">
        <span className="sr-only">{ask.kind === "reply" ? "Your reply" : "Your email"}</span>
        <textarea ref={area} value={body} onChange={(e) => setBody(e.target.value)} rows={ask.kind === "reply" ? 7 : 9} placeholder={ask.kind === "reply" ? "Write your reply…" : "Write your email…"} />
      </label>
      <p className="ms-hint">{ask.kind === "reply" ? "Your Gmail signature and their email go underneath, like Gmail's Reply." : "Your Gmail signature goes underneath."}{keys && <> <span className="ms-keys"><kbd>{mod}</kbd> <kbd>Enter</kbd> sends.</span></>}</p>
      {!online && <p className="ms-note tone-warn" role="status"><WifiOff size={14} aria-hidden="true" /> You're offline. What you wrote is kept on this device — send it when you're back.</p>}
      <div className="ms-foot">
        {ask.elsewhere ? <button type="button" className="text-link ms-else" onClick={() => { onClose(); ask.elsewhere!.run(); }}>{ask.elsewhere.label} <ArrowUpRight size={13} aria-hidden="true" /></button> : <span />}
        <Button onClick={() => void send()} disabled={!canSend} loading={sending}><Send size={15} aria-hidden="true" /> {sending ? "Sending…" : "Send"}</Button>
      </div>
    </div>
  </Modal>;
}
