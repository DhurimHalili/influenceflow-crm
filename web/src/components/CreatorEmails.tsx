import { ArrowRight, History, MailPlus, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { forgetPast, ownAddressHint, pastEmailsOf, switchMain, theirKeyIn } from "../lib/creatorEmails";
import { dateKeep, firstName, relativeTime } from "../lib/utils";
import type { Creator } from "../types";
import { Button } from "./ui";

// An influencer moving inboxes (owner, Dec 11 2026 — an influencer asked to be written to at a new business address).
// Mail is filed by record, so nothing is ever lost: the old main email becomes an EARLIER email (still theirs
// for Gmail, never written to), the new one becomes main and everything you send goes there. lib/creatorEmails.ts.

/** One place that switches the main email, logs it and offers Undo — the hint, the team list and "Use again" all use it. */
export function useMakeMain() {
  const data = useData();
  const { toast } = useToast();
  return (creator: Creator, email: string, why: string) => {
    const before = { contact_email: creator.contact_email, past_emails: creator.past_emails || [], team: creator.team || [], secondary_email: creator.secondary_email, secondary_email_label: creator.secondary_email_label };
    const patch = switchMain(creator, email, { why });
    const old = (creator.contact_email || "").trim().toLowerCase();
    const kept = patch.past_emails.some((p) => p.email === old);
    data.updateCreator(creator.id, patch, { activity: `${creator.name}: main email is now ${patch.contact_email}${old ? ` (was ${old}${kept ? " — kept as an earlier email" : ""})` : ""}` });
    toast(`Emails to ${firstName(creator.name)} now go to ${patch.contact_email}${kept ? ` · ${old} kept as earlier` : ""}`, "success", {
      label: "Undo",
      run: () => data.updateCreator(creator.id, before, { activity: `${creator.name}: main email back to ${before.contact_email || "none"}` }),
    });
  };
}

const short = (s: string, n = 46) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** An address that may wrap on a phone: only after "@" and before a dot, never inside a word. */
export function Addr({ email }: { email: string }) {
  const parts = email.split(/(?=[.@])|(?<=@)/);
  return <>{parts.map((p, i) => <span key={i}>{i ? <wbr /> : null}{p}</span>)}</>;
}

/**
 * "Nova is writing from a new address" (example): Gmail linked an address from their thread that reads as their own (they
 * said so, or their channel name is in it). One question, once: make it main, or it's their team.
 */
export function OwnAddressHint({ creator }: { creator: Creator }) {
  const data = useData();
  const { toast } = useToast();
  const makeMain = useMakeMain();
  const hint = ownAddressHint(creator);
  if (!hint) return null;
  const name = firstName(creator.name);
  const old = (creator.contact_email || "").trim();
  const subject = (hint.why || "").match(/“(.+)”/)?.[1] || "";
  const matched = theirKeyIn(hint.email, creator);
  const reason = hint.own && !matched ? `${name} asked you to write to them here` : `“${matched}” is in the address`;
  const keepTeam = () => {
    data.updateCreator(creator.id, { team: (creator.team || []).map((t) => (t.email === hint.email ? { ...t, checked: true } : t)) }, { activity: `${creator.name}: ${hint.email} stays on their team` });
    toast(`${hint.email} stays on ${name}'s team — emails with it still count`, "info");
  };
  return <div className="own-hint" role="region" aria-label={`New address for ${name}`}>
    <span className="own-hint-icon" aria-hidden="true"><MailPlus size={19} /></span>
    <div className="own-hint-text">
      <b>{name} is writing from a new address</b>
      <span className="own-hint-move">{old && <><s title={old}><Addr email={old} /></s><ArrowRight size={14} aria-label="to" /></>}<strong title={hint.email}><Addr email={hint.email} /></strong></span>
      <small>{reason}{subject ? <> · answered in “{short(subject)}”</> : null}{hint.at ? ` · ${relativeTime(hint.at)}` : ""}</small>
      <p>Make it the main email and your emails, follow-ups and Autopilot go there.{old ? <> {old} stays as an earlier email: past mail and any late reply from it still count.</> : null}</p>
    </div>
    <div className="own-hint-actions">
      <Button size="sm" onClick={() => makeMain(creator, hint.email, `${name} moved to ${hint.email}`)}>Make it the main email</Button>
      <Button size="sm" variant="ghost" onClick={keepTeam}>No, it's their team</Button>
    </div>
  </div>;
}

/** Under the main email: the addresses they used before, each with "Use again" and Forget. */
export function EarlierEmails({ creator }: { creator: Creator }) {
  const data = useData();
  const { toast } = useToast();
  const makeMain = useMakeMain();
  const [all, setAll] = useState(false);
  const past = pastEmailsOf(creator.past_emails);
  if (!past.length) return null;
  const name = firstName(creator.name);
  const shown = all ? past : past.slice(0, 2);
  const forget = (email: string) => {
    const before = creator.past_emails || [];
    data.updateCreator(creator.id, { past_emails: forgetPast(creator, email) }, { activity: `${creator.name}: forgot earlier email ${email}` });
    toast(`${email} forgotten — its past mail stays; new mail from it won't count for ${name}`, "info", { label: "Undo", run: () => data.updateCreator(creator.id, { past_emails: before }, { activity: `${creator.name}: ${email} back as an earlier email` }) });
  };
  return <div className="earlier-emails">
    <span className="earlier-head"><History size={12} aria-hidden="true" /><em>Earlier</em><small>still {name}'s · never emailed</small></span>
    <ul>{shown.map((p) => <li key={p.email}>
      <span className="earlier-addr" title={p.why ? `${p.email} — ${p.why}` : p.email}><Addr email={p.email} /></span>
      <span className="earlier-acts">
        {p.until && <small className="earlier-until">until {dateKeep(p.until)}</small>}
        <button type="button" className="earlier-use" onClick={() => makeMain(creator, p.email, `Back to ${p.email}`)} aria-label={`Make ${p.email} ${name}'s main email again`}><RotateCcw size={12} aria-hidden="true" /> Use again</button>
        <button type="button" className="earlier-x" onClick={() => forget(p.email)} aria-label={`Forget ${p.email}`} title="Forget this address"><X size={13} /></button>
      </span>
    </li>)}</ul>
    {past.length > 2 && <button type="button" className="earlier-more" onClick={() => setAll(!all)} aria-expanded={all}>{all ? "Show fewer" : `Show all ${past.length}`}</button>}
  </div>;
}

/**
 * In Edit: the main email is being changed. Say what happens to the old one, and let it go when it was a typo or
 * it bounced (then keeping it would only keep a dead address).
 */
export function MainEmailNote({ creator, next, keep, onKeep, bounced }: { creator: Creator; next: string; keep: boolean; onKeep: (keep: boolean) => void; bounced: boolean }) {
  const old = (creator.contact_email || "").trim().toLowerCase();
  const to = next.trim().toLowerCase();
  if (!old || !to || old === to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null;
  const name = firstName(creator.name);
  return <div className={`main-email-note${keep ? "" : " is-drop"}`} role="status">
    <History size={15} aria-hidden="true" />
    <div>
      <b>{keep ? `${old} becomes an earlier email` : `${old} will be dropped`}</b>
      <span>{keep ? `Past mail stays on ${name}'s history either way. Keeping it means a late reply from it still counts; nothing is sent there again.` : bounced ? `It bounced, so it isn't kept. Past mail stays on ${name}'s history.` : `Past mail stays on ${name}'s history; new mail from it won't count.`}</span>
      <label className="main-email-keep"><input type="checkbox" checked={keep} onChange={(e) => onKeep(e.target.checked)} /> Keep the old address as an earlier email</label>
    </div>
  </div>;
}
