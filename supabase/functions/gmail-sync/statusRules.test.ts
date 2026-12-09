// deno run supabase/functions/gmail-sync/statusRules.test.ts
import { freshThread, opensThread, restartOnNewThread } from "./statusRules.ts";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
const seen = new Set(["old"]);
const fresh = { direction: "out", thread_id: "new", subject: "not that easy?", in_reply_to: "" };

eq("TMT: Replied + your new thread → Contacted", restartOnNewThread("replied", fresh, seen), "contacted");
eq("a follow-up in the old thread → stays Replied", restartOnNewThread("replied", { ...fresh, thread_id: "old" }, seen), "");
eq("Negotiating / Roster / Signed / Interested never move", ["negotiating", "roster", "signed", "interested", "pitched"].map((s) => restartOnNewThread(s, fresh, seen)), ["", "", "", "", ""]);
eq("Contacted stays Contacted (nothing to do)", restartOnNewThread("contacted", fresh, seen), "");
eq("their email in a new thread is not yours", restartOnNewThread("replied", { ...fresh, direction: "in" }, seen), "");
eq("waiting in Gmail's Scheduled → not yet", restartOnNewThread("replied", { ...fresh, scheduled: true }, seen), "");
eq("first seen but a reply (In-Reply-To) → an older thread at the window's edge", freshThread({ ...fresh, in_reply_to: "<a@b>" }, seen), false);
eq("first seen but \"Re:\" → an older thread", [freshThread({ ...fresh, subject: "Re: Collab" }, seen), freshThread({ ...fresh, subject: "  FWD: deck" }, seen)], [false, false]);
eq("opensThread ignores the reply marks (the Denied reopen keeps its rule)", opensThread({ ...fresh, subject: "Re: x" }, seen), true);
eq("no thread id → never", freshThread({ ...fresh, thread_id: "" }, seen), false);

if (failed) { console.log(`\n${failed} failed`); Deno.exit(1); }
console.log("\nall status rule tests passed");
