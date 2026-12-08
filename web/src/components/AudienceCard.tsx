import { BadgeCheck, MessageSquareQuote, PenLine, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { SOCIAL_META } from "../lib/socials";
import { compact, dateKeep, malePct, pctText } from "../lib/utils";
import type { AudienceSnapshot, ManualAudience, SocialPlatform } from "../types";
import { SocialGlyph } from "./SocialIcon";

// One audience, drawn the same way everywhere: on the profile (yours, their kit, their words), in the editor's live
// preview and in the "new kit — use it?" popup.

export type CardVariant = "mine" | "verified" | "claimed";
const BASED: Record<string, string> = { verified: "started from their media kit", claimed: "started from their email", youtube: "started from YouTube" };

function Bars({ items, label }: { items: { name: string; pct: number }[]; label: string }) {
  if (!items.length) return null;
  const max = Math.max(...items.map((i) => i.pct), 1);
  return <div className="aud-bars"><span>{label}</span>{items.slice(0, 8).map((i) => <div key={i.name}><em title={i.name}>{i.name}</em><i><b style={{ width: `${(i.pct / max) * 100}%` }} /></i><strong>{pctText(i.pct)}%</strong></div>)}</div>;
}

const isPlatform = (p: string): p is SocialPlatform => p in SOCIAL_META;

export function AudienceCard({ snap, variant, title, sub, actions, children }: { snap: AudienceSnapshot | (Omit<AudienceSnapshot, "at"> & { at?: string }); variant: CardVariant; title?: string; sub?: string; actions?: ReactNode; children?: ReactNode }) {
  const female = snap.gender_female_pct;
  const mine = snap as ManualAudience;
  const heading = title || (variant === "mine" ? "Your numbers" : variant === "verified" ? "Verified" : "Their words");
  const detail = sub ?? (variant === "mine"
    ? ["Set by you", snap.at ? dateKeep(snap.at) : "", BASED[mine.based_on || ""] || ""].filter(Boolean).join(" · ")
    : variant === "verified"
      ? (snap.files?.length || 0) > 1
        ? `From ${snap.files!.length} of their ${snap.kind === "stats_screenshot" ? "stats screenshots" : "files"}${snap.at ? ` · latest ${dateKeep(snap.at)}` : ""}`
        : `From their ${snap.kind === "stats_screenshot" ? "stats screenshot" : "media kit"}${snap.filename ? ` · ${snap.filename}` : ""}${snap.at ? ` · ${dateKeep(snap.at)}` : ""}`
      : `Said in an email${snap.subject ? ` (“${snap.subject}”)` : ""}${snap.at ? ` · ${dateKeep(snap.at)}` : ""}`);
  const empty = !snap.avg_views && !snap.engagement_rate && !snap.followers.length && !snap.top_countries.length && !snap.age_ranges.length && !female;
  return <div className={`aud-card is-${variant === "mine" ? "mine" : variant === "verified" ? "verified" : "claimed"}`}>
    <div className="aud-head">
      <span className="aud-head-icon" aria-hidden="true">{variant === "mine" ? <PenLine size={15} /> : variant === "verified" ? <BadgeCheck size={16} /> : <MessageSquareQuote size={16} />}</span>
      <div><strong>{heading}</strong><small title={variant === "verified" && (snap.files?.length || 0) > 1 ? snap.files!.join(", ") : undefined}>{detail}</small></div>
      {actions && <div className="aud-head-actions">{actions}</div>}
    </div>
    {variant === "claimed" && <p className="aud-caution"><ShieldAlert size={13} /> Not proven — only the creator's own words. Ask for a media kit or an analytics screenshot before you pitch these numbers.</p>}
    {empty ? <p className="aud-none">No numbers yet — they appear here as you type.</p> : <>
      {(snap.avg_views > 0 || snap.engagement_rate > 0 || snap.followers.length > 0) && <div className="aud-stats">
        {snap.avg_views > 0 && <div><b>{compact(snap.avg_views)}</b><span>Avg views</span></div>}
        {snap.engagement_rate > 0 && <div><b>{pctText(snap.engagement_rate)}%</b><span>Engagement</span></div>}
        {snap.followers.map((f) => <div key={f.platform}><b>{compact(f.count)}</b><span>{isPlatform(f.platform) && <SocialGlyph platform={f.platform} size={10} />}{f.platform}</span></div>)}
      </div>}
      <Bars label="Top countries" items={snap.top_countries.map((c) => ({ name: c.country, pct: c.pct }))} />
      <Bars label="Ages" items={snap.age_ranges.map((a) => ({ name: a.range, pct: a.pct }))} />
      {female > 0 && <div className="aud-gender"><span>Gender</span><i><b style={{ width: `${Math.min(100, female)}%` }} /></i><small><em className="f">Female {pctText(female)}%</em><em className="m">Male {pctText(malePct(snap))}%</em></small></div>}
    </>}
    {children}
  </div>;
}
