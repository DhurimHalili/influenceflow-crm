import { ArrowRight, Building2, Check, ChevronDown, Merge, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { keysCall } from "../lib/apiKeys";
import { FAMILY_WHY, familyPairs, type FamilyPair } from "../lib/brandFamily";
import { shared } from "../lib/shared";
import type { Brand } from "../types";
import { Avatar, Button, Modal } from "./ui";

// "Part of another brand?" — one brand that is a product line, sub-brand or shop of another brand you have
// ("Logitech G" next to "Logitech"). The rules only point; you decide: merge it into the parent (people, emails,
// deals and history move over), or "They're different" (never asked again, undo in the toast). "Check with
// Google" asks Gemini for a searched second opinion first — LG Display is its own company, Logitech G is not.

type Verdict = { same: boolean; relation: string; why: string; confidence: number; sources: number };
const RELATION: Record<string, string> = { same_brand: "the same brand", sub_brand: "a sub-brand", product_line: "a product line", division: "a division", subsidiary: "a subsidiary with its own team", affiliate: "a sister company", separate: "a separate company", unknown: "not clear" };
const NONE: string[] = [];
const pairsOf = shared((brands: Brand[], dismissed: string[]) => familyPairs(brands, dismissed));
// Verdicts are kept for the session (each check is a Google search).
const checked = new Map<string, Verdict>();

export function useBrandFamily() {
  const data = useData();
  const dismissed = data.profile.preferences?.not_duplicates || NONE;
  return pairsOf(data.brands, dismissed);
}

function usePairActions() {
  const data = useData();
  const { toast } = useToast();
  const differ = (pair: FamilyPair, names: string) => {
    const before = data.profile.preferences?.not_duplicates || [];
    data.updateProfile({ preferences: { ...data.profile.preferences, not_duplicates: Array.from(new Set([...before, pair.key])).slice(-1000) } });
    toast(`${names} kept apart — not asked again`, "success", { label: "Undo", run: () => data.updateProfile({ preferences: { ...data.profile.preferences, not_duplicates: before } }) });
  };
  return { differ };
}

/** One pair: child → parent, why, the Google check and the two decisions. */
function PairCard({ pair, compact = false }: { pair: FamilyPair; compact?: boolean }) {
  const data = useData();
  const { toast } = useToast();
  const { differ } = usePairActions();
  const parent = data.brands.find((b) => b.id === pair.parent);
  const child = data.brands.find((b) => b.id === pair.child);
  const [verdict, setVerdict] = useState<Verdict | null>(() => checked.get(pair.key) || null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [merging, setMerging] = useState(false);
  if (!parent || !child) return null;
  const people = data.contacts.filter((c) => c.brand_id === child.id).length;
  const mails = (data.emailEvents || []).filter((e) => e.entity_id === child.id).length;
  const deals = data.campaigns.filter((c) => c.brand_id === child.id).length;
  const check = async () => {
    setBusy(true);
    const r = await keysCall<{ ok: boolean; verdict: Verdict }>({ action: "brand_family", parent: parent.id, child: child.id });
    setBusy(false);
    if (!r.data?.verdict) { toast(r.error || "Couldn't check it right now — try again later.", "error"); return; }
    checked.set(pair.key, r.data.verdict);
    setVerdict(r.data.verdict);
  };
  const merge = async () => {
    setMerging(true);
    const ok = await data.mergeBrands(parent.id, child.id, { notes: [parent.notes, child.notes && child.notes !== parent.notes ? `From ${child.name}: ${child.notes}` : ""].filter(Boolean).join("\n\n") });
    setMerging(false);
    setConfirm(false);
    toast(ok ? `${child.name} merged into ${parent.name}` : "Couldn't merge — nothing changed. Try again.", ok ? "success" : "error");
  };
  const tone = verdict ? (verdict.same ? "yes" : verdict.relation === "unknown" ? "maybe" : "no") : pair.sure ? "likely" : "maybe";
  return <li className={`bf-pair t-${tone}${compact ? " compact" : ""}`}>
    <div className="bf-who">
      <Link to={`/app/brands/${child.id}`} className="bf-brand"><Avatar name={child.name} path={child.avatar_path} size="sm" /><span><b>{child.name}</b><small>{child.domain || "no website"}</small></span></Link>
      <span className="bf-arrow" aria-hidden="true"><ArrowRight size={14} /></span>
      <Link to={`/app/brands/${parent.id}`} className="bf-brand"><Avatar name={parent.name} path={parent.avatar_path} size="sm" /><span><b>{parent.name}</b><small>{parent.domain || "no website"}</small></span></Link>
    </div>
    <div className="bf-why">
      <span className={`bf-tag ${pair.sure ? "sure" : ""}`}>{pair.sure ? "Likely the same company" : "Maybe the same company"}</span>
      {pair.why.map((w) => <span key={w} className="bf-reason">{FAMILY_WHY[w]}</span>)}
      {verdict && <p className={`bf-verdict ${tone}`} role="status">{verdict.same ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}<span><b>Google: {child.name} is {RELATION[verdict.relation] || verdict.relation}{verdict.same ? ` of ${parent.name}` : ""}</b>{verdict.why && <> — {verdict.why}</>} <small>({Math.round(verdict.confidence * 100)}% sure · {verdict.sources} source{verdict.sources === 1 ? "" : "s"})</small></span></p>}
    </div>
    <div className="bf-acts">
      {!verdict && <Button size="sm" variant="ghost" loading={busy} onClick={() => void check()} title="One Google search through Gemini"><Search size={13} /> Check with Google</Button>}
      <Button size="sm" variant={verdict && !verdict.same ? "secondary" : "primary"} onClick={() => setConfirm(true)}><Merge size={13} /> Keep {parent.name}</Button>
      <Button size="sm" variant={verdict && !verdict.same ? "primary" : "secondary"} onClick={() => differ(pair, `${child.name} and ${parent.name}`)}>They're different</Button>
    </div>
    <Modal open={confirm} onClose={() => setConfirm(false)} title={`Merge ${child.name} into ${parent.name}?`} description="Keeps one company. This can't be undone.">
      <div className="bf-confirm">
        <p>{parent.name} stays as it is. Everything on {child.name} moves to it{people || mails || deals ? ":" : "."}</p>
        {(people || mails || deals) ? <ul>{people > 0 && <li>{people} {people === 1 ? "person" : "people"}</li>}{mails > 0 && <li>{mails} email{mails === 1 ? "" : "s"}</li>}{deals > 0 && <li>{deals} deal{deals === 1 ? "" : "s"}</li>}<li>its timeline, follow-ups and Match links</li></ul> : null}
        <p className="muted-copy">{child.name}'s own website and email addresses stay reachable: an address only it had becomes one of {parent.name}'s people, so Gmail keeps filing that mail.</p>
        <div className="modal-actions"><Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button><Button onClick={() => void merge()} loading={merging}><Merge size={14} /> Merge into {parent.name}</Button></div>
      </div>
    </Modal>
  </li>;
}

/** Brands list: "N brands look like part of another company". */
export function FamilyAlert() {
  const pairs = useBrandFamily();
  const [open, setOpen] = useState(false);
  const sure = pairs.filter((p) => p.sure).length;
  if (!pairs.length) return null;
  return <section className={`bf-alert${open ? " open" : ""}`} aria-labelledby="bf-title">
    <button type="button" className="bf-head" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="bf-list">
      <span className="bf-ico" aria-hidden="true"><Building2 size={18} /></span>
      <span className="bf-txt"><b id="bf-title">{pairs.length === 1 ? "1 brand looks like part of another" : `${pairs.length} brands look like part of another`}</b><small>{sure ? `${sure} likely` : "Maybe"} — a product line, sub-brand or shop of a company you already have. Keep one, or mark them different.</small></span>
      <ChevronDown size={16} className="bf-chev" aria-hidden="true" />
    </button>
    {open && <ul id="bf-list" className="bf-list">{pairs.map((p) => <PairCard key={p.key} pair={p} />)}</ul>}
  </section>;
}

/** Brand profile: the same question for this brand only. */
export function FamilyStrip({ id }: { id: string }) {
  const pairs = useBrandFamily();
  const mine = useMemo(() => pairs.filter((p) => p.child === id || p.parent === id), [pairs, id]);
  if (!mine.length) return null;
  return <ul className="bf-list bf-strip" aria-label="Part of another brand?">{mine.map((p) => <PairCard key={p.key} pair={p} compact />)}</ul>;
}
