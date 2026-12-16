import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  X,
  Play,
  Pause,
  Heart,
  Clock,
  Sparkles,
  Music2,
  TrendingUp,
  Flame,
  Radio,
  Compass,
  Disc3,
  Loader2,
  AlertCircle,
  Volume2,
  MoreVertical,
  BadgeCheck,
  Check,
  Plus,
} from 'lucide-react';
import { Track } from '../types/music';
import { MOOD_CARDS, GENRE_CARDS, GenreMoodCard } from '../data/genres';
import { MOOD_CARD_TO_PLAYLIST, MOOD_PLAYLISTS } from '../data/moodPlaylists';
import { GENRE_CARD_TO_PLAYLIST, GENRE_PLAYLISTS } from '../data/genrePlaylists';
import { GLOBAL_ARTISTS, ARTIST_CATEGORIES, ArtistItem } from '../data/artists';
import { searchCatalogWithMeta } from '../services/musicApi';
// Audius search (v52): merged below the catalog results, marked "Audius".
// Audius tracks play through AudiusPlayer (<audio>) and CAN start while
// the tab is hidden — unlike the YouTube catalog tracks.
import { searchAudiusTracks } from '../services/players/audiusApi';
import {
  FOLLOWED_ARTISTS_EVENT,
  getFollowedArtists,
  toggleFollowArtist,
} from '../services/followedArtists';

export interface SearchPageProps {
  onSelectTrack: (track: Track, contextTracks?: Track[]) => void;
  currentTrack: Track;
  isPlaying: boolean;
  isTrackLiked: (trackId: string) => boolean;
  onToggleLike: (track: Track, e?: React.MouseEvent) => void;
  onOpenActions?: (track: Track, e?: React.MouseEvent) => void;
  initialQuery?: string;
  onOpenPlaylist?: (playlistId: string) => void;
  onOpenArtist?: (artistName: string) => void;
}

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
      <div
        className={`bg-neutral-900 flex items-center justify-center text-white/50 ${className}`}
      >
        <Music2 className="w-5 h-5 opacity-60" />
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

// Warna tile jelajah: solid, gelap, tenang — tanpa gradasi dan emoji.
const TILE_COLORS = [
  '#3f2d20', '#1e2a4a', '#4a1f24', '#2b2340',
  '#40243a', '#1c2b33', '#24382c', '#17323b',
  '#3a2430', '#33270f', '#1f2d2a', '#2a1f3d',
];

