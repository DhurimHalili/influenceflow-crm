// Email addresses out of headers and free text — safely.
// Pure: no network, no Deno. Shared by gmail-sync, replyDraft and the inbound readers.
//
// A header names a person by their real address (`<sam@x.com>` or a bare `sam@x.com`);
// the display name in front of it is free text the SENDER writes. `"you@agency.com"
// <x@evil.com>` must read as x@evil.com only — never as you@agency.com — or a stranger
// could pass as you, or as one of your creators. Everything here is linear-time on
// sender-written input (no regex that backtracks over a long run).

const ADDR = /^[a-z0-9._%+'-]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,24}$/i;
const MAX_HEADER = 10_000;
const MAX_TOKEN = 320;

/** The address-shaped words in a piece of text (no display-name logic). */
function tokensOf(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s,;<>"()[\]\\/|]+/)) {
    if (!raw || raw.length > MAX_TOKEN || !raw.includes("@")) continue;
    // Trim punctuation around it: "mail:sam@x.com." → sam@x.com
    let s = 0, e = raw.length;
    while (s < e && !/[a-z0-9]/i.test(raw[s])) s++;
    while (e > s && !/[a-z]/i.test(raw[e - 1])) e--;
    const t = raw.slice(s, e);
    // "mailto:sam@x.com" / "email:sam@x.com": keep what follows the last colon.
    const at = t.indexOf("@");
    const colon = t.lastIndexOf(":", at);
    const token = colon >= 0 ? t.slice(colon + 1) : t;
    if (ADDR.test(token)) out.push(token.toLowerCase());
  }
  return out;
}

/** Split a header on commas/semicolons that are outside quotes and <…>. */
function partsOf(value: string): string[] {
  const parts: string[] = [];
  let cur = "", quoted = false, angle = false;
  for (const ch of value) {
    if (ch === '"' && !angle) quoted = !quoted;
    else if (ch === "<" && !quoted) angle = true;
    else if (ch === ">" && !quoted) angle = false;
    if ((ch === "," || ch === ";") && !quoted && !angle) { parts.push(cur); cur = ""; } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

/**
 * The real addresses in a header (From / To / Cc / Reply-To), lowercased, in order, once each.
 * `"Sam, Jr" <SAM@x.com>, b@y.io` → [sam@x.com, b@y.io]. A display name never counts:
 * `"you@agency.com" <x@evil.com>` → [x@evil.com].
 */
export function addressList(value: string | undefined): string[] {
  const out: string[] = [];
  const add = (e: string) => { if (!out.includes(e)) out.push(e); };
  for (const part of partsOf((value || "").slice(0, MAX_HEADER))) {
    const open = part.lastIndexOf("<");
    const close = open >= 0 ? part.indexOf(">", open) : -1;
    if (open >= 0 && close > open) {
      const [first] = tokensOf(part.slice(open + 1, close));
      if (first) add(first);
      continue;
    }
    // No <…>: a bare address (or a few). Quoted text is a display name, never an address.
    for (const e of tokensOf(part.replace(/"[^"]*"/g, " "))) add(e);
  }
  return out;
}

/** Addresses written anywhere in free text (a body, a note, a saved contact field). */
export function addressesInText(text: string | undefined, max = 200_000): string[] {
  return Array.from(new Set(tokensOf((text || "").slice(0, max))));
}
