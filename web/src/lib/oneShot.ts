// A create that arrives twice is made once (owner, Dec 6 2026: "spamming Save added the same brand 10 times").
// Every add in DataContext goes through `oneShot`: the same request (same kind, same values) within a few seconds
// returns what the first one made instead of making a copy. Different values are never merged — two brands typed
// one after the other are two brands; only an identical repeat (a double click, a held Enter key) is caught.

const WINDOW_MS = 4000;

type Entry = { at: number; value: unknown };
const recent = new Map<string, Entry>();

/** Stable text for a create request: keys sorted so the same values always read the same. */
export function requestKey(kind: string, value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]));
    return typeof v === "string" ? v.trim() : v;
  };
  return `${kind}:${JSON.stringify(norm(value))}`;
}

/**
 * Runs `make` unless the identical request ran in the last few seconds; then returns that first result —
 * unless `alive` says it's gone since (you pressed Undo and added it again: that is a real new add).
 */
export function oneShot<T>(kind: string, value: unknown, make: () => T, alive: (made: T) => boolean = () => true, now = Date.now()): T {
  for (const [k, e] of recent) if (now - e.at > WINDOW_MS) recent.delete(k);
  const key = requestKey(kind, value);
  const hit = recent.get(key);
  if (hit && now - hit.at <= WINDOW_MS && alive(hit.value as T)) return hit.value as T;
  const made = make();
  recent.set(key, { at: now, value: made });
  return made;
}

/** Something was archived or deleted: an identical add right after it is a new record, not a repeat. */
export function forgetOneShot(ids: Iterable<string>) {
  const gone = new Set(ids);
  for (const [k, e] of recent) {
    const v = e.value as { id?: string } | string[] | null;
    if (Array.isArray(v) ? v.some((id) => gone.has(id)) : v && typeof v === "object" && v.id && gone.has(v.id)) recent.delete(k);
  }
}

/** The request failed: a retry right after it must really run again. */
export function dropOneShot(kind: string, value: unknown) {
  recent.delete(requestKey(kind, value));
}

/** Tests only. */
export const resetOneShot = () => recent.clear();
