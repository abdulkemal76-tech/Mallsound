import React, { useEffect, useState } from 'react';
import { ArrowLeft, Heart, Pause, Play } from 'lucide-react';
import { Track } from '../types/music';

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

// v90 — halaman artis: semua lagu dari satu artis (termasuk kolaborasi
// "Tenxi x Jemsii" / "Tenxi, Naykilla & Jemsii" — pencocokan dilakukan
// di App.tsx saat menyusun daftar `tracks`).
export const ArtistPage: React.FC<ArtistPageProps> = ({
  artist,
  tracks,
  currentTrack,
  isPlaying,
  isTrackLiked,
  onToggleLike,
  onSelectTrack,
  onBack,
}) => {
  // v100 — foto artis: pakai sampul lagu teratas artis itu dari katalog
  // (artwork iTunes / thumbnail YouTube — sumber yang sama dengan sampul
  // lagu di daftar bawah, jadi sudah terbukti dimuat). Kalau tidak ada
  // sampul atau gambar gagal dimuat, kembali ke huruf inisial.
  const artistPhotoUrl = tracks.find((tr) => tr.coverUrl)?.coverUrl ?? '';
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => {
    setPhotoFailed(false);
  }, [artist]);
  const showPhoto = artistPhotoUrl !== '' && !photoFailed;
  return (
    <div className="px-4 sm:px-6 pt-5 pb-8 max-w-3xl mx-auto">
      {/* Header */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/60 hover:text-white transition-colors cursor-pointer mb-4"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Kembali</span>
      </button>

      <div className="flex items-center gap-4 mb-6">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
          {showPhoto ? (
            <img
              src={artistPhotoUrl}
              alt={artist}
              className="w-full h-full object-cover"
              onError={() => setPhotoFailed(true)}
            />
          ) : (
            <span className="text-2xl sm:text-3xl font-bold text-white/80">
              {artist.trim().charAt(0).toUpperCase()}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-white truncate">{artist}</h1>
          <p className="text-sm text-white/60 mt-1">
            {tracks.length} lagu
          </p>
        </div>
      </div>

      {/* Daftar lagu */}
      {tracks.length === 0 ? (
        <p className="text-sm text-white/50 text-center py-10">
          Belum ada lagu dari {artist} di katalog MallSound.
        </p>
      ) : (
        <div className="space-y-2">
          {tracks.map((track, index) => {
            const isCurrent = currentTrack?.id === track.id;
            const isCurrentlyPlaying = isCurrent && isPlaying;
            const liked = isTrackLiked(track.id);

            return (
              <div
                key={track.id}
                onClick={() => onSelectTrack(track, tracks)}
                className={`group flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-colors cursor-pointer border ${
                  isCurrent
                    ? 'bg-white/10 border-white/15'
                    : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/5 hover:border-white/10'
                }`}
              >
                {/* Nomor / indikator putar */}
                <div className="w-8 flex items-center justify-center shrink-0">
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
                      {isCurrent ? (
                        <Pause className="w-4 h-4 text-white fill-current hidden group-hover:block" />
                      ) : (
                        <Play className="w-4 h-4 text-white fill-current hidden group-hover:block" />
                      )}
                    </>
                  )}
                </div>

                {/* Sampul + judul + artis */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {/* v104 — huruf inisial selalu di belakang sampul: kalau
                      gambar gagal dimuat (pernah terjadi pada "Dan..." dan
                      "Sephia" di uji v102 — ikon gambar rusak), img
                      disembunyikan dan inisial yang tampil, bukan ikon rusak. */}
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
                        isCurrent ? 'text-white' : 'text-white'
                      }`}
                      title={track.title}
                    >
                      {track.title}
                    </h4>
                    <div className="text-xs text-white/60 truncate mt-0.5">{track.artist}</div>
                  </div>
                </div>

                {/* Durasi */}
                <div className="text-xs font-mono text-white/60 shrink-0">
                  {formatDuration(track.durationSec)}
                </div>

                {/* Like */}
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
          })}
        </div>
      )}
    </div>
  );
};
