// Inbound (owner, Dec 1 2026): people not in the CRM who wrote because they want to work with you. The server finds
// them (gmail-sync `scanInbound`: rules + an AI second opinion); this keeps one shared copy for the page and the
// menu count. Small reads only: the open ones (new + unsure), plus the last 40 you handled when the page asks.

import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type InboundStatus = "new" | "unsure" | "added" | "dismissed";
export type InboundLead = {
  id: string; email: string; name: string; company: string; mailbox: string; kind: "brand" | "creator" | "agency" | "unknown";
  category: string; score: number; reasons: string[]; subject: string; snippet: string; summary: string; gmail_id: string; thread_id: string;
  via_form: boolean; messages: number; first_at: string; last_at: string; status: InboundStatus; entity_type: "creator" | "brand" | null; entity_id: string | null;
  ai_verdict: "" | "yes" | "no" | "unsure"; ai_why: string; confidence: number; found_by: "" | "both" | "rules" | "ai";
};
const COLS = "id, email, name, company, mailbox, kind, category, score, reasons, subject, snippet, summary, gmail_id, thread_id, via_form, messages, first_at, last_at, status, entity_type, entity_id, ai_verdict, ai_why, confidence, found_by";

let open: InboundLead[] | null = null;
let at = 0;
const listeners = new Set<(rows: InboundLead[] | null) => void>();
const publish = (rows: InboundLead[] | null) => { open = rows; for (const l of listeners) l(rows); };

/** The open ones (new + unsure). Cached 5 minutes; `force` after an action or on page open. */
export async function loadInbound(force = false): Promise<InboundLead[] | null> {
  if (open && !force && Date.now() - at < 5 * 60_000) return open;
  const { data, error } = await supabase.from("inbound_leads").select(COLS).in("status", ["new", "unsure"]).order("last_at", { ascending: false }).limit(200);
  if (error) return open;
  at = Date.now();
  publish((data || []) as InboundLead[]);
  return open;
}
export async function loadHandled(): Promise<InboundLead[]> {
  const { data } = await supabase.from("inbound_leads").select(COLS).in("status", ["added", "dismissed"]).order("updated_at", { ascending: false }).limit(40);
  return (data || []) as InboundLead[];
}
/** Change one lead (your verdict / the record you made). Optimistic; rolls back on failure. */
export async function setInbound(id: string, patch: Partial<Pick<InboundLead, "status" | "entity_type" | "entity_id">>): Promise<boolean> {
  const before = open;
  if (open) publish(patch.status && patch.status !== "new" && patch.status !== "unsure" ? open.filter((r) => r.id !== id) : open.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const { error } = await supabase.from("inbound_leads").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) { publish(before); return false; }
  return true;
}

export function useInbound(enabled: boolean): InboundLead[] | null {
  const [rows, setRows] = useState<InboundLead[] | null>(open);
  useEffect(() => {
    if (!enabled) return;
    listeners.add(setRows);
    void loadInbound();
    const onFocus = () => void loadInbound();
    window.addEventListener("focus", onFocus);
    return () => { listeners.delete(setRows); window.removeEventListener("focus", onFocus); };
  }, [enabled]);
  return rows;
}

export const KIND_LABEL: Record<string, string> = { brand_needs_creators: "Brand wants creators", creator_management: "Creator wants to work with you", agency_partnership: "Agency partnership" };
const FREE = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|aol|proton|protonmail|gmx|mail|yandex|zoho|qq|163)\./i;
/** The company website an inbound email points at (their email's domain, unless it's a free-mail one). */
export const websiteOf = (email: string) => { const d = (email.split("@")[1] || "").toLowerCase(); return d && !FREE.test(d) ? d : ""; };
