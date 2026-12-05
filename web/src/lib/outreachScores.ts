// Which words get answers (owner, Dec 5 2026 — "subject scores, and which follow-ups are the best, for influencers
// and brands — precise"). The numbers come from the database (`outreach_scores()`, migration 20261218000000), cold
// mail only (people who had never answered you): every conversation you started with its subject and whether they
// answered, and per follow-up template how many went out with its words (by Autopilot or by you) and how many of
// those got the answer. Here: which of your subject lines each sent subject is (tokens like {first_name} match the
// name that was filled in), the totals per line / template, and which one is best so far.
// Pure; Settings → First email, Follow-up templates and Email templates show it (hooks/useOutreachScores.ts).

export type Kind = "creator" | "brand";
/** A conversation you started: who, the subject it went with, whether they answered, whether every answer was a no. */
export type First = { kind: Kind; subject: string; answered: boolean; no: boolean; at: string };
/** One follow-up template's numbers (`template` = its id); `removed` = Autopilot sent it, and it has since been deleted. */
export type FollowRow = { kind: Kind; round: number; template: string; name: string; sent: number; answered: number; no: number; removed: boolean };
export type Scores = { firsts: First[]; follow: FollowRow[] };
export type Tally = { sent: number; answered: number; no: number };

/** Fewer than this many sent: the counts show, but no percentage and no "best" (one answer would swing it). */
export const MIN_SENT = 10;

const kindOf = (v: unknown): Kind | null => (v === "creator" || v === "brand" ? v : null);
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/** The database answer, checked field by field (anything malformed is left out, never guessed). */
export function readScores(raw: unknown): Scores {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const firsts: First[] = [];
  for (const x of Array.isArray(r.firsts) ? r.firsts : []) {
    if (!Array.isArray(x)) continue;
    const kind = kindOf(x[0]);
    if (!kind || typeof x[1] !== "string") continue;
    firsts.push({ kind, subject: x[1], answered: x[2] === true, no: x[2] === true && x[3] === true, at: typeof x[4] === "string" ? x[4] : "" });
  }
  const follow: FollowRow[] = [];
  for (const x of Array.isArray(r.follow) ? r.follow : []) {
    if (!Array.isArray(x)) continue;
    const kind = kindOf(x[0]);
    if (!kind) continue;
    const sent = int(x[4]), answered = Math.min(int(x[5]), sent), no = Math.min(int(x[6]), answered);
    const template = typeof x[2] === "string" ? x[2] : "";
    if (!sent || !template) continue;
    follow.push({ kind, round: int(x[1]), template, name: typeof x[3] === "string" ? x[3] : "", sent, answered, no, removed: x[7] === true });
  }
  return { firsts, follow };
}

/** A subject as written or as sent, compared without case, spacing, "Re:" or typographic quotes / ellipses. */
export function normSubject(s: string): string {
  let t = String(s || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, "...").replace(/\s+/g, " ").trim().toLowerCase();
  while (/^(re|fwd?|aw|sv)\s*:\s*/i.test(t)) t = t.replace(/^(re|fwd?|aw|sv)\s*:\s*/i, "");
  return t;
}

const TOKEN = /\{[a-z][a-z_ ]{0,29}\}/gi;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A subject line as a pattern: its words exactly, each {token} = whatever was filled in (also nothing). */
export function subjectPattern(line: string): { re: RegExp; literal: number } | null {
  const n = normSubject(line);
  if (!n) return null;
  const parts = n.split(TOKEN);
  const literal = parts.join("").replace(/\s/g, "").length;
  // A line that is only tokens ("{company}") would match every email: it can't be scored.
  if (!literal) return null;
  return { re: new RegExp(`^${parts.map(escape).join("(.*?)")}$`, "s"), literal };
}

/**
 * Which of `lines` each sent subject is: index into `lines`, or -1. A subject that fits two lines goes to the one with
 * more of its own words; a true tie (same words) counts for neither — never for the wrong one.
 */
