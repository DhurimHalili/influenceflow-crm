/**
 * One answer for every component that asks the same question with the same inputs.
 * `useMemo` keeps a copy per component: a list of 500 rows that each call a hook
 * (a bounce tag, a follow-up flag) used to redo the whole workspace's work 500 times.
 * `shared(fn)` remembers the last inputs (by identity) and returns the same result
 * until one of them changes. Pure, no timers.
 */
export function shared<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: A | null = null;
  let value: R;
  return (...args: A) => {
    if (last && last.length === args.length && last.every((v, i) => Object.is(v, args[i]))) return value;
    value = fn(...args);
    last = args;
    return value;
  };
}
