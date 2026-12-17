import express from 'express';

const app = express();
app.use(express.json());

interface ItunesTrackItem {
  trackId: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
}

function mapItunesItemToTrack(item: ItunesTrackItem) {
  const highResArtwork = item.artworkUrl100
    ? item.artworkUrl100.replace('100x100bb', '600x600bb')
    : '';
  const rawPreview = item.previewUrl || '';
  const proxiedAudio = rawPreview
    ? `/api/music/audio-proxy?url=${encodeURIComponent(rawPreview)}`
    : '';
  const fullDurationSec = item.trackTimeMillis
    ? Math.max(30, Math.round(item.trackTimeMillis / 1000))
    : 210;
  const year = item.releaseDate ? new Date(item.releaseDate).getFullYear() : 2024;

  return {
    id: `itunes_${item.trackId}`,
    itunesId: item.trackId,
    title: item.trackName || 'Tanpa Judul',
    artist: item.artistName || 'Artis',
    album: item.collectionName || 'Single',
    genre: item.primaryGenreName || 'Pop',
    durationSec: fullDurationSec,
    previewDurationSec: 30,
    coverUrl: highResArtwork,
    audioUrl: proxiedAudio,
    rawPreviewUrl: rawPreview,
    bitrateLabel: '256kbps AAC / YT Full',
    releaseYear: Number.isFinite(year) ? year : 2024,
    playsCount: Math.floor(50000 + (item.trackId % 900000)),
    lyrics: [],
  };
}

const DIRECT_PHRASE_CORRECTIONS: Array<[RegExp, string]> = [
  [/\b(shela|shila|seila|sela|sheilla|shilla)\s*(on)?\s*7?\b/gi, 'Sheila On 7'],
  [/\bsheilaon7\b/gi, 'Sheila On 7'],
  [/\bdewa19\b/gi, 'Dewa 19'],
  [/\b(st12|st\s*12)\b/gi, 'ST12'],
  [/\b(420|fourtwenty|fortwenty|fourtwenti)\b/gi, 'Fourtwnty'],
  [/\b(bernadia|bernadiya|bernadyaa|bernada)\b/gi, 'Bernadya'],
  [/\b(hinda|hindya|hindiaa)\b/gi, 'Hindia'],
  [/\b(dongkr|dongkerr|donker)\b/gi, 'Dongker'],
  [/\b(perungu|prungu|perungguu)\b/gi, 'Perunggu'],
  [/\b(juicy\s*lucy|juicyluicy|juicy\s*luici|juici\s*luicy)\b/gi, 'Juicy Luicy'],
  [/\b(peter\s*pan|piterpan|peterpen)\b/gi, 'Peterpan'],
  [/\b(nadine\s*amizah|nadin\s*amisah|nadin\s*amiza)\b/gi, 'Nadin Amizah'],
  [/\b(riski\s*febian|rizki\s*febian|risky\s*febian)\b/gi, 'Rizky Febian'],
  [/\b(maliq|malik\s*d\s*essential|maliq\s*dessentials)\b/gi, "Maliq & D'Essentials"],
  [/\b(jansen|the\s*jensen|the\s*janssen)\b/gi, 'The Jansen'],
  [/\b(feast|fest)\b/gi, '.Feast'],
  [/\b(pamungks|pamungkas)\b/gi, 'Pamungkas'],
  [/\b(mahallini|mahalinii|mahalni)\b/gi, 'Mahalini'],
  [/\b(sepia|sephiaa|sepiah)\b/gi, 'Sephia'],
  [/\b(efaluasi|evalusi)\b/gi, 'Evaluasi'],
  [/\b(untungya|untungny)\b/gi, 'Untungnya'],
  [/\b(kangn|kngn)\b/gi, 'Kangen'],
];

function smartCorrectQuery(rawQuery: string): string {
  let q = rawQuery.trim().replace(/\s+/g, ' ');
  if (!q) return q;
  q = q.replace(/([a-zA-Z]{3,})(\d+)/g, '$1 $2');
  for (const [pattern, replacement] of DIRECT_PHRASE_CORRECTIONS) {
    q = q.replace(pattern, replacement);
  }
  return q;
}

