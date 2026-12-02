// node --experimental-strip-types supabase/functions/_shared/safeUrl.test.ts
import { publicUrl, resolvesPrivate, safeTarget } from "./safeUrl.ts";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};
const ok = (u: string) => !!publicUrl(u);

eq("ordinary brand sites", [ok("https://brand.com"), ok("http://www.brand.co.uk/shop?x=1"), ok("https://brand.com:443/")], [true, true, true]);
eq("not http(s)", [ok("file:///etc/passwd"), ok("ftp://brand.com"), ok("gopher://brand.com"), ok("data:text/html,hi")], [false, false, false, false]);
eq("IP literals (any form)", [ok("http://169.254.169.254/latest/meta-data"), ok("http://127.0.0.1"), ok("http://10.0.0.1"), ok("http://0x7f.1"), ok("http://2130706433"), ok("http://[::1]/")], [false, false, false, false, false, false]);
eq("internal names", [ok("http://localhost:8080"), ok("http://metadata/"), ok("http://db.internal"), ok("http://printer.local"), ok("http://api.svc.cluster.local")], [false, false, false, false, false]);
eq("odd ports and credentials", [ok("http://brand.com:8080"), ok("https://user:pw@brand.com"), ok("http://10.0.0.1\\@brand.com")], [false, false, false]);

const fake = (records: Record<string, string[]>) => async (host: string, type: "A" | "AAAA") => records[`${host}/${type}`] || [];
eq("a public name pointing inside is refused", await resolvesPrivate("127.0.0.1.nip.io", fake({ "127.0.0.1.nip.io/A": ["127.0.0.1"] })), true);
eq("…metadata address too", await resolvesPrivate("x.evil.com", fake({ "x.evil.com/A": ["169.254.169.254"] })), true);
eq("…private IPv6 too", await resolvesPrivate("x.evil.com", fake({ "x.evil.com/AAAA": ["fd00::1"] })), true);
eq("a public address is fine", await resolvesPrivate("brand.com", fake({ "brand.com/A": ["93.184.216.34"] })), false);
eq("safeTarget: relative redirect resolved, then checked", (await safeTarget("/shop", "https://brand.com/a", fake({})))?.toString(), "https://brand.com/shop");
eq("safeTarget: redirect to metadata refused", await safeTarget("http://169.254.169.254/", "https://brand.com/", fake({})), null);

if (failed) { console.log(`${failed} failed`); throw new Error("safeUrl tests failed"); }
console.log("all safeUrl tests passed");
