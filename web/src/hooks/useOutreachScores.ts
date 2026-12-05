import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { readScores, type Scores } from "../lib/outreachScores";
import { readTemplates, ROUNDS } from "../lib/autopilot";

// The answer scores (`outreach_scores(templates)`, migration 20261218000000) for Settings — one small read shared by
// every section that shows them, at most once every 5 minutes (only while Settings is open; never on a timer). The
// saved follow-up templates go with it, so a template you just saved is matched on your past mail right away (and a
// changed one refetches); drafts aren't sent — a card shows its score once saved.

type State = { scores: Scores | null; status: "loading" | "ready" | "error" };
const FRESH = 5 * 60_000;
// Kept per member and per template set: another member on this tab never sees the last one's numbers.
let cache: { key: string; at: number; scores: Scores } | null = null;
let flight: { key: string; p: Promise<Scores> } | null = null;

/** What the server matches against: ids, names and words of the saved templates, nothing else. */
function payload(prefs: Record<string, unknown> | undefined) {
  const book = (v: unknown) => {
    const t = readTemplates(v);
    return Object.fromEntries(ROUNDS.map((r) => [String(r), t[r].map((x) => ({ id: x.id, name: x.name, text: x.text }))]));
  };
  return { creator: book(prefs?.followup_templates), brand: book(prefs?.brand_followup_templates) };
}

function load(key: string, templates: unknown, force = false): Promise<Scores> {
  if (!force && cache?.key === key && Date.now() - cache.at < FRESH) return Promise.resolve(cache.scores);
  if (flight?.key === key) return flight.p;
  const p = Promise.resolve(supabase.rpc("outreach_scores", { templates }))
    .then(({ data, error }) => {
      if (error) throw error;
      const scores = readScores(data);
      cache = { key, at: Date.now(), scores };
      return scores;
    })
    .finally(() => { if (flight?.p === p) flight = null; });
  flight = { key, p };
  return p;
}

export function useOutreachScores(user: string, prefs: unknown): State & { retry: () => void } {
  const p = prefs as Record<string, unknown> | undefined;
  const ft = p?.followup_templates, bt = p?.brand_followup_templates;
  const templates = useMemo(() => payload({ followup_templates: ft, brand_followup_templates: bt }), [ft, bt]);
  const key = `${user}|${JSON.stringify(templates)}`;
  const [state, setState] = useState<State>(() => (cache?.key === key ? { scores: cache.scores, status: "ready" } : { scores: null, status: "loading" }));
  const run = useCallback((force: boolean) => {
    let live = true;
    load(key, templates, force).then((scores) => { if (live) setState({ scores, status: "ready" }); }, () => { if (live) setState((s) => ({ scores: s.scores, status: s.scores ? "ready" : "error" })); });
    return () => { live = false; };
  }, [key, templates]);
  useEffect(() => run(false), [run]);
  const retry = useCallback(() => { setState((s) => ({ ...s, status: s.scores ? "ready" : "loading" })); run(true); }, [run]);
  return { ...state, retry };
}
