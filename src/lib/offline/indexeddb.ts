"use client";

const DB_NAME = "learnforge_offline_v1";
const DB_VERSION = 1;

export interface OfflineNoteRecord {
  id: string;
  studySetId: string;
  title: string;
  depthMode: string;
  contentMarkdown: string;
  version: number;
  updatedAt: string;
}

export interface OfflineCardRecord {
  id: string;
  deckId: string;
  cardType: string;
  front: string;
  back: string;
  clozeText?: string | null;
}

export interface QueuedFsrsReview {
  clientEventId: string;
  cardId: string;
  rating: 1 | 2 | 3 | 4;
  durationMs: number;
  queuedAt: string;
}

export interface OfflineAudioRecord {
  recapId: string;
  title: string;
  mimeType: string;
  blob: Blob;
  savedAt: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("notes")) {
        db.createObjectStore("notes", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("cards")) {
        db.createObjectStore("cards", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("review_queue")) {
        db.createObjectStore("review_queue", { keyPath: "clientEventId" });
      }
      if (!db.objectStoreNames.contains("audio_blobs")) {
        db.createObjectStore("audio_blobs", { keyPath: "recapId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
    tx.oncomplete = () => db.close();
  });
}

export async function saveOfflineNotes(items: OfflineNoteRecord[]): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("notes", "readwrite");
    const store = tx.objectStore("notes");
    for (const item of items) store.put(item);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOfflineNotes(): Promise<OfflineNoteRecord[]> {
  return withStore<OfflineNoteRecord[]>("notes", "readonly", (s) => s.getAll());
}

export async function saveOfflineCards(items: OfflineCardRecord[]): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("cards", "readwrite");
    const store = tx.objectStore("cards");
    for (const item of items) store.put(item);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOfflineCards(): Promise<OfflineCardRecord[]> {
  return withStore<OfflineCardRecord[]>("cards", "readonly", (s) => s.getAll());
}

export async function queueOfflineReview(item: QueuedFsrsReview): Promise<void> {
  await withStore("review_queue", "readwrite", (s) => s.put(item));
}

export async function getQueuedOfflineReviews(): Promise<QueuedFsrsReview[]> {
  return withStore<QueuedFsrsReview[]>("review_queue", "readonly", (s) => s.getAll());
}

export async function removeQueuedOfflineReview(clientEventId: string): Promise<void> {
  await withStore("review_queue", "readwrite", (s) => s.delete(clientEventId));
}

export async function saveOfflineAudio(rec: OfflineAudioRecord): Promise<void> {
  await withStore("audio_blobs", "readwrite", (s) => s.put(rec));
}

export async function getOfflineAudio(recapId: string): Promise<OfflineAudioRecord | undefined> {
  return withStore<OfflineAudioRecord | undefined>("audio_blobs", "readonly", (s) =>
    s.get(recapId)
  );
}

export async function syncOfflineReviewQueue(): Promise<{ synced: number; remaining: number }> {
  const queued = await getQueuedOfflineReviews();
  let synced = 0;
  for (const ev of queued) {
    try {
      const res = await fetch("/api/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "review_card",
          cardId: ev.cardId,
          rating: ev.rating,
          durationMs: ev.durationMs,
          clientEventId: ev.clientEventId,
        }),
      });
      if (res.ok || res.status === 404) {
        await removeQueuedOfflineReview(ev.clientEventId);
        synced++;
      }
    } catch {
      break;
    }
  }
  const remaining = (await getQueuedOfflineReviews()).length;
  return { synced, remaining };
}

/**
 * Mandatory security hygiene: purges all cached user study content on logout.
 */
export async function clearAllOfflineUserData(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openOfflineDb().catch(() => null);
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(["notes", "cards", "review_queue", "audio_blobs"], "readwrite");
    tx.objectStore("notes").clear();
    tx.objectStore("cards").clear();
    tx.objectStore("review_queue").clear();
    tx.objectStore("audio_blobs").clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}
