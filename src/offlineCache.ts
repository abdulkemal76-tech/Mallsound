// Hybrid Offline Download — cache audio di IndexedDB (Web/Lemur/PWA).
// Di APK, unduhan diarahkan ke penyimpanan HP lewat AndroidBridge.
export interface OfflineRecord {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  blob: Blob;
  savedAt: number;
}

const DB_NAME = 'mallsound-offline-cache';
const STORE = 'audio';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = run(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveAudioBlob(
  id: string,
  url: string,
  metadata: { title: string; artist: string; artwork: string }
): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Unduhan gagal (${res.status})`);
  const blob = await res.blob();
  await tx('readwrite', (store) =>
    store.put({ id, ...metadata, blob, savedAt: Date.now() } as OfflineRecord)
  );
}

export async function getCachedBlob(id: string): Promise<Blob | null> {
  try {
    const record = await tx<OfflineRecord | undefined>('readonly', (store) =>
      store.get(id)
    );
    return record?.blob ?? null;
  } catch {
    return null;
  }
}

export async function deleteCachedBlob(id: string): Promise<void> {
  await tx('readwrite', (store) => store.delete(id));
}

export async function getAllOfflineTracks(): Promise<OfflineRecord[]> {
  try {
    const all = await tx<OfflineRecord[]>('readonly', (store) => store.getAll());
    return (all || []).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '').trim() || 'MallSound';
}

declare global {
  interface Window {
    AndroidBridge?: {
      downloadAudio: (url: string, fileName: string) => void;
    };
  }
}
