/**
 * Folio Offline Queue
 *
 * Stores failed API mutations in IndexedDB when the device is offline.
 * Replays them in order when connectivity is restored.
 *
 * Each queued op has:
 *   id        – auto-increment key
 *   method    – "POST" | "PATCH" | "DELETE"
 *   url       – relative API path
 *   body      – JSON-serialisable payload (or null)
 *   createdAt – ISO timestamp
 */

const DB_NAME = "folio-offline-queue";
const DB_VERSION = 1;
const STORE = "ops";

export interface QueuedOp {
  id?: number;
  method: string;
  url: string;
  body: unknown | null;
  createdAt: string;
}

// ── IndexedDB helpers ─────────────────────────────────────────────────────────

let _db: IDBDatabase | null = null;

function openDB(): Promise<IDBDatabase> {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = (e) => {
      _db = (e.target as IDBOpenDBRequest).result;
      resolve(_db);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function enqueue(op: Omit<QueuedOp, "id" | "createdAt">): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const record: QueuedOp = { ...op, createdAt: new Date().toISOString() };
    const req = store.add(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function dequeue(id: number): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getAllQueued(): Promise<QueuedOp[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as QueuedOp[]);
    req.onerror = () => reject(req.error);
  });
}

export async function clearQueue(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ── Replay ────────────────────────────────────────────────────────────────────

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

/**
 * Replays all queued ops in insertion order.
 * Returns { replayed, failed } counts.
 */
export async function replayQueue(): Promise<{ replayed: number; failed: number }> {
  const ops = await getAllQueued();
  if (ops.length === 0) return { replayed: 0, failed: 0 };

  let replayed = 0;
  let failed = 0;

  for (const op of ops) {
    try {
      const res = await fetch(`${API_BASE}${op.url}`, {
        method: op.method,
        headers: {
          "x-folio-device": localStorage.getItem("folio-device-id") ?? "",
          ...(op.body ? { "Content-Type": "application/json" } : {}),
        },
        body: op.body ? JSON.stringify(op.body) : undefined,
      });
      if (res.ok || res.status === 404) {
        // 404 means the resource was deleted while offline — treat as success
        await dequeue(op.id!);
        replayed++;
      } else {
        failed++;
      }
    } catch {
      // Still offline — stop replaying
      failed++;
      break;
    }
  }

  return { replayed, failed };
}
