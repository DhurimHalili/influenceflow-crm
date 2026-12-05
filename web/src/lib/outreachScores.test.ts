import assert from "node:assert/strict";
import { bestOf, matchSubjects, MIN_SENT, normSubject, readScores, subjectPattern, subjectTallies, sumTallies, handMatchIssue, tallyWords, templateTally, templateWords, type First } from "./outreachScores.ts";

// The database answer is read field by field; anything malformed is left out.
const s = readScores({
  firsts: [["brand", "Hey Maya, thoughts?", true, false, "2026-12-01T10:00:00Z"], ["agency", "x", true, false, ""], ["creator", 5, true, false, ""], ["creator", "Paid partnership idea for Sam", false, true, ""], "junk"],
  follow: [["creator", 1, "t1", "1st · A", 12, 3, 1, false], ["creator", 1, "t9", "Old", 40, 50, 99, true], ["creator", 1, "", "", 5, 1, 0], ["brand", 2, "b1", "Nudge", 0, 0, 0], ["x", 1, "t2", "", 3, 1, 0]],
});
assert.equal(s.firsts.length, 2);
assert.equal(s.firsts[1].no, false, "a no needs an answer");
assert.deepEqual(s.follow.map((f) => [f.template, f.sent, f.answered, f.no, f.removed]), [["t1", 12, 3, 1, false], ["t9", 40, 40, 40, true]], "answered never above sent, no never above answered; nothing sent or no template = left out");
assert.deepEqual(readScores(null), { firsts: [], follow: [] });

// Subjects compare without case, spacing, Re:/Fwd: or typographic quotes and ellipses.
assert.equal(normSubject("  Re: RE:  Take  a look…  "), "take a look...");
assert.equal(normSubject("Fwd: Maya’s “idea”"), "maya's \"idea\"");

// A line's tokens match whatever was filled in — any spelling of the token, and "there" when no name.
const lines = ["Hey {first_name}, thoughts?", "take a look...", "Creators for {company}'s next campaign", "{company}", "see for yourself..."];
assert.equal(subjectPattern("{company}"), null, "a line of only tokens can't be scored");
assert.deepEqual(matchSubjects(lines, [
  "Hey Maya, thoughts?", "hey there, thoughts?", "Hey {Firstname}, thoughts?", "Take a look…", "Re: take a look...", "Creators for Lumen Audio's next campaign",
  "Hey Maya, thoughts? (2)", "Take a look at this", "Lumen Audio", "",
]), [0, 0, 0, 1, 1, 2, -1, -1, -1, -1]);
// Two lines that both fit: the one with more of its own words; a true tie counts for neither.
assert.deepEqual(matchSubjects(["Quick idea for {company}", "Quick idea for {company} today"], ["Quick idea for Acme today"]), [1]);
assert.deepEqual(matchSubjects(["{first_name} — idea", "Idea — {first_name}"], ["Idea — idea"]), [-1]);
assert.deepEqual(matchSubjects(["Same", "same "], ["same"]), [0], "the same line twice is one line, not a tie");

// Tallies per line, only for the kinds asked.
const firsts: First[] = [
  { kind: "brand", subject: "Hey Maya, thoughts?", answered: true, no: false, at: "" },
  { kind: "brand", subject: "Hey Ola, thoughts?", answered: true, no: true, at: "" },
  { kind: "brand", subject: "Hey Sam, thoughts?", answered: false, no: false, at: "" },
  { kind: "creator", subject: "Hey Kai, thoughts?", answered: true, no: false, at: "" },
  { kind: "brand", subject: "take a look...", answered: false, no: false, at: "" },
  { kind: "brand", subject: "Something else", answered: true, no: false, at: "" },
];
assert.deepEqual(subjectTallies(lines, firsts, ["brand"]).slice(0, 2), [{ sent: 3, answered: 2, no: 1 }, { sent: 1, answered: 0, no: 0 }]);
assert.deepEqual(subjectTallies(lines, firsts, ["brand", "creator"])[0], { sent: 4, answered: 3, no: 1 });

// Follow-up templates: by id and kind only — nothing "written yourself" is ever a template's.
const follow = readScores({ follow: [["creator", 1, "t1", "A", 12, 3, 1], ["creator", 4, "t1", "A", 2, 1, 0], ["brand", 1, "t1", "A", 5, 5, 0], ["creator", 1, "", "", 108, 11, 6]] }).follow;
assert.deepEqual(templateTally(follow, "creator", "t1"), { sent: 14, answered: 4, no: 1 });
assert.deepEqual(templateTally(follow, "creator", ""), { sent: 0, answered: 0, no: 0 }, "an empty id is never a template");
assert.deepEqual(templateTally(follow, "brand", "t2"), { sent: 0, answered: 0, no: 0 });
assert.deepEqual(sumTallies([{ sent: 9, answered: 0, no: 0 }, { sent: 14, answered: 4, no: 1 }]), { sent: 23, answered: 4, no: 1 });

// Best so far: answers that weren't a no per email, at least MIN_SENT sent, clearly ahead.
const T = (sent: number, answered: number, no = 0) => ({ sent, answered, no });
assert.equal(MIN_SENT, 10);
assert.equal(bestOf([T(10, 2), T(10, 3), T(9, 9)]), 1, "too few sent never wins");
assert.equal(bestOf([T(10, 4, 3), T(10, 2)]), 1, "answers that were a no don't count toward best");
assert.equal(bestOf([T(10, 2), T(20, 4)]), -1, "a tie names none");
assert.equal(bestOf([T(10, 2), T(20, 4), T(12, 3)]), 2);
assert.equal(bestOf([T(10, 0), T(30, 0)]), -1, "no answers = no best");
assert.equal(bestOf([T(12, 1)]), 0);

assert.deepEqual(tallyWords(T(0, 0)), { main: "Not sent yet", pct: "", no: "" });
assert.deepEqual(tallyWords(T(7, 2)), { main: "2 of 7 answered", pct: "", no: "" });
assert.deepEqual(tallyWords(T(108, 11, 6)), { main: "11 of 108 answered", pct: "10%", no: "6 said no" });

// Template words compare like the server: case, punctuation and spacing don't matter; tokens and apostrophes stay.
assert.equal(templateWords("Maybe it’s a bad time,  {first_name}?\n\nNo worries!"), "maybe it's a bad time {first_name} no worries");
assert.equal(templateWords("Maybe it's a BAD time {first_name} — no worries"), templateWords("Maybe it’s a bad time, {first_name}? No worries!"));
assert.equal(templateWords("Café—déjà vu"), "café déjà vu");

// The same limits as the server's patterns.
assert.equal(handMatchIssue("Maybe it's a bad time?"), "");
assert.equal(handMatchIssue("x".repeat(151)), "long");
assert.equal(handMatchIssue("x".repeat(150)), "");
assert.equal(handMatchIssue("{name} {name} {name} {name} {name} {name} {name} hello there"), "tokens");
assert.equal(handMatchIssue("Hi {first_name}?"), "short", "2 letters of its own");
assert.equal(handMatchIssue(""), "");

console.log("outreachScores tests passed");
