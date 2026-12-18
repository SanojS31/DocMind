const DB_NAME = "velox-thumbnails";
const STORE = "thumbnails";

let opening: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      // Private windows and blocked storage: thumbnails are simply re-rendered.
      resolve(null);
    }
  });
  return opening;
}

function request<T>(run: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode) {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const req = run(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export async function readThumbnail(key: string): Promise<Blob | null> {
  const value = await request((s) => s.get(key), "readonly");
  return value instanceof Blob ? value : null;
}

/** Stores the thumbnail and drops older ones for the same document. */
export async function writeThumbnail(docId: string, key: string, blob: Blob): Promise<void> {
  const range = IDBKeyRange.bound(`${docId}:`, `${docId}:￿`);
  const keys = (await request((s) => s.getAllKeys(range), "readonly")) ?? [];
  await Promise.all(
    keys.filter((k) => k !== key).map((k) => request((s) => s.delete(k), "readwrite")),
  );
  await request((s) => s.put(blob, key), "readwrite");
}
