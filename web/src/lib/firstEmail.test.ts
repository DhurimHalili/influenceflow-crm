import assert from "node:assert/strict";
import { cleanName, fillFirst, fillParts, fillSubject, firstEmailCompose, firstEmailFor, FIRST_LINK_MAX, FIRST_STARTER, readFirstEmail, unknownTokens, writeSpot } from "./firstEmail.ts";

const maya = { first_name: "Maya", last_name: "Chen", company: "Lumen Audio", my_name: "Dhurim Halili", agency: "Halili Media" };

// Off and empty by default; on only with words.
assert.deepEqual(readFirstEmail(undefined), { on: false, subject: "", text: "" });
assert.deepEqual(readFirstEmail({ on: true, text: "   " }), { on: false, subject: "", text: "   " });
assert.equal(firstEmailFor({ on: false, text: "Hi" }), null);
assert.equal(firstEmailFor({ on: true, text: "Hi" })?.text, "Hi");
assert.equal(readFirstEmail({ on: true, subject: "A\nB\tC", text: "x" }).subject, "A B C");
assert.equal(readFirstEmail({ on: true, text: "a\r\nb" }).text, "a\nb");
assert.equal(readFirstEmail({ text: "x".repeat(5000) }).text.length, 1500);
assert.equal(readFirstEmail({ on: "yes", text: "Hi" }).on, false);

// The owner's template, exactly: name from the CRM, writing line under the greeting, sign-off with your first name, P.S.
assert.equal(fillFirst(FIRST_STARTER.text, maya), "Hi Maya,\n\n\n\nKind regards,\nDhurim\n\nP.S. If someone else handles sponsorships, could you point me their way?");
assert.equal(fillFirst("Hi {name},", maya), "Hi Maya Chen,");
assert.equal(fillFirst("{company} × {agency} — {my_name}", maya), "Lumen Audio × Halili Media — Dhurim Halili");

// No real name in the CRM → "there", never the address.
assert.equal(fillFirst("Hi {first_name},", { ...maya, first_name: "" }), "Hi there,");
assert.equal(fillFirst("Hi {name},", { ...maya, first_name: "", last_name: "Chen" }), "Hi there,");
assert.equal(fillFirst("Hi {first_name},", { ...maya, first_name: "maya.c@lumen.com" }), "Hi there,");
assert.equal(fillFirst("Hi {first_name},", { ...maya, first_name: "user123" }), "Hi there,");
assert.equal(fillFirst("Hi {first_name},", { ...maya, first_name: "N/A" }), "Hi there,");

// Names typed in one case get proper capitals; careful ones stay.
assert.equal(cleanName("maya"), "Maya");
assert.equal(cleanName("MAYA"), "Maya");
assert.equal(cleanName("anne-marie"), "Anne-Marie");
assert.equal(cleanName("o'neil"), "O'Neil");
assert.equal(cleanName("McKenzie"), "McKenzie");
assert.equal(cleanName("  Jean   Luc "), "Jean Luc");
assert.equal(cleanName("J"), "J");
assert.equal(cleanName("Zoë"), "Zoë");
assert.equal(cleanName("élodie"), "Élodie");

// Unknown or wrong-case tokens go out as typed — and are flagged.
assert.equal(fillFirst("Hi {firstname},", maya), "Hi {firstname},");
assert.equal(fillFirst("Hi {First_Name},", maya), "Hi {First_Name},");
assert.deepEqual(unknownTokens("Hi {firstname}", "{company} {Name}", "{first_name}"), ["{firstname}", "{Name}"]);
assert.deepEqual(unknownTokens(FIRST_STARTER.text), []);

// Parts mark what came from the CRM (for the preview).
assert.deepEqual(fillParts("Hi {first_name}! {x}", maya), [{ text: "Hi " }, { text: "Maya", token: "{first_name}" }, { text: "! " }, { text: "{x}", token: "{x}", unknown: true }]);
assert.deepEqual(fillParts("{agency}", { ...maya, agency: "" }), [{ text: "", token: "{agency}", empty: true }]);

// Subject: tokens filled, one line.
assert.equal(fillSubject("Sponsorship idea for {company}", maya), "Sponsorship idea for Lumen Audio");
assert.equal(fillSubject("", maya), "");

// Line ends cleaned, nothing trailing.
assert.equal(fillFirst("Hi {first_name},   \nBye  \n\n", maya), "Hi Maya,\nBye");

// What Write email opens.
assert.equal(firstEmailCompose(undefined, maya), null);
assert.equal(firstEmailCompose({ on: false, text: "Hi" }, maya), null);
assert.deepEqual(firstEmailCompose({ on: true, subject: "For {company}", text: "Hi {first_name}," }, maya), { subject: "For Lumen Audio", body: "Hi Maya,", cut: false });
const long = firstEmailCompose({ on: true, text: "{company}".repeat(160) }, { ...maya, company: "A very long company name" });
assert.equal(long?.cut, true);
assert.equal(long?.body.length, FIRST_LINK_MAX);

// The writing line: the empty line between two empty lines (Hi … / blank / ✎ / blank / Kind regards).
assert.equal(writeSpot(FIRST_STARTER.text), 2);
assert.equal(writeSpot("Hi {first_name},\n\nHow are you?"), -1);
assert.equal(writeSpot("Hi,\n\n\n\n\nBye"), 2);

console.log("firstEmail tests passed");
