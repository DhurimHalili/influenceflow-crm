import { BadgeCheck, Building2, CalendarCheck, ExternalLink, Globe, Linkedin, Pencil, Share2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useData } from "../contexts/DataContext";
import { useMatch } from "../contexts/MatchContext";
import { useToast } from "../contexts/ToastContext";
import { brandDomain } from "../lib/match";
import { dateLabel, daysAgoLabel } from "../lib/utils";
import type { Brand, SocialLink } from "../types";
import { TierPanel } from "./BrandTiers";
import { CompanyCard } from "./CompanyLens";
import { companyView } from "../lib/companyFacts";
import { SocialList } from "./SocialIcon";
import { Button } from "./ui";

// The brand's Company tab: the website, when you first reached them, their socials, the LinkedIn page (only from a
// source tied to its own website — their site, Wikidata, Hunter — or pasted by you), its size tier and company facts.

/** A LinkedIn company / showcase / school page, cleaned — "" when it isn't one. */
function companyPage(url: string | undefined | null): string {
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/(company|school|showcase)\/([A-Za-z0-9][\w%.-]{0,99})/i.exec(String(url || "").trim());
  if (!m) return "";
  let slug = m[2];
  try { slug = decodeURIComponent(slug); } catch { /* keep as typed */ }
  slug = slug.replace(/[^\w.-]/g, "");
  return slug ? `https://www.linkedin.com/${m[1].toLowerCase()}/${slug}` : "";
}

const VIA: Record<string, { label: string; tip: string; sure: boolean }> = {
  you: { label: "Added by you", tip: "You added this page.", sure: true },
  site: { label: "Linked from their website", tip: "Their own website links to this page.", sure: true },
  wikidata: { label: "Wikidata, same website", tip: "Wikidata lists this page for the company whose official website is theirs.", sure: true },
  hunter: { label: "Hunter, by website", tip: "Hunter's company record for their website lists this page. Worth a glance before you rely on it.", sure: false },
  clay: { label: "Clay, by website", tip: "Clay's company record for their website lists this page. Worth a glance before you rely on it.", sure: false },
  apollo: { label: "Apollo, by website", tip: "Apollo's company record for their website lists this page. Worth a glance before you rely on it.", sure: false },
};

