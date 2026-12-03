// A brand has people, not a "general email". Any address you add to a brand (an import column, an inbound writer,
// the new-brand form) becomes one of its people through here — the same rules as the database's
// brand_inbox_to_person (supabase/migrations/20261215000000_brand_inboxes_to_people.sql), so both read alike.

/** A team address rather than a person ("info@", "partnerships@", "pr.team@"). Keep in step with the migration. */
export const SHARED_INBOX = /^(info|hello|hi|contact|contacts|team|support|help|office|mail|email|enquiries|inquiries|marketing|partners|partnerships|partner|collab|collabs|collaborations|influencer|influencers|creators|pr|press|media|sponsor|sponsorships|brand|social|business|sales|admin|general|ugc|affiliates?)([._-].*)?$/i;

const GENERIC_LABEL = /^(general email|general|second email|email|email 2)$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type InboxPerson = { first_name: string; last_name: string; title: string; email: string };

/** One address (and the label you gave it, if any) → the person it becomes. null = not an email address. */
export function personFromAddress(address: string, label = ""): InboxPerson | null {
  const email = address.trim().toLowerCase();
  if (!EMAIL.test(email)) return null;
  const local = email.split("@")[0];
  const shared = SHARED_INBOX.test(local);
  const name = label.trim() && !GENERIC_LABEL.test(label.trim()) ? label.trim() : local.replace(/[._+-]+/g, " ").trim().replace(/\b\w/g, (ch) => ch.toUpperCase());
  // A real name ("John Doe") splits into first and last; a team name ("Partnerships", "PR agency") stays whole.
  const parts = name.split(/\s+/);
  const split = !shared && !label.trim() && parts.length > 1;
  return { first_name: (split ? parts[0] : name).slice(0, 80), last_name: split ? parts.slice(1).join(" ").slice(0, 80) : "", title: shared ? "Shared inbox" : "", email };
}