async function fetchItunesSearch(queryTerm: string, limit: number) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    queryTerm
  )}&country=ID&media=music&entity=song&limit=${limit}`;
  const response = await fetch(url);
  if (!response.ok) return [];
  const data = (await response.json()) as { results?: ItunesTrackItem[] };
  return (data.results || [])
    .filter((item) => Boolean(item.trackId && item.trackName && item.previewUrl))
    // v79 — saring judul hasil terjemahan mesin yang jelas-jelas sampah
    // (mis. "Diterjemahkan Dengan Buruk" di pencarian Jazz).
    .filter((item) => !/diterjemahkan/i.test(item.trackName || ''))
    .map(mapItunesItemToTrack);
}

const MODERN_HITS_INDO_ARTISTS = [
  'Bernadya',
  'Sal Priadi',
  'Juicy Luicy',
  'Mahalini',
  'Nadin Amizah',
  'Hindia',
  'Sheila On 7',
  'Tulus',
];

async function fetchCuratedIndoHits(limit: number) {
  const perArtistLimit = 5;
  const artistResults = await Promise.all(
    MODERN_HITS_INDO_ARTISTS.map((artist) => fetchItunesSearch(artist, perArtistLimit))
  );

  const merged: Array<ReturnType<typeof mapItunesItemToTrack>> = [];
  const seenIds = new Set<string>();

  for (let round = 0; round < perArtistLimit; round++) {
    for (const tracks of artistResults) {
      if (tracks[round]) {
        const t = tracks[round];
        if (
          !seenIds.has(t.id) &&
          !t.artist.toLowerCase().includes('sandhy') &&
          !t.artist.toLowerCase().includes('sondoro')
        ) {
          seenIds.add(t.id);
          merged.push(t);
        }
      }
    }
  }
  return merged.slice(0, limit);
}

app.get('/api/music/search', async (req, res) => {
  try {
    const rawQuery = String(req.query.q || 'Sheila On 7').trim();
    const limit = Math.min(40, Math.max(5, Number(req.query.limit) || 28));

    const isTopHitsIndo = /^(top\s*hits\s*indonesia|hits\s*indonesia|lagu\s*hits\s*indonesia|trending\s*indonesia|viral\s*indonesia)$/i.test(
      rawQuery
    );

    if (isTopHitsIndo) {
      const curated = await fetchCuratedIndoHits(limit);
      res.json({
        tracks: curated,
        correctedQuery: null,
      });
      return;
    }

    const correctedQuery = smartCorrectQuery(rawQuery);

    const [primaryTracks, rawTracks] = await Promise.all([
      fetchItunesSearch(correctedQuery, limit),
      correctedQuery.toLowerCase() !== rawQuery.toLowerCase()
        ? fetchItunesSearch(rawQuery, Math.min(12, limit))
        : Promise.resolve([]),
    ]);

    // v79 — dedupe berdasarkan judul + artis yang dinormalisasi, bukan
    // hanya id iTunes: lagu yang sama (mis. "Cicak Cicak di Dinding",
    // "Hello" Adele) muncul berkali-kali dari album/kompilasi berbeda
    // dengan trackId berbeda, jadi dedupe id saja tidak cukup.
    const normKey = (t: { title: string; artist: string }) =>
      `${t.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${t.artist
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()}`;
    const mergedMap = new Map<string, ReturnType<typeof mapItunesItemToTrack>>();
    const seenKeys = new Set<string>();
    for (const t of [...primaryTracks, ...rawTracks]) {
      const key = normKey(t);
      if (!mergedMap.has(t.id) && !seenKeys.has(key)) {
        mergedMap.set(t.id, t);
        seenKeys.add(key);
      }
    }

    res.json({
      tracks: Array.from(mergedMap.values()).slice(0, limit),
      correctedQuery:
        correctedQuery.toLowerCase() !== rawQuery.toLowerCase() ? correctedQuery : null,
    });
  } catch (err) {
    console.error('Vercel search error:', err);
    res.status(500).json({ error: 'Failed to search music catalog', tracks: [] });
  }
});

app.get('/api/music/lookup', async (req, res) => {
  try {
    const rawIds = String(req.query.ids || '')
      .split(',')
      .map((s) => s.replace('itunes_', '').trim())
      .filter((s) => /^\d+$/.test(s))
      .slice(0, 50);

    if (rawIds.length === 0) {
      res.json({ tracks: [] });
      return;
    }

    const url = `https://itunes.apple.com/lookup?id=${rawIds.join(',')}&country=ID`;
    const response = await fetch(url);
    if (!response.ok) {
      res.json({ tracks: [] });
      return;
    }
    const data = (await response.json()) as { results?: ItunesTrackItem[] };
    // v115: previewUrl TIDAK wajib di lookup — lagu tanpa preview
    // tetap harus ketemu metadata-nya (putar lewat YouTube), kalau
    // tidak dia jadi placeholder angka di playlist selamanya.
    const tracks = (data.results || [])
      .filter((item) => Boolean(item.trackId && item.trackName))
      .map(mapItunesItemToTrack);

    res.json({ tracks });
  } catch {
    res.json({ tracks: [] });
  }
});

