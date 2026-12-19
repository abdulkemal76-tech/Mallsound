import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Play,
  Pause,
  Heart,
  ArrowRight,
  Music2,
  Smartphone,
  MoreVertical,
  RefreshCw,
  HelpCircle,
  ExternalLink,
  Download,
  X,
} from 'lucide-react';
import { Track, Playlist, BUILT_IN_TRACKS } from '../types/music';
import { TRENDING_SECTIONS } from '../data/trending';
import { GENRE_MOOD_CARDS } from '../data/genres';
import { GLOBAL_ARTISTS, ArtistItem } from '../data/artists';
import {
  SHOEGAZE_INDO_PLAYLIST,
  SHOEGAZE_INDO_PLAYLIST_ID,
  SHOEGAZE_INDO_TRACKS,
} from '../data/shoegazeIndoTracks';
import { MOOD_CARD_TO_PLAYLIST, MOOD_PLAYLISTS, MOOD_TRACKS } from '../data/moodPlaylists';
import { GENRE_CARD_TO_PLAYLIST, GENRE_PLAYLISTS, GENRE_TRACKS } from '../data/genrePlaylists';
import { RECOMMENDED_POOL, RECOMMENDED_SHOW_COUNT } from '../data/recommendedTracks';
import { fetchArtistDiscography, searchCatalogWithMeta } from '../services/musicApi';
import {
  FOLLOWED_ARTISTS_EVENT,
  getFollowedArtists,
} from '../services/followedArtists';

export interface HomePageProps {
  onSelectTrack: (track: Track, contextTracks?: Track[]) => void;
  currentTrack: Track;
  isPlaying: boolean;
  isTrackLiked: (trackId: string) => boolean;
  onToggleLike: (track: Track, e?: React.MouseEvent) => void;
  onNavigateToSearch: (query?: string) => void;
  onOpenActions?: (track: Track, e?: React.MouseEvent) => void;
  onNavigateToDJ?: () => void;
  onNavigateToGuide?: () => void;
  onOpenPlaylist?: (playlistId: string) => void;
  // v102 — mulai radio artis (handleStartRadio v100), buka halaman artis
  // (selectedArtist v90), dan katalog lagu untuk foto/kesamaan artis.
  onStartRadio?: (track: Track) => void;
  onOpenArtist?: (artistName: string) => void;
  allTracks?: Track[];
  /** v117 — playlist milik pengguna (buatan + impor) untuk seksi
      "Playlist Kamu" di Beranda. */
  userPlaylists?: Playlist[];
  profileUser?: {
    displayName: string | null;
    email: string | null;
    photoURL: string | null;
  } | null;
  onOpenOwnProfile?: () => void;
}

// v106 — rombak Beranda: bahasa desain rata & tenang (tanpa gradasi,
// tanpa glow/shadow, tanpa emoji di kepala seksi), semua foto sampul
// asli dari thumbnail lagu/artis di katalog — tidak ada lagi foto stok
// generik yang sama untuk banyak kartu. Pola tata letak mengikuti
// aplikasi musik arus utama: sapaan besar, pill filter, dengar cepat
// dua kolom, pill mood, dengar lagi, spotlight artis, lalu seksi-seksi
// horizontal. Semua perilaku lama dipertahankan: kartu playlist/genre
// membuka daftar lagunya, kartu lagu memutar, filter pill menyaring
// seksi yang tampil.

// Fallback image component with graceful degradation
const ResilientCoverImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className = '' }) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (hasError || !src) {
    return (
      <div className={`bg-white/5 flex items-center justify-center text-white/40 ${className}`}>
        <Music2 className="w-6 h-6 opacity-60" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
};

// Formats duration in seconds to MM:SS string
function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Sapaan dinamis berdasarkan jam lokal.
function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour === 0) return 'Selamat tengah malam';
  if (hour < 5) return 'Masih terjaga';
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

// Pill filter menyaring seksi Beranda yang tampil — bukan pill mati:
// 'musik' = Dengar Lagi + Trending + Rekomendasi, 'playlist' = Dengar
// Cepat + Mood + Jelajahi Genre, 'artis' = Spotlight + Untuk penggemar
// + Artis Populer, 'radio' = Lainnya seperti.
type HomeFilter = 'semua' | 'musik' | 'playlist' | 'artis' | 'radio';
const HOME_FILTERS: { id: HomeFilter; label: string }[] = [
  { id: 'semua', label: 'Semua' },
  { id: 'musik', label: 'Musik' },
  { id: 'playlist', label: 'Playlist' },
  { id: 'artis', label: 'Artis' },
  { id: 'radio', label: 'Campuran' },
];

// Pencocokan artis yang sama seperti halaman artis (v90): cocok persis,
// ATAU nama artis adalah salah satu bagian saat track.artist di-split
// ' x ' / ', ' / ' & ' / ' feat. '.
const splitArtistParts = (raw: string): string[] =>
  raw
    .split(/\s+x\s+|\s*,\s*|\s+&\s+|\s+feat\.\s+/i)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

const artistTracksOf = (all: Track[], name: string): Track[] => {
  const target = name.trim().toLowerCase();
  return all.filter((t) => {
    if ((t.artist || '').trim().toLowerCase() === target) return true;
    return splitArtistParts(t.artist || '').includes(target);
  });
};

const artistPhotoOf = (all: Track[], name: string): string =>
  artistTracksOf(all, name).find((t) => t.coverUrl)?.coverUrl ?? '';

// Artis yang mirip dengan anchor: berbagi genre dengan lagu-lagu anchor,
// diurutkan dari yang paling banyak lagu se-genrenya. Nama tampil
// memakai kapitalisasi asli dari katalog.
const similarArtistsOf = (all: Track[], anchor: string, limit: number): string[] => {
  const anchorGenres = new Set(
    artistTracksOf(all, anchor).map((t) => (t.genre || '').toLowerCase())
  );
  const anchorKey = anchor.trim().toLowerCase();
  const score = new Map<string, { display: string; n: number }>();
  for (const t of all) {
    const parts = splitArtistParts(t.artist || '');
    if (parts.length === 0) continue;
    const key = parts[0];
    if (key === anchorKey) continue;
    if (!anchorGenres.has((t.genre || '').toLowerCase())) continue;
    const display = (t.artist || '')
      .split(/\s+x\s+|\s*,\s*|\s+&\s+|\s+feat\.\s+/i)[0]
      .trim();
    const cur = score.get(key) || { display, n: 0 };
    cur.n += 1;
    score.set(key, cur);
  }
  return [...score.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, limit)
    .map((s) => s.display);
};

// Kepala seksi: judul besar rata kiri + tautan "Lihat semua" opsional.
const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  onSeeAll?: () => void;
  action?: React.ReactNode;
}> = ({ title, subtitle, onSeeAll, action }) => (
  <div className="flex items-end justify-between gap-3">
    <div className="min-w-0">
      <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
        {title}
      </h2>
      {subtitle && <p className="text-xs text-white/50 truncate pt-0.5">{subtitle}</p>}
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {action}
      {onSeeAll && (
        <button
          type="button"
          onClick={onSeeAll}
          className="group flex items-center gap-1 text-xs sm:text-sm font-semibold text-white/60 hover:text-white transition-colors cursor-pointer"
        >
          Lihat semua
          <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
        </button>
      )}
    </div>
  </div>
);

