// Add to a Map of lists in place. Grouping by copying (`m.set(k, [...(m.get(k) || []), v])`) is quadratic: one person
// with thousands of emails or threads made Autopilot's pool slow. Pure — the server uses it.

export function pushTo<K, V>(m: Map<K, V[]>, key: K, value: V): void {
  const list = m.get(key);
  if (list) list.push(value);
  else m.set(key, [value]);
}
