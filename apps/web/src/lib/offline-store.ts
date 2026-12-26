import type { MatchSummary } from "./types";

const DB_NAME = "krikbuzz-offline-v1";
const STORE_NAME = "scorecards";
const DB_VERSION = 1;

export interface CachedScorecard {
  matchId: string;
  match: MatchSummary;
  lastSeq: number;
  updatedAt: string;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "matchId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedScorecard(
  matchId: string,
  match: MatchSummary,
  lastSeq: number
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const record: CachedScorecard = {
    matchId,
    match,
    lastSeq,
    updatedAt: new Date().toISOString()
  };
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

export async function getCachedScorecard(matchId: string): Promise<CachedScorecard | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(matchId);
      req.onsuccess = () => resolve((req.result as CachedScorecard | undefined) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}
