import { useEffect, useState } from "react";

// One shared clock for "their time now" labels: a single timer for every card on the page, ticking on the minute.
const subs = new Set<(ms: number) => void>();
let timer = 0;
const tick = () => { const now = Date.now(); for (const f of subs) f(now); timer = window.setTimeout(tick, 60_000 - (now % 60_000) + 50); };

/** Date.now(), refreshed at the top of every minute while something shows it. */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    subs.add(setNow);
    if (subs.size === 1) timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    return () => { subs.delete(setNow); if (!subs.size) { window.clearTimeout(timer); timer = 0; } };
  }, []);
  return now;
}
