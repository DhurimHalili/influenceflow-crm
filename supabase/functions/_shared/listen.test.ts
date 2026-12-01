// Run: node --experimental-strip-types supabase/functions/_shared/listen.test.ts
import { listenError } from "./listen.ts";
let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = got === want; if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `got ${got} want ${want}`); };
// A model that won't take YouTube links must never read as "heard nothing" (owner, Dec 1 2026).
eq("model refuses YouTube URLs", listenError(400, '{"error":{"message":"YouTube video URLs are not supported for this model"}}'), "model");
eq("setting not supported", listenError(400, "Invalid JSON payload received. Unknown name \"videoMetadata\""), "model");
eq("unknown model", listenError(404, "models/gemini-9-flash is not found for API version v1beta"), "model");
eq("private video", listenError(400, "The YouTube video is private or unavailable"), "video_gone");
eq("removed video", listenError(400, "Failed to fetch the video at the provided URI"), "video_gone");
eq("anything else waits", listenError(500, "Internal error"), "other");
if (fail) { console.log(`${fail} failed`); (globalThis as { process?: { exit(n: number): void } }).process?.exit(1); } else console.log("all listen tests pass");
