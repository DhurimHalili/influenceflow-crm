import { EyeOff, ShieldAlert, ShieldCheck } from "lucide-react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { readAiPrivacy, type AiPrivacy } from "../lib/prefs";

// Settings → AI privacy (owner, Dec 2026: "Google can train on the free tier — let me switch it off"). Each AI
// provider is a switch. Off = the server gives your work no key for it (keyring.ts), so nothing of yours reaches
// it; the rules keep reading prices, replies, said-no, sponsors and inbound on their own. What each provider
// does with your data is stated from their own terms (checked Dec 2026).

type Row = { key: keyof AiPrivacy; name: string; trains: "yes" | "no" | "no_routed"; what: string; terms: string };
const ROWS: Row[] = [
  { key: "anthropic", name: "Claude (Anthropic)", trains: "no", what: "Reads first: prices, replies, media kits, the double-check before a Roster move, quick yes/no checks", terms: "Anthropic's API terms: what you send isn't used to train its models; it's kept only for a short time to catch abuse, then deleted." },
  { key: "gemini_free", name: "Gemini · free keys", trains: "yes", what: "Kits (PDFs, images), prices, listening to sponsor clips, brand research, quick decisions", terms: "Google's free tier: your prompts and answers may be used to improve Google's products, and people may review them." },
  { key: "gemini_paid", name: "Gemini · pay-as-you-go key", trains: "no", what: "the same work, once free keys run out (only on Pay as you go)", terms: "Google's paid tier: not used to improve its products; kept for a short time only to catch abuse." },
  { key: "groq", name: "Groq", trains: "no", what: "Email reading, follow-up wording, people ranking, kit images", terms: "Groq says it doesn't train on what you send and keeps no inputs by default." },
  { key: "cloudflare", name: "Cloudflare Workers AI", trains: "no", what: "Quick yes/no checks (Clef): video topics, unsure deals, reply reading", terms: "Cloudflare says it doesn't use your content to train models." },
  { key: "openrouter", name: "OpenRouter", trains: "no_routed", what: "Back-up for text, images and PDFs", terms: "The CRM only lets OpenRouter use providers that don't collect your data (if none is free, the request goes to the next AI)." },
];

export function AiPrivacySettings() {
  const data = useData();
  const { toast } = useToast();
  const saved = readAiPrivacy(data.profile.preferences?.ai_privacy);
  const on = Object.values(saved).filter(Boolean).length;
  const set = (key: keyof AiPrivacy, value: boolean) => {
    const before = data.profile.preferences?.ai_privacy;
    const next = { ...saved, [key]: value };
    data.updateProfile({ preferences: { ...data.profile.preferences, ai_privacy: next } });
    const name = ROWS.find((r) => r.key === key)!.name;
    toast(value ? `${name} on — used again within a minute` : `${name} off — nothing of yours is sent to it (within a minute)`, "success", { label: "Undo", run: () => data.updateProfile({ preferences: { ...data.profile.preferences, ai_privacy: readAiPrivacy(before) } }) });
  };
  return <section id="ai-privacy" className="settings-section"><div className="settings-heading"><span><EyeOff /></span><div><h2>AI privacy</h2><p>Pick which AI services may see your emails, kits and notes. A switch takes effect within a minute, for everything the CRM does for you — in the background too.</p></div></div><div className="settings-body aip">
    <ul className="aip-list">
      {ROWS.map((r) => <li key={r.key}>
        <label className={`toggle-row aip-row${saved[r.key] ? "" : " off"}`}>
          <span>
            <strong>{r.name} <em className={`aip-train t-${r.trains}`}>{r.trains === "yes" ? <><ShieldAlert size={12} aria-hidden="true" /> May train on your data</> : r.trains === "no" ? <><ShieldCheck size={12} aria-hidden="true" /> Doesn't train</> : <><ShieldCheck size={12} aria-hidden="true" /> No-training providers only</>}</em></strong>
            <small>{r.terms}</small>
            <small className="aip-what">Used for: {r.what}</small>
          </span>
          <input type="checkbox" role="switch" checked={saved[r.key]} onChange={(e) => set(r.key, e.target.checked)} aria-label={`${r.name}: ${saved[r.key] ? "on" : "off"}`} />
        </label>
      </li>)}
    </ul>
    <div className={`aip-foot${on === 0 ? " all-off" : ""}`}>
      <EyeOff size={15} aria-hidden="true" />
      <p>{on === 0 ? <><strong>Every AI is off.</strong> </> : <><strong>With any of these off:</strong> </>}
        the rules still read prices, offers and counters, replies and “said no”, sponsor deals in descriptions and captions, inbound leads and niches — the same rules that run first today. Media-kit images and PDFs and sponsor clips with no captions stay queued and are read once an AI that can do them is on again; unclear emails are decided by the rules alone.</p>
    </div>
    <p className="aip-note">Google's terms treat a project with billing turned on as paid — its free quota isn't used for training either. Users in the EU, Switzerland and the UK get the paid terms on every Gemini key.</p>
  </div></section>;
}