app.get('/api/music/audio-proxy', async (req, res) => {
  try {
    const targetUrl = String(req.query.url || '');
    if (!targetUrl.startsWith('https://') && !targetUrl.startsWith('http://')) {
      res.status(400).send('Invalid audio stream URL');
      return;
    }

    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    };
    if (req.headers.range) {
      headers['Range'] = req.headers.range;
    }

    const upstream = await fetch(targetUrl, { headers });
    res.status(upstream.status);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Accept-Ranges', 'bytes');

    const contentType = upstream.headers.get('content-type') || 'audio/mp4';
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');

    res.setHeader('Content-Type', contentType);
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    const arrayBuffer = await upstream.arrayBuffer();
    res.send(Buffer.from(arrayBuffer));
  } catch {
    res.status(500).send('Audio stream proxy error');
  }
});

// Search YouTube for a query and return up to 8 candidate videoIds.
// Shared by /api/music/yt and /api/playlist/import (so imported songs
// can get a videoId at import time instead of only at play time).
interface YtCandidate {
  videoId: string;
  durationSec: number | null;
}

// v123 — kandidat video DISKOR, bukan asal hasil pertama. Hasil pertama
// sering Official Music Video yang jauh lebih panjang dari lagunya
// (intro adegan + kredit) sehingga lirik album meleset total — contoh
// "I Wish I Was Your Joke": MV 294 dtk vs lagu 219 dtk, lirik sudah
// jalan padahal vokal belum masuk. Yang dicari: audio resmi / Topic
// dengan durasi paling dekat durasi lagu.
async function searchYouTubeCandidates(
  query: string,
  expectedDurationSec?: number,
): Promise<YtCandidate[]> {
  // Dua varian pencarian: "official audio" saja sering hanya
  // memunculkan music video/cover; varian Topic memunculkan audio
  // album resmi dari YouTube Music.
  const searchQueries = [
    `${query} official audio`,
    `${query} topic`,
    `${query} provided to youtube`,
  ];
  const htmlPages = await Promise.all(
    searchQueries.map(async (sq) => {
      try {
        const response = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(sq)}`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
              'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
            },
          },
        );
        return await response.text();
      } catch {
        return '';
      }
    }),
  );
  const html = htmlPages.join('\n');

  const parseLength = (s?: string): number | null => {
    if (!s) return null;
    const parts = s.split(/[:.]/).map((x) => parseInt(x, 10));
    if (parts.some((x) => Number.isNaN(x))) return null;
    return parts.reduce((acc, x) => acc * 60 + x, 0);
  };

  interface RawCandidate extends YtCandidate {
    title: string;
    owner: string;
    order: number;
  }
  const raw: RawCandidate[] = [];
  const seen = new Set<string>();
  const chunks = html.split('"videoRenderer":{').slice(1, 73);
  chunks.forEach((chunk, order) => {
    const idMatch = chunk.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    if (!idMatch || seen.has(idMatch[1])) return;
    seen.add(idMatch[1]);
    const titleMatch = chunk.match(
      /"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/,
    );
    const lengthMatch = chunk.match(
      /"lengthText":\{.{0,200}?"simpleText":"([0-9.:]+)"/,
    );
    const ownerMatch = chunk.match(
      /"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/,
    );
    raw.push({
      videoId: idMatch[1],
      title: (titleMatch?.[1] || '').toLowerCase(),
      owner: (ownerMatch?.[1] || '').toLowerCase(),
      durationSec: parseLength(lengthMatch?.[1]),
      order,
    });
  });

  if (raw.length === 0) {
    // Fallback pola lama kalau struktur halaman berubah.
    const matches = [...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)];
    const out: YtCandidate[] = [];
    for (const m of matches) {
      if (m[1] && !out.some((x) => x.videoId === m[1])) {
        out.push({ videoId: m[1], durationSec: null });
      }
      if (out.length >= 8) break;
    }
    return out;
  }

  const knownDuration =
    expectedDurationSec && expectedDurationSec > 30 && expectedDurationSec !== 210
      ? expectedDurationSec
      : 0;
  // Query selalu berbentuk "Artis - Judul" dari frontend. Pisahkan
  // keduanya: penyaringan lagu asli berlaku umum untuk semua artis.
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const [artistPart, ...titleParts] = query.split(' - ');
  const artistName = norm(artistPart || '');
  const songTitle = norm(titleParts.join(' - '));
  const songWords = songTitle.split(' ').filter((w) => w.length > 2);
  const titleMatchesSong = (t: string) => {
    const nt = ` ${norm(t)} `;
    if (songTitle && nt.includes(` ${songTitle} `)) return true;
    if (songWords.length === 0) return false;
    const hit = songWords.filter((w) => nt.includes(` ${w} `)).length;
    return hit / songWords.length >= 0.7;
  };
  const isOfficialOwner = (owner: string) => {
    const o = norm(owner);
    if (!artistName || !o) return false;
    const compact = o.replace(/ /g, '');
    const artistCompact = artistName.replace(/ /g, '');
    return (
      o === artistName ||
      o === `${artistName} topic` ||
      o === `${artistName} official` ||
      o === `${artistName} vevo` ||
      o.startsWith(`${artistName} `) ||
      compact === artistCompact ||
      compact === `${artistCompact}topic` ||
      compact === `${artistCompact}official` ||
      compact === `${artistCompact}vevo`
    );
  };
  const isBadRecording = (cand: RawCandidate) =>
    /cover|akustik|acoustic|gitar|guitar|fingerstyle|tutorial|chord|kunci|lesson|reaction|shorts|karaoke|instrumental|sped up|slowed|nightcore|8d audio/.test(
      cand.title,
    ) ||
    /\blive\b|fancam|fan cam|konser|concert|panggung|stage/.test(cand.title) ||
    /cover|akustik|gitar|guitar/.test(cand.owner);
  const durationDiff = (cand: RawCandidate) =>
    knownDuration && cand.durationSec
      ? Math.abs(cand.durationSec - knownDuration)
      : null;

  const score = (cand: RawCandidate) => {
    let s = -cand.order;
    const t = cand.title;
    const official = isOfficialOwner(cand.owner);
    if (official) s += 150;
    if (cand.owner.includes('topic')) s += official ? 40 : 10;
    if (t.includes('official audio')) s += 40;
    if (t.includes('official music video') || t.includes('music video')) s -= 25;
    if (/\blive\b|fancam|fan cam|konser|concert|panggung|stage/.test(t)) s -= 120;
    if (/\blive\b|konser|concert/.test(cand.owner)) s -= 60;
    if (!t.includes('(') && !t.includes('[')) s += 5;
    // Lyric video dari channel resmi artis adalah lagu asli; yang
    // ditolak hanya unggahan lirik orang lain.
    if (t.includes('lyric')) s += official ? 10 : -40;
    if (t.includes('cover')) s -= 150;
    if (/akustik|acoustic|gitar|guitar|fingerstyle|tutorial|chord|kunci|tab\b|lesson|reaction|shorts/.test(t)) s -= 150;
    if (/cover|akustik|gitar|guitar/.test(cand.owner)) s -= 100;
    if (/sped up|slowed|nightcore|8d audio|karaoke|instrumental/.test(t)) s -= 120;
    // Judul harus lagu yang diminta, bukan lagu lain dari artis sama.
    if (songTitle) s += titleMatchesSong(t) ? 60 : -150;
    // Nama artis di judul saja tidak cukup (cover pun menulisnya);
    // owner bukan artis/Topic/resmi kena penalti berat.
    if (artistName) {
      if (norm(t).includes(artistName)) s += 10;
      else s -= 80;
      if (!official) s -= 70;
    }
    const diff = durationDiff(cand);
    if (diff !== null) {
      if (diff <= 3) s += 30;
      else if (diff <= 8) s += 20;
      else if (diff <= 15) s += 8;
      else if (diff > 45) s -= 150;
      else if (diff > 30) s -= 80;
    }
    return s;
  };

  let pool = raw.filter((cand) => titleMatchesSong(cand.title));
  if (pool.length === 0) pool = raw;
  // Bila ada kandidat resmi (owner artis/Topic) untuk lagu ini, buang
  // semua unggahan orang lain — cover gitar tidak boleh menang hanya
  // karena durasinya pas.
  const officialPool = pool.filter(
    (cand) => isOfficialOwner(cand.owner) && !isBadRecording(cand),
  );
  if (officialPool.length > 0) pool = officialPool;
  else {
    const cleanPool = pool.filter((cand) => !isBadRecording(cand));
    if (cleanPool.length > 0) pool = cleanPool;
  }
  // Durasi jauh beda = bukan rekaman albumnya, tolak bila ada pilihan.
  if (knownDuration) {
    const closePool = pool.filter((cand) => {
      const diff = durationDiff(cand);
      return diff === null || diff <= 45;
    });
    if (closePool.length > 0) pool = closePool;
  }

  return pool
    .sort((a, b) => score(b) - score(a))
    .slice(0, 8)
    .map(({ videoId, durationSec }) => ({ videoId, durationSec }));
}

async function searchYouTubeVideoIds(
  query: string,
  expectedDurationSec?: number,
): Promise<string[]> {
  const candidates = await searchYouTubeCandidates(query, expectedDurationSec);
  return candidates.map((cand) => cand.videoId);
}

app.get('/api/music/yt', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.status(400).json({ error: 'Missing query' });
      return;
    }

    const duration = Number(req.query.duration) || undefined;
    const candidates = await searchYouTubeCandidates(q, duration);

    res.json({
      videoId: candidates[0]?.videoId || null,
      candidates: candidates.map((cand) => cand.videoId),
      durationSec: candidates[0]?.durationSec ?? null,
    });
  } catch {
    res.json({ videoId: null, candidates: [] });
  }
});

// v122 — parser LRC yang benar: tag [offset:±ms] dihormati, baris
// dengan banyak timestamp ([00:10][00:20]teks) dipecah, hasil diurutkan
// dan didedupe.
function parseSyncedLyrics(lrc: string): Array<{ timeSec: number; text: string }> {
  let offsetSec = 0;
  const offsetMatch = lrc.match(/\[offset:\s*([+-]?\d+)\]/i);
  if (offsetMatch) offsetSec = parseInt(offsetMatch[1], 10) / 1000;
  const parsed: Array<{ timeSec: number; text: string }> = [];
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

app.get('/api/music/lyrics', async (req, res) => {
  try {
    const track = String(req.query.track || '').trim();
    const artist = String(req.query.artist || '').trim();
    const durationSec = Number(req.query.duration) || 200;

    if (!track) {
      res.json({ lyrics: [] });
      return;
    }

    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(
      `${artist} ${track}`.trim()
    )}`;
    const response = await fetch(url, {
      headers: { 'User-Agent': 'MallSound/2.5 (https://mallz12.my.id)' },
    });

    if (!response.ok) {
      res.json({ lyrics: [] });
      return;
    }

    const results = (await response.json()) as Array<{
      trackName?: string;
      artistName?: string;
      duration?: number;
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
    }>;

    if (!Array.isArray(results) || results.length === 0) {
      res.json({ lyrics: [] });
      return;
    }

    // v122 — JANGAN ambil hasil pertama begitu saja. LRCLIB punya banyak
    // versi lagu yang sama (video musik dengan intro panjang, live,
    // potongan pendek) yang timing liriknya beda jauh — itu sebabnya
    // lirik "kadang gak pas sama bunyi". Skor tiap hasil: judul cocok,
    // artis cocok, dan durasi paling dekat dengan durasi lagu kita.
    // Durasi 210 dtk adalah placeholder tebakan, jadi tidak dipakai.
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/\(.*?\)/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const wantTitle = norm(track);
    const wantArtist = norm(artist);
    const knownDuration = durationSec > 0 && durationSec !== 210 ? durationSec : 0;
    const scoreResult = (r: (typeof results)[number]) => {
      let score = 0;
      const rTitle = norm(r.trackName || '');
      const rArtist = norm(r.artistName || '');
      if (rTitle === wantTitle) score += 40;
      else if (rTitle.includes(wantTitle) || wantTitle.includes(rTitle)) score += 25;
      if (wantArtist && (rArtist === wantArtist || rArtist.includes(wantArtist) || wantArtist.includes(rArtist)))
        score += 30;
      if (knownDuration && r.duration) {
        const diff = Math.abs(r.duration - knownDuration);
        score += Math.max(0, 40 - diff * 2);
        if (diff > 30) score -= 50;
      }
      return score;
    };
    const ranked = [...results].sort((a, b) => scoreResult(b) - scoreResult(a));

    const bestWithSynced = ranked.find((r) => Boolean(r.syncedLyrics));
    if (bestWithSynced?.syncedLyrics) {
      let parsed = parseSyncedLyrics(bestWithSynced.syncedLyrics);
      // Offset intro per-lagu terverifikasi: video resmi yang diputar
      // punya intro lebih panjang daripada versi audio sumber LRC,
      // jadi semua baris digeser mundur tetap (bukan diskalakan).
      // "Ah" Nadin Amizah: audio 228 dtk, lyric video resmi 233 dtk,
      // vokal pertama LRC 0,82 dtk -> geser +5 dtk.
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
      // LRC dari versi durasi beda: skalakan timestamp ke durasi lagu
      // kita supaya lirik tidak kecepetan/ketinggalan makin jauh.
      // JANGAN skalakan timestamp: beda durasi biasanya intro/outro,
      // bukan tempo. Skala bikin lirik ngegulir kecepetan/ketinggalan.
      // Timestamp LRC dipakai apa adanya.
      if (parsed.length > 0) {
        res.json({ lyrics: parsed, synced: true });
        return;
      }
    }

    const bestPlain = ranked.find((r) => Boolean(r.plainLyrics));
    if (bestPlain?.plainLyrics) {
      const rawLines = bestPlain.plainLyrics
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const step = Math.max(4, Math.floor((durationSec - 10) / Math.max(1, rawLines.length)));
      const parsed = rawLines.map((text, idx) => ({
        timeSec: idx * step,
        text,
      }));
      res.json({ lyrics: parsed, synced: false });
      return;
    }

    res.json({ lyrics: [] });
  } catch {
    res.json({ lyrics: [] });
  }
});

// YouTube mengubah struktur halaman playlist: item playlist kini dirender
// sebagai `lockupViewModel` (bukan lagi `playlistVideoRenderer`), dan tidak
// ada lagi `ytInitialData`. Tiap item punya:
//   contentId = videoId
//   metadata.lockupMetadataViewModel.title.content = judul video
// Fungsi ini mengekstrak pasangan (videoId, judul) dari lockupViewModel.
// Mengembalikan array kosong kalau struktur tidak ditemukan.
function extractLockupPlaylistItems(html: string): Array<{ videoId: string; title: string }> {
  const items: Array<{ videoId: string; title: string }> = [];
  const marker = '"lockupViewModel":{"contentImage"';
  let pos = 0;
  const seen = new Set<string>();

  // Ekstrak satu objek JSON yang kurungnya seimbang, mulai dari `{`.
  const extractBalanced = (start: number): string | null => {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
      } else {
        if (c === '"') inStr = true;
        else if (c === '{') depth += 1;
        else if (c === '}') {
          depth -= 1;
          if (depth === 0) return html.slice(start, i + 1);
        }
      }
    }
    return null;
  };

  while (true) {
    const idx = html.indexOf(marker, pos);
    if (idx < 0) break;
    const braceIdx = html.indexOf('{', idx);
    if (braceIdx < 0) break;
    const jsonStr = extractBalanced(braceIdx);
    if (!jsonStr) break;
    try {
      const obj = JSON.parse(jsonStr) as {
        contentId?: string;
        metadata?: { lockupMetadataViewModel?: { title?: { content?: string } } };
      };
      const videoId = obj.contentId || '';
      const title = obj.metadata?.lockupMetadataViewModel?.title?.content || '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(videoId) && title && !seen.has(videoId)) {
        seen.add(videoId);
        items.push({ videoId, title });
      }
    } catch {
      // abaikan objek yang gagal diparse
    }
    pos = idx + marker.length;
    if (items.length >= 100) break;
  }
  return items;
}