// Formats duration in seconds to MM:SS string
function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SearchPage: React.FC<SearchPageProps> = ({
  onSelectTrack,
  currentTrack,
  isPlaying,
  isTrackLiked,
  onToggleLike,
  onOpenActions,
  initialQuery = '',
  onOpenPlaylist,
  onOpenArtist,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [correctedQuery, setCorrectedQuery] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');

  const debounceTimerRef = useRef<number | null>(null);

  // Sync initialQuery if it changes externally
  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      setDebouncedQuery(initialQuery);
    }
  }, [initialQuery]);

  // Debounced search handler (300ms)
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setQuery(val);

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      setDebouncedQuery(val.trim());
    }, 300);
  };

  // Clear search bar
  const handleClear = () => {
    setQuery('');
    setDebouncedQuery('');
    setSearchResults([]);
    setCorrectedQuery(null);
  };

  // Perform music catalog search when debouncedQuery changes
  useEffect(() => {
    let isCancelled = false;

    if (!debouncedQuery) {
      setSearchResults([]);
      setCorrectedQuery(null);
      setIsLoading(false);
      return;
    }

    async function executeSearch() {
      setIsLoading(true);
      try {
        const { tracks, correctedQuery: suggestedCorrection } = await searchCatalogWithMeta(
          debouncedQuery,
          36
        );

        // Audius results (v52): appended after the catalog, so the YouTube
        // catalog keeps its order. Failures return [] and change nothing.
        // v79 — saring relevansi: katalog Audius hampir tidak punya pop
        // Indonesia, jadi pencariannya mengembalikan 8 lagu yang tidak
        // nyambung dengan query (mis. genre Rock/K-Pop). Hanya tempel
        // lagu Audius yang judul/artisnya mengandung kata kunci query.
        let audiusTracks: Track[] = [];
        try {
          const queryWords = debouncedQuery
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((w) => w.length >= 3);
          const allAudius = await searchAudiusTracks(debouncedQuery, 8);
          audiusTracks = allAudius.filter((t) => {
            const hay = `${t.title} ${t.artist}`.toLowerCase();
            return queryWords.some((w) => hay.includes(w));
          });
        } catch {
          audiusTracks = [];
        }

        if (!isCancelled) {
          const seen = new Set(tracks.map((t) => t.id));
          const merged = [
            ...tracks,
            ...audiusTracks.filter((t) => !seen.has(t.id)),
          ];
          setSearchResults(merged);
          setCorrectedQuery(suggestedCorrection);
        }
      } catch (err) {
        console.error('Pencarian musik gagal:', err);
        if (!isCancelled) {
          setSearchResults([]);
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    executeSearch();

    return () => {
      isCancelled = true;
    };
  }, [debouncedQuery]);

  // Click handler for category pills or quick exploration cards
  const handleQuickSelect = (newQuery: string) => {
    setQuery(newQuery);
    setDebouncedQuery(newQuery);
  };

  // Filter artists based on selected category pill
  const filteredArtists = GLOBAL_ARTISTS.filter((artist: ArtistItem) => {
    if (selectedCategory === 'Semua') return true;
    if (selectedCategory === 'Populer Indonesia') {
      return (
        artist.isIndonesian ||
        artist.category === 'Populer Indonesia' ||
        artist.category === 'Legenda & Band' ||
        artist.category === 'Indie & Senja'
      );
    }
    return artist.category === selectedCategory;
  });

  const [followedArtists, setFollowedArtists] = useState<string[]>(() =>
    getFollowedArtists()
  );

  // Foto artis asli dari katalog (sampul lagu teratasnya), bukan huruf.
  const [artistPhotos, setArtistPhotos] = useState<Record<string, string>>(
    () => {
      try {
        return JSON.parse(
          localStorage.getItem('mallsound_artist_photos') || '{}'
        );
      } catch {
        return {};
      }
    }
  );
  useEffect(() => {
    const missing = filteredArtists
      .map((a) => a.name)
      .filter((name) => !artistPhotos[name]);
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const found: Record<string, string> = {};
      for (let i = 0; i < missing.length; i += 12) {
        if (cancelled) return;
        await Promise.all(
          missing.slice(i, i + 12).map(async (name) => {
          try {
            const res = await fetch(
              `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&country=ID&media=music&entity=song&limit=1`
            );
            const data = await res.json();
            const art = data?.results?.[0]?.artworkUrl100 as
              | string
              | undefined;
            if (art) found[name] = art.replace(/\d+x\d+bb/, '400x400bb');
            } catch {}
          })
        );
      }
      if (cancelled || Object.keys(found).length === 0) return;
      setArtistPhotos((prev) => {
        const next = { ...prev, ...found };
        try {
          localStorage.setItem(
            'mallsound_artist_photos',
            JSON.stringify(next)
          );
        } catch {}
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategory]);
  useEffect(() => {
    const onChange = () => setFollowedArtists(getFollowedArtists());
    window.addEventListener(FOLLOWED_ARTISTS_EVENT, onChange);
    return () => window.removeEventListener(FOLLOWED_ARTISTS_EVENT, onChange);
  }, []);
  const isFollowed = (name: string) =>
    followedArtists.some(
      (n) => n.trim().toLowerCase() === name.trim().toLowerCase()
    );

  // Hasil artis dari lagu yang ditemukan: kelompokkan per artis,
  // yang namanya paling cocok dengan query naik ke atas.
  const artistResults = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return [] as { name: string; coverUrl: string; count: number }[];
    const map = new Map<string, { name: string; coverUrl: string; count: number }>();
    for (const track of searchResults) {
      const primary = (track.artist || '')
        .split(/\s+x\s+|\s*,\s*|\s+&\s+|\s+feat\.\s+/i)[0]
        .trim();
      if (!primary) continue;
      const key = primary.toLowerCase();
      const cur = map.get(key) || { name: primary, coverUrl: track.coverUrl, count: 0 };
      cur.count += 1;
      if (!cur.coverUrl && track.coverUrl) cur.coverUrl = track.coverUrl;
      map.set(key, cur);
    }
    const score = (name: string) => {
      const n = name.toLowerCase();
      if (n === q) return 0;
      if (n.startsWith(q)) return 1;
      if (n.includes(q)) return 2;
      return 3;
    };
    return [...map.values()]
      .filter((a) => score(a.name) < 3 || a.count >= 3)
      .sort((a, b) => score(a.name) - score(b.name) || b.count - a.count)
      .slice(0, 8);
  }, [searchResults, debouncedQuery]);

  const isSearching = Boolean(debouncedQuery);

  return (
    <div className="min-h-full pb-36 space-y-8 text-white">
      {/* 1. SEARCH BAR AT TOP */}
      <div className="sticky top-0 z-30 pt-2 pb-4 bg-neutral-950/80 border-b border-white/5 space-y-3">
        <div className="relative flex items-center">
          {/* Search Icon */}
          <div className="absolute left-4.5 pointer-events-none text-white/40">
            {isLoading ? (
              <Loader2 className="w-5 h-5 animate-spin text-white/70" />
            ) : (
              <Search className="w-5 h-5 text-white/50" />
            )}
          </div>

          {/* Search Input */}
          <input
            type="text"
            value={query}
            onChange={handleInputChange}
            placeholder="Cari lagu, artis, lirik, atau genre..."
            className="w-full pl-12 pr-12 py-3.5 sm:py-4 bg-white/5 hover:bg-white/[0.08] focus:bg-white/[0.09] text-white placeholder-white/40 text-base sm:text-lg rounded-2xl border border-white/10 focus:border-white/40 focus:ring-4 focus:ring-white/10 transition-all duration-200 outline-none"
            autoFocus={!initialQuery}
          />

          {/* Clear Button */}
          {query && (
            <button
              onClick={handleClear}
              className="absolute right-3.5 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/60 hover:text-white transition-colors"
              title="Bersihkan pencarian"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Autocorrect / Typo Correction Hint Display */}
        {correctedQuery && correctedQuery.toLowerCase() !== debouncedQuery.toLowerCase() && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-xs sm:text-sm text-white/90">
            <Sparkles className="w-4 h-4 text-white/70 shrink-0" />
            <span>
              Menampilkan hasil untuk{' '}
              <button
                onClick={() => handleQuickSelect(correctedQuery)}
                className="font-bold text-white underline hover:text-white/80 transition-colors"
              >
                {correctedQuery}
              </button>
              . Tetap cari{' '}
              <button
                onClick={() => {
                  setCorrectedQuery(null);
                  handleQuickSelect(query);
                }}
                className="text-white/60 italic hover:text-white underline transition-colors"
              >
                "{query}"
              </button>
              ?
            </span>
          </div>
        )}
      </div>

      {/* 2. WHEN NO SEARCH QUERY: MOODS, GENRES & ARTISTS */}
      {!isSearching && (
        <div className="space-y-10">
          <h1 className="font-display text-3xl sm:text-4xl font-black tracking-tight text-white">
            Jelajahi
          </h1>
          {/* Section: Cari Berdasarkan Mood */}
          <section className="space-y-4">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
              Mood
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {MOOD_CARDS.map((card: GenreMoodCard, cardIndex: number) => {
                const playlistId = MOOD_CARD_TO_PLAYLIST[card.id];
                const trackCount = playlistId
                  ? MOOD_PLAYLISTS.find((p) => p.id === playlistId)?.trackIds.length ?? 0
                  : 0;
                return (
                <div
                  key={card.id}
                  onClick={() => {
                    // Kartu mood membuka playlist beneran (v67), bukan pencarian.
                    if (playlistId && onOpenPlaylist) {
                      onOpenPlaylist(playlistId);
                    } else {
                      handleQuickSelect(card.query);
                    }
                  }}
                  style={{ backgroundColor: TILE_COLORS[cardIndex % TILE_COLORS.length] }} className="group relative p-4 rounded-2xl cursor-pointer border border-white/5 hover:border-white/25 active:scale-[0.98] transition-all duration-200 flex flex-col justify-end h-24 sm:h-28 overflow-hidden"
                >
                  <div className="relative z-10">
                    <span className="font-display font-bold text-base sm:text-lg text-white">
                      {card.label}
                    </span>
                    {trackCount > 0 && (
                      <span className="block text-xs text-white/55 font-medium mt-0.5">
                        {trackCount} lagu
                      </span>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </section>

          {/* Section: Jelajahi Genre */}
          <section className="space-y-4">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
              Genre
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {GENRE_CARDS.map((card: GenreMoodCard, cardIndex: number) => {
                // Kartu genre membuka playlist terkurasi (v82), seperti kartu
                // mood — fallback ke pencarian kalau playlist tidak ada.
                const playlistId = GENRE_CARD_TO_PLAYLIST[card.id];
                const trackCount = playlistId
                  ? GENRE_PLAYLISTS.find((p) => p.id === playlistId)?.trackIds.length ?? 0
                  : 0;
                return (
                <div
                  key={card.id}
                  onClick={() => {
                    if (playlistId && onOpenPlaylist) {
                      onOpenPlaylist(playlistId);
                    } else {
                      handleQuickSelect(card.query);
                    }
                  }}
                  style={{ backgroundColor: TILE_COLORS[cardIndex % TILE_COLORS.length] }} className="group relative p-4 rounded-2xl cursor-pointer border border-white/5 hover:border-white/25 active:scale-[0.98] transition-all duration-200 flex flex-col justify-end h-24 sm:h-28 overflow-hidden"
                >
                  <div className="relative z-10">
                    <span className="font-display font-bold text-base sm:text-lg text-white">
                      {card.label}
                    </span>
                    {trackCount > 0 && (
                      <span className="block text-xs text-white/55 font-medium mt-0.5">
                        {trackCount} lagu
                      </span>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </section>

          {/* Section: Artis Berdasarkan Kategori */}
          <section className="space-y-4">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
              Artis Populer
            </h2>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
              {ARTIST_CATEGORIES.map((category) => (
                <button
                  key={category}
                  onClick={() => setSelectedCategory(category)}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all duration-200 ${
                    selectedCategory === category
                      ? 'bg-white text-black'
                      : 'bg-white/5 hover:bg-white/10 text-white/70 hover:text-white border border-white/10'
                  }`}
                >
                  {category}
                </button>
              ))}
            </div>

            {/* Kartu artis melingkar ala Spotify: ketuk = halaman artis,
                tombol Ikuti langsung dari sini. */}
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              {filteredArtists.map((artist: ArtistItem) => {
                const followed = isFollowed(artist.name);
                return (
                  <div
                    key={artist.id}
                    onClick={() =>
                      onOpenArtist
                        ? onOpenArtist(artist.name)
                        : handleQuickSelect(artist.query || artist.name)
                    }
                    className="group p-3 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/5 hover:border-white/15 cursor-pointer transition-colors text-center"
                  >
                    <div className="w-full aspect-square rounded-full bg-neutral-900 border border-white/10 flex items-center justify-center overflow-hidden mb-2.5">
                      {artist.avatarUrl || artistPhotos[artist.name] ? (
                        <ResilientCoverImage
                          src={artist.avatarUrl || artistPhotos[artist.name]}
                          alt={artist.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-2xl font-bold text-white/60">
                          {artist.name.trim().charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <h4 className="font-semibold text-sm text-white truncate">
                      {artist.name}
                    </h4>
                    <p className="text-xs text-white/45 truncate mt-0.5">
                      {artist.subtitle || artist.category}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFollowArtist(artist.name);
                      }}
                      className={`mt-2.5 inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-[11px] font-bold transition-colors cursor-pointer ${
                        followed
                          ? 'border-emerald-400 text-emerald-400'
                          : 'border-white/25 text-white/80 hover:border-white hover:text-white'
                      }`}
                    >
                      {followed ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Plus className="w-3 h-3" />
                      )}
                      {followed ? 'Mengikuti' : 'Ikuti'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 3. WHEN SEARCHING: LOADING SKELETON OR SEARCH RESULTS */}
      {isSearching && (
        <div className="space-y-4">
          {/* Results Summary Header */}
          <div className="flex items-center justify-between pb-2 border-b border-white/10">
            <h3 className="font-display font-semibold text-base sm:text-lg text-white">
              Hasil Pencarian:{' '}
              <span className="text-white">
                "{debouncedQuery}"
              </span>
            </h3>
            {!isLoading && (
              <span className="text-xs sm:text-sm text-white/50">
                {searchResults.length} lagu{artistResults.length > 0 ? ` • ${artistResults.length} artis` : ''} ditemukan
              </span>
            )}
          </div>

          {/* Loading Skeletons */}
          {isLoading && (
            <div className="space-y-2">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={`skeleton-row-${idx}`}
                  className="flex items-center gap-4 p-3 rounded-2xl bg-white/5 border border-white/5 animate-pulse"
                >
                  <div className="w-5 text-center text-xs text-white/20">
                    {idx + 1}
                  </div>
                  <div className="w-12 h-12 rounded-xl bg-white/10 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-white/10 rounded w-1/3" />
                    <div className="h-3 bg-white/5 rounded w-1/4" />
                  </div>
                  <div className="h-4 bg-white/5 rounded w-12" />
                  <div className="w-8 h-8 rounded-full bg-white/5" />
                </div>
              ))}
            </div>
          )}

          {/* Empty Search Results State */}
          {!isLoading && searchResults.length === 0 && (
            <div className="py-16 text-center space-y-4 max-w-md mx-auto">
              <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-white/40">
                <Search className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="font-display font-bold text-lg text-white">
                  Lagu Tidak Ditemukan
                </h4>
                <p className="text-sm text-white/60">
                  Tidak ada lagu yang cocok dengan kata kunci "{debouncedQuery}". Coba periksa ejaanmu atau cari artis lain.
                </p>
              </div>
              <button
                onClick={handleClear}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold border border-white/15 transition-all"
              >
                Kembali ke Jelajah Musik
              </button>
            </div>
          )}

          {/* Hasil artis: ketuk = halaman artis, Ikuti langsung bisa. */}
          {!isLoading && artistResults.length > 0 && (
            <section className="space-y-3">
              <h3 className="font-display text-lg font-bold text-white">Artis</h3>
              <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                {artistResults.map((artist) => {
                  const followed = isFollowed(artist.name);
                  return (
                    <div
                      key={artist.name}
                      onClick={() =>
                        onOpenArtist
                          ? onOpenArtist(artist.name)
                          : handleQuickSelect(artist.name)
                      }
                      className="group shrink-0 w-36 p-3 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/5 hover:border-white/15 cursor-pointer transition-colors text-center"
                    >
                      <div className="w-full aspect-square rounded-full bg-neutral-900 border border-white/10 overflow-hidden mb-2.5 relative">
                        <ResilientCoverImage
                          src={artist.coverUrl}
                          alt={artist.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <h4 className="font-semibold text-sm text-white truncate flex items-center justify-center gap-1">
                        <span className="truncate">{artist.name}</span>
                        <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      </h4>
                      <p className="text-xs text-white/45 mt-0.5">
                        Artis • {artist.count} lagu di hasil ini
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFollowArtist(artist.name);
                        }}
                        className={`mt-2.5 inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-[11px] font-bold transition-colors cursor-pointer ${
                          followed
                            ? 'border-emerald-400 text-emerald-400'
                            : 'border-white/25 text-white/80 hover:border-white hover:text-white'
                        }`}
                      >
                        {followed ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Plus className="w-3 h-3" />
                        )}
                        {followed ? 'Mengikuti' : 'Ikuti'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Search Results Track List */}
          {!isLoading && searchResults.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-bold text-white pb-1">Lagu</h3>
              {/* Header row on tablet/desktop */}
              <div className="hidden sm:grid grid-cols-[40px_1fr_160px_80px_40px_40px] gap-4 px-4 py-2 text-xs font-semibold text-white/40 uppercase tracking-wider">
                <span>#</span>
                <span>Judul Lagu</span>
                <span>Album</span>
                <span className="text-right">Durasi</span>
                <span className="text-center">Suka</span>
                <span className="text-center">Aksi</span>
              </div>

              {/* Track rows */}
              {searchResults.map((track, index) => {
                const isCurrent = currentTrack?.id === track.id;
                const isCurrentlyPlaying = isCurrent && isPlaying;
                const liked = isTrackLiked(track.id);

                return (
                  <div
                    key={track.id}
                    onClick={() => onSelectTrack(track, searchResults)}
                    className={`group flex sm:grid sm:grid-cols-[40px_1fr_160px_80px_40px_40px] items-center gap-2 sm:gap-4 px-3 sm:px-4 py-2.5 rounded-2xl transition-all duration-200 cursor-pointer ${
                      isCurrent
                        ? 'bg-white/10 border border-white/25'
                        : 'bg-white/[0.03] hover:bg-white/[0.08] border border-white/5 hover:border-white/10'
                    }`}
                  >
                    {/* Index / Play / Wave Indicator */}
                    <div className="w-8 sm:w-auto flex items-center justify-center shrink-0">
                      {isCurrentlyPlaying ? (
                        <div className="flex items-end gap-0.5 h-4 text-white">
                          <span className="w-1 bg-white rounded-full animate-bounce h-3" />
                          <span className="w-1 bg-white rounded-full animate-bounce h-4 [animation-delay:0.15s]" />
                          <span className="w-1 bg-white rounded-full animate-bounce h-2 [animation-delay:0.3s]" />
                        </div>
                      ) : (
                        <>
                          <span className="text-xs font-mono text-white/40 group-hover:hidden">
                            {index + 1}
                          </span>
                          <Play className="w-4 h-4 text-white fill-current hidden group-hover:block" />
                        </>
                      )}
                    </div>

                    {/* Cover Art + Title + Artist */}
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-900 shrink-0 relative group/cover">
                        <ResilientCoverImage
                          src={track.coverUrl}
                          alt={track.title}
                          className="w-full h-full object-cover"
                        />
                        {/* Mobile tap play overlay */}
                        <div className="absolute inset-0 bg-black/30 sm:hidden flex items-center justify-center">
                          {isCurrentlyPlaying ? (
                            <Pause className="w-4 h-4 text-white fill-current" />
                          ) : (
                            <Play className="w-4 h-4 text-white fill-current opacity-70" />
                          )}
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <h4
                          className={`font-semibold text-sm sm:text-base truncate ${
                            isCurrent
                              ? 'text-white'
                              : 'text-white group-hover:text-white'
                          } transition-colors`}
                          title={track.title}
                        >
                          {track.title}
                        </h4>
                        <div className="flex items-center gap-2 text-xs text-white/60 truncate mt-0.5">
                          <span className="truncate">{track.artist}</span>
                          {track.source === 'audius' && (
                            <span
                              className="hidden sm:inline px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-semibold text-[10px] border border-emerald-400/30"
                              title="Diputar lewat Audius — bisa jalan di latar belakang"
                            >
                              Audius
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Album Name (Tablet/Desktop) */}
                    <div className="hidden sm:block text-xs text-white/50 truncate">
                      {track.album || '-'}
                    </div>

                    {/* Duration */}
                    <div className="text-xs font-mono text-white/60 sm:text-right shrink-0">
                      {formatDuration(track.durationSec)}
                    </div>

                    {/* Like Action */}
                    <div className="flex items-center justify-center shrink-0">
                      <button
                        onClick={(e) => onToggleLike(track, e)}
                        className={`p-2 rounded-full transition-all ${
                          liked
                            ? 'text-rose-500 hover:scale-110'
                            : 'text-white/40 hover:text-rose-400 hover:scale-110'
                        }`}
                        title={liked ? 'Hapus dari Favorit' : 'Sukai lagu ini'}
                      >
                        <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                      </button>
                    </div>

                    {/* 3-Dots Action Menu */}
                    <div className="flex items-center justify-center shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenActions?.(track, e);
                        }}
                        className="p-2 rounded-full text-white/40 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
                        title="Opsi lagu lainnya"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
