// A brand person's title, kept to the job title (owner, Dec 2 2026 — "Manager of Influencer Marketing | Shenzhen,
// China (Global / US)": where they live goes to Based in, what they cover goes to Covers, list-maker notes go to
// Notes). A real LinkedIn headline with pipes ("Influencer Marketing | Affiliate Marketing") is left exactly as is:
// only a segment that is a place, a scope word or a note after one of those is moved out.
// Shared by the app (add / edit / paste / finder) and the server's ranking (explicit `.ts` imports only).

import { countryOfPlace } from "./placeCountry.ts";
import { regionOf } from "./peopleFinder.ts";

export type TitleParts = { title: string; place: string; country: string; scope: string; notes: string[]; changed: boolean };

const SCOPE_WORD = /^(global|worldwide|international|ww|regional|local)$/i;
const ROLE_WORD = /\b(head|manager|director|lead|chief|officer|vp|vice president|president|founder|owner|ceo|cmo|specialist|executive|coordinator|marketing|brand|partnerships?|influencer|creator|social|growth|sales|strategist|copywriter|engineer)\b/i;
const squeeze = (s: string) => String(s || "").replace(/\s+/g, " ").trim();
/** "Shenzhen, China" / "Germany" — a place, not a role. */
const placeOf = (s: string) => { const t = squeeze(s); return t.length <= 60 && !ROLE_WORD.test(t) ? countryOfPlace(t) : ""; };
/** A list-maker's sentence ("Top digital and creator decision-maker for Logitech G"), not part of a job title. */
const isNote = (s: string) => squeeze(s).split(" ").length >= 4 && /[a-z]/.test(s) && /\b(for|with|and|of|the|who|scope|campaigns?|decision)\b/i.test(s) && !/^[A-Z][^|]*\b(Manager|Director|Head|Lead|VP)\b$/.test(squeeze(s));

/**
 * Split a saved title into the job title, the place (→ Based in), the scope (→ Covers: "Global / US", "Europe") and
 * notes. Nothing is moved unless a segment after a " | " is a place or a scope word; notes are only taken after one.
 */
export function splitTitle(raw: string): TitleParts {
  const text = String(raw || "");
  const segs = text.split(/\s+\|\s+/).map(squeeze).filter(Boolean);
  const none: TitleParts = { title: squeeze(text), place: "", country: "", scope: "", notes: [], changed: false };
  if (segs.length < 2) return none;
  let place = "", country = "", scope = "";
  const marks = segs.map((seg, i) => {
    if (i === 0) return "keep";
    if (SCOPE_WORD.test(seg)) { scope = scope || seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase(); return "scope"; }
    const m = /^(.*?)\s*\(([^()]{1,80})\)$/.exec(seg);
    if (m && placeOf(m[1])) { place = place || m[1]; country = country || placeOf(m[1]); scope = scope || squeeze(m[2]); return "place"; }
    if (placeOf(seg) && /,|^[A-Z][a-z]+$/.test(seg)) { place = place || seg; country = country || placeOf(seg); return "place"; }
    return "keep";
  });
  if (!place && !scope) return none;
  const notes: string[] = [];
  const kept: string[] = [];
  segs.forEach((seg, i) => { if (marks[i] !== "keep") return; if (i > 0 && isNote(seg)) notes.push(seg); else kept.push(seg); });
  return { title: kept.join(" | "), place, country, scope: scope.slice(0, 80), notes, changed: true };
}

/**
 * What someone covers, for the chip on their card: the stored scope ("Global / US", "Europe"), else what the title
 * says ("Global Marketing Director" → Global, "Head of EU Marketing" → Europe). "" = not said.
 */
export function scopeOf(scope: string | null | undefined, title: string): { kind: "global" | "regional" | ""; label: string; full: string } {
  const s = squeeze(scope || "");
  if (s) {
    const g = /^(global|worldwide|international|ww)\b\s*[-—–/:·,]?\s*(.*)$/i.exec(s);
    if (g) { const rest = g[2].replace(/^[-—–/:·,\s]+/, ""); const few = rest.split(/\s*,\s*/); return { kind: "global", label: rest ? `Global · ${few.length > 2 ? `${few.slice(0, 2).join(", ")} +${few.length - 2}` : rest}${few.length === 1 ? " focus" : ""}` : "Global", full: s }; }
    if (/^(regional|local)$/i.test(s)) return { kind: "regional", label: "Regional", full: s };
    return { kind: "regional", label: `Regional · ${s.replace(/\s*\/\s*/g, " / ")}`, full: s };
  }
  const t = ` ${String(title || "").toLowerCase().replace(/[^a-z&]+/g, " ")} `;
  if (/ (global|worldwide|ww|international) /.test(t)) return { kind: "global", label: "Global", full: "Global (from the title)" };
  const r = regionOf(title);
  if (r) return { kind: "regional", label: `Regional · ${r}`, full: `${r} (from the title)` };
  return { kind: "", label: "", full: "" };
}

/** Notes line for what was moved out of a title (kept so nothing is lost). */
export const movedNote = (raw: string, parts: TitleParts) =>
  [parts.notes.length ? `From the title: ${parts.notes.join(" · ")}` : "", `Title before cleanup: ${squeeze(raw)}`].filter(Boolean).join("\n");
