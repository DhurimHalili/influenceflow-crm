// A Gmail message (format=full) as the CRM's reader shows it: who, when, the whole text, the quote under it
// and the attachments' names. Nothing is stored; gmail-sync `read_mail` calls this per message it fetched.
import { MESSAGES_MAX, QUOTE_MAX, TEXT_MAX, parseAddress, splitQuote, tidy, type MailMsg } from "../../../web/src/lib/mailRead.ts";
import { addressList } from "./addresses.ts";
import { dropBlocks, dropComments } from "./htmlText.ts";
import { isAutoReply, type Msg, type Part } from "./replyDraft.ts";

const headerIn = (p: Part | undefined, name: string) => p?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";

const bytesOf = (data: string) => {
  const s = data.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/** Decodes a part in its own charset (Latin-1 and Windows mail would read as "Ã©" otherwise). */
const decodePart = (p: Part) => {
  const charset = (headerIn(p, "Content-Type").match(/charset="?([\w-]+)"?/i)?.[1] || "utf-8").toLowerCase();
  const bytes = bytesOf(p.body!.data!);
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
};

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", "#39": "'", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", euro: "€", pound: "£", copy: "©", reg: "®", trade: "™", bull: "•", middot: "·", eacute: "é", egrave: "è", ecirc: "ê", aacute: "á", agrave: "à", acirc: "â", iacute: "í", oacute: "ó", ocirc: "ô", uacute: "ú", ccedil: "ç", ntilde: "ñ", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", Eacute: "É" };
const entities = (s: string) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8}|#39);/gi, (all, k: string) => {
  const key = k.toLowerCase();
  if (key.startsWith("#x")) { const n = parseInt(key.slice(2), 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all; }
  if (key.startsWith("#") && key !== "#39") { const n = parseInt(key.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all; }
  return ENTITIES[k] ?? ENTITIES[key] ?? all;
});

/** HTML mail as readable text: paragraphs and list items kept, a link's address after its words when they differ. */
export function htmlRead(html: string): string {
  const clean = dropBlocks(dropComments(html.slice(0, 400_000)), ["head", "script", "style", "title", "iframe", "object", "embed", "svg"]);
  return tidy(entities(clean
    .replace(/<a\b[^>]{0,2000}?href\s*=\s*(["'])(https?:[^"']{1,2000}|mailto:[^"']{1,400})\1[^>]{0,2000}>([\s\S]{0,2000}?)<\/a>/gi, (_all, _q, href: string, inner: string) => {
      const words = inner.replace(/<[^<>]{1,2000}>/g, "").trim();
      const bare = href.replace(/^mailto:/i, "");
      return !words ? href : words === href || words === bare || href.includes(words) ? words : `${words} (${href})`;
    })
    .replace(/<li\b[^>]{0,500}>/gi, "\n• ")
    .replace(/<br\s{0,20}\/?>/gi, "\n")
    .replace(/<\/(div|p|tr|h[1-6]|blockquote|table|ul|ol|section|article|header|footer)>/gi, "\n")
    .replace(/<(p|div|h[1-6]|table|blockquote)\b[^>]{0,2000}>/gi, "\n")
    .replace(/<[^<>]{1,4000}>/g, "")
    .replace(/[ \t ]{2,}/g, " ")
    .split("\n").map((l) => l.trim()).join("\n")));
}

/** The text and HTML bodies and the attachments of a payload. */
function partsOf(payload: Part | undefined) {
  let text = "", html = "";
  const attachments: MailMsg["attachments"] = [];
  const walk = (p: Part | undefined, depth = 0) => {
    if (!p || depth > 10) return;
    const type = (p.mimeType || "").toLowerCase();
    const disposition = headerIn(p, "Content-Disposition");
    const name = (p as Part & { filename?: string }).filename || "";
    if (name || /attachment/i.test(disposition)) {
      if (attachments.length < 30) attachments.push({ name: name.slice(0, 200) || "attachment", size: Number(p.body?.size || 0), mime: type.slice(0, 100) });
    } else if (p.body?.data) {
      try {
        if (type === "text/plain" && !text) text = decodePart(p);
        else if (type === "text/html" && !html) html = decodePart(p);
      } catch { /* a part that won't decode is left out */ }
    }
    for (const c of p.parts || []) walk(c, depth + 1);
  };
  walk(payload);
  return { text, html, attachments };
}

/** One Gmail message for the reader. own = your mailboxes (and send-as addresses). */
export function readMessage(m: Msg, own: Set<string>): MailMsg {
  const h = (n: string) => headerIn(m.payload, n);
  const { text, html, attachments } = partsOf(m.payload);
  const whole = text.trim() ? tidy(text) : html ? htmlRead(html) : tidy(m.snippet || "");
  const cut = whole.length > TEXT_MAX + QUOTE_MAX;
  const { text: body, quoted } = splitQuote(whole.slice(0, TEXT_MAX + QUOTE_MAX));
  const from = parseAddress(h("From"));
  const labels = m.labelIds || [];
  return {
    id: m.id,
    at: Number(m.internalDate || 0) || Date.parse(h("Date")) || 0,
    from,
    to: addressList(h("To")).slice(0, 20),
    cc: addressList(h("Cc")).slice(0, 20),
    subject: h("Subject").slice(0, 400),
    mine: labels.includes("SENT") || own.has(from.email),
    text: body.slice(0, TEXT_MAX),
    quoted: quoted.slice(0, QUOTE_MAX),
    attachments,
    ...(isAutoReply(m) ? { auto: true } : {}),
    ...(labels.includes("SCHEDULED") ? { scheduled: true } : {}),
    ...(cut || body.length > TEXT_MAX ? { cut: true } : {}),
  };
}

/** A thread's messages in order, without drafts or trashed mail, capped (the newest kept). */
export function readThread(messages: Msg[], own: Set<string>): MailMsg[] {
  return messages
    .filter((m) => !(m.labelIds || []).some((l) => l === "DRAFT" || l === "TRASH" || l === "SPAM"))
    .sort((a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0))
    .slice(-MESSAGES_MAX)
    .map((m) => readMessage(m, own));
}
