import { useMemo } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useGmail } from "../contexts/GmailContext";
import type { Own } from "../lib/ownAddress";

/** Your own addresses (connected mailboxes + the one you sign in with): never a brand's person (lib/ownAddress). */
export function useOwnAddresses(): Own {
  const { user } = useAuth();
  const { mailboxes } = useGmail();
  return useMemo(() => ({ boxes: mailboxes.map((m) => m.email), me: user?.email || "" }), [mailboxes, user?.email]);
}
