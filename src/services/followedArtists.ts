// Artis yang diikuti pengguna ("Ikuti" di halaman artis).
// Disimpan lokal dan disiarkan lewat event supaya Beranda, halaman
// Cari, dan halaman artis selalu sinkron tanpa reload. Beranda
// memakai daftar ini untuk menyesuaikan rekomendasi.
const STORAGE_KEY = 'mallsound_followed_artists';
export const FOLLOWED_ARTISTS_EVENT = 'mallsound:followed-artists-changed';

export function getFollowedArtists(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? list.filter((name): name is string => typeof name === 'string')
      : [];
  } catch {
    return [];
  }
}

export function isFollowingArtist(artist: string): boolean {
  return getFollowedArtists().some(
    (name) => name.trim().toLowerCase() === artist.trim().toLowerCase()
  );
}

export function toggleFollowArtist(artist: string): boolean {
  const current = getFollowedArtists();
  const exists = current.some(
    (name) => name.trim().toLowerCase() === artist.trim().toLowerCase()
  );
  const updated = exists
    ? current.filter(
        (name) => name.trim().toLowerCase() !== artist.trim().toLowerCase()
      )
    : [...current, artist];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // localStorage tidak tersedia: abaikan.
  }
  window.dispatchEvent(
    new CustomEvent(FOLLOWED_ARTISTS_EVENT, { detail: updated })
  );
  return !exists;
}

export function setFollowedArtists(names: string[]): void {
  const clean = Array.from(
    new Map(
      names
        .filter((n) => typeof n === 'string' && n.trim())
        .map((n) => [n.trim().toLowerCase(), n.trim()])
    ).values()
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {}
  window.dispatchEvent(
    new CustomEvent(FOLLOWED_ARTISTS_EVENT, { detail: clean })
  );
}
