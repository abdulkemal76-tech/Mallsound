import { LyricLine, Track } from '../types/music';

export interface ArtistQuickItem {
  id: string;
  label: string;
  category: 'Legenda & Band' | 'Indie & Alternatif' | 'Pop & R&B Hits' | 'Global & Asia';
  subtitle: string;
  query: string;
}

export const POPULAR_INDO_ARTISTS: ArtistQuickItem[] = [
  {
    id: 'sheila-on-7',
    label: 'Sheila On 7',
    category: 'Legenda & Band',
    subtitle: 'Pop Rock Klasik Yogyakarta',
    query: 'Sheila On 7',
  },
  {
    id: 'dongker',
    label: 'Dongker',
    category: 'Indie & Alternatif',
    subtitle: 'Punk / Indie Alternatif Bandung',
    query: 'Dongker',
  },
  {
    id: 'dewa-19',
    label: 'Dewa 19',
    category: 'Legenda & Band',
    subtitle: 'Antologi Rock & Balada Legendaris',
    query: 'Dewa 19',
  },
  {
    id: 'hindia',
    label: 'Hindia',
    category: 'Indie & Alternatif',
    subtitle: 'Monolog Alternatif & Lirik Personal',
    query: 'Hindia',
  },
  {
    id: 'bernadya',
    label: 'Bernadya',
    category: 'Pop & R&B Hits',
    subtitle: 'Pop Melankolis & Balada Malam',
    query: 'Bernadya',
  },
  {
    id: 'perunggu',
    label: 'Perunggu',
    category: 'Indie & Alternatif',
    subtitle: 'Rock Pulang Kantor & Ode Kota',
    query: 'Perunggu',
  },
  {
    id: 'the-jansen',
    label: 'The Jansen',
    category: 'Indie & Alternatif',
    subtitle: 'Punk Rock Melodik Bogor',
    query: 'The Jansen',
  },
  {
    id: 'lomba-sihir',
    label: 'Lomba Sihir',
    category: 'Indie & Alternatif',
    subtitle: 'Pop Alternatif Modern Jakarta',
    query: 'Lomba Sihir',
  },
  {
    id: 'the-adams',
    label: 'The Adams',
    category: 'Indie & Alternatif',
    subtitle: 'Power Pop & Indie Rock Klasik',
    query: 'The Adams',
  },
  {
    id: 'tulus',
    label: 'Tulus',
    category: 'Pop & R&B Hits',
    subtitle: 'Pop Jazz Hangat & Harmoni Vokal',
    query: 'Tulus',
  },
  {
    id: 'juicy-luicy',
    label: 'Juicy Luicy',
    category: 'Pop & R&B Hits',
    subtitle: 'Pop Sentimental Bandung',
    query: 'Juicy Luicy',
  },
  {
    id: 'noah',
    label: 'Noah / Peterpan',
    category: 'Legenda & Band',
    subtitle: 'Anthem Band Pop Rock Indonesia',
    query: 'Noah Peterpan',
  },
  {
    id: 'nadin-amizah',
    label: 'Nadin Amizah',
    category: 'Indie & Alternatif',
    subtitle: 'Folk Akustik & Puisi Kamar',
    query: 'Nadin Amizah',
  },
  {
    id: 'fourtwnty',
    label: 'Fourtwnty',
    category: 'Indie & Alternatif',
    subtitle: 'Folk Senja & Akustik Santai',
    query: 'Fourtwnty',
  },
  {
    id: 'payung-teduh',
    label: 'Payung Teduh',
    category: 'Indie & Alternatif',
    subtitle: 'Keroncong Jazz & Sore Teduh',
    query: 'Payung Teduh',
  },
  {
    id: 'mahalini',
    label: 'Mahalini',
    category: 'Pop & R&B Hits',
    subtitle: 'Pop Orkestra & Vokal Kuat',
    query: 'Mahalini',
  },
  {
    id: 'pamungkas',
    label: 'Pamungkas',
    category: 'Indie & Alternatif',
    subtitle: 'Modern Indie Bedroom Pop',
    query: 'Pamungkas',
  },
  {
    id: 'maliq',
    label: "Maliq & D'Essentials",
    category: 'Pop & R&B Hits',
    subtitle: 'Soul, Funk & Groove Jakarta',
    query: "Maliq & D'Essentials",
  },
  {
    id: 'barasuara',
    label: 'Barasuara',
    category: 'Indie & Alternatif',
    subtitle: 'Indie Rock Berenergi Tinggi',
    query: 'Barasuara',
  },
  {
    id: 'feast',
    label: '.Feast',
    category: 'Indie & Alternatif',
    subtitle: 'Rock Alternatif & Kritik Sosial',
    query: '.Feast',
  },
  {
    id: 'reality-club',
    label: 'Reality Club',
    category: 'Indie & Alternatif',
    subtitle: 'Sinematik Indie Pop Rock',
    query: 'Reality Club',
  },
  {
    id: 'padi',
    label: 'Padi Reborn',
    category: 'Legenda & Band',
    subtitle: 'Harmoni Pop Rock Era 2000-an',
    query: 'Padi',
  },
  {
    id: 'kahitna',
    label: 'Kahitna',
    category: 'Legenda & Band',
    subtitle: 'Romansa Pop & Jazz Klasik',
    query: 'Kahitna',
  },
  {
    id: 'slank',
    label: 'Slank',
    category: 'Legenda & Band',
    subtitle: 'Blues Rock & Klasik Potlot',
    query: 'Slank',
  },
  {
    id: 'chrisye',
    label: 'Chrisye',
    category: 'Legenda & Band',
    subtitle: 'Karya Abadi Musik Indonesia',
    query: 'Chrisye',
  },
  {
    id: 'sal-priadi',
    label: 'Sal Priadi',
    category: 'Pop & R&B Hits',
    subtitle: 'Eksplorasi Pop Teatrikal & Lirik',
    query: 'Sal Priadi',
  },
  {
    id: 'coldplay',
    label: 'Coldplay',
    category: 'Global & Asia',
    subtitle: 'Stadium Alternative Rock',
    query: 'Coldplay',
  },
  {
    id: 'arctic-monkeys',
    label: 'Arctic Monkeys',
    category: 'Global & Asia',
    subtitle: 'British Indie & Garage Rock',
    query: 'Arctic Monkeys',
  },
  {
    id: 'oasis',
    label: 'Oasis',
    category: 'Global & Asia',
    subtitle: 'Anthem Britpop Klasik',
    query: 'Oasis',
  },
  {
    id: 'yoasobi',
    label: 'YOASOBI',
    category: 'Global & Asia',
    subtitle: 'J-Pop Elektronik Modern',
    query: 'YOASOBI',
  },
];

