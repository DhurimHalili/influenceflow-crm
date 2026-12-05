// First email to a brand person (owner, Dec 5 2026 — "when I click Write on a brand person it shows my template:
// Hi {name} — the name from the CRM, not from the email address — then Kind regards, Dhurim, P.S. If someone else
// handles sponsorships, could you point me their way? I can turn it on and off whenever I want").
//   preferences.brand_first_email = { on, subject, text }. Off and empty until you write it.
//   Used only by Write email on a brand person you have never emailed (no thread with them yet): Gmail's composer
//   opens with the subject and words filled. Reply / Write new email never use it.
//   Names come from the CRM person (first_name / last_name), never from the address: "maya.c@…" can't say "Maya".
//   A name the CRM doesn't really have (empty, an address, digits) reads "there", so "Hi {first_name}," → "Hi there,".
// Pure; Settings → First email (components/FirstEmailSettings.tsx) edits it, components/WriteEmail.tsx uses it.

export type FirstEmail = { on: boolean; subject: string; text: string };
export const FIRST_EMAIL_MAX = 1500;
export const FIRST_SUBJECT_MAX = 150;
/** Compose links carry at most this much body (lib/mailApp.ts MAX_BODY). */
export const FIRST_LINK_MAX = 1800;
export const FIRST_TOKENS = ["{first_name}", "{name}", "{company}", "{my_first_name}", "{my_name}", "{agency}"] as const;
export type FirstToken = (typeof FIRST_TOKENS)[number];
type Key = "first_name" | "name" | "company" | "my_first_name" | "my_name" | "agency";
const KNOWN: ReadonlySet<string> = new Set(["first_name", "name", "company", "my_first_name", "my_name", "agency"] satisfies Key[]);
const TOKEN = /\{([a-z_]{1,30})\}/gi;

/** What you described, ready to edit: greeting, room for your words, sign-off, the P.S. */
export const FIRST_STARTER: Omit<FirstEmail, "on"> = {
  subject: "",
  text: "Hi {first_name},\n\n\n\nKind regards,\n{my_first_name}\n\nP.S. If someone else handles sponsorships, could you point me their way?",
};

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ");
const lines = (s: string) => s.replace(/\r\n?/g, "\n");

export function readFirstEmail(value: unknown): FirstEmail {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const text = typeof v.text === "string" ? lines(v.text).slice(0, FIRST_EMAIL_MAX) : "";
  const subject = typeof v.subject === "string" ? oneLine(v.subject).slice(0, FIRST_SUBJECT_MAX) : "";
  return { on: v.on === true && !!text.trim(), subject, text };
}

/** The template to use now, or null (off, or no words). */
export function firstEmailFor(value: unknown): FirstEmail | null {
  const t = readFirstEmail(value);
  return t.on && t.text.trim() ? t : null;
}

// "maya" / "MAYA" → "Maya", "anne-marie" → "Anne-Marie"; a name typed with care ("McKenzie", "de Vries") stays.
const caps = (s: string) => (s.length > 1 && (s === s.toLowerCase() || s === s.toUpperCase()) ? s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s);
/** A name the CRM really holds — not an address, a handle with digits, or a placeholder. "" when it isn't one. */
export function cleanName(raw: string | undefined | null): string {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 40 || /[@\d<>{}[\]_/\\|=+*#$%^&]/.test(s) || /^(n\/?a|none|unknown|tbd|-+|\.+|\?+)$/i.test(s)) return "";
  return caps(s);
}
const firstWord = (s: string) => s.trim().split(/\s+/)[0] || "";

export type FirstVars = { first_name?: string; last_name?: string; company?: string; my_name?: string; agency?: string };
/** Every token's value for this person. Their names fall back to "there"; yours / the company's to "". */
export function firstValues(v: FirstVars): Record<Key, string> {
  const first = cleanName(v.first_name);
  const last = cleanName(v.last_name);
  const me = String(v.my_name || "").replace(/\s+/g, " ").trim();
  return {
    first_name: first || "there",
    name: first ? [first, last].filter(Boolean).join(" ") : "there",
    company: oneLine(String(v.company || "")).trim(),
    my_first_name: firstWord(me),
    my_name: me,
    agency: oneLine(String(v.agency || "")).trim(),
  };
}

export type Part = { text: string; token?: string; empty?: boolean; unknown?: boolean };
/** The template cut into plain words and filled tokens (for the preview's highlights). Unknown tokens stay as typed. */
export function fillParts(text: string, v: FirstVars): Part[] {
  const vals = firstValues(v);
  const out: Part[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ text: text.slice(at, i) });
    const key = m[1].toLowerCase();
    if (KNOWN.has(key) && m[1] === key) { const val = vals[key as Key]; out.push({ text: val, token: m[0], ...(val ? {} : { empty: true }) }); }
    else out.push({ text: m[0], token: m[0], unknown: true });
    at = i + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** The finished words: tokens filled, CRLF gone, no spaces at line ends, nothing trailing. */
export function fillFirst(text: string, v: FirstVars): string {
  return fillParts(lines(text), v).map((p) => p.text).join("").replace(/[ \t]+\n/g, "\n").trimEnd();
}
export const fillSubject = (subject: string, v: FirstVars) => oneLine(fillParts(subject, v).map((p) => p.text).join("")).trim();

/** Tokens the CRM can't fill ("{firstname}", "{Name}") — they would go out exactly as typed. */
export function unknownTokens(...texts: string[]): string[] {
  const seen = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(TOKEN)) if (!KNOWN.has(m[1])) seen.add(m[0]);
  return [...seen];
}

/** The line you write on: the first empty line with an empty line above and below ("Hi Maya," / blank / ✎ / blank /
 *  "Kind regards,"). -1 = none. Owner, Dec 5 2026: "the place where it starts to write is after the Hi {name} and
 *  under it — one line break". Only the preview marks it: Gmail puts its cursor where it likes, a link can't move it. */
export function writeSpot(text: string): number {
  const ls = lines(text).split("\n");
  for (let i = 1; i < ls.length - 1; i++) if (!ls[i].trim() && !ls[i - 1].trim() && !ls[i + 1].trim() && ls.slice(0, i - 1).some((l) => l.trim())) return i;
  return -1;
}

/** What Write email opens with for this person, or null when the template is off / empty. `cut` = longer than a link carries. */
export function firstEmailCompose(value: unknown, v: FirstVars): { subject: string; body: string; cut: boolean } | null {
  const t = firstEmailFor(value);
  if (!t) return null;
  const body = fillFirst(t.text, v);
  return { subject: fillSubject(t.subject, v), body: body.slice(0, FIRST_LINK_MAX), cut: body.length > FIRST_LINK_MAX };
}