// Kartu radio artis: foto besar, label RADIO kecil, nama + subjudul,
// tombol putar putih. Ketuk = mulai radio artis itu.
const ArtistRadioCard: React.FC<{
  artist: string;
  photoUrl: string;
  subtitle: string;
  onPlay: () => void;
}> = ({ artist, photoUrl, subtitle, onPlay }) => (
  <button
    type="button"
    onClick={onPlay}
    className="group snap-start shrink-0 w-40 sm:w-44 text-left rounded-2xl bg-white/5 border border-white/10 hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98] transition-all cursor-pointer overflow-hidden"
  >
    <div className="relative aspect-square w-full overflow-hidden bg-neutral-900">
      {photoUrl ? (
        <img
          src={photoUrl}
          alt={artist}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-4xl font-black text-white/40">
          {artist.trim().charAt(0).toUpperCase()}
        </div>
      )}
      <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-white text-black flex items-center justify-center transition-transform group-hover:scale-110">
        <Play className="w-5 h-5 fill-current translate-x-0.5" />
      </span>
    </div>
    <div className="p-3">
      <h4 className="font-display font-bold text-sm sm:text-base text-white truncate">{artist}</h4>
      <p className="text-xs text-white/50 truncate mt-0.5">{subtitle}</p>
    </div>
  </button>
);

