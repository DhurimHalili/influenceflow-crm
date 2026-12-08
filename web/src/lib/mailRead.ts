// Reading whole emails in the CRM (owner, Dec 8 2026 — "the user sees the entire email, not half of it, and
// the whole history in a popup, for influencers and for each brand person"). Shared by the app (MailReader)
// and gmail-sync's `read_mail` (which fetches the thread from Gmail on demand; nothing is stored).
// Pure: no DOM, no npm. Tested in mailRead.test.ts.

/** One email as the reader shows it. `text` = what they wrote; `quoted` = the earlier mail they replied under. */
export type MailMsg = {
  id: string;
  at: number;
  from: { name: string; email: string };
  to: string[];
  cc: string[];
  subject: string;
  /** Sent from one of your mailboxes. */
  mine: boolean;
  text: string;
  quoted: string;
  attachments: { name: string; size: number; mime: string }[];
  /** An out-of-office or other auto-reply. */
  auto?: boolean;
  /** Waiting in Gmail's Scheduled folder. */
  scheduled?: boolean;
  /** Longer than the reader carries: the rest is in Gmail. */
  cut?: boolean;
};

export type MailThread = { id: string; mailbox: string; messages: MailMsg[] } | { id: string; mailbox: string; error: string; code?: string };

/** Caps: what one email and one call carry (a 40-page newsletter shouldn't cost the month's transfer). */
export const TEXT_MAX = 60_000;
export const QUOTE_MAX = 20_000;
export const THREADS_MAX = 12;
export const MESSAGES_MAX = 60;

// Where the earlier mail starts, in the languages your contacts write in. Checked line by line.
const ATTRIBUTION = [
  /^\s*On\b[^\n]{0,300}\bwrote:\s*$/i,
  /^\s*Am\b[^\n]{0,300}\bschrieb[^\n]{0,120}:\s*$/i,
  /^\s*Le\b[^\n]{0,300}\ba écrit\s*:\s*$/i,
  /^\s*El\b[^\n]{0,300}\bescribió:\s*$/i,
  /^\s*Il giorno\b[^\n]{0,300}\bha scritto:\s*$/i,
  /^\s*Op\b[^\n]{0,300}\bschreef[^\n]{0,120}:\s*$/i,
  /^\s*Em\b[^\n]{0,300}\bescreveu:\s*$/i,
  /^\s*W dniu\b[^\n]{0,300}\bnapisał[a]?:\s*$/i,
  /^\s*Den\b[^\n]{0,300}\bskrev[^\n]{0,120}:\s*$/i,
];
const ORIGINAL = /^\s*-{2,}\s*(?:Original Message|Ursprüngliche Nachricht|Message d'origine|Mensaje original|Messaggio originale|Oorspronkelijk bericht|Forwarded message)\s*-{2,}\s*$/i;
const OUTLOOK_FROM = /^\s*\*?(?:From|Von|De|Da|Van|Från|Fra)\s*:\*?\s+\S/i;
const OUTLOOK_NEXT = /^\s*\*?(?:Sent|Date|Gesendet|Envoyé|Enviado|Inviato|Verzonden|Skickat|Sendt|To|An|À|Para|A|Aan|Till|Til)\s*:\*?\s/i;

/** Tidy line endings and blank runs; trims the ends. */
export const tidy = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[ \t ]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Splits what they wrote from the mail quoted under it. A Gmail attribution may wrap over 2–3 lines
 * ("On Mon, Dec 8, 2026 at 10:00 AM Anna <\nanna@x.com> wrote:"), so up to three lines are read together.
 * A message that is only a quote (a forward) keeps everything as the body.
 */
export function splitQuote(raw: string): { text: string; quoted: string } {
  const all = tidy(raw);
  const lines = all.split("\n");
  let cut = -1;
  for (let i = 0; i < lines.length && cut < 0; i++) {
    const l = lines[i];
    if (ORIGINAL.test(l) && !/forwarded/i.test(l)) { cut = i; break; }
    for (let span = 1; span <= 3 && i + span <= lines.length; span++) {
      const joined = lines.slice(i, i + span).join(" ");
      if (joined.length > 420) break;
      if (ATTRIBUTION.some((r) => r.test(joined))) { cut = i; break; }
    }
    if (cut >= 0) break;
    // Outlook: "From: …" followed by "Sent:/Date:/To:" within the next three lines (an underline above it is part of it).
    if (OUTLOOK_FROM.test(l) && lines.slice(i + 1, i + 4).some((n) => OUTLOOK_NEXT.test(n))) { cut = i > 0 && /^\s*_{5,}\s*$/.test(lines[i - 1]) ? i - 1 : i; break; }
    // A block of "> " lines that runs to the end (blank lines may sit between).
    if (/^\s*>/.test(l) && lines.slice(i).every((n) => !n.trim() || /^\s*>/.test(n))) { cut = i; break; }
  }
  if (cut <= 0) return { text: all, quoted: "" };
  const text = lines.slice(0, cut).join("\n").trim();
  return text ? { text, quoted: lines.slice(cut).join("\n").trim() } : { text: all, quoted: "" };
}

/** Text with its links found: plain runs and http(s)/mailto links (never javascript: or data:). */
export type Piece = { t: string; href?: string };
const LINK = /\b(https?:\/\/[^\s<>"'()]*[^\s<>"'().,;:!?\]]|mailto:[^\s<>"']+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi;
export function linkPieces(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: text.slice(last, at) });
    const v = m[0];
    out.push({ t: v, href: /^https?:|^mailto:/i.test(v) ? v : `mailto:${v}` });
    last = at + v.length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

/** A long link as people read it: host + the start of the path ("brand.com/collab/brief…"). The full link stays the href. */
export const shortLink = (url: string) => {
  if (!/^https?:/i.test(url) || url.length <= 60) return url;
  try {
    const u = new URL(url);
    const path = (u.pathname + u.search).replace(/\/$/, "");
    return `${u.host.replace(/^www\./, "")}${path.length > 28 ? `${path.slice(0, 28)}…` : path}`;
  } catch { return url; }
};

/** The threads a reader opens: every Gmail thread of the record, or only those with one person (a brand's people). */
export function threadsOf(events: { entity_id: string; thread_id?: string | null; counterpart?: string | null; at: string }[], entityId: string, person?: string): string[] {
  const who = (person || "").trim().toLowerCase();
  const last = new Map<string, string>();
  for (const e of events) {
    if (e.entity_id !== entityId || !e.thread_id) continue;
    if (who && (e.counterpart || "").toLowerCase() !== who) continue;
    if ((last.get(e.thread_id) || "") < e.at) last.set(e.thread_id, e.at);
  }
  // Newest conversation first.
  return [...last].sort((a, b) => (a[1] < b[1] ? 1 : -1)).map(([id]) => id);
}

/** "Anna Berg <anna@x.com>" → name + address; a bare address keeps an empty name. */
export function parseAddress(v: string): { name: string; email: string } {
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>\s*$/);
  if (m) return { name: m[1].trim(), email: m[2].toLowerCase() };
  const bare = v.match(/[^\s<>,;"]+@[^\s<>,;"]+/);
  return { name: "", email: (bare?.[0] || v.trim()).toLowerCase() };
}

/** Size as people read it: "820 KB", "2.4 MB". */
export const sizeWords = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
