// Whose media kit / stats screenshot is it? The AI reads the name printed on the file; THIS decides, in code.
// (owner, Dec 10 2026 — More Reaxtion emailed two YouTube Studio screenshots: on one the AI read "More Reaxtion",
// the very name on file, and still answered "someone else"; the other, a crop with no name on it, sat on
// "Couldn't confirm" forever — and 14 more like it across the workspace.)
//
//   • A name on the file: it is theirs when it is their name or one of their handles (case, spaces, accents,
//     "@" and a trailing number ignored: "MoreReaxtion1" = "More Reaxtion"). Otherwise the AI's answer stands —
//     a network that emails other channels' kits ("The Space Race", "Echo") is still refused.
//   • No name on it (a cropped analytics screenshot): where it came from decides — it came in their own email, or
//     you added it to their profile. Only when another file in that same email names someone else is it left for
//     you to check, since that sender also forwards other people's files.
//   • You can always say "It's theirs" — that wins.
// Pure and shared with the server (gmail-sync/intel.ts). Tests: fileOwner.test.ts.

export type Owner = "yes" | "no" | "unclear";
/** Why: name = their name/handle is on it, ai = the AI's own call, sibling = a file in the same email names them,
 *  email = no name, came in their email, added = no name, you added it, others = no name, the same email names someone else,
 *  you = you said "It's theirs". */
export type OwnerWhy = "name" | "ai" | "sibling" | "email" | "added" | "others" | "you";

// What the AI sometimes writes in the "name seen" field when there is no name.
const BLANK = /^(?:no|none|nothing|n\/?a|unknown|unclear|null|not (?:shown|visible|legible|present|found)|no name(?: shown| visible)?|-+|—|\?+)$/i;

/** The name the AI read, or "" when what it wrote is really "no name". */
export const cleanSeen = (seen: string | null | undefined) => {
  const t = (seen || "").trim().replace(/^["'“”]+|["'“”.]+$/g, "").trim();
  return !t || BLANK.test(t) ? "" : t;
};

const flat = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const noDigits = (s: string) => s.replace(/\d+$/, "");

/** One name read off the file against their name and handles. */
export function sameName(seen: string, names: string[]): boolean {
  const parts = [seen, ...seen.split(/[,|·•()/]+|\s[-–—]\s/)].map(flat).filter((x) => x.length >= 2);
  for (const n of names) {
    const b = flat(n);
    if (b.length < 2) continue;
    for (const a of parts) {
      if (a === b) return true;
      const a2 = noDigits(a), b2 = noDigits(b);
      if (a2.length >= 3 && a2 === b2) return true;
      // "More Reaxtion (@MoreReaxtion1)", "moreReaxtion official": one holds the other whole — long names only,
      // so a short word never matches a longer name by accident.
      const [short, long] = a2.length <= b2.length ? [a2, b2] : [b2, a2];
      if (short.length >= 6 && long.includes(short)) return true;
    }
  }
  return false;
}

export function ownerOf(input: { ai: Owner; seen: string; names: string[]; others?: string[]; from: "email" | "upload" }): { owner: Owner; why: OwnerWhy } {
  const names = input.names.map((n) => n.trim()).filter(Boolean);
  const seen = cleanSeen(input.seen);
  if (seen) return sameName(seen, names) ? { owner: "yes", why: "name" } : { owner: input.ai, why: "ai" };
  const named = (input.others || []).map(cleanSeen).filter(Boolean);
  if (named.some((n) => sameName(n, names))) return { owner: "yes", why: "sibling" };
  if (named.length) return { owner: "unclear", why: "others" };
  return { owner: "yes", why: input.from === "upload" ? "added" : "email" };
}

/** The few words the files list shows under a file whose owner was decided without their name on it. */
export const ownerNote = (why: OwnerWhy, name: string) =>
  why === "sibling" ? "no name on it — sent with their named screenshot"
  : why === "email" ? "no name on it — it came in their email"
  : why === "added" ? "no name on it — you added it to their profile"
  : why === "others" ? `no name on it, and that email also had other creators' files — check it's ${name}'s`
  : why === "you" ? `you confirmed it's ${name}'s`
  : "";
