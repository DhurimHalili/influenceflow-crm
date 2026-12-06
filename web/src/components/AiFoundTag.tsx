import { ExternalLink, Sparkles } from "lucide-react";

// Someone nobody gave the AI — it found them itself (owner, Dec 6 2026: "so the user knows this one was found by AI
// during search, not that I gave him"). With the page it saw them on, the tag opens it: one tap to check. Used in the
// AI answer's review (kind "aix") and on the person's card (kind "bpl").

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

export function AiFoundTag({ page, kind }: { page: string; kind: "aix" | "bpl" }) {
  if (!page) return <em className={`${kind}-tag found none`} title="Not from your list. The AI gave no page that shows they work there — check before you write.">
    <Sparkles size={10} aria-hidden="true" />Found by AI · no link
  </em>;
  // A Google grounding link says nothing about where; a real site does.
  const host = hostOf(page);
  const where = host && !/(^|\.)google\.com$/.test(host) ? ` on ${host}` : "";
  return <a className={`${kind}-tag found`} href={page} target="_blank" rel="noopener noreferrer" title={`Not from your list — the AI found them${where}. Open the page to check.`} aria-label={`Found by AI${where} — open the page`}>
    <Sparkles size={10} aria-hidden="true" />Found by AI<ExternalLink size={10} aria-hidden="true" />
  </a>;
}
