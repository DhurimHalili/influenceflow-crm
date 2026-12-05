import { useMemo } from "react";
import { useData } from "../contexts/DataContext";
import { scoutFound } from "../lib/dayMode";

/** Today's scouting: influencers added + brands that got a new email (one each), from data already loaded. */
export function useScoutFound() {
  const { creators, brands, contacts } = useData();
  return useMemo(() => scoutFound(creators, brands, contacts), [creators, brands, contacts]);
}
