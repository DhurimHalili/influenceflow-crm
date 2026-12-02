// node --experimental-strip-types supabase/functions/_shared/addresses.test.ts
import { addressList, addressesInText } from "./addresses.ts";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};

eq("name + address", addressList(`Sam <SAM@Creator.com>`), ["sam@creator.com"]);
eq("quoted name with a comma, then a bare one", addressList(`"Sam, Jr" <SAM@Creator.com>, b@y.io`), ["sam@creator.com", "b@y.io"]);
eq("bare address", addressList("sam@creator.com"), ["sam@creator.com"]);
eq("display name is never an address", addressList(`"me@agency.com" <x@evil.com>`), ["x@evil.com"]);
eq("…unquoted display name either", addressList(`me@agency.com <x@evil.com>`), ["x@evil.com"]);
eq("…nor a name that hides <brackets>", addressList(`"me <me@agency.com>" <x@evil.com>`), ["x@evil.com"]);
eq("quoted text without <…> is a name, not an address", addressList(`"me@agency.com"`), []);
eq("Drive share keeps Google's address", addressList(`"Ana (via Google Drive)" <drive-shares-dm-noreply@google.com>`), ["drive-shares-dm-noreply@google.com"]);
eq("several, once each", addressList(`a@x.com; A@x.com, "B" <b@y.com>`), ["a@x.com", "b@y.com"]);
eq("contact field with a slash", addressList("a@x.com / b@y.com"), ["a@x.com", "b@y.com"]);
eq("empty / missing", [addressList(""), addressList(undefined)], [[], []]);
eq("text: mailto and trailing dot", addressesInText("Write to mailto:Ana@Brand.com. Or ben@brand.co.uk!"), ["ana@brand.com", "ben@brand.co.uk"]);
eq("text: nothing address-like", addressesInText("no email here @ all"), []);

// Linear on hostile input: a huge display name or a long run with no "@".
const t0 = Date.now();
addressList(`"${"a".repeat(200_000)}" <x@evil.com>`);
addressList("a".repeat(200_000) + "@");
addressesInText(("a".repeat(300) + "@").repeat(2000));
eq("hostile headers read fast", Date.now() - t0 < 500, true);

if (failed) { console.log(`${failed} failed`); throw new Error("addresses tests failed"); }
console.log("all address tests passed");