export function matchSubjects(lines: string[], subjects: string[]): number[] {
  const pats = lines.map(subjectPattern);
  return subjects.map((s) => {
    const n = normSubject(s);
    let best = -1, size = -1, tie = false;
    pats.forEach((p, i) => {
      if (!p || !p.re.test(n)) return;
      if (p.literal > size) { best = i; size = p.literal; tie = false; } else if (p.literal === size && normSubject(lines[i]) !== normSubject(lines[best])) tie = true;
    });
    return tie ? -1 : best;
  });
}

/** Each line's conversations: started with it, answered, answered only with a no. `kinds` = whose emails count. */
export function subjectTallies(lines: string[], firsts: First[], kinds: Kind[]): Tally[] {
  const mine = firsts.filter((f) => kinds.includes(f.kind));
  const hit = matchSubjects(lines, mine.map((f) => f.subject));
  const out = lines.map(() => ({ sent: 0, answered: 0, no: 0 }));
  hit.forEach((i, k) => {
    if (i < 0) return;
    out[i].sent++;
    if (mine[k].answered) out[i].answered++;
    if (mine[k].no) out[i].no++;
  });
  return out;
}

/** A follow-up template's numbers (every follow-up that went out with it), or zeros. */
export function templateTally(follow: FollowRow[], kind: Kind, template: string): Tally {
  return sum(follow.filter((f) => f.kind === kind && f.template === template && template !== ""));
}

/**
 * A follow-up template's words as the server compares them (migration 20261218000000): lower case, curly quotes
 * straightened, everything but letters, digits, ' and {tokens} gone, single spaces. Two templates with the same words
 * can't be told apart in mail you sent by hand.
 */
export function templateWords(text: string): string {
  return String(text || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase().replace(/[^\p{L}\p{N}{}_' ]+/gu, " ").replace(/\s+/g, " ").trim();
}

/** Gmail keeps ~200 characters of each email (its snippet); past this many characters of words a template isn't looked for. */
export const HAND_MATCH_MAX = 150;

/**
 * Why copies of this template you sent by hand can't be found (the server skips the same ones), or "" when they can:
 * too long for Gmail's preview, more than 6 {tokens}, or under 8 letters of its own (it would fit too much mail).
 */
export function handMatchIssue(text: string): "" | "long" | "tokens" | "short" {
  const w = templateWords(text);
  if (!w) return "";
  if (w.length > HAND_MATCH_MAX) return "long";
  if ((w.match(/\{/g) || []).length > 6) return "tokens";
  if (w.replace(/\{[a-z_]+\}|\s/g, "").length < 8) return "short";
  return "";
}

/** Several tallies added up (e.g. all of one follow-up's templates). */
export const sumTallies = (rows: Tally[]): Tally => sum(rows);

const sum = (rows: Tally[]): Tally => rows.reduce((a, r) => ({ sent: a.sent + r.sent, answered: a.answered + r.answered, no: a.no + r.no }), { sent: 0, answered: 0, no: 0 });

/** Answers that weren't a no, per email sent — what "best" ranks by. */
export const goodRate = (t: Tally) => (t.sent ? (t.answered - t.no) / t.sent : 0);

/**
 * The best one so far: the most answers that weren't a no per email, among those sent at least MIN_SENT times, with at
 * least one such answer — and clearly ahead (a tie names none). Index into `list`, or -1.
 */
export function bestOf(list: Tally[]): number {
  let best = -1, second = -1;
  list.forEach((t, i) => {
    if (t.sent < MIN_SENT || t.answered - t.no <= 0) return;
    if (best < 0 || goodRate(t) > goodRate(list[best])) { second = best; best = i; } else if (second < 0 || goodRate(t) > goodRate(list[second])) second = i;
  });
  if (best >= 0 && second >= 0 && goodRate(list[second]) === goodRate(list[best])) return -1;
  return best;
}

/** "3 of 12 answered · 25%" (percent only from MIN_SENT up), "1 said no" when there were noes; "Not sent yet" at zero. */
export function tallyWords(t: Tally): { main: string; pct: string; no: string } {
  if (!t.sent) return { main: "Not sent yet", pct: "", no: "" };
  return {
    main: `${t.answered} of ${t.sent} answered`,
    pct: t.sent >= MIN_SENT ? `${Math.round((t.answered / t.sent) * 100)}%` : "",
    no: t.no ? `${t.no} said no` : "",
  };
}
