import { useMemo } from "react";
import { useData } from "../contexts/DataContext";
import { askOf, type Review } from "../lib/audience";
import type { Creator } from "../types";

export type AudienceAsk = { creator: Creator; review: Review };
/** Influencers with a newer kit waiting for your yes or no, newest kit first. */
export function useAudienceAsks(): AudienceAsk[] {
  const { creators } = useData();
  return useMemo(() => creators.filter((c) => !c.archived_at).map((c) => ({ creator: c, review: askOf(c.audience) })).filter((x): x is AudienceAsk => !!x.review).sort((a, b) => (b.review.snap.at || "").localeCompare(a.review.snap.at || "")), [creators]);
}

