// Reading HTML that strangers write (email bodies, brand websites) in LINEAR time.
// Pure: no network, no Deno. Regexes like `<a\s[^>]*href=…[^>]*>` or `<script[\s\S]*?<\/script>` rescan to the
// end of the input from every unclosed tag, so a crafted 20 KB email could pin the server for minutes. These
// helpers walk the text once with indexOf instead.

/** Remove <!-- … --> comments; an unclosed one drops the rest (as a browser would hide it). */
export function dropComments(html: string): string {
  let out = "", from = 0;
  for (let i = html.indexOf("<!--"); i >= 0; i = html.indexOf("<!--", from)) {
    out += html.slice(from, i);
    const end = html.indexOf("-->", i + 4);
    if (end < 0) return out;
    from = end + 3;
  }
  return out + html.slice(from);
}

/** Remove whole <tag …>…</tag> blocks (case-insensitive) in one pass; an unclosed block drops the rest. */
export function dropBlocks(html: string, tags: string[]): string {
  const open = new RegExp(`<(${tags.join("|")})\\b`, "gi");
  let out = "", from = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    out += html.slice(from, m.index);
    const close = new RegExp(`</${m[1]}\\s{0,20}>`, "gi");
    close.lastIndex = open.lastIndex;
    if (!close.exec(html)) return out;
    from = close.lastIndex;
    open.lastIndex = from;
  }
  return out + html.slice(from);
}

/**
 * Walk the tags: `onTag(inside)` gets what sits between < and > and returns the text to put there.
 * Text outside tags is kept as is; a "<" that never closes is kept as text.
 */
export function mapTags(html: string, onTag: (inside: string) => string): string {
  let out = "", i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) { out += html.slice(i); break; }
    const gt = html.indexOf(">", lt + 1);
    if (gt < 0) { out += html.slice(i); break; }
    out += html.slice(i, lt);
    out += gt === lt + 1 ? "<>" : onTag(html.slice(lt + 1, gt));
    i = gt + 1;
  }
  return out;
}

/** Every complete tag whose name is `name` (e.g. "meta", "a", "link"), as its inside text — in order. */
export function tagsNamed(html: string, name: string, max = 5000): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${name}\\b`, "gi");
  for (let m = re.exec(html); m && out.length < max; m = re.exec(html)) {
    const gt = html.indexOf(">", re.lastIndex);
    if (gt < 0) break;
    out.push(html.slice(m.index + 1, gt));
    re.lastIndex = gt + 1;
  }
  return out;
}

/**
 * Elements <name …>inner</name> in order (case-insensitive), linear: after one is read the scan goes on
 * past its closing tag; one that never closes is skipped and its name not searched again. `tag` is what sits inside the
 * opening < >, capped; `inner` is capped too.
 */
export function elements(html: string, names: string[], opts: { max?: number; tagMax?: number; innerMax?: number } = {}): { name: string; tag: string; inner: string }[] {
  const out: { name: string; tag: string; inner: string }[] = [];
  const open = new RegExp(`<(${names.join("|")})(?=[\\s>/])`, "gi");
  const max = opts.max ?? 5000, tagMax = opts.tagMax ?? 4000, innerMax = opts.innerMax ?? 200_000;
  const unclosed = new Set<string>(); // a name with no closing tag left anywhere ahead: never searched again
  for (let m = open.exec(html); m && out.length < max; m = open.exec(html)) {
    const name = m[1].toLowerCase();
    if (unclosed.has(name)) continue;
    const gt = html.indexOf(">", open.lastIndex);
    if (gt < 0) break;
    const close = new RegExp(`</${m[1]}\\s{0,20}>`, "gi");
    close.lastIndex = gt + 1;
    const c = close.exec(html);
    if (!c) { unclosed.add(name); open.lastIndex = gt + 1; continue; }
    out.push({ name, tag: html.slice(m.index + 1, Math.min(gt, m.index + 1 + tagMax)), inner: html.slice(gt + 1, Math.min(c.index, gt + 1 + innerMax)) });
    open.lastIndex = close.lastIndex;
  }
  return out;
}
