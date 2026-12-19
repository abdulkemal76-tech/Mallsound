import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Disc3,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Shuffle,
} from 'lucide-react';
import { Track } from '../types/music';
import {
  ArtistAlbum,
  fetchArtistDiscography,
} from '../services/musicApi';
import {
  isFollowingArtist,
  toggleFollowArtist,
} from '../services/followedArtists';

export interface ArtistPageProps {
  artist: string;
  tracks: Track[];
  currentTrack: Track;
  isPlaying: boolean;
  isTrackLiked: (trackId: string) => boolean;
  onToggleLike: (track: Track, e?: React.MouseEvent) => void;
  onSelectTrack: (track: Track, contextTracks?: Track[]) => void;
  onBack: () => void;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function albumKind(album: ArtistAlbum): string {
  if (/single/i.test(album.title) || album.trackCount <= 1) return 'Single';
  if (/\bep\b/i.test(album.title) || album.trackCount <= 6) return 'EP';
  return 'Album';
}

// Halaman band/penyanyi ala Spotify: hero besar, tombol putar/acak,
// lagu populer, diskografi (album/single), lalu semua lagu artis itu.
// Daftar lagu diambil lengkap lewat fetchArtistDiscography (iTunes),
// digabung dengan lagu katalog lokal yang sudah dikenal aplikasi —
// berlaku untuk semua artis, bukan hanya yang katalognya banyak.
export const ArtistPage: React.FC<ArtistPageProps> = ({
  artist,
  tracks: catalogTracks,
  currentTrack,
  isPlaying,
  isTrackLiked,
  onToggleLike,
  onSelectTrack,
  onBack,
}) => {
  const [fetchedTracks, setFetchedTracks] = useState<Track[]>([]);
  const [albums, setAlbums] = useState<ArtistAlbum[]>([]);
  const [genre, setGenre] = useState('');
  const [bio, setBio] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [showAllPopular, setShowAllPopular] = useState(false);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [photoFailed, setPhotoFailed] = useState(false);
  const [isFollowed, setIsFollowed] = useState<boolean>(() =>
    isFollowingArtist(artist)
  );
  useEffect(() => {
    setIsFollowed(isFollowingArtist(artist));
  }, [artist]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setFetchedTracks([]);
    setAlbums([]);
    setGenre('');
    setShowAllPopular(false);
    setSelectedAlbum(null);
    setFilterQuery('');
    setPhotoFailed(false);
    fetchArtistDiscography(artist)
      .then((result) => {
        if (cancelled) return;
        setFetchedTracks(result.tracks);
        setAlbums(result.albums);
        setGenre(result.genre);
      })
      .catch(() => {
        // Gagal ambil diskografi: tetap tampilkan lagu katalog lokal.
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    // Bacaan tentang artis dari Wikipedia Indonesia (ringkasan).
    setBio('');
    (async () => {
      try {
        const searchRes = await fetch(
          `https://id.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            artist + ' musisi'
          )}&format=json&origin=*&srlimit=3`
        ).then((r) => r.json());
        const hits = searchRes?.query?.search || [];
        const exactHit =
          hits.find(
            (h: { title: string }) =>
              h.title.toLowerCase() === artist.toLowerCase()
          ) || hits[0];
        const title = exactHit?.title || artist;
        const summary = await fetch(
          `https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
        ).then((r) => r.json());
        if (!cancelled && summary?.extract) setBio(String(summary.extract));
      } catch {
        // Tanpa bio Wikipedia, teks cadangan di bawah tetap tampil.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [artist]);

  // Gabung diskografi hasil fetch (urutan populer) + katalog lokal.
  const allTracks = useMemo(() => {
    const seen = new Set<string>();
    const merged: Track[] = [];
    for (const track of [...fetchedTracks, ...catalogTracks]) {
      const key = track.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (seen.has(track.id) || seen.has(`title:${key}`)) continue;
      seen.add(track.id);
      seen.add(`title:${key}`);
      merged.push(track);
    }
    return merged;
  }, [fetchedTracks, catalogTracks]);

  const artistPhotoUrl =
    allTracks.find((tr) => tr.coverUrl)?.coverUrl ??
    albums.find((al) => al.coverUrl)?.coverUrl ??
    '';
  const showPhoto = artistPhotoUrl !== '' && !photoFailed;

  const popularTracks = showAllPopular ? allTracks.slice(0, 10) : allTracks.slice(0, 5);

  const albumTracks = useMemo(() => {
    if (!selectedAlbum) return [];
    const target = selectedAlbum.toLowerCase();
    return allTracks.filter((t) => (t.album || '').toLowerCase() === target);
  }, [selectedAlbum, allTracks]);

  const visibleAllTracks = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return allTracks;
    return allTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }, [filterQuery, allTracks]);

  const years = allTracks
    .map((t) => t.releaseYear)
    .filter((y) => Number.isFinite(y) && y > 1900);
  const debutYear = years.length ? Math.min(...years) : null;
  const latestYear = years.length ? Math.max(...years) : null;
  const totalMinutes = Math.round(
    allTracks.reduce((sum, t) => sum + (t.durationSec || 0), 0) / 60
  );

  const toggleFollow = () => {
    // Beranda mendengar event ini dan menyesuaikan rekomendasinya.
    setIsFollowed(toggleFollowArtist(artist));
  };

  const playAll = () => {
    if (allTracks.length === 0) return;
    onSelectTrack(allTracks[0], allTracks);
  };

  const shuffleAll = () => {
    if (allTracks.length === 0) return;
    const shuffled = [...allTracks].sort(() => Math.random() - 0.5);
    onSelectTrack(shuffled[0], shuffled);
  };

  const renderTrackRow = (track: Track, index: number, context: Track[]) => {
    const isCurrent = currentTrack?.id === track.id;
    const isCurrentlyPlaying = isCurrent && isPlaying;
    const liked = isTrackLiked(track.id);
    return (
      <div
        key={track.id}
        onClick={() => onSelectTrack(track, context)}
        className={`group flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-colors cursor-pointer border ${
          isCurrent
            ? 'bg-white/10 border-white/15'
            : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/5 hover:border-white/10'
        }`}
      >
        <div className="w-8 flex items-center justify-center shrink-0">
          {isCurrentlyPlaying ? (
            <div className="flex items-end gap-0.5 h-4 text-emerald-400">
              <span className="w-1 bg-emerald-400 rounded-full animate-bounce h-3" />
              <span className="w-1 bg-emerald-400 rounded-full animate-bounce h-4 [animation-delay:0.15s]" />
              <span className="w-1 bg-emerald-400 rounded-full animate-bounce h-2 [animation-delay:0.3s]" />
            </div>
          ) : (
            <>
              <span className="text-xs font-mono text-white/40 group-hover:hidden">
                {index + 1}
              </span>
              {isCurrent ? (
                <Pause className="w-4 h-4 text-white fill-current hidden group-hover:block" />
              ) : (
                <Play className="w-4 h-4 text-white fill-current hidden group-hover:block" />
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-900 shrink-0 relative">
            <div className="absolute inset-0 flex items-center justify-center text-white/40 text-lg font-bold">
              {track.title.charAt(0).toUpperCase()}
            </div>
            {track.coverUrl ? (
              <img
                src={track.coverUrl}
                alt={track.title}
                className="absolute inset-0 w-full h-full object-cover"
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <h4
              className={`font-semibold text-sm sm:text-base truncate ${
                isCurrent ? 'text-emerald-400' : 'text-white'
              }`}
              title={track.title}
            >
              {track.title}
            </h4>
            <div className="text-xs text-white/60 truncate mt-0.5">
              {track.artist}
              {track.album ? ` • ${track.album}` : ''}
            </div>
          </div>
        </div>
        <div className="text-xs font-mono text-white/60 shrink-0">
          {formatDuration(track.durationSec)}
        </div>
        <button
          type="button"
          onClick={(e) => onToggleLike(track, e)}
          className={`p-2 rounded-full transition-colors shrink-0 cursor-pointer ${
            liked ? 'text-rose-500' : 'text-white/40 hover:text-rose-400'
          }`}
          title={liked ? 'Hapus dari Favorit' : 'Sukai lagu ini'}
        >
          <Heart className="w-4 h-4" fill={liked ? 'currentColor' : 'none'} />
        </button>
      </div>
    );
  };

  return (
    <div className="pb-10">
      {/* HERO ala Spotify */}
      <div className="relative overflow-hidden">
        {showPhoto && (
          <img
            src={artistPhotoUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-50"
            onError={() => setPhotoFailed(true)}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/55 to-[#09090b]" />
        <div className="relative px-4 sm:px-6 pt-5 pb-6 max-w-5xl mx-auto">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/70 hover:text-white transition-colors cursor-pointer mb-6"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali</span>
          </button>
          <div className="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-6">
            <div className="w-36 h-36 sm:w-48 sm:h-48 rounded-full bg-white/10 border border-white/15 shadow-2xl flex items-center justify-center shrink-0 overflow-hidden">
              {showPhoto ? (
                <img
                  src={artistPhotoUrl}
                  alt={artist}
                  className="w-full h-full object-cover"
                  onError={() => setPhotoFailed(true)}
                />
              ) : (
                <span className="text-5xl font-bold text-white/80">
                  {artist.trim().charAt(0).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0 pb-1">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-white/80">
                <BadgeCheck className="w-4 h-4 text-sky-400" />
                Artis
              </p>
              <h1 className="text-4xl sm:text-6xl font-black text-white leading-tight break-words mt-1">
                {artist}
              </h1>
              <p className="text-sm text-white/70 mt-2">
                {isLoading
                  ? 'Memuat diskografi lengkap…'
                  : `${genre ? `${genre} • ` : ''}${allTracks.length} lagu${albums.length > 0 ? ` • ${albums.length} album & single` : ''}${debutYear ? ` • sejak ${debutYear}` : ''}`}
              </p>
            </div>
          </div>

          {/* Aksi: putar, acak, ikuti */}
          <div className="flex items-center gap-3 mt-6">
            <button
              type="button"
              onClick={playAll}
              disabled={isLoading || allTracks.length === 0}
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-black flex items-center justify-center shadow-xl transition-all hover:scale-105 cursor-pointer"
              title={`Putar lagu ${artist}`}
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
            <button
              type="button"
              onClick={shuffleAll}
              disabled={isLoading || allTracks.length === 0}
              className="w-11 h-11 rounded-full border border-white/25 hover:border-white text-white/80 hover:text-white disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer"
              title="Putar acak"
            >
              <Shuffle className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (allTracks.length === 0) return;
                const radioQueue = [...allTracks].sort(() => Math.random() - 0.5);
                onSelectTrack(radioQueue[0], radioQueue);
              }}
              disabled={isLoading || allTracks.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/30 text-white hover:border-white disabled:opacity-40 text-xs font-bold transition-colors cursor-pointer"
              title={`Campuran lagu ${artist} tanpa henti`}
            >
              <Radio className="w-3.5 h-3.5" />
              Campuran
            </button>
            <button
              type="button"
              onClick={toggleFollow}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full border text-xs font-bold transition-colors cursor-pointer ${
                isFollowed
                  ? 'border-emerald-400 text-emerald-400'
                  : 'border-white/30 text-white hover:border-white'
              }`}
            >
              {isFollowed ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {isFollowed ? 'Mengikuti' : 'Ikuti'}
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 sm:px-6 max-w-5xl mx-auto space-y-10 mt-2">
        {isLoading ? (
          <div className="py-14 text-center" aria-live="polite">
            <Loader2 className="w-8 h-8 animate-spin mx-auto text-white/60" />
            <p className="text-sm font-semibold text-white/70 mt-4">Memuat diskografi lengkap {artist}…</p>
            <p className="text-xs text-white/40 mt-1">Sebentar ya, biar jumlah lagu dan albumnya akurat, tidak berubah-ubah.</p>
            <div className="space-y-2 mt-8 max-w-2xl mx-auto" aria-hidden="true">
              {Array.from({length:5}).map((_,i)=>(<div key={i} className="h-16 rounded-2xl bg-white/5 border border-white/5 animate-pulse" />))}
            </div>
          </div>
        ) : allTracks.length === 0 ? (
          <p className="text-sm text-white/50 text-center py-10">
            Belum ada lagu dari {artist} di katalog MallSound.
          </p>
        ) : (
          <>
            {/* POPULER */}
            <section>
              <h2 className="text-xl sm:text-2xl font-bold text-white mb-4">Populer</h2>
              <div className="space-y-2">
                {popularTracks.map((track, index) =>
                  renderTrackRow(track, index, allTracks)
                )}
              </div>
              {allTracks.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllPopular((v) => !v)}
                  className="mt-3 text-xs font-bold text-white/60 hover:text-white transition-colors cursor-pointer"
                >
                  {showAllPopular ? 'Lihat lebih sedikit' : 'Lihat lainnya'}
                </button>
              )}
            </section>

            {/* DISKOGRAFI */}
            {albums.length > 0 && (
              <section>
                <h2 className="text-xl sm:text-2xl font-bold text-white mb-4">
                  Diskografi
                </h2>
                <div className="flex gap-3 overflow-x-auto pb-3 -mx-4 px-4 sm:mx-0 sm:px-0">
                  {albums.map((album) => {
                    const isSelected = selectedAlbum === album.title;
                    return (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() =>
                          setSelectedAlbum(isSelected ? null : album.title)
                        }
                        className={`w-36 sm:w-44 shrink-0 text-left p-3 rounded-2xl border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-white/12 border-emerald-400/60'
                            : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/5'
                        }`}
                      >
                        <div className="w-full aspect-square rounded-xl overflow-hidden bg-neutral-900 relative mb-3">
                          <div className="absolute inset-0 flex items-center justify-center text-white/30">
                            <Disc3 className="w-10 h-10" />
                          </div>
                          {album.coverUrl ? (
                            <img
                              src={album.coverUrl}
                              alt={album.title}
                              className="absolute inset-0 w-full h-full object-cover"
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : null}
                        </div>
                        <p
                          className="text-sm font-bold text-white truncate"
                          title={album.title}
                        >
                          {album.title}
                        </p>
                        <p className="text-xs text-white/50 mt-0.5">
                          {album.releaseYear || ''} • {albumKind(album)}
                          {album.trackCount > 1
                            ? ` • ${album.trackCount} lagu`
                            : ''}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {selectedAlbum && (
                  <div className="mt-4">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <h3 className="text-base font-bold text-white truncate">
                        {selectedAlbum}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSelectedAlbum(null)}
                        className="text-xs font-bold text-white/60 hover:text-white shrink-0 cursor-pointer"
                      >
                        Tutup
                      </button>
                    </div>
                    {albumTracks.length === 0 ? (
                      <p className="text-xs text-white/50">
                        Lagu dari album ini belum termuat di daftar — coba
                        cari judulnya di halaman Cari.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {albumTracks.map((track, index) =>
                          renderTrackRow(track, index, albumTracks)
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* SEMUA LAGU */}
            <section>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  Semua Lagu
                  <span className="text-sm font-semibold text-white/40 ml-2">
                    {allTracks.length} lagu
                  </span>
                </h2>
                <div className="relative sm:w-64">
                  <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder={`Cari lagu ${artist}…`}
                    className="w-full pl-9 pr-3 py-2 rounded-full bg-white/5 border border-white/10 focus:border-white/40 text-sm text-white placeholder-white/35 outline-none"
                  />
                </div>
              </div>
              {visibleAllTracks.length === 0 ? (
                <p className="text-sm text-white/50 text-center py-8">
                  Tidak ada lagu yang cocok dengan “{filterQuery}”.
                </p>
              ) : (
                <div className="space-y-2">
                  {visibleAllTracks.map((track, index) =>
                    renderTrackRow(track, index, visibleAllTracks)
                  )}
                </div>
              )}
            </section>

            {/* TENTANG */}
            <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
              <h2 className="text-xl font-bold text-white mb-3">Tentang</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
                <div>
                  <p className="text-2xl font-black text-white">{allTracks.length}</p>
                  <p className="text-xs text-white/50 mt-1">Lagu</p>
                </div>
                <div>
                  <p className="text-2xl font-black text-white">{albums.length}</p>
                  <p className="text-xs text-white/50 mt-1">Album & Single</p>
                </div>
                <div>
                  <p className="text-2xl font-black text-white">
                    {debutYear && latestYear
                      ? debutYear === latestYear
                        ? debutYear
                        : `${debutYear}–${latestYear}`
                      : '—'}
                  </p>
                  <p className="text-xs text-white/50 mt-1">Rentang Rilis</p>
                </div>
                <div>
                  <p className="text-2xl font-black text-white">
                    {totalMinutes > 0 ? `${totalMinutes} mnt` : '—'}
                  </p>
                  <p className="text-xs text-white/50 mt-1">Total Durasi</p>
                </div>
              </div>
              <div className="mt-5 space-y-3 text-sm leading-relaxed text-white/70">
                {bio ? (
                  <p>{bio}</p>
                ) : (
                  <p>
                    {artist} adalah artis {genre || 'musik'} dengan{' '}
                    {allTracks.length} lagu yang bisa kamu dengarkan di
                    MallSound
                    {debutYear ? `, berkarya sejak ${debutYear}` : ''}.
                  </p>
                )}
                <p>
                  Di MallSound kamu bisa mendengarkan {allTracks.length} lagu{' '}
                  {artist}
                  {albums.length > 0
                    ? ` dari ${albums.length} album dan single`
                    : ''}
                  {allTracks[0]
                    ? `, termasuk "${allTracks[0].title}"${
                        allTracks[1] ? `, "${allTracks[1].title}"` : ''
                      }${allTracks[2] ? `, dan "${allTracks[2].title}"` : ''}`
                    : ''}
                  . Tekan tombol putar untuk mendengarkan yang populer, acak
                  untuk campuran kejutan, atau Campuran untuk dengar tanpa henti.
                  Ikuti {artist} supaya rilis terbarunya muncul di Beranda
                  dan rekomendasi MallSound makin sesuai seleramu.
                </p>
                {bio && (
                  <p className="text-xs text-white/35">
                    Ringkasan biografi dari Wikipedia.
                  </p>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