export function BrandCompany({ brand, onEdit }: { brand: Brand; onEdit: (focus?: string) => void }) {
  const data = useData();
  const m = useMatch();
  const { toast } = useToast();
  const domain = brandDomain(brand);
  const intel = m.intel.get(brand.id)?.intel || null;
  const co = intel?.company && (!domain || intel.company.domain === domain) ? intel.company : null;
  const mine = (brand.socials || []).find((s) => s.platform === "LinkedIn");
  const minePage = companyPage(mine?.url);
  const page = minePage || co?.linkedin || "";
  const via = minePage ? "you" : co?.linkedin_via || "";
  const slug = page.replace(/^https:\/\/www\.linkedin\.com\//, "");
  const hunter = m.status?.hunter;
  const clay = m.status?.clay;
  const apollo = m.status?.apollo;
  const services = [apollo?.configured ? "Apollo" : "", clay?.configured ? "Clay" : "", hunter?.configured ? "Hunter" : ""].filter(Boolean);
  const canFacts = !!domain && ((!!apollo?.configured && !apollo.paused && !co?.apollo_at) || (!!clay?.configured && clay.left > 0 && !co?.clay_at) || (!!hunter?.configured && hunter.left > 0 && !co?.hunter_at));
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");
  const typedPage = companyPage(typed);
  const looked = !!co?.wd_at || !!co?.hunter_at || !!co?.clay_at || !!co?.apollo_at || via === "site";
  const view = companyView(co ? intel : null, brand.company_check);
  // The same card without your edits: what the CRM found, shown next to each field while you edit.
  const found = companyView(co ? intel : null, brand.company_check?.linkedin_size ? { linkedin_size: brand.company_check.linkedin_size, at: brand.company_check.at } : null);
  const busyCompany = m.looking.has(`company:${brand.id}`);

  const savePage = (e: FormEvent) => {
    e.preventDefault();
    if (!typedPage) return;
    const before = brand.socials || [];
    const next: SocialLink[] = [...before.filter((s) => s.platform !== "LinkedIn"), { platform: "LinkedIn", url: typedPage, handle: "", followers: 0 }];
    data.updateBrand(brand.id, { socials: next }, { activity: `LinkedIn page added for ${brand.name}` });
    toast("LinkedIn page saved.", "success", { label: "Undo", run: () => data.updateBrand(brand.id, { socials: before }, { quiet: true }) });
    setEditing(false); setTyped("");
  };
  const viaInfo = VIA[via];

  const site = brand.domain ? (/^https?:\/\//.test(brand.domain) ? brand.domain : `https://${brand.domain}`) : "";
  const socials = brand.socials || [];
  return <div className="reach bco">
    <dl className="bco-facts">
      <div><dt><Globe size={13} aria-hidden="true" /> Website</dt><dd>{site ? <a href={site} target="_blank" rel="noopener noreferrer" className="bco-link">{brand.domain}<ExternalLink size={12} aria-hidden="true" /></a> : <button type="button" className="bco-add" onClick={() => onEdit()}>Add their website</button>}</dd></div>
      <div><dt><CalendarCheck size={13} aria-hidden="true" /> {brand.pipeline_status === "inbound" ? "Reached out to you" : "First contact"}</dt><dd>{brand.date_contacted ? <><b>{dateLabel(brand.date_contacted)}</b><small>{daysAgoLabel(brand.date_contacted)}</small></> : <span className="muted">Not contacted yet</span>}</dd></div>
      <div className="bco-socials"><dt><Share2 size={13} aria-hidden="true" /> Socials{socials.length > 1 ? ` · ${socials.length}` : ""}</dt><dd>{socials.length ? <SocialList socials={socials} /> : <button type="button" className="bco-add" onClick={() => onEdit()}>Add Instagram, TikTok, YouTube…</button>}</dd></div>
    </dl>
    <div className={`reach-li${page ? " found" : ""}`}>
      <span className="reach-li-mark" aria-hidden="true"><Linkedin size={18} /></span>
      <div className="reach-li-main">
        <small>LinkedIn page</small>
        {page && !editing ? <>
          <a href={page} target="_blank" rel="noopener noreferrer" className="reach-li-url">linkedin.com/{slug}<ExternalLink size={12} aria-hidden="true" /></a>
          {viaInfo && <span className={`reach-via${viaInfo.sure ? " sure" : ""}`} title={viaInfo.tip}>{viaInfo.sure ? <BadgeCheck size={11} aria-hidden="true" /> : null}{viaInfo.label}</span>}
        </> : editing || !page ? <>
          {!editing && <p className="reach-li-none">{!domain ? "Add their website first — the page is only taken from a source tied to it." : looked ? "Not on their website, Wikidata or Hunter — paste it if you find it." : "Checking their website and Wikidata…"}</p>}
          {(editing || !page) && <form className="reach-li-form" onSubmit={savePage}>
            <input value={typed} onChange={(e) => setTyped(e.target.value.slice(0, 300))} placeholder="linkedin.com/company/…" aria-label={`${brand.name}'s LinkedIn page`} aria-invalid={!!typed && !typedPage} />
            <Button size="sm" variant="secondary" disabled={!typedPage}>Save</Button>
            {editing && <Button size="sm" variant="ghost" type="button" onClick={() => { setEditing(false); setTyped(""); }}>Cancel</Button>}
          </form>}
          {typed && !typedPage && <small className="reach-err">That isn't a company page — it looks like linkedin.com/company/name.</small>}
        </> : null}
      </div>
      <div className="reach-li-actions">
        {page && !editing && <button type="button" className="mx-icon-btn" onClick={() => { setTyped(minePage || page); setEditing(true); }} aria-label="Change LinkedIn page" title="Change"><Pencil size={13} /></button>}
        {canFacts && <Button size="sm" variant="secondary" loading={busyCompany} onClick={() => void m.lookup(brand.id, "company")} title={`${services.join(", then ")} record for their website: LinkedIn, size, revenue, industry — an estimate, shown apart from the verified facts${apollo?.configured ? " · 1 Apollo credit" : ""}`}><Building2 size={13} /> Estimate facts</Button>}
      </div>
    </div>

    <TierPanel brand={brand} view={view} />
    <CompanyCard view={view} found={found} brand={brand} linkedin={page} checked={!!co?.wdf_at || !domain} paidNote={canFacts ? `“Company facts” asks ${services.join(", then ")} for an estimate${apollo?.configured ? " (1 Apollo credit)" : ""}.` : undefined} />

  </div>;
}
