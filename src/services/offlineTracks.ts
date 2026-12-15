import { Track } from '../types/music';

// Unduh offline: hanya lagu dengan file audio langsung yang memang
// boleh disimpan (Audius, lagu kustom/unggahan, MP3 langsung).
// Lagu katalog YouTube/iTunes preview TIDAK diunduh.
const DB_NAME = 'mallsound-offline';
const STORE = 'tracks';

export interface OfflineTrackRecord {
  track: Track;
  blob: Blob;
  savedAt: number;
}

export function isDownloadableOffline(track: Track): boolean {
  const url = track.audioUrl || '';
  if (!url.startsWith('http')) return false;
  if (track.source === 'audius' || track.audiusTrackId) return true;
  if (track.isCustom) return true;
  // File audio langsung (bukan preview iTunes 30 detik).
  if (/\.(mp3|m4a|ogg|wav)(\?|$)/i.test(url) && !url.includes('itunes')) return true;
  return false;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'track.id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function downloadTrackOffline(track: Track): Promise<void> {
  if (!isDownloadableOffline(track)) {
    throw new Error('Lagu ini tidak bisa diunduh offline');
  }
  const res = await fetch(track.audioUrl);
  if (!res.ok) throw new Error('Gagal mengunduh lagu');
  const blob = await res.blob();
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ track, blob, savedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listOfflineTracks(): Promise<OfflineTrackRecord[]> {
  try {
    const db = await openDb();
    const records = await new Promise<OfflineTrackRecord[]>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result as OfflineTrackRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export async function removeOfflineTrack(trackId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function offlinePlayableTrack(record: OfflineTrackRecord): Track {
  return {
    ...record.track,
    audioUrl: URL.createObjectURL(record.blob),
    source: 'audius',
  };
}
