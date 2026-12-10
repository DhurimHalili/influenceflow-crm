// Run: deno run --allow-read --allow-env supabase/functions/_shared/keyring.test.ts
// Whose keys the work runs on — no network.
import { cred, credsFrom, offCreds, onTeamClaudeKey, readAiPrivacy, runInRing, scoped, type Ring } from "./keyring.ts";
import { claudePayer } from "./aiSpend.ts";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};
Deno.env.set("YOUTUBE_API_KEYS", "WORKSPACE_YT");
Deno.env.set("GEMINI_API_KEYS", "WORKSPACE_GEMINI");
Deno.env.set("YTAI_API_KEY", "WORKSPACE_TX");
Deno.env.set("GROQ_MODEL", "model-x");
const member = (id: string, creds: Record<string, string>): Ring => ({ userId: id, owner: false, creds, services: [] });
const owner: Ring = { userId: "o", owner: true, creds: credsFrom({ gemini: ["OWNER_OWN_GEMINI"] }), services: [] };

eq("outside a ring = workspace", cred("YOUTUBE_API_KEYS"), "WORKSPACE_YT");
eq("member: own key", await runInRing(member("a", credsFrom({ youtube: ["A1", "A2"] })), async () => cred("YOUTUBE_API_KEYS")), "A1,A2");
eq("member without the key: nothing (never the workspace's)", await runInRing(member("b", {}), async () => [cred("YOUTUBE_API_KEYS"), cred("GEMINI_API_KEYS"), cred("YTAI_API_KEY"), cred("HUNTER_API_KEY")]), ["", "", "", ""]);
eq("owner: own key wins", await runInRing(owner, async () => cred("GEMINI_API_KEYS")), "OWNER_OWN_GEMINI");
eq("owner: workspace for the rest", await runInRing(owner, async () => [cred("YOUTUBE_API_KEYS"), cred("YTAI_API_KEY")]), ["WORKSPACE_YT", "WORKSPACE_TX"]);
eq("budgets: owner unscoped, member scoped", [await runInRing(owner, async () => scoped("listen")), await runInRing(member("b", {}), async () => scoped("listen"))], ["listen", "listen@b"]);
const cf = credsFrom({ cloudflare: [JSON.stringify({ account: "0123456789abcdef0123456789abcdef", token: "tok_abc" })] });
eq("cloudflare: account + token", [cf.CLOUDFLARE_ACCOUNT_ID, cf.CLOUDFLARE_AI_TOKENS], ["0123456789abcdef0123456789abcdef", "tok_abc"]);
eq("cloudflare: unreadable = missing", credsFrom({ cloudflare: ["not json"] }).CLOUDFLARE_ACCOUNT_ID, undefined);
// Interleaved work never mixes rings.
const seen = await Promise.all([10, 1, 5].map((ms, i) => runInRing(member(`u${i}`, credsFrom({ gemini: [`K${i}`] })), async () => {
  const a = cred("GEMINI_API_KEYS"); await new Promise((ok) => setTimeout(ok, ms)); await Promise.resolve(); const b = cred("GEMINI_API_KEYS"); return a === b ? b : "mixed";
})));
eq("interleaved members stay apart", seen, ["K0", "K1", "K2"]);
eq("after the work: workspace again", cred("GEMINI_API_KEYS"), "WORKSPACE_GEMINI");


// ---- AI privacy: a switched-off provider has no key anywhere in that member's work ----
eq("privacy: all on by default", readAiPrivacy(undefined), { anthropic: true, gemini_free: true, gemini_paid: true, groq: true, cloudflare: true, openrouter: true });
const privOff = offCreds(readAiPrivacy({ gemini_free: false, groq: false }));
const priv: Ring = { userId: "p", owner: true, creds: credsFrom({ gemini: ["MINE"], groq: ["G1"], gemini_paid: ["PAID"] }), services: [], off: privOff };
eq("privacy: free Gemini off → no free key, even the owner's workspace one", await runInRing(priv, async () => [cred("GEMINI_API_KEYS"), cred("GEMINI_API_KEY")]), ["", ""]);
eq("privacy: paid Gemini still on", await runInRing(priv, async () => cred("GEMINI_PAID_API_KEY")), "PAID");
eq("privacy: Groq off", await runInRing(priv, async () => [cred("GROQ_API_KEYS"), cred("GROQ_API_KEY")]), ["", ""]);
eq("privacy: everything off", offCreds(readAiPrivacy({ anthropic: false, gemini_free: false, gemini_paid: false, groq: false, cloudflare: false, openrouter: false })).size, 11);

// ---- Claude: own key, the owner's team key, who pays, and the privacy switch ----
eq("claude: a saved key becomes ANTHROPIC_API_KEY", credsFrom({ anthropic: ["sk-ant-api03-own"] }).ANTHROPIC_API_KEY, "sk-ant-api03-own");
const teamRing: Ring = { userId: "m", owner: false, creds: { ANTHROPIC_API_KEY: "sk-ant-team" }, services: [], claudePayer: "" };
const ownRing: Ring = { userId: "m2", owner: false, creds: credsFrom({ anthropic: ["sk-ant-mine"] }), services: ["anthropic"], claudePayer: "m2" };
eq("claude: member on the team key — owner pays", await runInRing(teamRing, async () => [cred("ANTHROPIC_API_KEY"), claudePayer(), onTeamClaudeKey()]), ["sk-ant-team", "", true]);
eq("claude: member with their own key pays for it", await runInRing(ownRing, async () => [claudePayer(), onTeamClaudeKey()]), ["m2", false]);
eq("claude: owner is never 'on the team key'", await runInRing({ userId: "o", owner: true, creds: {}, services: [], claudePayer: "" }, async () => [claudePayer(), onTeamClaudeKey()]), ["", false]);
eq("claude: privacy off → no key at all (not even the team's)", await runInRing({ ...teamRing, off: offCreds(readAiPrivacy({ anthropic: false })) }, async () => [cred("ANTHROPIC_API_KEY"), onTeamClaudeKey()]), ["", false]);

if (fail) { console.log(`\n${fail} failed`); Deno.exit(1); } else console.log("\nall keyring tests pass");
