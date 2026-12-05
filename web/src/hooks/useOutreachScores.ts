import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { readScores, type Scores } from "../lib/outreachScores";

// The answer scores (`outreach_scores()`, migration 20261217000000) for Settings — one small read shared by every
// section that shows them, at most once every 5 minutes (only while Settings is open; never on a timer).

type State = { scores: Scores | null; status: "loading" | "ready" | "error" };
const FRESH = 5 * 60_000;
// Kept per member: another member signing in on this tab never sees the last one's numbers.
let cache: { user: string; at: number; scores: Scores } | null = null;
let flight: { user: string; p: Promise<Scores> } | null = null;

function load(user: string, force = false): Promise<Scores> {
  if (!force && cache?.user === user && Date.now() - cache.at < FRESH) return Promise.resolve(cache.scores);
  if (flight?.user === user) return flight.p;
  const p = Promise.resolve(supabase.rpc("outreach_scores"))
    .then(({ data, error }) => {
      if (error) throw error;
      const scores = readScores(data);
      cache = { user, at: Date.now(), scores };
      return scores;
    })
    .finally(() => { if (flight?.p === p) flight = null; });
  flight = { user, p };
  return p;
}

export function useOutreachScores(user: string): State & { retry: () => void } {
  const [state, setState] = useState<State>(() => (cache?.user === user ? { scores: cache.scores, status: "ready" } : { scores: null, status: "loading" }));
  const run = useCallback((force: boolean) => {
    let live = true;
    load(user, force).then((scores) => { if (live) setState({ scores, status: "ready" }); }, () => { if (live) setState((s) => ({ scores: s.scores, status: s.scores ? "ready" : "error" })); });
    return () => { live = false; };
  }, [user]);
  useEffect(() => run(false), [run]);
  const retry = useCallback(() => { setState((s) => ({ ...s, status: s.scores ? "ready" : "loading" })); run(true); }, [run]);
  return { ...state, retry };
}
