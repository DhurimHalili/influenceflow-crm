import { useMemo } from "react";
import { useData } from "../contexts/DataContext";
import { statsData, type StatsData } from "../lib/ghosts";

/** What history numbers count: your records (archived included) + the ghosts of deleted ones (lib/ghosts.ts). */
export function useStatsData(): StatsData {
  const data = useData();
  return useMemo(() => statsData(data), [data.creators, data.brands, data.followups, data.activities, data.campaigns, data.ghosts]); // eslint-disable-line react-hooks/exhaustive-deps
}
