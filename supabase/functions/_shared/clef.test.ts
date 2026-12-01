// Run: node --experimental-strip-types supabase/functions/_shared/clef.test.ts
import { geminiDecisionBody, readAnswer } from "./clef.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

// Google's Decisions API: input is a string; noul has no criteria, choice / score keep theirs.
const body = geminiDecisionBody("gemini-decision-1", { video: "x" }, {
  paid: { type: "noul", instructions: "Is it paid?" },
  kind: { type: "choice", instructions: "What kind?", criteria: { sponsored: "paid", seeded: "free product" } },
  sure: { type: "score", instructions: "How sure?", criteria: ["low", "mid", "high"] },
});
eq("input is a string", body.input, '{"video":"x"}');
eq("noul without criteria", body.questions.paid, { type: "noul", instructions: "Is it paid?" });
eq("choice keeps criteria", body.questions.kind, { type: "choice", instructions: "What kind?", criteria: { sponsored: "paid", seeded: "free product" } });

// Gemini's answer shapes read like Clef's
eq("noul probability", readAnswer({ type: "noul", noul: 0.87, confidence: 0.9 }, { type: "noul", instructions: "" }), { yes: 0.87 });
eq("choice with probabilities", readAnswer({ type: "choice", choice: "seeded", probabilities: { sponsored: 0.2, seeded: 0.8 }, confidence: 0.8 }, { type: "choice", instructions: "", criteria: { sponsored: "", seeded: "" } }), { choice: "seeded", probs: { sponsored: 0.2, seeded: 0.8 }, confidence: 0.8 });
eq("score", readAnswer({ type: "score", score: 2, legend: ["l", "m", "h"], probabilities: [0.1, 0.2, 0.7] }, { type: "score", instructions: "", criteria: ["l", "m", "h"] })?.score, 2);
eq("unknown choice is dropped", readAnswer({ choice: "nope" }, { type: "choice", instructions: "", criteria: { a: "" } }), null);

if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all decision tests pass");
