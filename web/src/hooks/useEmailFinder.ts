import { useRef, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "../contexts/DataContext";
import { useToast } from "../contexts/ToastContext";
import { keysCall } from "../lib/apiKeys";
import type { BrandContact } from "../types";

// Finds a saved brand person's work email: Apollo, then Hunter (brand-match `people_email`), then saves it.
// One queue for the whole app for the whole app, so a card and the AI card show the same "Finding…" ----------------
const finding = new Set<string>();
const listeners = new Set<() => void>();
let snapshot = 0;
const emit = () => { snapshot++; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
const version = () => snapshot;

type EmailAnswer = { ok: boolean; email?: string; status?: string; via?: string; last_name?: string; linkedin_url?: string; notes?: string[]; already?: boolean };
const VIA: Record<string, string> = { apollo: "Apollo", hunter: "Hunter", guess: "Hunter-checked" };

/** Find work emails for saved people (in order, one at a time). `busy(id)` = that person is being looked up now. */
export function useEmailFinder() {
  useSyncExternalStore(subscribe, version);
  const data = useData();
  const live = useRef(data);
  live.current = data;
  const { toast } = useToast();
  const navigate = useNavigate();
  const find = async (ids: string[], opts: { quiet?: boolean } = {}) => {
    const todo = ids.filter((id) => !finding.has(id));
    if (!todo.length) return;
    todo.forEach((id) => finding.add(id)); emit();
    // A person added a moment ago may not be in the cloud yet: the server only reads saved people.
    await live.current.flushAndWait(8000);
    let found = 0, tried = 0, loose = 0;
    const by = new Map<string, number>();
    let stop = "", fix = "", none = "";
    for (const id of todo) {
      try {
        const c = live.current.contacts.find((x) => x.id === id);
        if (stop || !c || c.email.trim()) continue;
        tried++;
        let r = await keysCall<EmailAnswer>({ action: "people_email", contact: id });
        // Not saved yet after all: one more push, one more try.
        if (r.status === 404) { await live.current.flushAndWait(8000); r = await keysCall<EmailAnswer>({ action: "people_email", contact: id }); }
        if (r.error || !r.data?.ok) {
          if (r.fix === "keys" || r.fix === "website" || r.status === 429) { stop = r.error || ""; fix = r.fix || ""; }
          else none = r.error || none;
          continue;
        }
        const now = live.current.contacts.find((x) => x.id === id);
        if (!now) continue;
        const a = r.data;
        const patch: Partial<BrandContact> = {};
        if (a.email && !now.email.trim()) patch.email = a.email.toLowerCase();
        if (a.last_name && /^\p{Lu}[.\-*…]*$/u.test(now.last_name.trim())) patch.last_name = a.last_name.slice(0, 80);
        if (a.linkedin_url && !now.linkedin_url.trim()) patch.linkedin_url = a.linkedin_url;
        if (Object.keys(patch).length) live.current.updateContact(id, patch);
        if (patch.email) { found++; by.set(a.via || "", (by.get(a.via || "") || 0) + 1); if (a.status === "accept_all") loose++; }
      } finally { finding.delete(id); emit(); }
    }
    todo.forEach((id) => finding.delete(id)); emit();
    if (stop) { toast(stop, "error", fix === "keys" ? { label: "Add a key", run: () => navigate("/app/settings#keys") } : undefined); return; }
    if (opts.quiet && !found && !tried) return;
    if (!tried) return;
    const how = [...by.entries()].map(([v, n]) => `${n} via ${VIA[v] || v}`).join(", ");
    toast(found ? `Found ${found} of ${tried} email${tried === 1 ? "" : "s"}${how ? ` · ${how}` : ""}${loose ? ` · ${loose} on a server that accepts any address — it may bounce` : ""}` : tried === 1 ? none || "No work email found for them — add it by hand if you have it" : `No work emails found for these ${tried} — add them by hand if you have them`, found ? "success" : "info");
  };
  return { find, busy: (id: string) => finding.has(id) };
}