export interface SearchCatalogResult {
  tracks: Track[];
  correctedQuery: string | null;
}

const CLIENT_TYPO_MAP: Array<[RegExp, string]> = [
  [/\b(shela|shila|seila|sela|sheilla|shilla)\s*(on)?\s*7?\b/gi, 'Sheila On 7'],
  [/\bsheilaon7\b/gi, 'Sheila On 7'],
  [/\bdewa19\b/gi, 'Dewa 19'],
  [/\b(420|fourtwenty|fortwenty|fourtwenti)\b/gi, 'Fourtwnty'],
  [/\b(bernadia|bernadiya|bernadyaa|bernada)\b/gi, 'Bernadya'],
  [/\b(hinda|hindya|hindiaa)\b/gi, 'Hindia'],
  [/\b(dongkr|dongkerr|donker)\b/gi, 'Dongker'],
  [/\b(perungu|prungu|perungguu)\b/gi, 'Perunggu'],
  [/\b(juicy\s*lucy|juicyluicy|juicy\s*luici|juici\s*luicy)\b/gi, 'Juicy Luicy'],
  [/\b(peter\s*pan|piterpan|peterpen)\b/gi, 'Peterpan'],
  [/\b(nadine\s*amizah|nadin\s*amisah|nadin\s*amiza)\b/gi, 'Nadin Amizah'],
  [/\b(riski\s*febian|rizki\s*febian|risky\s*febian)\b/gi, 'Rizky Febian'],
  [/\b(sepia|sephiaa|sepiah)\b/gi, 'Sephia'],
  [/\b(efaluasi|evalusi)\b/gi, 'Evaluasi'],
  [/\b(untungya|untungny)\b/gi, 'Untungnya'],
  [/\b(kangn|kngn)\b/gi, 'Kangen'],
];

