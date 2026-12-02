// Fetching pages the OUTSIDE world names (a brand's website, a link in a video description, an "affiliate
// program" link on a brand page) — only ever to the public internet. Never to this server's own network:
// localhost, private ranges, link-local / cloud metadata (169.254.169.254), odd ports or non-web schemes.
// Every redirect hop is checked again, so a public page can't bounce the request inward.

/** Private, loopback, link-local, shared, multicast and reserved IPv4 ranges. */
function privateV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0 && p[2] === 0) || (a === 198 && (b === 18 || b === 19));
}

function privateV6(ip: string): boolean {
  const s = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (s === "::" || s === "::1") return true;
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateV4(mapped[1]);
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s);
}

const isV4 = (h: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);

/** The URL, if it is an ordinary public http(s) address; null otherwise. */
export function publicUrl(raw: string, base?: string): URL | null {
  let u: URL;
  try { u = base ? new URL(raw, base) : new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".")) return null;                       // "localhost", "metadata", single-label names
  if (host.startsWith("[") || host.includes(":")) return null;          // IPv6 literal: never a brand's site
  if (isV4(host) || /^[\d.]+$/.test(host) || /^0x/i.test(host)) return null; // IPv4 literal (any form): same
  if (/(^|\.)(localhost|local|internal|lan|home\.arpa|intranet|corp|svc|cluster\.local)$/.test(host)) return null;
  return u;
}

type Resolver = (host: string, type: "A" | "AAAA") => Promise<string[]>;
const denoResolve: Resolver | null = (() => {
  const d = (globalThis as { Deno?: { resolveDns?: Resolver } }).Deno;
  return d && typeof d.resolveDns === "function" ? d.resolveDns.bind(d) : null;
})();

/** Does the name point inside a private network? (Checked when the runtime can resolve names.) */
export async function resolvesPrivate(host: string, resolve: Resolver | null = denoResolve): Promise<boolean> {
  if (!resolve) return false;
  const [a, aaaa] = await Promise.all([resolve(host, "A").catch(() => [] as string[]), resolve(host, "AAAA").catch(() => [] as string[])]);
  return a.some(privateV4) || aaaa.some(privateV6);
}

/** publicUrl + the DNS check: safe to fetch right now. */
export async function safeTarget(raw: string, base?: string, resolve: Resolver | null = denoResolve): Promise<URL | null> {
  const u = publicUrl(raw, base);
  if (!u) return null;
  return (await resolvesPrivate(u.hostname, resolve)) ? null : u;
}

/**
 * fetch() for outside URLs: redirects are followed by hand (at most `hops`), each hop checked with
 * safeTarget. Returns the final response and where it ended up, or null when a hop isn't public.
 */
export async function safeFetch(raw: string, init: RequestInit = {}, hops = 8): Promise<{ res: Response; url: string } | null> {
  let current = raw;
  for (let i = 0; i <= hops; i++) {
    const target = await safeTarget(current);
    if (!target) return null;
    const res = await fetch(target.toString(), { ...init, redirect: "manual" });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      res.body?.cancel().catch(() => null);
      current = new URL(loc, target).toString();
      continue;
    }
    return { res, url: target.toString() };
  }
  return null;
}

/** Read at most `max` bytes of a body (a compressed bomb or an endless stream stops there). */
export async function readCapped(res: Response, max: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < max) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); size += value.length; }
  } finally { reader.cancel().catch(() => null); }
  const buf = new Uint8Array(Math.min(size, max));
  let off = 0;
  for (const c of chunks) { const take = Math.min(c.length, buf.length - off); buf.set(c.subarray(0, take), off); off += take; if (off >= buf.length) break; }
  return new TextDecoder().decode(buf);
}
