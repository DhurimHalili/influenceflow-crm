// The Match rail's counts (great / good fits, already working together) cost brands × creators matches. Scoring
// them all in one render froze the page for seconds when the Match tab opened (owner, Dec 2026). Here they are
// scored a few milliseconds at a time between frames, and kept per data snapshot (the MatchWorld object): opening
// the tab again with nothing changed is instant, and nothing is ever scored twice for the same data.

import { useEffect, useState } from "react";
import type { MatchWorld } from "./match";

export type Tally = { great: number; good: number; works: number };

const store = new WeakMap<MatchWorld, Map<string, Tally>>();
const cacheOf = (world: MatchWorld) => { let m = store.get(world); if (!m) { m = new Map(); store.set(world, m); } return m; };

/** Runs `fn` after the browser has had a chance to paint (a macrotask, not a microtask). */
const later = (fn: () => void): (() => void) => {
  if (typeof MessageChannel !== "undefined") {
    const ch = new MessageChannel();
    let live = true;
    ch.port1.onmessage = () => { if (live) fn(); };
    ch.port2.postMessage(0);
    return () => { live = false; ch.port1.close(); };
  }
  const t = setTimeout(fn, 0);
  return () => clearTimeout(t);
};

/**
 * Tallies for every key, filled slice by slice. `done` is false until the last one is scored — callers keep a
 * stable order until then, so the rail never reshuffles under the pointer while it fills in.
 */
export function useRailTally(world: MatchWorld, scope: string, keys: string[], tally: (key: string) => Tally, enabled = true): { get: (key: string) => Tally | undefined; done: boolean; share: number } {
  const cache = cacheOf(world);
  const missing = () => keys.filter((k) => !cache.has(`${scope}|${k}`)).length;
  const [, bump] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const todo = keys.filter((k) => !cache.has(`${scope}|${k}`));
    if (!todo.length) return;
    let i = 0, cancel = () => {};
    const step = () => {
      const end = performance.now() + 8;
      while (i < todo.length && performance.now() < end) { const k = todo[i++]; cache.set(`${scope}|${k}`, tally(k)); }
      // A paint between slices; the screen is told only every few slices and at the end.
      if (i < todo.length) { if (i % 64 < 8) bump((n) => n + 1); cancel = later(step); } else bump((n) => n + 1);
    };
    cancel = later(step);
    return () => cancel();
    // `tally` reads the same world: a new world is a new cache, so it is safe to leave it out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cache, scope, keys, enabled]);
  const left = enabled ? missing() : 0;
  return { get: (k) => cache.get(`${scope}|${k}`), done: left === 0, share: keys.length ? 1 - left / keys.length : 1 };
}
