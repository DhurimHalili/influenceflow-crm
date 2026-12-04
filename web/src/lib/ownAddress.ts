// Your own side is never a brand's person (owner, Dec 4 2026 — "Granit got himself as top heads in Rivian"): the
// Add-person form filled with the member's own name and address (a browser's autofill does exactly that), the rules
// saw a "Partnerships manager" and made him Top, and the email order put him first.
//   - "you": one of your connected mailboxes, or the address you sign in with.
//   - "team": another address at your own company's domain (a colleague) — unless the brand itself is that domain,
//     or the domain is a free-mail one (gmail.com, outlook.com…), where anyone can have an address.
// Pure; the form blocks the save, the reach plan leaves them out, the email order skips them.

export type Own = { boxes: string[]; me?: string };
export type OwnKind = "you" | "team" | "";

const FREE = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|yandex|zoho|qq|163|web|t-online)\./i;
const addr = (s: string | undefined | null) => String(s || "").trim().toLowerCase();
const domainOf = (s: string) => { const at = s.lastIndexOf("@"); return at < 0 ? "" : s.slice(at + 1).replace(/^www\./, ""); };

export function ownKind(email: string | undefined | null, own: Own, brandDomain = ""): OwnKind {
  const e = addr(email);
  if (!e.includes("@")) return "";
  const mine = [...own.boxes, own.me || ""].map(addr).filter((x) => x.includes("@"));
  if (mine.includes(e)) return "you";
  const d = domainOf(e);
  const brand = addr(brandDomain).replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  if (!d || FREE.test(`${d}`) || (brand && (d === brand || d.endsWith(`.${brand}`)))) return "";
  return mine.some((m) => domainOf(m) === d) ? "team" : "";
}

/** What the brand page says about them. */
export const ownWhy = (kind: OwnKind, brand: string, email = "") =>
  kind === "you" ? `That's your own address — not someone at ${brand}` : kind === "team" ? `Someone on your own team (@${domainOf(addr(email))}) — not someone at ${brand}` : "";