export function normalizeClientQuery(raw: string): string {
  let q = raw.trim().replace(/\s+/g, ' ');
  q = q.replace(/([a-zA-Z]{3,})(\d+)/g, '$1 $2');
  for (const [regex, replacement] of CLIENT_TYPO_MAP) {
    q = q.replace(regex, replacement);
  }
  return q;
}

export async function searchCatalogWithMeta(
  queryStr: string,
  limit = 28
): Promise<SearchCatalogResult> {
  const normalized = normalizeClientQuery(queryStr);
  try {
    const res = await fetch(
      `/api/music/search?q=${encodeURIComponent(queryStr)}&limit=${limit}`
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.tracks) && data.tracks.length > 0) {
        return {
          tracks: data.tracks,
          correctedQuery:
            data.correctedQuery ||
            (normalized.toLowerCase() !== queryStr.trim().toLowerCase() ? normalized : null),
        };
      }
    }
  } catch {
    // Fallback to direct iTunes JSON fetch if backend route is busy
  }

  try {
    const isTopHits = /^(top\s*hits\s*indonesia|hits\s*indonesia|lagu\s*hits\s*indonesia)$/i.test(
      normalized
    );
    const searchTarget = isTopHits ? 'Bernadya Sal Priadi' : normalized;
    const directRes = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        searchTarget
      )}&country=ID&media=music&entity=song&limit=${limit}`
    );
    const data = await directRes.json();
    const tracks = (data.results || [])
      .filter(
        (item: Record<string, unknown>) =>
          Boolean(item.trackId && item.previewUrl) &&
          !String(item.artistName || '').toLowerCase().includes('sandhy') &&
          !String(item.artistName || '').toLowerCase().includes('sondoro')
      )
      .map((item: Record<string, unknown>) => ({
        id: `itunes_${item.trackId}`,
        title: String(item.trackName || 'Tanpa Judul'),
        artist: String(item.artistName || 'Artis'),
        album: String(item.collectionName || 'Single'),
        genre: String(item.primaryGenreName || 'Pop'),
        durationSec: item.trackTimeMillis
          ? Math.max(30, Math.round(Number(item.trackTimeMillis) / 1000))
          : 210,
        previewDurationSec: 30,
        coverUrl: String(item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
        audioUrl: String(item.previewUrl || ''),
        rawPreviewUrl: String(item.previewUrl || ''),
        bitrateLabel: '256kbps AAC / YT Full',
        releaseYear: item.releaseDate
          ? new Date(String(item.releaseDate)).getFullYear()
          : 2024,
        playsCount: 120000,
        lyrics: [],
      }));
    return {
      tracks,
      correctedQuery:
        normalized.toLowerCase() !== queryStr.trim().toLowerCase() ? normalized : null,
    };
  } catch {
    return { tracks: [], correctedQuery: null };
  }
}

export async function searchCatalogTracks(queryStr: string, limit = 28): Promise<Track[]> {
  const res = await searchCatalogWithMeta(queryStr, limit);
  return res.tracks;
}


// =====================================================================
// Diskografi artis penuh (halaman band/penyanyi ala Spotify).
// Katalog lokal MallSound hanya memuat sebagian lagu tiap artis, jadi
// halaman artis dulu kosong (Nidji cuma 1 lagu, HIVI! cuma 3). Di sini
// daftar lagu diambil lengkap dari iTunes: cari artistId yang namanya
// cocok persis, lalu lookup semua lagunya (maks 200) + albumnya.
// Urutan "Populer" memakai hasil pencarian katalog (relevansi iTunes),
// sisanya mengikuti urutan lookup. Berlaku untuk SEMUA artis.
// =====================================================================
export interface ArtistAlbum {
  id: string;
  title: string;
  coverUrl: string;
  releaseYear: number;
  trackCount: number;
}

export interface ArtistDiscography {
  tracks: Track[];
  albums: ArtistAlbum[];
  genre: string;
}

function normalizeArtistName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function artistNameMatches(trackArtist: string, target: string): boolean {
  const t = normalizeArtistName(target);
  if (normalizeArtistName(trackArtist) === t) return true;
  return trackArtist
    .split(/\s+x\s+|\s*,\s*|\s+&\s+|\s+feat\.?\s+/i)
    .some((part) => normalizeArtistName(part) === t);
}

function mapItunesSong(item: Record<string, unknown>): Track {
  return {
    id: `itunes_${item.trackId}`,
    title: String(item.trackName || 'Tanpa Judul'),
    artist: String(item.artistName || 'Artis'),
    album: String(item.collectionName || 'Single'),
    genre: String(item.primaryGenreName || 'Pop'),
    durationSec: item.trackTimeMillis
      ? Math.max(30, Math.round(Number(item.trackTimeMillis) / 1000))
      : 210,
    previewDurationSec: 30,
    coverUrl: String(item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
    audioUrl: String(item.previewUrl || ''),
    rawPreviewUrl: String(item.previewUrl || ''),
    bitrateLabel: '256kbps AAC / YT Full',
    releaseYear: item.releaseDate
      ? new Date(String(item.releaseDate)).getFullYear()
      : 2024,
    releaseDate: item.releaseDate ? String(item.releaseDate) : undefined,
    playsCount: 120000,
    lyrics: [],
  };
}

export async function fetchArtistDiscography(
  artist: string
): Promise<ArtistDiscography> {
  const empty: ArtistDiscography = { tracks: [], albums: [], genre: '' };
  try {
    const [popular, artistRes] = await Promise.all([
      searchCatalogTracks(artist, 40).catch(() => [] as Track[]),
      fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(
          artist
        )}&country=ID&media=music&entity=musicArtist&limit=8`
      ).then((r) => r.json()),
    ]);
    const candidates: Array<Record<string, unknown>> = artistRes.results || [];
    const exact = candidates.find(
      (c) => normalizeArtistName(String(c.artistName || '')) === normalizeArtistName(artist)
    );
    const chosen = exact || candidates[0];
    if (!chosen?.artistId) {
      return {
        tracks: popular.filter((t) => artistNameMatches(t.artist, artist)),
        albums: [],
        genre: '',
      };
    }
    const [songsRes, albumsRes] = await Promise.all([
      fetch(
        `https://itunes.apple.com/lookup?id=${chosen.artistId}&country=ID&entity=song&limit=200`
      ).then((r) => r.json()),
      fetch(
        `https://itunes.apple.com/lookup?id=${chosen.artistId}&country=ID&entity=album&limit=60`
      ).then((r) => r.json()),
    ]);

    const lookupTracks: Track[] = (songsRes.results || [])
      .filter(
        (item: Record<string, unknown>) =>
          item.wrapperType === 'track' &&
          Boolean(item.trackId && item.previewUrl) &&
          (artistNameMatches(String(item.artistName || ''), artist) ||
            normalizeArtistName(String(item.trackName || '')).includes(
              `feat ${normalizeArtistName(artist)}`
            ))
      )
      .map(mapItunesSong);

    // Gabung: populer dulu (urutan relevansi), lalu sisanya dari lookup.
    // Dedupe per id dan per judul ternormalisasi (versi single vs album).
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const merged: Track[] = [];
    const pushTrack = (t: Track) => {
      const titleKey = normalizeArtistName(t.title);
      if (seenIds.has(t.id) || seenTitles.has(titleKey)) return;
      seenIds.add(t.id);
      seenTitles.add(titleKey);
      merged.push(t);
    };
    popular
      .filter((t) => artistNameMatches(t.artist, artist))
      .forEach(pushTrack);
    lookupTracks.forEach(pushTrack);

    const seenAlbums = new Set<string>();
    const albums: ArtistAlbum[] = (albumsRes.results || [])
      .filter(
        (item: Record<string, unknown>) =>
          item.wrapperType === 'collection' && item.collectionId
      )
      .map((item: Record<string, unknown>) => ({
        id: String(item.collectionId),
        title: String(item.collectionName || 'Album'),
        coverUrl: String(item.artworkUrl100 || '').replace(
          '100x100bb',
          '600x600bb'
        ),
        releaseYear: item.releaseDate
          ? new Date(String(item.releaseDate)).getFullYear()
          : 0,
        trackCount: Number(item.trackCount || 0),
      }))
      .filter((album: ArtistAlbum) => {
        const key = normalizeArtistName(album.title);
        if (seenAlbums.has(key)) return false;
        seenAlbums.add(key);
        return true;
      })
      .sort((a: ArtistAlbum, b: ArtistAlbum) => b.releaseYear - a.releaseYear);

    return {
      tracks: merged,
      albums,
      genre: String(chosen.primaryGenreName || ''),
    };
  } catch {
    return empty;
  }
}