// Kartu "THIS IS [Artis]": ketuk = buka halaman artis.
const ThisIsCard: React.FC<{
  artist: string;
  photoUrl: string;
  onOpen: () => void;
}> = ({ artist, photoUrl, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className="group snap-start shrink-0 w-40 sm:w-44 text-left rounded-2xl bg-white/5 border border-white/10 hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98] transition-all cursor-pointer overflow-hidden"
  >
    <div className="relative aspect-square w-full overflow-hidden bg-neutral-900">
      {photoUrl ? (
        <img
          src={photoUrl}
          alt={artist}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-4xl font-black text-white/40">
          {artist.trim().charAt(0).toUpperCase()}
        </div>
      )}
      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/60 text-[10px] font-black tracking-widest text-white">
        THIS IS
      </span>
      <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-white text-black flex items-center justify-center transition-transform group-hover:scale-110">
        <Play className="w-5 h-5 fill-current translate-x-0.5" />
      </span>
    </div>
    <div className="p-3">
      <h4 className="font-display font-bold text-sm sm:text-base text-white truncate">{artist}</h4>
      <p className="text-xs text-white/50 line-clamp-2 mt-0.5">
        Lagu-lagu esensial, semuanya dalam satu tempat.
      </p>
    </div>
  </button>
);

// Kepala seksi artis: lingkaran foto + baris kecil + nama besar.
// Ketuk = buka halaman artis.
const ArtistSectionHeader: React.FC<{
  eyebrow: string;
  artist: string;
  photoUrl: string;
  onOpen: () => void;
}> = ({ eyebrow, artist, photoUrl, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className="flex items-center gap-3 text-left cursor-pointer group"
  >
    <div className="w-12 h-12 rounded-full overflow-hidden bg-white/10 shrink-0">
      {photoUrl ? (
        <img
          src={photoUrl}
          alt={artist}
          className="w-full h-full object-cover"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-white font-bold text-base uppercase">
          {artist.trim().charAt(0).toUpperCase()}
        </div>
      )}
    </div>
    <div className="min-w-0">
      <p className="text-sm text-white/60">{eyebrow}</p>
      <h3 className="font-display text-2xl font-black text-white truncate group-hover:underline">
        {artist}
      </h3>
    </div>
  </button>
);

// Spotlight artis (3 artis bergantian). Foto diambil dari sampul lagu
// artis itu di katalog — foto asli, bukan stok.
const SPOTLIGHT_ARTISTS: { artist: string; descriptor: string }[] = [
  {
    artist: 'Tenxi',
    descriptor:
      'Pelopor Hipdut asal Sidoarjo — trap modern ketemu kendang koplo. Garam & Madu, Kasih Aba-Aba, mejikuhibiniu.',
  },
  {
    artist: 'Olivia Rodrigo',
    descriptor:
      'Pop-punk & balada galau asal Amerika. drivers license, good 4 u, vampire, deja vu.',
  },
  {
    artist: 'Dongker',
    descriptor:
      'Punk rock Bandung: riff cepat, drum bertempo tinggi, balada perlawanan. Bertaruh Pada Api, Lautan Bunga Warna Merah.',
  },
  {
    artist: 'Marshmello',
    descriptor:
      'DJ & produser EDM bertopeng marshmallow. Alone, Happier, Silence, Friends.',
  },
  {
    artist: 'Rex Orange County',
    descriptor:
      'Indie pop & neo-soul asal Inggris. Sunflower, Best Friend, Pluto Projector, The Shade.',
  },
];

// Dengar Cepat: 6 campuran kurasi. Sampul dari lagu/artis aslinya di
// katalog (coverArtist) atau lagu pembuka playlist-nya (playlistId).
interface QuickPickItem {
  id: string;
  title: string;
  subtitle: string;
  coverArtist?: string;
  actionQuery?: string;
  playlistId?: string;
}

const QUICK_PICKS: QuickPickItem[] = [
  {
    id: 'qp-top-global',
    title: 'Top Global Music',
    subtitle: 'Billboard & Hits Dunia',
    coverArtist: 'Rex Orange County',
    actionQuery: 'Top Global Hits',
  },
  {
    id: 'qp-top-hits',
    title: 'Top Hits Indonesia',
    subtitle: 'Bernadya, Sal Priadi',
    coverArtist: 'Bernadya',
    actionQuery: 'Top Hits Indonesia',
  },
  {
    id: 'qp-shoegaze',
    title: 'Shoegaze',
    subtitle: 'The Milo, Seaside, Sunlotus & more',
    playlistId: SHOEGAZE_INDO_PLAYLIST_ID,
  },
  {
    id: 'qp-tiktok-fyp',
    title: 'Viral TikTok FYP',
    subtitle: 'Sound Paling Ramai 2026',
    coverArtist: 'Tenxi',
    actionQuery: 'Viral TikTok Indonesia',
  },
  {
    id: 'qp-nostalgia',
    title: 'Nostalgia 2000-an',
    subtitle: 'Sheila On 7, Dewa 19',
    coverArtist: 'Sheila On 7',
    actionQuery: 'Sheila On 7',
  },
  {
    id: 'qp-galau',
    title: 'Galau Maksimal',
    subtitle: 'Renungan Larut Malam',
    playlistId: MOOD_CARD_TO_PLAYLIST['mood-galau'],
  },
];

// Sampul kartu Trending: artis wakil tiap seksi, dari katalog.
const TRENDING_COVER_ARTIST: Record<string, string> = {
  'trending-indo': 'Sal Priadi',
  'trending-tiktok': 'Tenxi',
  'trending-indie': 'Hindia',
  'trending-pop': 'Bernadya',
  'trending-rock': 'Dongker',
  'trending-nostalgia': 'Sheila On 7',
  'trending-galau': 'Nadin Amizah',
  'trending-koplo': 'Naykilla',
};

// Label pendek pill mood (playlist-nya dari MOOD_CARD_TO_PLAYLIST).
const MOOD_PILLS: { id: string; label: string }[] = [
  { id: 'mood-santai', label: 'Santai' },
  { id: 'mood-semangat', label: 'Semangat' },
  { id: 'mood-galau', label: 'Galau' },
  { id: 'mood-fokus', label: 'Fokus' },
  { id: 'mood-pesta', label: 'Pesta' },
  { id: 'mood-nostalgia', label: 'Nostalgia' },
  { id: 'mood-perjalanan', label: 'Perjalanan' },
  { id: 'mood-tidur', label: 'Tidur' },
];

// Initial recommendation query pool
// Seimbang Indonesia + internasional (selang-seling), permintaan pengguna:
// jangan Beranda Indonesia semua.
const RECOMMENDATION_QUERIES = [
  'Olivia Rodrigo',
  'Bernadya',
  'Justin Bieber',
  'Tulus',
  'Marshmello',
  'Sal Priadi',
  'Imagine Dragons',
  'Nadin Amizah',
  'Rex Orange County',
  'Dongker',
  'Dua Lipa',
  'Sheila On 7',
  'The Weeknd',
  'Hindia',
  'Billie Eilish',
  'Tenxi',
];
const INTL_RECOMMENDATION_QUERIES = [
  'Olivia Rodrigo',
  'Justin Bieber',
  'Marshmello',
  'Imagine Dragons Believer',
  'Rex Orange County',
];

export const HomePage: React.FC<HomePageProps> = ({
  onSelectTrack,
  currentTrack,
  isPlaying,
  isTrackLiked,
  onToggleLike,
  onNavigateToSearch,
  onOpenActions,
  onNavigateToDJ,
  onNavigateToGuide,
  onOpenPlaylist,
  onStartRadio,
  onOpenArtist,
  allTracks,
  userPlaylists,
  profileUser,
  onOpenOwnProfile,
}) => {
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showApkModal, setShowApkModal] = useState(false);
  const [recommendedTracks, setRecommendedTracks] = useState<Track[]>([]);
  const [isLoadingRecommendations, setIsLoadingRecommendations] = useState(true);
  const [isRefreshingRecs, setIsRefreshingRecs] = useState(false);
  const [activeRecommendationQuery, setActiveRecommendationQuery] = useState('Top Hits Indonesia');
  const [recommendationSubtitle, setRecommendationSubtitle] = useState('Berdasarkan selera musikmu & lagu teratas');

  // Daftar rekomendasi viral format baris (25 lagu). Seed harian: daftar
  // stabil seharian, berganti tiap hari; tombol Acak mengacak ulang.
  const [recListSeed, setRecListSeed] = useState<number>(() => {
    const d = new Date();
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  });
  const recommendedListTracks = useMemo(() => {
    let s = recListSeed || 1;
    const rand = () => {
      s |= 0;
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const arr = [...RECOMMENDED_POOL];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr.slice(0, RECOMMENDED_SHOW_COUNT);
  }, [recListSeed]);

  const [homeFilter, setHomeFilter] = useState<HomeFilter>('semua');
  // Rilis terbaru dari artis yang diikuti.
  const [latestReleases, setLatestReleases] = useState<Track[]>([]);
  // Artis yang diikuti (tombol Ikuti di halaman artis): tampil sebagai
  // seksi sendiri dan jadi prioritas rekomendasi Beranda.
  const [followedArtists, setFollowedArtists] = useState<string[]>(() =>
    getFollowedArtists()
  );
  useEffect(() => {
    const onChange = () => setFollowedArtists(getFollowedArtists());
    window.addEventListener(FOLLOWED_ARTISTS_EVENT, onChange);
    return () => window.removeEventListener(FOLLOWED_ARTISTS_EVENT, onChange);
  }, []);
  const catalog = useMemo(
    () => (allTracks && allTracks.length > 0 ? allTracks : BUILT_IN_TRACKS),
    [allTracks]
  );
  const showSection = (tag: HomeFilter) => homeFilter === 'semua' || homeFilter === tag;

  // Sampul playlist = sampul lagu pertamanya yang punya sampul.
  const trackLookup = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of [...catalog, ...MOOD_TRACKS, ...GENRE_TRACKS, ...SHOEGAZE_INDO_TRACKS]) {
      if (!map.has(t.id)) map.set(t.id, t);
    }
    return map;
  }, [catalog]);

  const playlistCover = (playlistId?: string): string => {
    if (!playlistId) return '';
    const pl = [...MOOD_PLAYLISTS, ...GENRE_PLAYLISTS, SHOEGAZE_INDO_PLAYLIST].find(
      (p) => p.id === playlistId
    );
    if (!pl) return '';
    for (const id of pl.trackIds) {
      const t = trackLookup.get(id);
      if (t?.coverUrl) return t.coverUrl;
    }
    return '';
  };

  // v117 — sampul kolase playlist pengguna: sampai 4 sampul lagu
  // pertamanya yang berbeda (seperti kartu di Koleksi).
  const userPlaylistCovers = (pl: Playlist): string[] => {
    const covers: string[] = [];
    for (const id of pl.trackIds) {
      const cover = trackLookup.get(id)?.coverUrl;
      if (cover && !covers.includes(cover)) covers.push(cover);
      if (covers.length >= 4) break;
    }
    return covers;
  };

  // Dengar Lagi: riwayat putar terakhir dari penyimpanan lokal; kalau
  // belum ada riwayat, pakai pool rekomendasi viral.
  const [recentTracks, setRecentTracks] = useState<Track[]>([]);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('mallsound_recently_played');
      if (saved) {
        const history: Track[] = JSON.parse(saved);
        if (Array.isArray(history)) {
          const seen = new Set<string>();
          const deduped = history.filter((t) => {
            if (!t || !t.id || seen.has(t.id)) return false;
            seen.add(t.id);
            return true;
          });
          setRecentTracks(deduped.slice(0, 12));
        }
      }
    } catch (err) {
      console.warn('Gagal membaca riwayat putar:', err);
    }
  }, []);
  const listenAgainTracks = recentTracks.length > 0 ? recentTracks : recommendedListTracks.slice(0, 12);

  // Foto artis anchor yang tidak ada di katalog lokal (mis. Olivia
  // Rodrigo): ambil sampul lagu aslinya dari iTunes, cache bersama
  // halaman Cari. Tanpa ini kartunya kosong huruf saja.
  const [remoteArtistPhotos, setRemoteArtistPhotos] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('mallsound_artist_photos') || '{}');
    } catch {
      return {};
    }
  });
  useEffect(() => {
    const anchors = ['Dongker', 'Tenxi', 'Sheila On 7', 'Olivia Rodrigo'];
    const missing = anchors.filter(
      (name) => !artistPhotoOf(catalog, name) && !remoteArtistPhotos[name]
    );
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const found: Record<string, string> = {};
      await Promise.all(
        missing.map(async (name) => {
          try {
            const res = await fetch(
              `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&country=ID&media=music&entity=song&limit=5`
            );
            const data = await res.json();
            const hit = (data?.results || []).find(
              (r: { artistName?: string }) =>
                (r.artistName || '').toLowerCase() === name.toLowerCase()
            ) || data?.results?.[0];
            const art = hit?.artworkUrl100 as string | undefined;
            if (art) found[name] = art.replace(/\d+x\d+bb/, '600x600bb');
          } catch {}
        })
      );
      if (cancelled || Object.keys(found).length === 0) return;
      setRemoteArtistPhotos((prev) => {
        const next = { ...prev, ...found };
        try {
          localStorage.setItem('mallsound_artist_photos', JSON.stringify(next));
        } catch {}
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog]);

  // Data seksi artis: anchor + foto + artis mirip (dari katalog,
  // foto jatuh ke sampul iTunes bila katalog tidak punya).
  const spotifySections = useMemo(() => {
    const build = (anchor: string, similarCount: number) => {
      const tracks = artistTracksOf(catalog, anchor);
      return {
        anchor,
        tracks,
        photo:
          tracks.find((t) => t.coverUrl)?.coverUrl ??
          remoteArtistPhotos[anchor] ??
          '',
        similar: similarArtistsOf(catalog, anchor, similarCount),
      };
    };
    return {
      dongker: build('Dongker', 4),
      tenxi: build('Tenxi', 4),
      sheila: build('Sheila On 7', 4),
      olivia: build('Olivia Rodrigo', 4),
    };
  }, [catalog, remoteArtistPhotos]);

  // Mulai radio artis: lagu teratas artis itu sebagai seed.
  const startArtistRadio = (artistName: string) => {
    const tracks = artistTracksOf(catalog, artistName);
    const seed = tracks[0];
    if (!seed) {
      void playArtistNow(artistName);
      return;
    }
    if (onStartRadio) onStartRadio(seed);
    else onSelectTrack(seed, tracks);
  };

  // Buka halaman artis kalau artis itu punya lagu di katalog; kalau
  // tidak, jatuh ke pencarian supaya halamannya tidak kosong.
  const openArtistPage = (artistName: string, fallbackQuery?: string) => {
    if (artistTracksOf(catalog, artistName).length > 0 && onOpenArtist) {
      onOpenArtist(artistName);
    } else {
      onNavigateToSearch(fallbackQuery ?? artistName);
    }
  };

  // Spotlight rotation
  const [activeSlide, setActiveSlide] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const slideTimerRef = useRef<number | null>(null);

  const greeting = getGreeting();

  // Putar lagu artis langsung; jatuh ke pencarian kalau katalog kosong.
  const playArtistNow = async (query: string) => {
    try {
      const res = await searchCatalogWithMeta(query, 6);
      const tracks = res.tracks || [];
      if (tracks.length > 0) {
        onSelectTrack(tracks[0], tracks);
        return;
      }
    } catch (err) {
      console.error('Gagal memutar langsung, buka pencarian:', err);
    }
    onNavigateToSearch(query);
  };

  // Auto-rotate spotlight every 6.5 seconds
  useEffect(() => {
    if (isHovered) return;
    slideTimerRef.current = window.setInterval(() => {
      const appFlag = (window as unknown as { __mallsoundAppVisible?: boolean }).__mallsoundAppVisible;
      if (document.hidden || appFlag === false) return;
      setActiveSlide((prev) => (prev + 1) % SPOTLIGHT_ARTISTS.length);
    }, 6500);

    return () => {
      if (slideTimerRef.current) clearInterval(slideTimerRef.current);
    };
  }, [isHovered]);

  // Load diverse, history-aware recommendations (never just one artist)
  const loadDiverseRecommendations = async () => {
    setIsLoadingRecommendations(true);
    setIsRefreshingRecs(true);

    try {
      let topArtists: string[] = [];
      try {
        const saved = localStorage.getItem('mallsound_recently_played');
        if (saved) {
          const historyTracks: Track[] = JSON.parse(saved);
          if (Array.isArray(historyTracks) && historyTracks.length > 0) {
            const counts = new Map<string, number>();
            for (const t of historyTracks) {
              if (!t.artist) continue;
              const primary = t.artist.split(/[&,x\/+]/)[0].trim();
              if (primary && primary.length > 1) {
                counts.set(primary, (counts.get(primary) || 0) + 1);
              }
            }
            topArtists = Array.from(counts.entries())
              .sort((a, b) => b[1] - a[1])
              .map(([a]) => a);
          }
        }
      } catch (err) {
        console.warn('Failed to parse listening history:', err);
      }

      const followed = getFollowedArtists();
      const queryList: string[] = [];
      if (followed.length > 0) {
        // Rekomendasi disesuaikan dengan artis yang diikuti, tetap
        // dicampur internasional biar Beranda tidak Indonesia semua.
        queryList.push(followed[0], INTL_RECOMMENDATION_QUERIES[0]);
        if (followed[1]) queryList.push(followed[1]);
        queryList.push(INTL_RECOMMENDATION_QUERIES[1]);
        if (followed[2]) queryList.push(followed[2]);
        queryList.push(INTL_RECOMMENDATION_QUERIES[2]);
        setRecommendationSubtitle(
          `Karena kamu mengikuti ${followed.slice(0, 3).join(', ')}`
        );
      } else if (topArtists.length >= 2) {
        queryList.push(topArtists[0], 'Olivia Rodrigo', topArtists[1], 'Marshmello');
        const candidatePool = RECOMMENDATION_QUERIES.filter((q) => !topArtists.includes(q));
        const extra = candidatePool[Math.floor(Math.random() * candidatePool.length)] || 'Indie Indonesia Senja';
        queryList.push(extra);
        setRecommendationSubtitle(`Dirancang dari favoritmu (${topArtists[0]}, ${topArtists[1]}) & hits segar`);
      } else if (topArtists.length === 1) {
        queryList.push(topArtists[0], 'Justin Bieber', 'Top Hits Indonesia', 'Imagine Dragons Believer');
        const extra = RECOMMENDATION_QUERIES.filter((q) => q !== topArtists[0])[Math.floor(Math.random() * 4)] || 'Pop Rock 2000 Indonesia';
        queryList.push(extra);
        setRecommendationSubtitle(`Dipilih untukmu berdasarkan ${topArtists[0]} & tren terkini`);
      } else {
        queryList.push('Olivia Rodrigo', 'Top Hits Indonesia', 'Marshmello', 'Bernadya', 'Imagine Dragons Believer', 'Sal Priadi');
        setRecommendationSubtitle('Koleksi spesial beragam artis pilihan penikmat musik');
      }

      setActiveRecommendationQuery(queryList[0] || 'Top Hits Indonesia');

      const streamResults = await Promise.all(
        queryList.map((q) =>
          searchCatalogWithMeta(q, 6).catch(() => ({ tracks: [] as Track[] }))
        )
      );

      const seenPrimaryArtists = new Set<string>();
      const seenTrackIds = new Set<string>();
      const diverseList: Track[] = [];

      const maxLen = Math.max(...streamResults.map((r) => r.tracks.length), 0);
      for (let round = 0; round < maxLen; round++) {
        for (const res of streamResults) {
          const t = res.tracks[round];
          if (!t) continue;
          if (seenTrackIds.has(t.id)) continue;

          const primary = (t.artist || '')
            .toLowerCase()
            .split(/[&,x\/+]/)[0]
            .trim();

          if (primary && !seenPrimaryArtists.has(primary)) {
            seenPrimaryArtists.add(primary);
            seenTrackIds.add(t.id);
            diverseList.push(t);
          }

          if (diverseList.length >= 6) break;
        }
        if (diverseList.length >= 6) break;
      }

      if (diverseList.length < 6) {
        for (const res of streamResults) {
          for (const t of res.tracks) {
            if (!seenTrackIds.has(t.id)) {
              seenTrackIds.add(t.id);
              diverseList.push(t);
            }
            if (diverseList.length >= 6) break;
          }
          if (diverseList.length >= 6) break;
        }
      }

      if (diverseList.length > 0) {
        setRecommendedTracks(diverseList.slice(0, 6));
      }
    } catch (err) {
      console.error('Gagal memuat rekomendasi musik beragam:', err);
    } finally {
      setIsLoadingRecommendations(false);
      setIsRefreshingRecs(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (followedArtists.length === 0) {
      setLatestReleases([]);
      return;
    }
    Promise.all(
      followedArtists.slice(0, 6).map((name) =>
        fetchArtistDiscography(name)
          .then((r) => r.tracks)
          .catch(() => [] as Track[])
      )
    ).then((lists) => {
      if (cancelled) return;
      const seen = new Set<string>();
      const all = lists
        .flat()
        .filter((t) => {
          const key = `${t.title.toLowerCase()}|${t.artist.toLowerCase()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort((a, b) => {
          const da = a.releaseDate ? Date.parse(a.releaseDate) : (a.releaseYear || 0) * 1e10;
          const db = b.releaseDate ? Date.parse(b.releaseDate) : (b.releaseYear || 0) * 1e10;
          return db - da;
        })
        .slice(0, 12);
      setLatestReleases(all);
    });
    return () => {
      cancelled = true;
    };
  }, [followedArtists.join('|')]);

  useEffect(() => {
    loadDiverseRecommendations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followedArtists.join('|')]);

  const indonesianArtists = GLOBAL_ARTISTS.filter(
    (artist: ArtistItem) =>
      artist.isIndonesian ||
      artist.category === 'Legenda & Band' ||
      artist.category === 'Indie & Senja' ||
      artist.category === 'Populer Indonesia'
  ).slice(0, 12);

  const spotlight = SPOTLIGHT_ARTISTS[activeSlide];
  const spotlightPhoto = artistPhotoOf(catalog, spotlight.artist);

  return (
    <div className="min-h-full pb-36 px-4 sm:px-6 pt-3 space-y-9 text-white animate-fade-in max-w-6xl mx-auto w-full">
      {/* =====================================================================
          1. SAPAAN + tombol ikon DJ / Panduan
      ===================================================================== */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          {profileUser && onOpenOwnProfile && (
            <button
              type="button"
              onClick={onOpenOwnProfile}
              className="w-11 h-11 rounded-full overflow-hidden bg-neutral-800 border border-white/20 flex items-center justify-center text-base font-bold text-white shrink-0 cursor-pointer"
              title="Profil kamu"
              aria-label="Buka profil kamu"
            >
              {profileUser.photoURL ? (
                <img src={profileUser.photoURL} alt="" className="w-full h-full object-cover" />
              ) : (
                (profileUser.displayName || profileUser.email || '?')
                  .trim()
                  .charAt(0)
                  .toUpperCase()
              )}
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-4xl font-black text-white tracking-tight truncate">
              {greeting}
            </h1>
            {profileUser && (
              <p className="text-xs text-white/50 truncate">
                {profileUser.displayName || profileUser.email}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowApkModal(true)}
            className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
            aria-label="Unduh APK MallSound"
            title="Unduh APK"
          >
            <Smartphone className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setShowGuideModal(true)}
            className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
            aria-label="Panduan putar latar belakang"
            title="Panduan"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* =====================================================================
          2. PILL FILTER — Semua / Musik / Playlist / Artis / Radio.
          Pill aktif putih; ketuk pill menyaring seksi yang tampil.
      ===================================================================== */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar -mt-4">
        {HOME_FILTERS.map((f) => {
          const isActive = homeFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setHomeFilter(f.id)}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'bg-white text-black'
                  : 'bg-white/[0.08] hover:bg-white/[0.14] text-white/80 hover:text-white'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          3. DENGAR CEPAT — 6 campuran kurasi, sampul asli dari katalog.
          Ketuk kartu playlist = buka daftar lagunya; kartu pencarian =
          buka hasil pencarian (perilaku lama dipertahankan).
      ===================================================================== */}
      <section className={showSection('playlist') ? '' : 'hidden'}>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
          {QUICK_PICKS.map((item) => {
            const cover = item.playlistId
              ? playlistCover(item.playlistId)
              : artistPhotoOf(catalog, item.coverArtist ?? '');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.playlistId && onOpenPlaylist) {
                    onOpenPlaylist(item.playlistId);
                  } else if (item.actionQuery) {
                    onNavigateToSearch(item.actionQuery);
                  }
                }}
                className="group flex items-stretch text-left rounded-2xl bg-white/5 border border-white/10 hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98] transition-all cursor-pointer overflow-hidden"
              >
                <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] shrink-0 bg-neutral-900">
                  <ResilientCoverImage
                    src={cover}
                    alt={item.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex flex-col justify-center px-3 py-2">
                  <h4 className="font-display font-bold text-[13px] sm:text-sm text-white leading-snug line-clamp-2">
                    {item.title}
                  </h4>
                  <p className="text-[11px] text-white/50 truncate mt-0.5">{item.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          4. PILL MOOD — ketuk = buka playlist mood kurasi.
      ===================================================================== */}
      <section className={showSection('playlist') ? '-mt-6' : 'hidden'}>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {MOOD_PILLS.map((mood) => (
            <button
              key={mood.id}
              type="button"
              onClick={() => {
                const playlistId = MOOD_CARD_TO_PLAYLIST[mood.id];
                if (playlistId && onOpenPlaylist) onOpenPlaylist(playlistId);
              }}
              className="px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-white/85 hover:text-white text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
            >
              {mood.label}
            </button>
          ))}
        </div>
      </section>

      {/* Artis yang kamu ikuti — ketuk = halaman artisnya. */}
      {followedArtists.length > 0 && (
        <section className={`space-y-4 ${showSection('artis') ? '' : 'hidden'}`}>
          <SectionHeader
            title="Artis yang Kamu Ikuti"
            subtitle="Rekomendasi Beranda menyesuaikan dengan mereka"
          />
          <div className="flex items-start gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
            {followedArtists.map((name) => {
              const photo = artistPhotoOf(catalog, name);
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => openArtistPage(name)}
                  className="group snap-start shrink-0 w-28 sm:w-32 text-center cursor-pointer"
                >
                  <div className="relative aspect-square w-full rounded-full overflow-hidden bg-neutral-900 border border-white/10">
                    {photo ? (
                      <ResilientCoverImage
                        src={photo}
                        alt={name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-3xl font-bold text-white/60">
                        {name.trim().charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <h4 className="mt-2 text-sm font-semibold text-white/90 truncate">
                    {name}
                  </h4>
                  <p className="text-xs text-white/50">Artis</p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Rilis terbaru dari artis yang diikuti. */}
      {latestReleases.length > 0 && (
        <section className={`space-y-4 ${showSection('musik') ? '' : 'hidden'}`}>
          <SectionHeader
            title="Rilis Terbaru"
            subtitle={`Lagu paling baru dari ${followedArtists.slice(0, 3).join(', ')}${followedArtists.length > 3 ? ' & lainnya' : ''}`}
          />
          <div className="flex items-start gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
            {latestReleases.map((track) => {
              const isCurrent = currentTrack?.id === track.id;
              const releaseTime = track.releaseDate
                ? Date.parse(track.releaseDate)
                : NaN;
              const isNew =
                Number.isFinite(releaseTime) &&
                Date.now() - releaseTime < 90 * 24 * 60 * 60 * 1000;
              const dateLabel = Number.isFinite(releaseTime)
                ? new Date(releaseTime).toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : String(track.releaseYear || '');
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onSelectTrack(track, latestReleases)}
                  className="group snap-start shrink-0 w-32 sm:w-36 text-left cursor-pointer"
                >
                  <div className="relative aspect-square w-full rounded-2xl overflow-hidden bg-neutral-900 border border-white/10">
                    <ResilientCoverImage
                      src={track.coverUrl}
                      alt={track.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    {isNew && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-emerald-500 text-black text-[10px] font-black">
                        BARU
                      </span>
                    )}
                    {isCurrent && (
                      <span className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-white text-black flex items-center justify-center">
                        {isPlaying ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current translate-x-0.5" />
                        )}
                      </span>
                    )}
                  </div>
                  <h4 className="mt-2 text-sm font-semibold text-white/90 truncate">
                    {track.title}
                  </h4>
                  <p className="text-xs text-white/50 truncate mt-0.5">
                    {track.artist} • {dateLabel}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          5b. PLAYLIST KAMU — playlist buatan & impor pengguna, langsung
          dari Beranda tanpa mampir Koleksi (permintaan pengguna v117).
          Ketuk kartu = buka detail playlistnya.
      ===================================================================== */}
      {userPlaylists && userPlaylists.length > 0 && (
        <section className={`space-y-4 ${showSection('playlist') ? '' : 'hidden'}`}>
          <SectionHeader
            title="Playlist Kamu"
            subtitle="Playlist buatan & impor kamu — ketuk untuk buka"
          />
          <div className="flex items-start gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
            {userPlaylists.map((pl) => {
              const covers = userPlaylistCovers(pl);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onOpenPlaylist?.(pl.id)}
                  className="group snap-start shrink-0 w-32 sm:w-36 text-left cursor-pointer"
                >
                  <div className="relative aspect-square w-full rounded-2xl overflow-hidden bg-neutral-900 border border-white/10">
                    {covers.length >= 4 ? (
                      <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                        {covers.slice(0, 4).map((cover, i) => (
                          <ResilientCoverImage
                            key={i}
                            src={cover}
                            alt={pl.title}
                            className="w-full h-full object-cover"
                          />
                        ))}
                      </div>
                    ) : covers.length > 0 ? (
                      <ResilientCoverImage
                        src={covers[0]}
                        alt={pl.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-4xl font-black text-white/40">
                        {pl.title.trim().charAt(0).toUpperCase() || 'P'}
                      </div>
                    )}
                  </div>
                  <h4 className="mt-2 text-sm font-semibold text-white/90 truncate">
                    {pl.title}
                  </h4>
                  <p className="text-xs text-white/50 truncate mt-0.5">
                    {pl.trackIds.length} lagu
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          6. SPOTLIGHT ARTIS — satu kartu bersih, 3 artis bergantian,
          foto asli dari katalog. Tanpa lencana berisik / klaim palsu.
      ===================================================================== */}
      <section
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={showSection('artis') ? '' : 'hidden'}
      >
        <div
          key={spotlight.artist}
          className="rounded-3xl bg-white/5 border border-white/10 p-5 sm:p-8 animate-fade-in"
        >
          <div className="flex items-center gap-5 sm:gap-8">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-black tracking-[0.2em] text-white/50 uppercase">
                Spotlight Artis
              </p>
              <h2 className="font-display text-2xl sm:text-4xl font-black tracking-tight text-white mt-2 leading-tight">
                {spotlight.artist}
              </h2>
              <p className="text-sm sm:text-base text-white/65 leading-relaxed mt-2 line-clamp-3 max-w-xl">
                {spotlight.descriptor}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 mt-5">
                <button
                  type="button"
                  onClick={() => playArtistNow(spotlight.artist)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-black font-bold text-sm hover:bg-white/85 active:scale-95 transition-all cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Putar
                </button>
                <button
                  type="button"
                  onClick={() => openArtistPage(spotlight.artist)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-white font-semibold text-sm active:scale-95 transition-all cursor-pointer"
                >
                  Halaman Artis
                </button>
              </div>
            </div>
            <div className="shrink-0 w-32 h-32 sm:w-48 sm:h-48 rounded-3xl overflow-hidden bg-neutral-900 border border-white/10">
              {spotlightPhoto ? (
                <img
                  src={spotlightPhoto}
                  alt={spotlight.artist}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-5xl font-black text-white/40">
                  {spotlight.artist.trim().charAt(0).toUpperCase()}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-6">
            {SPOTLIGHT_ARTISTS.map((s, idx) => (
              <button
                key={s.artist}
                type="button"
                onClick={() => setActiveSlide(idx)}
                aria-label={`Spotlight ${s.artist}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === activeSlide ? 'w-6 bg-white' : 'w-1.5 bg-white/25 hover:bg-white/50'
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          7. LAINNYA SEPERTI DONGKER — kartu radio horizontal.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('radio') ? '' : 'hidden'}`}>
        <ArtistSectionHeader
          eyebrow="Lainnya seperti"
          artist="Dongker"
          photoUrl={spotifySections.dongker.photo}
          onOpen={() => openArtistPage('Dongker')}
        />
        <div className="flex items-stretch gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x">
          <ArtistRadioCard
            artist="Dongker"
            photoUrl={spotifySections.dongker.photo}
            subtitle="Campuran lagu Dongker"
            onPlay={() => startArtistRadio('Dongker')}
          />
          {spotifySections.dongker.similar.map((name) => (
            <ArtistRadioCard
              key={name}
              artist={name}
              photoUrl={artistPhotoOf(catalog, name)}
              subtitle={`Campuran lagu ${name}`}
              onPlay={() => startArtistRadio(name)}
            />
          ))}
        </div>
      </section>

      {/* =====================================================================
          8. LAINNYA SEPERTI TENXI
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('radio') ? '' : 'hidden'}`}>
        <ArtistSectionHeader
          eyebrow="Lainnya seperti"
          artist="Tenxi"
          photoUrl={spotifySections.tenxi.photo}
          onOpen={() => openArtistPage('Tenxi')}
        />
        <div className="flex items-stretch gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x">
          <ArtistRadioCard
            artist="Tenxi"
            photoUrl={spotifySections.tenxi.photo}
            subtitle="Campuran lagu Tenxi"
            onPlay={() => startArtistRadio('Tenxi')}
          />
          {spotifySections.tenxi.similar.map((name) => (
            <ArtistRadioCard
              key={name}
              artist={name}
              photoUrl={artistPhotoOf(catalog, name)}
              subtitle={`Campuran lagu ${name}`}
              onPlay={() => startArtistRadio(name)}
            />
          ))}
        </div>
      </section>

      {/* =====================================================================
          9. UNTUK PENGGEMAR SHEILA ON 7 — THIS IS + radio.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('artis') ? '' : 'hidden'}`}>
        <ArtistSectionHeader
          eyebrow="Untuk penggemar"
          artist="Sheila On 7"
          photoUrl={spotifySections.sheila.photo}
          onOpen={() => openArtistPage('Sheila On 7')}
        />
        <div className="flex items-stretch gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x">
          <ThisIsCard
            artist="Sheila On 7"
            photoUrl={spotifySections.sheila.photo}
            onOpen={() => openArtistPage('Sheila On 7')}
          />
          <ArtistRadioCard
            artist="Sheila On 7"
            photoUrl={spotifySections.sheila.photo}
            subtitle="Campuran lagu Sheila On 7"
            onPlay={() => startArtistRadio('Sheila On 7')}
          />
          {spotifySections.sheila.similar.map((name) => (
            <ArtistRadioCard
              key={name}
              artist={name}
              photoUrl={artistPhotoOf(catalog, name)}
              subtitle={`Campuran lagu ${name}`}
              onPlay={() => startArtistRadio(name)}
            />
          ))}
        </div>
      </section>

      {/* =====================================================================
          10. UNTUK PENGGEMAR OLIVIA RODRIGO — THIS IS + radio.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('artis') ? '' : 'hidden'}`}>
        <ArtistSectionHeader
          eyebrow="Untuk penggemar"
          artist="Olivia Rodrigo"
          photoUrl={spotifySections.olivia.photo}
          onOpen={() => openArtistPage('Olivia Rodrigo')}
        />
        <div className="flex items-stretch gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x">
          <ThisIsCard
            artist="Olivia Rodrigo"
            photoUrl={spotifySections.olivia.photo}
            onOpen={() => openArtistPage('Olivia Rodrigo')}
          />
          <ArtistRadioCard
            artist="Olivia Rodrigo"
            photoUrl={spotifySections.olivia.photo}
            subtitle="Campuran lagu Olivia Rodrigo"
            onPlay={() => startArtistRadio('Olivia Rodrigo')}
          />
          {spotifySections.olivia.similar.map((name) => (
            <ArtistRadioCard
              key={name}
              artist={name}
              photoUrl={artistPhotoOf(catalog, name)}
              subtitle={`Campuran lagu ${name}`}
              onPlay={() => startArtistRadio(name)}
            />
          ))}
        </div>
      </section>

      {/* =====================================================================
          11. TRENDING & VIRAL — kartu sampul asli, ketuk = pencarian.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('musik') ? '' : 'hidden'}`}>
        <SectionHeader
          title="Trending & Viral"
          onSeeAll={() => onNavigateToSearch('Top Hits Indonesia')}
        />
        <div className="flex items-stretch gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x">
          {TRENDING_SECTIONS.map((section, idx) => {
            const cover =
              artistPhotoOf(catalog, TRENDING_COVER_ARTIST[section.id] ?? '') ||
              RECOMMENDED_POOL[idx % RECOMMENDED_POOL.length]?.coverUrl ||
              '';
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => onNavigateToSearch(section.query)}
                className="group snap-start shrink-0 w-56 sm:w-64 text-left rounded-3xl bg-white/5 border border-white/10 hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98] transition-all cursor-pointer overflow-hidden"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-neutral-900">
                  <ResilientCoverImage
                    src={cover}
                    alt={section.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <span className="absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-white text-black flex items-center justify-center transition-transform group-hover:scale-110">
                    <Play className="w-5 h-5 fill-current translate-x-0.5" />
                  </span>
                </div>
                <div className="p-4">
                  <h3 className="font-display font-bold text-base text-white truncate">
                    {section.title}
                  </h3>
                  <p className="text-xs text-white/50 line-clamp-2 mt-1">{section.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          12. REKOMENDASI UNTUKMU — 6 kartu lagu, sampul asli.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('musik') ? '' : 'hidden'}`}>
        <SectionHeader
          title="Rekomendasi untukmu"
          subtitle={recommendationSubtitle}
          onSeeAll={() => onNavigateToSearch(activeRecommendationQuery)}
          action={
            <button
              type="button"
              onClick={() => loadDiverseRecommendations()}
              disabled={isRefreshingRecs}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 text-xs font-semibold text-white/70 hover:text-white transition-all cursor-pointer disabled:opacity-50"
              title="Acak rekomendasi baru"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingRecs ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Acak</span>
            </button>
          }
        />

        {isLoadingRecommendations ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={`rec-skeleton-${idx}`}
                className="bg-white/5 border border-white/10 rounded-2xl p-3 space-y-3 animate-pulse"
              >
                <div className="aspect-square w-full rounded-xl bg-white/10" />
                <div className="h-4 bg-white/10 rounded-md w-3/4" />
                <div className="h-3 bg-white/5 rounded-md w-1/2" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
            {recommendedTracks.map((track) => {
              const isCurrent = currentTrack?.id === track.id;
              const isCurrentlyPlaying = isCurrent && isPlaying;
              const liked = isTrackLiked(track.id);

              return (
                <div
                  key={track.id}
                  onClick={() => onSelectTrack(track, recommendedTracks)}
                  className={`group relative bg-white/[0.04] hover:bg-white/[0.08] border rounded-2xl p-3 transition-all duration-200 cursor-pointer ${
                    isCurrent
                      ? 'border-white/40'
                      : 'border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-neutral-900">
                    <ResilientCoverImage
                      src={track.coverUrl}
                      alt={track.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div
                      className={`absolute inset-0 bg-black/40 flex items-center justify-center transition-opacity duration-200 ${
                        isCurrentlyPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-full bg-white text-black flex items-center justify-center">
                        {isCurrentlyPlaying ? (
                          <Pause className="w-5 h-5 fill-current" />
                        ) : (
                          <Play className="w-5 h-5 fill-current translate-x-0.5" />
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => onToggleLike(track, e)}
                      className={`absolute top-2 right-2 p-1.5 rounded-full transition-all cursor-pointer ${
                        liked
                          ? 'bg-rose-500 text-white'
                          : 'bg-black/50 text-white/80 opacity-0 group-hover:opacity-100 hover:text-rose-400 hover:bg-black/70'
                      }`}
                      title={liked ? 'Hapus dari Favorit' : 'Sukai lagu ini'}
                    >
                      <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                    </button>
                    <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/70 text-[10px] font-mono text-white/90">
                      {formatDuration(track.durationSec)}
                    </div>
                  </div>

                  <div className="mt-3 flex items-start justify-between gap-1.5">
                    <div className="min-w-0 flex-1">
                      <h4
                        className="font-semibold text-sm text-white truncate leading-snug"
                        title={track.title}
                      >
                        {track.title}
                      </h4>
                      <p className="text-xs text-white/55 truncate mt-0.5" title={track.artist}>
                        {track.artist}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenActions?.(track, e);
                      }}
                      className="p-1 rounded-full text-white/40 hover:text-white hover:bg-white/10 shrink-0 transition-colors cursor-pointer"
                      title="Menu opsi lagu"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* =====================================================================
          13. REKOMENDASI VIRAL — daftar baris 25 lagu, diacak tiap hari.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('musik') ? '' : 'hidden'}`}>
        <SectionHeader
          title="Rekomendasi viral"
          subtitle={`${RECOMMENDED_SHOW_COUNT} lagu viral, diacak tiap hari — ketuk untuk memutar`}
          onSeeAll={() => onNavigateToSearch('Top Hits Indonesia')}
          action={
            <button
              type="button"
              onClick={() => setRecListSeed(Math.floor(Math.random() * 1000000000) + 1)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 text-xs font-semibold text-white/70 hover:text-white transition-all cursor-pointer"
              title="Acak daftar rekomendasi baru"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Acak</span>
            </button>
          }
        />

        <div className="space-y-1">
          {recommendedListTracks.map((track, idx) => {
            const isCurrent = currentTrack?.id === track.id;
            const isCurrentlyPlaying = isCurrent && isPlaying;
            const liked = isTrackLiked(track.id);
            return (
              <div
                key={`${track.id}-${idx}`}
                onClick={() => onSelectTrack(track, recommendedListTracks)}
                className={`group relative flex items-center justify-between gap-2 p-2.5 sm:p-3 rounded-2xl cursor-pointer transition-colors border ${
                  isCurrent
                    ? 'bg-white/10 border-white/15'
                    : 'bg-transparent hover:bg-white/[0.06] border-transparent'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-5 sm:w-6 text-center font-mono text-xs text-white/40 shrink-0">
                    {isCurrentlyPlaying ? (
                      <div className="flex items-end gap-0.5 justify-center h-4">
                        <span className="w-0.5 bg-white rounded-full animate-bounce h-3" />
                        <span className="w-0.5 bg-white rounded-full animate-bounce h-4 [animation-delay:0.15s]" />
                        <span className="w-0.5 bg-white rounded-full animate-bounce h-2 [animation-delay:0.3s]" />
                      </div>
                    ) : (
                      <span>{idx + 1}</span>
                    )}
                  </div>

                  <div className="relative w-11 h-11 sm:w-12 sm:h-12 rounded-lg overflow-hidden shrink-0 bg-neutral-900 border border-white/10">
                    <ResilientCoverImage
                      src={track.coverUrl}
                      alt={track.title}
                      className="w-full h-full object-cover"
                    />
                    {isCurrent && (
                      <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                        {isPlaying ? (
                          <Pause className="w-4 h-4 text-white fill-current" />
                        ) : (
                          <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-semibold text-white truncate">{track.title}</h4>
                    <p className="text-xs text-white/55 truncate mt-0.5">{track.artist}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                  <span className="text-[11px] font-mono text-white/40 hidden sm:inline">
                    {formatDuration(track.durationSec)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => onToggleLike(track, e)}
                    className={`p-2 rounded-full transition-colors cursor-pointer ${
                      liked ? 'text-rose-500' : 'text-white/40 hover:text-rose-400 hover:bg-white/10'
                    }`}
                    title={liked ? 'Hapus dari Favorit' : 'Sukai lagu ini'}
                  >
                    <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenActions?.(track, e);
                    }}
                    className="p-2 rounded-full text-white/40 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    title="Menu opsi lagu"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          14. JELAJAHI GENRE — ubin sampul asli dari playlist kurasi.
          Ketuk = buka playlist genre/mood-nya.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('playlist') ? '' : 'hidden'}`}>
        <SectionHeader title="Jelajahi genre" onSeeAll={() => onNavigateToSearch()} />
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
          {GENRE_MOOD_CARDS.map((card) => {
            const playlistId = MOOD_CARD_TO_PLAYLIST[card.id] || GENRE_CARD_TO_PLAYLIST[card.id];
            const cover = playlistCover(playlistId);
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  if (playlistId && onOpenPlaylist) {
                    onOpenPlaylist(playlistId);
                  } else {
                    onNavigateToSearch(card.query);
                  }
                }}
                className="group text-left rounded-2xl bg-white/5 border border-white/10 hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98] transition-all cursor-pointer overflow-hidden"
              >
                <div className="aspect-square w-full overflow-hidden bg-neutral-900">
                  <ResilientCoverImage
                    src={cover}
                    alt={card.label}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
                <div className="p-3">
                  <span className="font-display font-bold text-xs sm:text-sm text-white leading-tight line-clamp-2">
                    {card.label}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          15. ARTIS POPULER INDONESIA — lingkaran foto + nama.
      ===================================================================== */}
      <section className={`space-y-4 ${showSection('artis') ? '' : 'hidden'}`}>
        <SectionHeader
          title="Artis populer Indonesia"
          onSeeAll={() => onNavigateToSearch('Artis Indonesia')}
        />
        <div className="flex items-start gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
          {indonesianArtists.map((artist: ArtistItem) => {
            const photo = artistPhotoOf(catalog, artist.name);
            return (
              <button
                key={artist.id}
                type="button"
                onClick={() => openArtistPage(artist.name, artist.query || artist.name)}
                className="group snap-start shrink-0 w-24 text-center cursor-pointer"
              >
                <div className="w-24 h-24 rounded-full overflow-hidden bg-white/10 border border-white/10 mx-auto">
                  {photo ? (
                    <img
                      src={photo}
                      alt={artist.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white font-bold text-lg uppercase">
                      {artist.name.slice(0, 2)}
                    </div>
                  )}
                </div>
                <h4 className="mt-2 text-sm font-semibold text-white truncate">{artist.name}</h4>
                <p className="text-xs text-white/50 truncate mt-0.5">
                  {artist.subtitle || artist.category}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          MODAL PANDUAN & TIPS PUTAR LATAR BELAKANG
      ===================================================================== */}
      {showApkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-fade-in">
          <div className="relative w-full max-w-lg rounded-3xl bg-neutral-900 border border-white/10 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto scrollbar-thin">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/5 text-white/80 border border-white/10">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-white font-display">
                    Aplikasi Android MallSound
                  </h3>
                  <p className="text-xs text-white/50">
                    Musik tetap bunyi di latar belakang, tanpa ekstensi
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowApkModal(false)}
                className="p-2 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
                aria-label="Tutup unduh APK"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-white/85 leading-relaxed">
                Pasang APK MallSound di HP Android kamu. Lagu tetap berputar saat layar terkunci, ganti lagu otomatis, dan ada kontrol di notifikasi.
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">3 Langkah Mudah:</p>
                <ol className="space-y-2 text-xs text-white/80">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0">1</span>
                    <span>Ketuk tombol <b>Unduh APK MallSound v1.9.4</b> di bawah.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0">2</span>
                    <span>Buka file yang terunduh, izinkan <b>pasang aplikasi dari sumber ini</b> kalau diminta.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0">3</span>
                    <span>Buka MallSound, izinkan notifikasi, lalu putar lagumu.</span>
                  </li>
                </ol>
              </div>
              <a
                href="/MallSound.apk"
                download
                className="flex items-center justify-center gap-2.5 p-4 rounded-2xl bg-emerald-500 text-black font-bold text-sm hover:bg-emerald-400 transition-colors"
              >
                <Download className="w-5 h-5" />
                <span>Unduh APK MallSound v1.9.4</span>
              </a>
              <p className="text-[11px] text-white/50 text-center">
                Android 6.0 ke atas • sekitar 3,7 MB
              </p>
            </div>
            <div className="flex items-center justify-end pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowApkModal(false)}
                className="px-5 py-2.5 rounded-full bg-white text-black text-sm font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-fade-in">
          <div className="relative w-full max-w-lg rounded-3xl bg-neutral-900 border border-white/10 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto scrollbar-thin">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/5 text-white/80 border border-white/10">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-white font-display">
                    Panduan & Putar di Latar Belakang
                  </h3>
                  <p className="text-xs text-white/50">
                    Tips musik tetap berputar saat layar tertutup
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-2 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
                aria-label="Tutup panduan"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-white/85 leading-relaxed">
                Browser bawaan HP mematikan suara saat layar terkunci. Gunakan <b>Lemur Browser</b> agar musik MallSound terus menyala mulus di latar belakang!
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">3 Langkah Mudah:</p>
                <ol className="space-y-2 text-xs text-white/80">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0">1</span>
                    <span>Unduh <b>Lemur Browser</b> resmi di Google Play Store.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0">2</span>
                    <span>Buka <b>mallz12.my.id</b> melalui Lemur Browser.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-white/10 text-white font-bold text-[10px] flex items-center justify-center shrink-0">3</span>
                    <span>Putar lagumu, lalu minimalkan atau kunci layar HP — musik terus mengalir!</span>
                  </li>
                </ol>
              </div>

              <a
                href="https://play.google.com/store/search?q=lemur+browser&c=apps"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/5 border border-white/10 text-white font-bold text-xs hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <Download className="w-4 h-4" />
                  <span>Download Lemur Browser di Play Store</span>
                </div>
                <ExternalLink className="w-3.5 h-3.5 opacity-80" />
              </a>

              <a
                href="https://chromewebstore.google.com/detail/always-active-window-alwa/ehllkhjndgnlokhomdlhgbineffifcbj"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/5 border border-white/10 text-white font-bold text-xs hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <Download className="w-4 h-4" />
                  <div className="text-left">
                    <p className="font-bold text-white">Pasang Ekstensi Always Active Window</p>
                    <p className="text-[10px] text-white/50 font-normal">Bikin tab Lemur selalu aktif &bull; dari Chrome Web Store</p>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 opacity-80" />
              </a>

              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1.5 text-xs text-white/75">
                <p className="font-semibold text-white">Tips Pintasan ke Layar Utama:</p>
                <p className="text-[11px] leading-relaxed">
                  Jika tidak ingin mengunduh APK, kamu juga bisa ketuk <b>Menu Titik Tiga (⋮)</b> di browser &gt; pilih <b>&quot;Tambahkan ke Layar Utama&quot;</b>.
                </p>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-white/10">
              {onNavigateToGuide && (
                <button
                  type="button"
                  onClick={() => {
                    setShowGuideModal(false);
                    onNavigateToGuide();
                  }}
                  className="text-xs text-white/70 hover:text-white font-semibold cursor-pointer"
                >
                  Buka Menu Pengaturan Lengkap →
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="ml-auto px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-white/85 transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
