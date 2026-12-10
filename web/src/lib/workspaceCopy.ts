// This device's saved copy of the workspace and its sync base (see lib/sync), in IndexedDB.
// It used to live in localStorage, which holds ~5 MB per site: a grown workspace (creators with YouTube data,
// 1,400+ emails, 3,000 activities ≈ 4.3 MB, plus a 2 MB base) no longer fit, every save failed silently and a
// reload opened a copy from days before (Dec 10 2026: the nav counts said 33, then jumped once the cloud
// answered). IndexedDB has room for it. The copy and its base are written together, in one transaction, from
// one moment, so a reload never pairs a newer base with an older copy (that pairing reads old rows as edits).
// "Sign out and clear this device" drops it (AuthContext). Never holds keys or tokens.
import type { WorkspaceData } from "../types";

const DB = "influenceflow-workspace";
const STORE = "copies";
export type WorkspacePair = { ws: WorkspaceData; base: WorkspaceData | null; at: string };

let opening: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  const next = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab upgrading (a later release): let it, and open again next time.
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null); // storage blocked (some private modes): the caller falls back to localStorage
    }
  }).then((db) => { if (!db) opening = null; return db; });
  opening = next;
  return next;
}

/** IndexedDB can be used on this browser. */
export const copyStoreOk = async () => !!(await open());

/** The saved pair for this account; null when there is none (or it can't be read). */
export async function readPair(user: string): Promise<WorkspacePair | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(user);
      req.onsuccess = () => { const v = req.result as WorkspacePair | undefined; resolve(v && v.ws && typeof v.ws === "object" ? v : null); };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Save the copy and its base together. Resolves true once the browser has it on disk. */
export async function writePair(user: string, pair: WorkspacePair): Promise<boolean> {
  const db = await open();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(pair, user);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => resolve(false);
    } catch {
      opening = null; // a closed connection opens again next time
      resolve(false); // quota or a value that can't be stored: the cloud stays the source of truth
    }
  });
}

export async function dropPair(user: string): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(user);
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
