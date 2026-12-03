import { Building2, Check, CircleHelp, ExternalLink, Inbox, Mail, RefreshCw, Sparkles, UserPlus, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { blankBrand, brandValue } from "../components/BrandForm";
import { draftToCreator, emptyDraft } from "../components/CreatorForm";
import { Button, EmptyState, PageHeader } from "../components/ui";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { dateFmt } from "../lib/days";
import { KIND_LABEL, loadHandled, loadInbound, setInbound, useInbound, websiteOf, type InboundLead } from "../lib/inbound";
import { personFromAddress } from "../lib/inboxPerson";
import { hasSupabase } from "../lib/supabase";

// Inbound (owner, Dec 1 2026): people not in your CRM who wrote because they want to work with you — brands wanting
// creators, creators wanting management or brand deals, agencies proposing a partnership. The server reads new mail
// every 10 minutes with strict rules and an AI second opinion; services and sales pitches never show up here.
// "Check these" = only one of the two thought so. Nothing is added to your lists until you say so.

/** An address that may wrap only after "@", "." or "-" (never inside a word). */
const breakable = (email: string) => email.split(/(?<=[@.\-_])/).map((part, i) => <span key={i}>{i > 0 && <wbr />}{part}</span>);
const when = (iso: string) => dateFmt({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const gmailThread = (l: InboundLead) => `https://mail.google.com/mail/?authuser=${encodeURIComponent(l.mailbox)}#all/${l.thread_id}`;
const sure = (l: InboundLead) => l.found_by === "both" ? "The rules and the AI agree" : l.found_by === "ai" ? "Only the AI thinks so — check it" : l.ai_verdict === "no" ? "The rules think so, the AI doesn't — your call" : l.ai_verdict === "unsure" ? "The rules think so, the AI isn't sure" : "Found by the rules";

export default function InboundPage() {
  const data = useData();
  const { toast } = useToast();
  const cloud = hasSupabase && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(data.profile.id || "") && !data.demoSeeded;
  const rows = useInbound(cloud);
  const [handled, setHandled] = useState<InboundLead[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (cloud) void loadInbound(true); }, [cloud]);
  const fresh = useMemo(() => (rows || []).filter((r) => r.status === "new"), [rows]);
  const check = useMemo(() => (rows || []).filter((r) => r.status === "unsure"), [rows]);

  const reject = async (l: InboundLead) => {
    const ok = await setInbound(l.id, { status: "dismissed" });
    if (!ok) { toast("Couldn't save that — try again", "error"); return; }
    toast(`${l.name || l.email} — not a lead`, "success", { label: "Undo", run: () => void setInbound(l.id, { status: l.status }).then(() => loadInbound(true)) });
  };
  const confirmLead = async (l: InboundLead) => { const ok = await setInbound(l.id, { status: "new" }); toast(ok ? `${l.name || l.email} moved to “Wants to work with you”` : "Couldn't save that — try again", ok ? "success" : "error"); };
  const add = async (l: InboundLead, as: "brand" | "creator") => {
    const name = (as === "brand" ? l.company || l.name : l.name) || l.email.split("@")[0];
    const note = `Inbound${l.via_form ? " via your website form" : ""} · ${when(l.last_at)}${l.summary ? ` — “${l.summary}”` : ""}`;
    let id = "";
    if (as === "brand") {
      const site = websiteOf(l.email);
      const b = data.addBrand({ ...brandValue({ ...blankBrand, name, domain: site, notes: note, pipeline_status: "inbound" }) });
      id = b.id;
      // Whoever wrote is one of the brand's people (their own lane, their own follow-ups) — a shared inbox too.
      const [first, ...rest] = (l.name || "").trim().split(/\s+/);
      const who = l.name && l.name !== name ? { first_name: first || "", last_name: rest.join(" "), title: "" } : personFromAddress(l.email) || { first_name: l.email, last_name: "", title: "" };
      data.addContact({ brand_id: b.id, ...who, email: l.email, linkedin_url: "", country: "", pipeline_status: "inbound", date_contacted: null, notes: "Wrote to you first." });
    } else {
      const c = data.addCreator(draftToCreator({ ...emptyDraft, name, contact_email: l.email, pipeline_status: "inbound", notes: note }));
      id = c.id;
    }
    const ok = await setInbound(l.id, { status: "added", entity_type: as, entity_id: id });
    toast(ok ? `${name} added to your ${as === "brand" ? "brands" : "influencers"} as Inbound — Gmail links their emails` : "Added, but the inbound list didn't update — refresh", ok ? "success" : "error", { label: "Open", run: () => window.location.assign(`#/app/${as === "brand" ? "brands" : "influencers"}/${id}`) });
  };
  const refresh = async () => { setBusy(true); await loadInbound(true); setBusy(false); };

  return <div className="inbound-page">
    <PageHeader eyebrow="People who wrote to you" title="Inbound" description="Brands that want creators, creators who want to work with you, agencies proposing a partnership — found in your Gmail. Services and sales pitches never show up here." actions={<Button variant="secondary" onClick={() => void refresh()} loading={busy}><RefreshCw size={15} /> Check again</Button>} />
    {!cloud ? <EmptyState title="Sign in to see inbound" text="Inbound is read from your connected Gmail." />
      : rows === null ? <div className="ib-list" aria-busy="true">{[0, 1].map((i) => <div key={i} className="ib-card lk-skeleton"><i /><i /><i /></div>)}</div>
        : <>
          <section className="ib-section" aria-label="Wants to work with you">
            <h2><Sparkles size={16} aria-hidden="true" /> Wants to work with you <b>{fresh.length}</b></h2>
            {fresh.length ? <div className="ib-list">{fresh.map((l) => <LeadCard key={l.id} l={l} onAdd={add} onReject={reject} />)}</div>
              : <p className="ib-empty"><Inbox size={16} aria-hidden="true" /> Nobody new right now. New mail is read every 10 minutes — brands and creators who write to you show up here.</p>}
          </section>
          {check.length > 0 && <section className="ib-section check" aria-label="Check these">
            <h2><CircleHelp size={16} aria-hidden="true" /> Check these <b>{check.length}</b><small>Only the rules or only the AI thought so — open it, then say yes or no.</small></h2>
            <div className="ib-list">{check.map((l) => <LeadCard key={l.id} l={l} unsure onAdd={add} onReject={reject} onConfirm={confirmLead} />)}</div>
          </section>}
          <section className="ib-section done">
            {handled === null ? <button type="button" className="text-link" onClick={() => void loadHandled().then(setHandled)}>Show the ones you added or rejected</button>
              : handled.length ? <><h2>Handled <b>{handled.length}</b></h2><ul className="ib-done">{handled.map((l) => <li key={l.id}><span>{l.name || l.email}</span><small>{l.status === "added" ? <>Added{l.entity_id ? <> · <Link to={`/app/${l.entity_type === "brand" ? "brands" : "influencers"}/${l.entity_id}`}>open</Link></> : null}</> : "Not a lead"} · {when(l.last_at)}</small>{l.status === "dismissed" && <button type="button" className="text-link" onClick={() => void setInbound(l.id, { status: "unsure" }).then(() => { setHandled(handled.filter((x) => x.id !== l.id)); void loadInbound(true); })}>Bring back</button>}</li>)}</ul></>
                : <p className="ib-empty">Nothing handled yet.</p>}
          </section>
        </>}
  </div>;
}

function LeadCard({ l, unsure = false, onAdd, onReject, onConfirm }: { l: InboundLead; unsure?: boolean; onAdd: (l: InboundLead, as: "brand" | "creator") => void; onReject: (l: InboundLead) => void; onConfirm?: (l: InboundLead) => void }) {
  const as: "brand" | "creator" = l.kind === "creator" ? "creator" : "brand";
  const Icon = l.kind === "creator" ? Users : l.kind === "agency" ? Building2 : Building2;
  return <article className={`ib-card k-${l.kind}${unsure ? " unsure" : ""}`}>
    <header>
      <span className="ib-ico" aria-hidden="true"><Icon size={18} /></span>
      <div className="ib-who">
        <strong>{l.name || l.email}{l.company && l.company.toLowerCase() !== (l.name || "").toLowerCase() ? <em> · {l.company}</em> : null}</strong>
        <small><Mail size={11} aria-hidden="true" /> <span className="ib-mail">{breakable(l.email)}</span> · {when(l.last_at)}{l.messages > 1 ? ` · ${l.messages} emails` : ""}</small>
      </div>
      <span className={`ib-kind k-${l.kind}`}>{KIND_LABEL[l.category] || "Wants to work with you"}</span>
    </header>
    {l.summary ? <blockquote className="ib-quote">“{l.summary}”</blockquote> : l.snippet ? <blockquote className="ib-quote">“{l.snippet}”</blockquote> : null}
    <ul className="ib-why">{(l.reasons || []).slice(0, 6).map((r) => <li key={r} className={r.startsWith("−") ? "minus" : r.startsWith("AI") ? "ai" : ""}>{r.replace(/^−\s*/, "")}</li>)}</ul>
    <footer>
      <span className={`ib-sure${l.found_by === "both" ? " ok" : ""}`}>{l.found_by === "both" ? <Check size={12} aria-hidden="true" /> : <CircleHelp size={12} aria-hidden="true" />} {sure(l)}</span>
      <span className="ib-btns">
        <a className="bpl-btn" href={gmailThread(l)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden="true" /> Open in Gmail</a>
        {unsure && onConfirm && <button type="button" className="bpl-btn" onClick={() => onConfirm(l)}><Check size={13} aria-hidden="true" /> Yes, a lead</button>}
        <button type="button" className="bpl-btn ghost" onClick={() => onReject(l)}><X size={13} aria-hidden="true" /> Not a lead</button>
        <Button size="sm" onClick={() => onAdd(l, as)}><UserPlus size={14} /> Add as {as === "brand" ? "brand" : "influencer"}</Button>
        {l.kind === "unknown" && <Button size="sm" variant="secondary" onClick={() => onAdd(l, "creator")}>Add as influencer</Button>}
      </span>
    </footer>
  </article>;
}
