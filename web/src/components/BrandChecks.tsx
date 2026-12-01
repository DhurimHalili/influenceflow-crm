import { TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { useData } from "../contexts/DataContext";
import { useMatch } from "../contexts/MatchContext";
import { sellsOf, sellsSource } from "../lib/match";
import { checksOf, topicLabel } from "../lib/taxonomy";
import type { Brand } from "../types";

// Check before you reach out (owner, Dec 2026): a brand whose catalog sells music gear, alcohol, gambling, pork,
// vapes, dating, interest loans, trading or adult products is flagged — on its row and its profile — so you
// decide to contact or drop it. Read from what the CRM found on their own site (or the topics you picked).
// Never hides a brand and never changes a match score by itself.

type Check = ReturnType<typeof checksOf>[number];

/** Every brand's check notes, from data already in memory (no extra download). */
export function useBrandChecks(brands: Brand[]): Map<string, Check[]> {
  const m = useMatch();
  return useMemo(() => {
    const out = new Map<string, Check[]>();
    for (const b of brands) {
      const c = checksOf(sellsOf(b, m.intel.get(b.id)?.intel));
      if (c.length) out.set(b.id, c);
    }
    return out;
  }, [brands, m.intel]);
}

const short = (label: string) => label.replace(/^Sells /, "").replace(/ \/ music gear$/, "");

/** A small amber chip on rows and cards: "Check · alcohol". */
export function CheckTag({ checks }: { checks: Check[] | undefined }) {
  if (!checks?.length) return null;
  const first = checks[0];
  return <span className="check-tag" title={`Check before you reach out: ${checks.map((c) => c.label.toLowerCase()).join(", ")} — read from what they sell`}>
    <TriangleAlert size={11} aria-hidden="true" />Check · {short(first.label).toLowerCase()}{checks.length > 1 ? ` +${checks.length - 1}` : ""}
  </span>;
}

/** The strip on a brand's profile: what to check, how much of their catalog it is. */
export function CheckStrip({ brand }: { brand: Brand }) {
  const data = useData();
  const m = useMatch();
  const live = data.brands.find((b) => b.id === brand.id) || brand;
  const source = sellsSource(live, m.intel.get(live.id)?.intel);
  const checks = useBrandChecks(useMemo(() => [live], [live])).get(brand.id);
  if (!checks?.length) return null;
  return <div className="check-strip" role="note">
    <TriangleAlert size={16} aria-hidden="true" />
    <div>
      <strong>Check before you reach out</strong>
      <p>{checks.map((c) => <span key={c.key}>{c.label} <em>· {topicLabel(c.key)}, about {Math.max(1, Math.round(c.weight * 100))}% of what they sell</em></span>)}</p>
      <small>{source === "you" ? "From the topics you picked for them on Match — change those and this note follows." : source === "site" ? "Read from their website. If that's wrong, change “What they sell” on Match — the note follows it." : "Read from their industry and brief. Add their website so the CRM can read what they really sell."}</small>
    </div>
  </div>;
}