export async function lookupCatalogTracksByIds(trackIds: string[]): Promise<Track[]> {
  const itunesIds = trackIds.filter(
    (id) => id.startsWith('itunes_') || /^\d+$/.test(id),
  );
  if (itunesIds.length === 0) return [];
  try {
    const res = await fetch(
      `/api/music/lookup?ids=${encodeURIComponent(itunesIds.join(','))}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const tracks: Track[] = Array.isArray(data.tracks) ? data.tracks : [];
    // Playlist lama bisa menyimpan ID angka polos tanpa awalan itunes_;
    // beri alias ID polos supaya cocok dengan trackIds playlist itu.
    const plainIds = new Set(trackIds.filter((id) => /^\d+$/.test(id)));
    const aliases = tracks
      .filter((t) => plainIds.has(t.id.replace(/^itunes_/, '')))
      .map((t) => ({ ...t, id: t.id.replace(/^itunes_/, '') }));
    return [...tracks, ...aliases];
  } catch {
    return [];
  }
}

// v122 — parser LRC: tag [offset:±ms], multi-timestamp, urut, dedupe.
function parseSyncedLyrics(lrc: string): LyricLine[] {
  let offsetSec = 0;
  const offsetMatch = lrc.match(/\[offset:\s*([+-]?\d+)\]/i);
  if (offsetMatch) offsetSec = parseInt(offsetMatch[1], 10) / 1000;
  const parsed: LyricLine[] = [];
  const stampRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const line of lrc.split('\n')) {
    const stamps = [...line.matchAll(stampRegex)];
    if (stamps.length === 0) continue;
    const text = line.replace(stampRegex, '').trim();
    if (!text) continue;
    for (const m of stamps) {
      const t =
        parseInt(m[1], 10) * 60 +
        parseInt(m[2], 10) +
        (m[3] ? parseInt(m[3].padEnd(3, '0'), 10) / 1000 : 0) +
        offsetSec;
      if (t >= 0) parsed.push({ timeSec: Number(t.toFixed(2)), text });
    }
  }
  parsed.sort((a, b) => a.timeSec - b.timeSec);
  return parsed.filter(
    (line, i) =>
      i === 0 ||
      line.timeSec !== parsed[i - 1].timeSec ||
      line.text !== parsed[i - 1].text,
  );
}

export async function fetchTrackLyrics(
  title: string,
  artist: string,
  durationSec: number
): Promise<LyricLine[]> {
  try {
    const res = await fetch(
      `/api/music/lyrics?track=${encodeURIComponent(title)}&artist=${encodeURIComponent(
        artist
      )}&duration=${durationSec}`
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.lyrics) && data.lyrics.length > 0) {
        return data.lyrics;
      }
    }
  } catch {
    // Fallback to direct LRCLIB CORS API
  }

  try {
    const directUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(
      `${artist} ${title}`.trim()
    )}`;
    const directRes = await fetch(directUrl);
    if (directRes.ok) {
      const results = (await directRes.json()) as Array<{
        trackName?: string;
        artistName?: string;
        duration?: number;
        syncedLyrics?: string | null;
        plainLyrics?: string | null;
      }>;
      // v122 — skor hasil LRCLIB (judul/artis/durasi terdekat), sama
      // seperti backend; hasil pertama sering versi lain yang timing-nya
      // meleset jauh.
      const norm = (s: string) =>
        s
          .toLowerCase()
          .replace(/\(.*?\)/g, ' ')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
      const wantTitle = norm(title);
      const wantArtist = norm(artist);
      const knownDuration =
        durationSec > 0 && durationSec !== 210 ? durationSec : 0;
      const scoreResult = (r: (typeof results)[number]) => {
        let score = 0;
        const rTitle = norm(r.trackName || '');
        const rArtist = norm(r.artistName || '');
        if (rTitle === wantTitle) score += 40;
        else if (rTitle.includes(wantTitle) || wantTitle.includes(rTitle))
          score += 25;
        if (
          wantArtist &&
          (rArtist === wantArtist ||
            rArtist.includes(wantArtist) ||
            wantArtist.includes(rArtist))
        )
          score += 30;
        if (knownDuration && r.duration) {
          const diff = Math.abs(r.duration - knownDuration);
          score += Math.max(0, 40 - diff * 2);
          if (diff > 30) score -= 50;
        }
        return score;
      };
      const ranked = [...results].sort(
        (a, b) => scoreResult(b) - scoreResult(a),
      );
      const bestWithSynced = ranked.find((r) => Boolean(r.syncedLyrics));
      if (bestWithSynced?.syncedLyrics) {
        let parsed = parseSyncedLyrics(bestWithSynced.syncedLyrics);
        // Offset intro per-lagu terverifikasi (sama seperti backend):
        // "Ah" Nadin Amizah lyric video resmi 233 dtk vs audio 228 dtk.
        const LYRIC_INTRO_OFFSET_SEC: Record<string, number> = {
          'nadin amizah|ah': 5,
        };
        const introOffset =
          LYRIC_INTRO_OFFSET_SEC[`${wantArtist}|${wantTitle}`] || 0;
        if (introOffset) {
          parsed = parsed.map((line) => ({
            ...line,
            timeSec: Number((line.timeSec + introOffset).toFixed(2)),
          }));
        }
        // JANGAN skalakan timestamp: beda durasi biasanya intro/outro,
        // bukan tempo. Skala bikin lirik ngegulir kecepetan/ketinggalan.
        // Timestamp LRC dipakai apa adanya.
        if (parsed.length > 0) return parsed;
      }
    }
  } catch {
    // ignore
  }

  return [
    { timeSec: 0, text: `${title} — ${artist}` },
    { timeSec: 8, text: 'Nikmati alunan musik berkualitas tinggi di MallSound' },
    { timeSec: 18, text: 'Buka ikon Pengaturan untuk mengatur Equalizer & Studio' },
  ];
}

export const POPULAR_YT_MAP: Record<string, string> = {
  // Verified Official IDs — keys are EXACT titles (or "artist - title").
  // Lookup MUST be exact (see lookupVerifiedVideoId below): substring
  // matching used to live here and it swapped songs — e.g. any title
  // containing "dan" matched key 'dan' and played Sheila On 7 "Dan",
  // "Dia" matched 'cikini ke gondangdia', "Sial" matched 'dj sial'.
  // With exact lookup the order of the keys no longer matters.
  'dan': 'dGcGbF4ex5o',
  'dan...': 'dGcGbF4ex5o',
  'satu bulan': 'yjnSX_iUFVo',
  'lantas': 'pagiHshKe_0',
  'rayuan perempuan gila': 'gIsoLyQX7W8',
  'evaluasi': '01WhxHpsOyc',
  'risalah hati': '3NPVxBXRivw',
  'sephia': '9LtjmpnQXLQ',
  'hari bersamanya': '32M1DDVwqeY',
  'dari planet lain': 'eBGIQ7ZuuiU',
  'kangen': 'tQkEG30xYxA',
  'monokrom': 'ma4sO59mcC4',
  'mati muda': 'loPa9ZoesMc',
  'matimuda': 'loPa9ZoesMc',
  'jenny - mati muda': 'loPa9ZoesMc',
  'jenny - matimuda': 'loPa9ZoesMc',
  'berhasil': '9FL5BfV3zVk',
  'perunggu - berhasil': '9FL5BfV3zVk',
  '33x': 'hbL5jQCw3As',
  'perunggu - 33x': 'hbL5jQCw3As',
  // Dongker (verified via oEmbed)
  'bertaruh pada api': 'fjAFcewRl64',
  'dongker - bertaruh pada api': 'fjAFcewRl64',
  'nyaris sempurna, sedikit cacat': 'OwRwLdfnsDg',
  'dongker - nyaris sempurna, sedikit cacat': 'OwRwLdfnsDg',
  'tuhan di reruntuh kota': 'hzu_5lUQFk8',
  'dongker - tuhan di reruntuh kota': 'hzu_5lUQFk8',
  'lautan bunga warna terang': 'ETLJ1ZgtvM0',
  'lautan bunga warna merah': 'ETLJ1ZgtvM0',
  'dongker - lautan bunga warna terang': 'ETLJ1ZgtvM0',
  'taruh': 'Vrp2Be-RVVM',
  'nadin amizah - taruh': 'Vrp2Be-RVVM',
  // Verified DJ Indo
  'dj ublag': 'ZpKSSG-5s5c',
  'ublag': 'ZpKSSG-5s5c',
  'dj sia sia': '4THHQefmCa4',
  'sia sia mengharap cintamu': '4THHQefmCa4',
  'dj karna su sayang': 'Wyqlqo6xXXQ',
  'dj malam pagi': 'Wola2tvRHIE',
  'malam pagi': 'Wola2tvRHIE',
  'dj tabrak': 'LXpV6FLi4VI',
  'tabrak tabrak masuk': 'LXpV6FLi4VI',
  'dj komang': 'yPn2YsBQKzM',
  'dj sial': 'M0-rGVu200w',
  'dj domba kuring': 'yTKYTZWQvpc',
  'domba kuring': 'yTKYTZWQvpc',
  'dj cikini': '0ZawFnlPLVQ',
  'cikini ke gondangdia': '0ZawFnlPLVQ',
  'dj alay': 'CvcuMr36JOw',
  'alay gaya kaya artis': 'CvcuMr36JOw',
  'dj santri pekok': 'z3XgUiL42OY',
  'santri pekok': 'z3XgUiL42OY',
  'dj stecu': '9CjG0SHQAfs',
  'stecu stecu': '9CjG0SHQAfs',
};

/**
 * Verified-video lookup for POPULAR_YT_MAP — EXACT match only (v95).
 * Tries "artist - title" first (keys like 'dongker - bertaruh pada api'),
 * then the bare title. Never substring: a short key must not match
 * inside a longer title ("dan" inside "Padang", "Berdansa", "Slow Dancing
 * in the Dark") and a short title must not match inside a longer key
 * ("dia" inside "cikini ke gondangdia", "taruh" inside "bertaruh pada
 * api", "sial" inside "dj sial"). A miss returns null and the caller
 * falls through to the live /api/music/yt search, which is the correct
 * behaviour for an unknown title.
 */
export function lookupVerifiedVideoId(title: string, artist: string): string | null {
  const norm = (s: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const t = norm(title);
  if (!t) return null;
  const a = norm(artist);
  if (a) {
    const artistKey = `${a} - ${t}`;
    if (Object.prototype.hasOwnProperty.call(POPULAR_YT_MAP, artistKey)) {
      return POPULAR_YT_MAP[artistKey];
    }
  }
  if (Object.prototype.hasOwnProperty.call(POPULAR_YT_MAP, t)) {
    return POPULAR_YT_MAP[t];
  }
  return null;
}

export async function resolveYouTubeVideoId(
  title: string,
  artist: string,
  trackId?: string,
  durationSec?: number
): Promise<{
  videoId: string | null;
  candidates: string[];
  durationSec?: number | null;
}> {
  if (trackId && trackId.startsWith('yt_')) {
    const directId = trackId.replace(/^yt_/, '');
    if (directId.length === 11) {
      return { videoId: directId, candidates: [directId] };
    }
  }

  // Fast check in verified map — exact match only (v95). The old
  // substring loop swapped songs (see lookupVerifiedVideoId), and a wrong
  // verified hit used to take priority over the live search result below.
  const verifiedId = lookupVerifiedVideoId(title, artist);

  try {
    const q = `${artist} - ${title}`;
    const durParam =
      durationSec && durationSec > 30 && durationSec !== 210
        ? `&duration=${Math.round(durationSec)}`
        : '';
    const res = await fetch(
      `/api/music/yt?q=${encodeURIComponent(q)}${durParam}`,
    );
    if (res.ok) {
      const data = await res.json();
      const apiCandidates: string[] = Array.isArray(data.candidates) ? data.candidates : [];
      const combined = Array.from(new Set([
        ...(verifiedId ? [verifiedId] : []),
        ...(data.videoId ? [data.videoId] : []),
        ...apiCandidates,
      ])).filter(Boolean);

      if (combined.length > 0) {
        return {
          videoId: verifiedId || data.videoId || combined[0],
          candidates: combined,
          durationSec:
            typeof data.durationSec === 'number' ? data.durationSec : null,
        };
      }
    }
  } catch (err) {
    console.warn('[resolveYouTubeVideoId] Live search failed:', err);
  }

  if (verifiedId) {
    return { videoId: verifiedId, candidates: [verifiedId] };
  }

  return { videoId: null, candidates: [] };
}
