import { dropOneShot, forgetOneShot, oneShot, requestKey, resetOneShot } from "./oneShot.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

{
  resetOneShot();
  let made = 0;
  const make = () => ({ id: `b${++made}` });
  const t = 1_000_000;
  const a = oneShot("brand", { name: "Acme", domain: "acme.com" }, make, undefined, t);
  const b = oneShot("brand", { domain: "acme.com", name: "Acme " }, make, undefined, t + 300);
  eq("a double click makes one brand (same values, any key order, trailing space)", [a.id, b.id, made], ["b1", "b1", 1]);
  const c = oneShot("brand", { name: "Acme", domain: "acme.com" }, make, undefined, t + 10_000);
  eq("the same brand again much later is a new request", [c.id, made], ["b2", 2]);
  const d = oneShot("brand", { name: "Other", domain: "other.com" }, make, undefined, t + 10_100);
  eq("a different brand right after is its own brand", [d.id, made], ["b3", 3]);
  const e = oneShot("creator", { name: "Other", domain: "other.com" }, make, undefined, t + 10_200);
  eq("same values, different kind: not merged", [e.id, made], ["b4", 4]);
}

{
  resetOneShot();
  let made = 0;
  const make = () => ({ id: `c${++made}` });
  const t = 2_000_000;
  oneShot("creator", { name: "Joel" }, make, undefined, t);
  forgetOneShot(["c1"]);
  const again = oneShot("creator", { name: "Joel" }, make, undefined, t + 500);
  eq("add → Undo (archived) → add again: a new record", [again.id, made], ["c2", 2]);
  const archived = new Set(["c2"]);
  const third = oneShot("creator", { name: "Joel" }, make, (x) => !archived.has(x.id), t + 900);
  eq("a first record that is archived now is not handed back", [third.id, made], ["c3", 3]);
}

{
  resetOneShot();
  let sent = 0;
  const t = 3_000_000;
  const send = () => ({ n: ++sent });
  oneShot("send", { to: ["a@x.com"], body: "Hi" }, send, undefined, t);
  oneShot("send", { to: ["a@x.com"], body: "Hi" }, send, undefined, t + 200);
  eq("the same email clicked twice goes out once", sent, 1);
  dropOneShot("send", { to: ["a@x.com"], body: "Hi" });
  oneShot("send", { to: ["a@x.com"], body: "Hi" }, send, undefined, t + 400);
  eq("after a failed send, Retry really sends", sent, 2);
}

eq("arrays keep their order", requestKey("x", [1, 2]) === requestKey("x", [2, 1]), false);

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all passed");