app.get('/api/playlist/import', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'URL playlist tidak boleh kosong' });
      return;
    }

    interface Candidate {
      title: string;
      artist: string;
      youtubeId?: string;
      /** v86: cover dari oEmbed (single video) — dipakai fallback kalau iTunes tak ketemu. */
      coverUrl?: string;
      /** v88: durasi asli dari YouTube (lengthSeconds) — dipakai fallback
          supaya lagu sejam tidak tersimpan sebagai 210 dtk (3:30). */
      durationSec?: number;
    }

    let playlistTitle = 'Playlist Impor';
    const candidates: Candidate[] = [];

    // --- 1. SPOTIFY PLAYLIST / ALBUM IMPORT ---
    // v113: link album (open.spotify.com/album/...) juga diterima —
    // embed/album punya struktur __NEXT_DATA__ yang sama persis.
    if (rawUrl.includes('spotify.com/playlist/') || rawUrl.includes('spotify.com/album/')) {
      const kind = rawUrl.includes('spotify.com/album/') ? 'album' : 'playlist';
      const match = rawUrl.match(new RegExp(`${kind}/([a-zA-Z0-9]+)`));
      const playlistId = match ? match[1] : '';

      if (!playlistId) {
        res.status(400).json({ error: `ID ${kind} Spotify tidak valid` });
        return;
      }

      try {
        const embedRes = await fetch(`https://open.spotify.com/embed/${kind}/${playlistId}`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          },
        });

        if (embedRes.ok) {
          const html = await embedRes.text();
          const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s);
          if (nextDataMatch) {
            try {
              const nextData = JSON.parse(nextDataMatch[1]);
              const entity = nextData?.props?.pageProps?.state?.data?.entity;
              if (entity) {
                if (entity.name) {
                  // Album: sertakan nama artisnya ("Melankolia Radikal — Dongker").
                  playlistTitle =
                    kind === 'album' && entity.subtitle
                      ? `${entity.name} — ${entity.subtitle}`
                      : entity.name;
                }
                const trackList = entity.trackList || [];
                for (const t of trackList) {
                  if (t.name || t.title) {
                    candidates.push({
                      title: t.name || t.title,
                      artist: t.subtitle || t.artist || '',
                    });
                  }
                  if (candidates.length >= 35) break;
                }
              }
            } catch (e) {
              console.warn('Spotify next data parse error:', e);
            }
          }
        }
      } catch (err) {
        console.warn('Spotify embed fetch failed, trying oEmbed:', err);
      }

      // Fallback: oEmbed for title
      if (playlistTitle === 'Playlist Impor') {
        try {
          const oembedRes = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(rawUrl)}`);
          if (oembedRes.ok) {
            const oembedJson = await oembedRes.json() as { title?: string };
            if (oembedJson.title) playlistTitle = oembedJson.title;
          }
        } catch {
          // ignore
        }
      }
    }
    // --- 2. YOUTUBE / YOUTUBE MUSIC ---
    // v86: link video SATUAN (tanpa ?list=) juga diterima, bukan cuma playlist.
    else if (rawUrl.includes('youtube.com/') || rawUrl.includes('youtu.be/')) {
      const listMatch = rawUrl.match(/[?&]list=([a-zA-Z0-9_-]+)/);
      const listId = listMatch ? listMatch[1] : '';
      // Video ID dari ?v=, youtu.be/ID, /shorts/ID, /embed/ID, /v/ID
      const videoIdMatch =
        rawUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/) ||
        rawUrl.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/) ||
        rawUrl.match(/\/(?:shorts|embed|v)\/([a-zA-Z0-9_-]{11})/);
      const singleVideoId = videoIdMatch ? videoIdMatch[1] : '';

      if (singleVideoId && !listId) {
        // --- 2a. SINGLE VIDEO: ambil judul + channel via oEmbed (tanpa API key) ---
        let videoTitle = '';
        let videoAuthor = '';
        let videoThumb = '';
        try {
          const oembedRes = await fetch(
            `https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + singleVideoId)}&format=json`,
            {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
              },
            }
          );
          if (oembedRes.ok) {
            const oembedJson = (await oembedRes.json()) as {
              title?: string;
              author_name?: string;
              thumbnail_url?: string;
            };
            videoTitle = (oembedJson.title || '').trim();
            videoAuthor = (oembedJson.author_name || '').trim();
            videoThumb = (oembedJson.thumbnail_url || '').trim();
          }
        } catch {
          // abaikan — fallback ke judul generik di bawah
        }

        // v88: durasi asli diambil dari player YouTube saat diputar
        // (guard di App.tsx sudah tidak mengunci durasi impor fallback
        // 210 dtk lagi). Fetch halaman watch dihapus — YouTube memblokir
        // IP datacenter Vercel untuk halaman watch, jadi fetch itu hanya
        // menambah latensi tanpa hasil.

        // Bersihkan judul seperti addCandidate di playlist.
        let cleanTitle = (videoTitle || 'Video YouTube')
          .replace(/\(.*?\)|\[.*?\]/g, '')
          .trim();
        let cleanArtist = videoAuthor;
        if (cleanTitle.includes(' - ')) {
          const parts = cleanTitle.split(' - ');
          cleanArtist = parts[0].trim();
          cleanTitle = parts.slice(1).join(' - ').trim();
        }
        if (!cleanTitle) cleanTitle = videoTitle || 'Video YouTube';
        playlistTitle = cleanTitle;
        candidates.push({
          title: cleanTitle,
          artist: cleanArtist || videoAuthor || '',
          youtubeId: singleVideoId,
          coverUrl:
            videoThumb ||
            `https://i.ytimg.com/vi/${singleVideoId}/hqdefault.jpg`,
        });
      } else {
        // --- 2b. PLAYLIST (jalur lama, tidak berubah) ---
        if (!listId) {
          res.status(400).json({ error: 'ID playlist YouTube tidak ditemukan dalam URL' });
          return;
        }

        try {
          const ytRes = await fetch(`https://www.youtube.com/playlist?list=${listId}`, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
              'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
            },
          });

          if (ytRes.ok) {
            const html = await ytRes.text();
            const titleMatch = html.match(/<title>(.*?) - YouTube<\/title>/);
            if (titleMatch && titleMatch[1]) {
              playlistTitle = titleMatch[1].trim();
            }

            // Bersihkan judul YouTube: sering "Artis - Judul" atau "Judul (Official Video)"
            const seen = new Set<string>();
            const addCandidate = (videoId: string, title: string) => {
              if (!videoId || !title || seen.has(videoId)) return;
              seen.add(videoId);
              let cleanArtist = '';
              let cleanTitle = title.replace(/\(.*?\)|\[.*?\]/g, '').trim();
              if (cleanTitle.includes(' - ')) {
                const parts = cleanTitle.split(' - ');
                cleanArtist = parts[0].trim();
                cleanTitle = parts.slice(1).join(' - ').trim();
              }
              candidates.push({
                title: cleanTitle || title,
                artist: cleanArtist,
                youtubeId: videoId,
              });
            };

            // Struktur baru YouTube (lockupViewModel); kalau kosong, coba
            // regex struktur lama (playlistVideoRenderer).
            const lockupItems = extractLockupPlaylistItems(html);
            for (const it of lockupItems) {
              addCandidate(it.videoId, it.title);
              if (candidates.length >= 35) break;
            }
            if (candidates.length === 0) {
              const trackMatches = [...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})".*?"title":{"runs":\[{"text":"([^"]+)"}\]/g)];
              for (const m of trackMatches) {
                addCandidate(m[1], m[2]);
                if (candidates.length >= 35) break;
              }
            }
          }
        } catch (err) {
          console.warn('YouTube playlist fetch failed:', err);
        }
      }
    } else {
      res.status(400).json({ error: 'URL tidak didukung. Harap gunakan URL Spotify atau YouTube Music.' });
      return;
    }

    if (candidates.length === 0) {
      res.status(404).json({ error: 'Tidak ada lagu yang dapat diekstrak dari tautan ini. Pastikan playlist bersifat publik.' });
      return;
    }

    // --- Search iTunes in batches for rich metadata and audio previews ---
    const finalTracks: Array<ReturnType<typeof mapItunesItemToTrack>> = [];
    const batchSize = 5;

    for (let i = 0; i < candidates.length; i += batchSize) {
      const batch = candidates.slice(i, i + batchSize);
      const searchPromises = batch.map(async (c) => {
        const queryTerm = `${c.artist} - ${c.title}`.trim();
        // Resolve a YouTube videoId at import time when the import source
        // didn't provide one (Spotify imports have no videoId). Without
        // this the song has no videoId and only gets one at play time via
        // the async resolve — if that is slow or fails, the song errors.
        // Resolving here (in parallel with the iTunes lookup) means the
        // song plays immediately when tapped. If the search fails, the
        // song falls back to the play-time resolve as before.
        const ytIdPromise = c.youtubeId
          ? Promise.resolve<string | null>(c.youtubeId)
          : searchYouTubeVideoIds(queryTerm, c.durationSec)
              .then((ids) => ids[0] || null)
              .catch(() => null);
        try {
          const results = await fetchItunesSearch(queryTerm, 1);
          const ytId = await ytIdPromise;
          if (results.length > 0) {
            const trk: ReturnType<typeof mapItunesItemToTrack> & {
              youtubeVideoId?: string | null;
            } = results[0];
            trk.youtubeVideoId = c.youtubeId || ytId;
            return trk;
          }
        } catch {
          // ignore error
        }

        // Fallback track if not found on iTunes
        const ytId = await ytIdPromise.catch(() => null);
        return {
          id: `imported_${c.youtubeId || Math.random().toString(36).substring(2, 9)}`,
          itunesId: 0,
          title: c.title,
          artist: c.artist || 'Artis',
          album: playlistTitle,
          genre: 'Pop',
          // v88: durasi tersimpan 210 dtk (tebakan) — durasi ASLI dipakai
          // saat diputar, karena guard player sudah tidak mengunci durasi
          // impor fallback lagi (lihat App.tsx isImportedFallback).
          durationSec: c.durationSec && c.durationSec > 0 ? c.durationSec : 210,
          previewDurationSec: 30,
          // v86: single video pakai thumbnail YouTube asli, bukan gambar generik.
          coverUrl:
            c.coverUrl ||
            'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&q=80',
          audioUrl: '',
          rawPreviewUrl: '',
          youtubeVideoId: c.youtubeId || ytId || null,
          bitrateLabel: '256kbps YT Audio',
          releaseYear: new Date().getFullYear(),
          playsCount: 15000,
          lyrics: [],
        };
      });

      const resolved = await Promise.all(searchPromises);
      finalTracks.push(...resolved);
    }

    res.json({
      title: playlistTitle,
      tracks: finalTracks,
    });
  } catch (err) {
    console.error('Playlist import error:', err);
    res.status(500).json({ error: 'Gagal memproses import playlist' });
  }
});

app.get('/api/download/mallsound-launcher', (req, res) => {
  const hostUrl = String(req.query.url || 'https://mallz12.my.id');
  const htmlContent = `<!DOCTYPE html>
<html lang="id" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta name="theme-color" content="#09090b" />
  <title>MallSound — Peluncur Aplikasi Musik</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body, html { width: 100%; height: 100%; background: #09090b; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
    .bar { height: 44px; background: #09090b; border-bottom: 1px solid #27272a; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; }
    .brand { font-weight: 800; font-size: 15px; color: #fbbf24; }
    .btn { background: #f59e0b; color: #09090b; text-decoration: none; font-size: 12px; font-weight: 700; padding: 6px 12px; border-radius: 8px; }
    iframe { width: 100%; height: calc(100% - 44px); border: none; background: #09090b; }
  </style>
</head>
<body>
  <div class="bar">
    <span class="brand">MallSound (${hostUrl})</span>
    <a class="btn" href="${hostUrl}" target="_blank" rel="noopener">Buka Layar Penuh ↗</a>
  </div>
  <iframe src="${hostUrl}" allow="autoplay; encrypted-media; fullscreen; clipboard-write"></iframe>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="MallSound-App-Launcher.html"');
  res.send(htmlContent);
});

export default app;
