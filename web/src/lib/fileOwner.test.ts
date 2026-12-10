// Run (from web/): node --experimental-strip-types --import ./scripts/ts-hooks.mjs src/lib/fileOwner.test.ts
import { cleanSeen, ownerOf, sameName } from "./fileOwner";

let fail = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};

const more = ["More Reaxtion", "MoreReaxtion1"];

// ---- the screenshot (Dec 10 2026) ----
check("AI read their exact name and said no → theirs", ownerOf({ ai: "no", seen: "More Reaxtion", names: more, from: "email" }), { owner: "yes", why: "name" });
check("nameless crop sent with the named one → theirs", ownerOf({ ai: "unclear", seen: "", names: more, others: ["More Reaxtion"], from: "email" }), { owner: "yes", why: "sibling" });
check("nameless crop alone in their email → theirs", ownerOf({ ai: "unclear", seen: "", names: more, from: "email" }), { owner: "yes", why: "email" });
check("nameless file you uploaded → theirs", ownerOf({ ai: "unclear", seen: "", names: more, from: "upload" }), { owner: "yes", why: "added" });

// ---- names ----
check("handle with a number", sameName("@MoreReaxtion1", ["More Reaxtion"]), true);
check("handle without the number", sameName("MoreReaxtion", ["MoreReaxtion1"]), true);
check("name and handle together", sameName("More Reaxtion (@MoreReaxtion1)", ["More Reaxtion"]), true);
check("accents and case", sameName("MUSTAFA TAYFUN OZCAN", ["mustafa tayfun özcan"]), true);
check("punctuation", sameName("What About The PC", ["What about the PC?"]), true);
check("another channel of a network", sameName("The Space Race", ["The Tesla Space", "TheTeslaSpace"]), false);
check("a short other name", sameName("Echo", ["The Tesla Space", "TheTeslaSpace"]), false);
check("a short word is never inside a long name", sameName("More", ["More Reaxtion"]), false);
check("non-latin names", sameName("東海オンエア", ["東海オンエア"]), true);

// ---- other people's files stay refused ----
check("named someone else, AI no → no", ownerOf({ ai: "no", seen: "The Space Race", names: ["The Tesla Space", "TheTeslaSpace"], from: "email" }), { owner: "no", why: "ai" });
check("named someone else, AI unsure → unclear", ownerOf({ ai: "unclear", seen: "Red Five", names: ["The Tesla Space"], from: "email" }), { owner: "unclear", why: "ai" });
check("AI yes on a person's name (channel ≠ person) stands", ownerOf({ ai: "yes", seen: "Jordan", names: ["ThatCarLife"], from: "email" }), { owner: "yes", why: "ai" });
check("nameless, but the same email holds another creator's kit → you check", ownerOf({ ai: "unclear", seen: "", names: ["The Tesla Space"], others: ["Echo", "Red Five"], from: "email" }), { owner: "unclear", why: "others" });
check("nameless with theirs AND another's in the email → theirs", ownerOf({ ai: "unclear", seen: "", names: more, others: ["Echo", "More Reaxtion"], from: "email" }), { owner: "yes", why: "sibling" });

// ---- "no name" written as a name ----
check("'no' is not a name", cleanSeen("no"), "");
check("'N/A' is not a name", cleanSeen("N/A"), "");
check("'Not visible' is not a name", cleanSeen("Not visible"), "");
check("a quoted name is kept", cleanSeen("“More Reaxtion”"), "More Reaxtion");
check("AI 'no' with name 'no' → decided by where it came from", ownerOf({ ai: "no", seen: "no", names: ["Autohaus Emmen", "autohausemmen"], from: "email" }), { owner: "yes", why: "email" });
check("a sibling that read 'none' doesn't count as another creator", ownerOf({ ai: "unclear", seen: "", names: more, others: ["none", ""], from: "email" }), { owner: "yes", why: "email" });

if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("all passed");
