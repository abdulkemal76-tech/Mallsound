import React, { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import {
  Play,
  Pause,
  SkipForward,
  Heart,
  Disc,
  Sparkles,
} from 'lucide-react';
import { onAuthStateChanged, updateProfile, User } from 'firebase/auth';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  getDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  signInWithGoogle,
  completeGoogleRedirectSignIn,
  signOutUser,
  signInWithEmail,
  signUpWithEmail,
  sendPasswordReset,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  BUILT_IN_TRACKS,
  COVER_INDIE_SENJA,
  EQUALIZER_PRESETS,
  GenreType,
  LyricLine,
  Playlist,
  PlaylistCoverTheme,
  RepeatMode,
  Track,
} from './types/music';
import { studioAudioEngine } from './services/audioEngine';
import { backgroundAudioService } from './services/backgroundAudio';
import {
  searchCatalogWithMeta,
  lookupCatalogTracksByIds,
  fetchTrackLyrics,
  resolveYouTubeVideoId,
  lookupVerifiedVideoId,
} from './services/musicApi';

// Component imports
import { YouTubeMusicPlayer } from './components/YouTubeMusicPlayer';
import { DebugPanel } from './components/DebugPanel';
import { UserProfile } from './components/UserProfile';
import {
  FOLLOWED_ARTISTS_EVENT,
  getFollowedArtists,
  setFollowedArtists,
} from './services/followedArtists';
import { dbg } from './services/debugLog';
// Player adapter layer (v52): MusicPlayer interface + YouTube/Audius
// adapters + PlayerManager (queue advance + background defer rule).
import { YouTubePlayer } from './services/players/YouTubePlayer';
import { AudiusPlayer } from './services/players/AudiusPlayer';
import { RemoteAudioPlayer } from './services/players/RemoteAudioPlayer';
import { PlayerManager, type PlayerManagerApi, type PlayerManagerConfig } from './services/players/PlayerManager';
import type { PlayerTrack } from './services/players/MusicPlayer';
import { FullScreenPlayer } from './components/FullScreenPlayer';
import { OfflineIndicator } from './components/AppDownloadHub';
import { BottomNav, BottomNavTab } from './components/ui/BottomNav';
import { DJ_INDO_TRACKS } from './data/djIndoTracks';
import { SHOEGAZE_INDO_TRACKS, SHOEGAZE_INDO_PLAYLIST, SHOEGAZE_INDO_PLAYLIST_ID } from './data/shoegazeIndoTracks';
import { MOOD_TRACKS, MOOD_PLAYLISTS, MOOD_PLAYLIST_IDS } from './data/moodPlaylists';
import { GENRE_TRACKS, GENRE_PLAYLISTS, GENRE_PLAYLIST_IDS } from './data/genrePlaylists';
import { ARTIST_CATALOG_TRACKS } from './data/artistCatalogTracks';

// Pages
import { HomePage } from './pages/HomePage';

// v84 — Code-splitting: halaman tab non-Beranda + modal berat dimuat malas
// (React.lazy) supaya bundle awal lebih ringan. Beranda + pemutar YouTube
// + FullScreenPlayer tetap eager karena itu yang pertama dilihat/didengar;
// FullScreenPlayer sengaja TIDAK di-lazy karena di dalamnya ada slot
// "mallsound-video-stage-target" tempat video dipindah saat mode video.
// Chunk tab di-preload saat browser idle (lihat useEffect di bawah) supaya
// pindah tab terasa instan. Modal di-preload bareng karena selalu terpasang.
const loadSearchPage = () => import('./pages/SearchPage');
const loadDJPage = () => import('./pages/DJPage');
const loadLibraryPage = () => import('./pages/LibraryPage');
const loadProfilePage = () => import('./pages/ProfilePage');
const loadArtistPage = () => import('./pages/ArtistPage');
const SearchPage = lazy(() => loadSearchPage().then((m) => ({ default: m.SearchPage })));
const DJPage = lazy(() => loadDJPage().then((m) => ({ default: m.DJPage })));
const LibraryPage = lazy(() => loadLibraryPage().then((m) => ({ default: m.LibraryPage })));
const ProfilePage = lazy(() => loadProfilePage().then((m) => ({ default: m.ProfilePage })));
const ArtistPage = lazy(() => loadArtistPage().then((m) => ({ default: m.ArtistPage })));
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const PlaylistImportModal = lazy(() =>
  import('./components/PlaylistImportModal').then((m) => ({ default: m.PlaylistImportModal })),
);
const TrackActionModal = lazy(() =>
  import('./components/TrackActionModal').then((m) => ({ default: m.TrackActionModal })),
);
const AddCustomTrackModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.AddCustomTrackModal })),
);
const CreatePlaylistModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.CreatePlaylistModal })),
);

// Fallback saat chunk tab belum terunduh (jarang terlihat: chunk di-preload
// saat idle). Spinner kecil senada tema, bukan perubahan desain.
const TabLoading = () => (
  <div className="flex items-center justify-center py-24" aria-label="Memuat halaman">
    <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-white/80 animate-spin" />
  </div>
);

// Theme Configuration
import {
  ThemeMode,
  getSavedAppTheme,
  getThemeConfig,
  applyAppTheme,
  getSavedThemeAccent,
  applyThemeAccent,
} from './theme/themeConfig';

// Desktop Experience Components (YouTube Music desktop style)
import { DesktopTopBar } from './components/desktop/DesktopTopBar';
import { DesktopSidebar } from './components/desktop/DesktopSidebar';
import { DesktopPlayerBar } from './components/desktop/DesktopPlayerBar';
import { DesktopNowPlayingStage } from './components/desktop/DesktopNowPlayingStage';

type PlaybackEngineMode = 'hifi-eq' | 'yt-music';

function parseLyricsLines(rawText: string, durationSec: number): LyricLine[] {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return [{ timeSec: 0, text: 'Instrumental — MallSound' }];
  }
  void durationSec;
  return lines.map((text) => ({ timeSec: -1, text }));
}

export function App() {
  // Navigation State (Restored from last session)
  const [activeTab, setActiveTab] = useState<BottomNavTab>(() => {
    try {
      const saved = localStorage.getItem('mallsound_active_tab') as BottomNavTab;
      if (['home', 'search', 'dj', 'library', 'profile'].includes(saved)) return saved;
    } catch {
      // ignore
    }
    return 'home';
  });
  const [searchQueryFromExternal, setSearchQueryFromExternal] = useState<string>('');
  // v90 — halaman artis: nama artis yang sedang dibuka (null = tidak ada).
  // activeTab TIDAK diubah supaya bottom nav / sidebar tetap menunjuk tab benar.
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [selectedUserProfile, setSelectedUserProfile] = useState<string | null>(
    () => {
      try {
        return new URLSearchParams(window.location.search).get('user');
      } catch {
        return null;
      }
    }
  );

  // Firebase Auth & Cloud Sync
  const [user, setUser] = useState<User | null>(null);
  const [profileOverride, setProfileOverride] = useState<{
    displayName?: string;
    photoURL?: string;
  }>(() => {
    try {
      return JSON.parse(localStorage.getItem('mallsound_profile_override') || '{}');
    } catch {
      return {};
    }
  });
  const effectiveUser = user
    ? {
        uid: user.uid,
        displayName: profileOverride.displayName || user.displayName,
        email: user.email,
        photoURL: profileOverride.photoURL || user.photoURL,
      }
    : null;
  // Profil publik dibuat otomatis begitu masuk, supaya halaman profil
  // tidak kosong walau belum pernah membuka Pengaturan.
  useEffect(() => {
    if (!user) return;
    setDoc(
      doc(db, 'publicProfiles', user.uid),
      {
        displayName:
          profileOverride.displayName || user.displayName || user.email || 'Pengguna MallSound',
        email: user.email || '',
        photoURL: profileOverride.photoURL || user.photoURL || '',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  // Artis yang diikuti tersimpan di akun (awan), bukan cuma di HP ini:
  // gabungkan daftar lokal + awan saat masuk, lalu setiap perubahan
  // diunggah. Jadi buka di APK/browser lain tetap sama.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'publicProfiles', user.uid));
        const cloud: string[] = Array.isArray(snap.data()?.followedArtists)
          ? snap.data()!.followedArtists
          : [];
        const merged = Array.from(
          new Map(
            [...cloud, ...getFollowedArtists()].map((n) => [
              n.trim().toLowerCase(),
              n.trim(),
            ])
          ).values()
        );
        if (!cancelled && merged.length > 0) {
          setFollowedArtists(merged);
          await setDoc(
            doc(db, 'publicProfiles', user.uid),
            { followedArtists: merged, updatedAt: serverTimestamp() },
            { merge: true }
          );
        }
      } catch {}
    })();
    const onChange = (e: Event) => {
      const list = (e as CustomEvent<string[]>).detail || getFollowedArtists();
      setDoc(
        doc(db, 'publicProfiles', user.uid),
        { followedArtists: list, updatedAt: serverTimestamp() },
        { merge: true }
      ).catch(() => {});
    };
    window.addEventListener(FOLLOWED_ARTISTS_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(FOLLOWED_ARTISTS_EVENT, onChange);
    };
  }, [user?.uid]);

  const handleUpdateProfile = async (displayName: string, photoURL: string) => {
    const override = { displayName, photoURL };
    setProfileOverride(override);
    try {
      localStorage.setItem('mallsound_profile_override', JSON.stringify(override));
    } catch {}
    if (auth.currentUser) {
      try {
        await updateProfile(auth.currentUser, {
          displayName,
          // Foto data URL disimpan lokal + profil publik; Firebase Auth
          // hanya menerima URL pendek.
          photoURL: photoURL.startsWith('http') ? photoURL : auth.currentUser.photoURL,
        });
      } catch {}
      try {
        await setDoc(
          doc(db, 'publicProfiles', auth.currentUser.uid),
          { displayName, photoURL, updatedAt: serverTimestamp() },
          { merge: true }
        );
      } catch {}
    }
    showToast('Profil diperbarui');
  };
  // Link undangan sosial (?collab= / ?party=) langsung membuka Pengaturan.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('collab') || params.get('party')) setActiveTab('profile');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [authBannerError, setAuthBannerError] = useState<string | null>(null);

  // Cloud collections
  const [cloudPlaylists, setCloudPlaylists] = useState<Playlist[]>([]);
  // v118 — sinkron akun: playlist lokal yang dibuat SEBELUM login
  // diunggah ke Firestore saat login (migrasi), dan histori putar
  // disimpan sebagai dokumen playlist khusus `history_<uid>` (tidak
  // ditampilkan sebagai playlist). cloudPlaylistsLoaded menandai
  // snapshot pertama sudah datang, supaya migrasi tidak menimpa
  // versi cloud yang lebih baru.
  const [cloudPlaylistsLoaded, setCloudPlaylistsLoaded] = useState(false);
  const [cloudHistoryIds, setCloudHistoryIds] = useState<string[]>([]);
  const migratedUidRef = useRef('');
  const historyLoadedUidRef = useRef('');
  const historyDocExistsRef = useRef(false);
  const lastSyncedHistoryRef = useRef('');
  const [favoriteIds, setFavoriteIds] = useState<Record<string, string>>({}); // trackId -> docId
  const [cloudCustomTracks, setCloudCustomTracks] = useState<Track[]>([]);

  // Local state fallback
  const [localFavorites, setLocalFavorites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('mallsound_favorites');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Local Playlists (Functional offline & without requiring Google Auth)
  const [localPlaylists, setLocalPlaylists] = useState<Playlist[]>(() => {
    try {
      const saved = localStorage.getItem('mallsound_local_playlists');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Merged Playlists (local + cloud)
  const allPlaylists = useMemo(() => {
    // Playlist bawaan MallSound (Shoegaze, mood, genre) + playlist pengguna.
    // Daftar putar bawaan tetap ada di sini supaya detail-nya bisa dibuka
    // dari Beranda/Cari, tapi DAFTAR Koleksi/sidebar hanya menampilkan
    // playlist pengguna (lihat userPlaylists, v83).
    const list: Playlist[] = [SHOEGAZE_INDO_PLAYLIST, ...MOOD_PLAYLISTS, ...GENRE_PLAYLISTS, ...localPlaylists];
    cloudPlaylists.forEach((cp) => {
      const existingIdx = list.findIndex((lp) => lp.id === cp.id);
      if (existingIdx >= 0) {
        list[existingIdx] = cp;
      } else {
        list.push(cp);
      }
    });
    return list;
  }, [localPlaylists, cloudPlaylists]);

  // v83 — Playlist MILIK PENGGUNA saja (tanpa playlist publik bawaan
  // MallSound: Shoegaze, mood, genre). Dipakai untuk sidebar dan pemilih
  // "tambah ke playlist", supaya daftar putar publik tidak nyampah di
  // Koleksi/sidebar. `allPlaylists` tetap dipakai untuk membuka detail
  // playlist bawaan dari Beranda/Cari.
  const userPlaylists = useMemo(
    () =>
      allPlaylists.filter(
        (p) =>
          p.id !== SHOEGAZE_INDO_PLAYLIST_ID &&
          !MOOD_PLAYLIST_IDS.has(p.id) &&
          !GENRE_PLAYLIST_IDS.has(p.id),
      ),
    [allPlaylists],
  );

  // Playback Queue (YouTube Music style queue)

  // Playback Queue (YouTube Music style queue)
  const [playbackQueue, setPlaybackQueue] = useState<Track[]>(() => {
    try {
      const saved = localStorage.getItem('mallsound_playback_queue');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Action Sheet Modal Track
  const [actionModalTrack, setActionModalTrack] = useState<Track | null>(null);

  // v111 — jeda animasi CSS dekoratif saat tab tersembunyi (hemat
  // baterai/panas). Kelasnya didefinisikan di index.css.
  useEffect(() => {
    const onVisibility = () => {
      document.documentElement.classList.toggle('animations-paused', document.hidden);
    };
    // Di APK document.hidden sengaja selalu false (supaya lagu tidak
    // berhenti), jadi native mengirim sinyal terlihat/tidak sendiri.
    // Tanpa ini animasi CSS + canvas tetap render saat layar mati.
    const onAppVisibility = (e: Event) => {
      const visible = (e as CustomEvent<{ visible?: boolean }>).detail?.visible !== false;
      (window as unknown as { __mallsoundAppVisible?: boolean }).__mallsoundAppVisible = visible;
      document.documentElement.classList.toggle('animations-paused', !visible || document.hidden);
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('mallsound-app-visibility', onAppVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('mallsound-app-visibility', onAppVisibility);
    };
  }, []);

  // Floating Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);

  const showToast = (message: string) => {
    setToastMessage(message);
    if (toastTimeoutRef.current) window.clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  };

  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>(() => {
    try {
      const saved = localStorage.getItem('mallsound_recently_played');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [crossfadeSec, setCrossfadeSec] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('mallsound_crossfade');
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });

  // Track caches
  const [catalogTracks, setCatalogTracks] = useState<Track[]>(BUILT_IN_TRACKS);
  const [localSessionTracks, setLocalSessionTracks] = useState<Track[]>([]);
  const [resolvedSavedTracks, setResolvedSavedTracks] = useState<Record<string, Track>>(() => {
    try {
      const saved = localStorage.getItem('mallsound_resolved_tracks');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // v84 — Preload chunk halaman tab saat browser idle, supaya pindah tab
  // terasa instan (chunk sudah terunduh sebelum diketuk). Tidak mengubah
  // tampilan apa pun; cuma memindahkan unduhan ke latar belakang.
  useEffect(() => {
    const preload = () => {
      loadSearchPage().catch(() => {});
      loadDJPage().catch(() => {});
      loadLibraryPage().catch(() => {});
      loadProfilePage().catch(() => {});
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(preload, { timeout: 3000 });
      return () =>
        (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const t = setTimeout(preload, 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('mallsound_resolved_tracks', JSON.stringify(resolvedSavedTracks));
    } catch {
      // ignore
    }
  }, [resolvedSavedTracks]);

  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);

  // Audio Playback State (Restored from last session so it never resets to beginning)
  const [currentTrack, setCurrentTrack] = useState<Track>(() => {
    try {
      const saved = localStorage.getItem('mallsound_saved_track');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && !parsed.id?.startsWith('trk-') && !parsed.audioUrl?.startsWith('synth://')) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    return BUILT_IN_TRACKS[0];
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('mallsound_saved_time');
      if (saved) return Number(saved) || 0;
    } catch {
      // ignore
    }
    return 0;
  });
  const [durationSec, setDurationSec] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('mallsound_saved_track');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && !parsed.id?.startsWith('trk-') && !parsed.audioUrl?.startsWith('synth://')) {
          if (parsed.durationSec) return parsed.durationSec;
        }
      }
    } catch {
      // ignore
    }
    return BUILT_IN_TRACKS[0].durationSec;
  });
  // Poller progres jalan tiap 150ms; state waktu diperbarui per
  // langkah 0,2 detik supaya lirik aktif tepat waktu (langkah 0,5
  // lama menambah telat sampai 0,25 dtk) tanpa re-render berlebihan.
  // Deteksi akhir lagu tetap presisi di poller-nya sendiri.
  const lastTimeStepRef = useRef(-1);
  const lastDurationRef = useRef(0);
  const setTimeThrottled = (cur: number) => {
    const step = Math.round(cur * 5);
    if (step !== lastTimeStepRef.current) {
      lastTimeStepRef.current = step;
      setCurrentTimeSec(cur);
    }
  };
  const setDurationThrottled = (dur: number) => {
    if (dur > 0 && Math.abs(dur - lastDurationRef.current) > 0.5) {
      lastDurationRef.current = dur;
      setDurationSec(dur);
    }
  };
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mallsound_is_shuffle');
      if (saved) return JSON.parse(saved);
    } catch {}
    return false;
  });
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => {
    try {
      const saved = localStorage.getItem('mallsound_repeat_mode');
      if (saved === 'all' || saved === 'one') return saved;
      const legacy = localStorage.getItem('mallsound_is_repeat');
      if (legacy && JSON.parse(legacy)) return 'one';
    } catch {}
    return 'off';
  });
  const isRepeat = repeatMode !== 'off';
  const [playbackRate, setPlaybackRate] = useState<number>(() => {
    try {
      const savedRate = localStorage.getItem('mallsound_playback_rate');
      if (savedRate) {
        const val = Number(savedRate);
        if (!isNaN(val) && val >= 0.5 && val <= 2.0) return val;
      }
      const savedSettings = localStorage.getItem('mallsound_dj_console_settings');
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        if (parsed?.playbackRate && typeof parsed.playbackRate === 'number') return parsed.playbackRate;
      }
    } catch {
      // ignore
    }
    return 1.0;
  });
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);

  // Dual Playback Engine & YouTube (Default to 'yt-music' for full song playback)
  const [engineMode, setEngineMode] = useState<PlaybackEngineMode>('yt-music');
  const [currentYtVideoId, setCurrentYtVideoId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem('mallsound_saved_track');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && !parsed.id?.startsWith('trk-') && !parsed.audioUrl?.startsWith('synth://')) {
          if (parsed.youtubeVideoId) return parsed.youtubeVideoId;
          const savedId = lookupVerifiedVideoId(parsed.title || '', parsed.artist || '');
          if (savedId) return savedId;
        }
      }
    } catch {
      // ignore
    }
    return BUILT_IN_TRACKS[0]?.youtubeVideoId || 'Ch3l_Q9PxpQ';
  });
  const [currentYtCandidates, setCurrentYtCandidates] = useState<string[]>(() => {
    return ['Ch3l_Q9PxpQ', '7Jm2Il2U-c0'];
  });
  const [ytSeekRequest, setYtSeekRequest] = useState<{ sec: number; nonce: number } | null>(null);

  // Two-player pre-roll for background playback (v48):
  // A YouTube video cannot START while its tab is hidden on mobile, but a
  // video that is already playing keeps playing when the tab hides. So a
  // second ("standby") player pre-loads the NEXT track and plays it muted
  // while the tab is still visible. At track change we flip: the standby
  // becomes audible (seek to 0 + unmute) and the old active player becomes
  // the standby for the following track. No new play() call is needed in
  // the background — only a seek + unmute on an already-playing player.
  const [activePlayer, setActivePlayer] = useState<'A' | 'B'>('A');
  const [standbyVideoId, setStandbyVideoId] = useState<string | null>(null);
  const [standbyTrackId, setStandbyTrackId] = useState<string | null>(null);
  const [standbyCandidates, setStandbyCandidates] = useState<string[]>([]);
  const [standbySeekRequest, setStandbySeekRequest] = useState<{ sec: number; nonce: number } | null>(null);
  const [standbyIsPlaying, setStandbyIsPlaying] = useState(false);
  // v95 — generation counter for the pre-roll effect: an async resolve
  // started by an older effect run must not arm the standby with the
  // old next track after the user has moved on.
  const preloadGenRef = useRef(0);
  // Once the user has pressed play at least once, the standby must follow
  // the app's play/pause state. Before the first play it pre-rolls so the
  // next track is ready. Without this, the standby keeps playing (muted)
  // after the user pauses and the app can never fully stop.
  const [hasPlayedOnce, setHasPlayedOnce] = useState(false);

  useEffect(() => {
    if (isPlaying) setHasPlayedOnce(true);
  }, [isPlaying]);
  // Player adapter layer (v52): when an Audius track is active, the <audio>
  // element plays it and the YouTube stage is paused (its isPlaying prop
  // is gated by !audiusActive below) so two sources never sound together.
  const [audiusActive, setAudiusActive] = useState(false);
  // Same for a remote (.mp3 backend) track: the shared <audio> element
  // plays it and the YouTube stage is paused.
  const [remoteActive, setRemoteActive] = useState(false);
  // The YouTube stage is only "live" when neither adapter owns playback.
  const ytActive = !audiusActive && !remoteActive;
  const [stageMode, setStageMode] = useState<'cover' | 'video'>('cover');
  const [videoStageRect, setVideoStageRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  // Equalizer (Auto-restored from saved settings)
  const [eqGains, setEqGains] = useState<[number, number, number, number, number]>(() => {
    try {
      const savedEq = localStorage.getItem('mallsound_eq_gains');
      if (savedEq) {
        const parsed = JSON.parse(savedEq);
        if (Array.isArray(parsed) && parsed.length === 5) {
          return parsed as [number, number, number, number, number];
        }
      }
      const savedSettings = localStorage.getItem('mallsound_dj_console_settings');
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        if (Array.isArray(parsed?.eqGains) && parsed.eqGains.length === 5) {
          return parsed.eqGains as [number, number, number, number, number];
        }
      }
    } catch {
      // ignore
    }
    return [0, 0, 0, 0, 0];
  });
  const [activeEqPreset, setActiveEqPreset] = useState<string>('flat');

  // Full-App Background & Accent Theme System
  const [appTheme, setAppTheme] = useState<ThemeMode>(() => getSavedAppTheme());
  const [accentColor, setAccentColor] = useState<string>(() => getSavedThemeAccent());
  const currentThemeConfig = useMemo(() => getThemeConfig(appTheme), [appTheme]);
  const isDark = !currentThemeConfig.isLight;

  const handleThemeChange = (newTheme: ThemeMode) => {
    setAppTheme(newTheme);
    applyAppTheme(newTheme, accentColor);
  };

  const [isFullScreenPlayerOpen, setIsFullScreenPlayerOpen] = useState(false);
  const [isDesktopNowPlayingExpanded, setIsDesktopNowPlayingExpanded] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isPlaylistModalOpen, setIsPlaylistModalOpen] = useState(false);
  const [isAddTrackModalOpen, setIsAddTrackModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);

  useEffect(() => {
    applyAppTheme(appTheme, accentColor);
  }, [appTheme, accentColor]);

  // Persist EQ gains & playback rate to localStorage whenever they change
  useEffect(() => {
    try {
      localStorage.setItem('mallsound_eq_gains', JSON.stringify(eqGains));
    } catch {
      // ignore
    }
  }, [eqGains]);

  useEffect(() => {
    try {
      localStorage.setItem('mallsound_playback_rate', String(playbackRate));
    } catch {
      // ignore
    }
  }, [playbackRate]);

  // Apply initial EQ & rate to Studio Audio Engine
  useEffect(() => {
    studioAudioEngine.setEqualizerGains(eqGains);
    studioAudioEngine.setPlaybackRate(playbackRate);
  }, []);

  // Synchronize exact pixel bounding rect for persistent YouTube video stage
  useEffect(() => {
    if (stageMode !== 'video') {
      setVideoStageRect((prev) => (prev === null ? prev : null));
      return;
    }
    const updateRect = () => {
      // v92 — prioritas target: pemutar layar penuh > stage desktop >
      // stage DJ (hanya saat tab DJ aktif dan mode video). Target tidak
      // ketemu (mis. pindah tab dari DJ) → rect null, engine bersembunyi.
      const targetId = isFullScreenPlayerOpen
        ? 'mallsound-video-stage-target'
        : isDesktopNowPlayingExpanded
        ? 'mallsound-desktop-stage-target'
        : activeTab === 'dj'
        ? 'mallsound-dj-stage-target'
        : null;
      if (!targetId) {
        setVideoStageRect((prev) => (prev === null ? prev : null));
        return;
      }
      const el = document.getElementById(targetId);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const next = {
            top: Math.round(r.top),
            left: Math.round(r.left),
            width: Math.round(r.width),
            height: Math.round(r.height),
          };
          setVideoStageRect((prev) =>
            prev &&
            prev.top === next.top &&
            prev.left === next.left &&
            prev.width === next.width &&
            prev.height === next.height
              ? prev
              : next
          );
          return;
        }
      }
      setVideoStageRect((prev) => (prev === null ? prev : null));
    };

    updateRect();
    const interval = window.setInterval(updateRect, 400);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect);
    };
  }, [stageMode, isFullScreenPlayerOpen, isDesktopNowPlayingExpanded, activeTab]);

  // Persistent Imported Tracks (Spotify & YouTube Music)
  const [importedTracks, setImportedTracks] = useState<Track[]>(() => {
    try {
      const saved = localStorage.getItem('mallsound_imported_tracks');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Sync localFavorites to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('mallsound_favorites', JSON.stringify(localFavorites));
    } catch {
      // ignore
    }
  }, [localFavorites]);

  // Sync crossfade to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('mallsound_crossfade', String(crossfadeSec));
    } catch {
      // ignore
    }
  }, [crossfadeSec]);

  // ── Auto-Save Active Tab to localStorage ──
  useEffect(() => {
    try {
      localStorage.setItem('mallsound_active_tab', activeTab);
    } catch {
      // ignore
    }
  }, [activeTab]);

  // ── Auto-Save Current Track to localStorage so playback never resets ──
  useEffect(() => {
    if (currentTrack && currentTrack.id) {
      try {
        localStorage.setItem('mallsound_saved_track', JSON.stringify(currentTrack));
      } catch {
        // ignore
      }
    }
  }, [currentTrack]);

  // v95 — live id of the track actually playing. Async resolve callbacks
  // check it before applying a videoId, so a slow resolve for a previous
  // track can never overwrite the video of the track playing now. Kept in
  // sync by this effect AND set synchronously in handleSelectTrack.
  const currentTrackIdRef = useRef<string | null>(null);
  // Resolve video gagal beruntun: batasi skip otomatis supaya jaringan
  // mati tidak menghabiskan seluruh antrean dalam sekejap.
  const resolveFailSkipRef = useRef(0);
  useEffect(() => {
    currentTrackIdRef.current = currentTrack.id;
  }, [currentTrack.id]);

  // ── Auto-Save Playback Position to localStorage ──
  useEffect(() => {
    if (currentTimeSec > 0) {
      try {
        localStorage.setItem('mallsound_saved_time', String(Math.floor(currentTimeSec)));
      } catch {
        // ignore
      }
    }
  }, [currentTimeSec]);

  // ── Background Audio Service Init & Handlers ──
  const handlersRef = useRef({
    onPlay: () => {},
    onPause: () => {},
    onNextTrack: () => {},
    onPrevTrack: () => {},
    onSeekTo: (_sec: number) => {},
  });

  // ── Player adapter layer (v52) ──
  const youTubePlayerRef = useRef<YouTubePlayer | null>(null);
  const audiusPlayerRef = useRef<AudiusPlayer | null>(null);
  const remotePlayerRef = useRef<RemoteAudioPlayer | null>(null);
  const playerManagerRef = useRef<PlayerManager | null>(null);
  // Latest App callbacks for the manager (avoids stale closures — the
  // manager is constructed once, the callbacks change every render).
  const managerApiRef = useRef<PlayerManagerApi | null>(null);

  useEffect(() => {
    handlersRef.current = {
      onPlay: () => {
        backgroundAudioService.ensureAudioActive();
        handleTogglePlay();
      },
      onPause: handleTogglePlay,
      onNextTrack: () => handleNextTrack(),
      onPrevTrack: handlePrevTrack,
      onSeekTo: (sec: number) => {
        handleSeek(sec);
      },
    };
    backgroundAudioService.updateHandlers(handlersRef.current);
  });

  // Kontrol dari notifikasi / lock screen APK Android. Shell native
  // memanggil window.__mallsoundControl('play'|'pause'|'next'|'prev').
  // Play/pause di sini eksplisit (bukan toggle buta) supaya tombol
  // notifikasi tidak membalik keadaan yang sudah benar.
  useEffect(() => {
    // Status persis untuk notifikasi APK Android. Di dalam WebView,
    // navigator.mediaSession tidak ada, jadi APK membaca ini (atau
    // localStorage mallsound_saved_track) untuk judul/artis/cover.
    (
      window as unknown as {
        __mallsoundState?: {
          title: string;
          artist: string;
          coverUrl: string;
          playing: boolean;
        };
      }
    ).__mallsoundState = {
      title: currentTrack.title,
      artist: currentTrack.artist,
      coverUrl: currentTrack.coverUrl,
      playing: isPlaying,
    };
    (window as unknown as { __mallsoundControl?: (action: string) => void }).__mallsoundControl = (
      action: string
    ) => {
      if (action === 'play') {
        if (!isPlaying) handleTogglePlay();
      } else if (action === 'pause') {
        if (isPlaying) handleTogglePlay();
      } else if (action === 'next') {
        handleNextTrack();
      } else if (action === 'prev') {
        handlePrevTrack();
      }
    };
  });

  // Keep the PlayerManager's callbacks pointing at the latest App functions.
  // (Same no-dep pattern as handlersRef above.)
  useEffect(() => {
    managerApiRef.current = {
      // YT path: App's existing selection flow (flip / pre-roll / watchdog).
      // preserveQueue=false so handleSelectTrack consumes the track from
      // the playback queue, matching the manager's own index advance.
      selectTrack: (track) =>
        handleSelectTrack(track, undefined, isFullScreenPlayerOpen, undefined, false),
      startAudiusTrack: (track) => {
        setAudiusActive(true);
        setRemoteActive(false);
        setStageMode('cover');
        setCurrentTrack(track);
        setCurrentTimeSec(0);
        setDurationSec(track.durationSec);
        setIsPlaying(true);
        setResolvedSavedTracks((prev) => ({ ...prev, [track.id]: track }));
        backgroundAudioService.ensureAudioActive();
        // Lyrics only — no YouTube resolve for an Audius track.
        setIsLoadingLyrics(true);
        fetchTrackLyrics(track.title, track.artist, track.durationSec)
          .then((lyricsResult) => {
            setIsLoadingLyrics(false);
            setCurrentTrack((prev) => {
              if (prev.id !== track.id) return prev;
              return { ...prev, lyrics: lyricsResult.lines, lyricsSourceDurationSec: lyricsResult.sourceDurationSec, lyricsSynced: lyricsResult.synced };
            });
          })
          .catch(() => {
            setIsLoadingLyrics(false);
          });
        dbg(`adapter: Audius track started "${track.title}" - ${track.artist}`);
      },
      restartCurrent: () => {
        if (audiusActive) {
          audiusPlayerRef.current?.seek(0);
          void audiusPlayerRef.current?.play();
        } else if (engineMode === 'hifi-eq') {
          studioAudioEngine.seek(0);
          studioAudioEngine.play();
        } else {
          setYtSeekRequest({ sec: 0, nonce: Date.now() });
        }
        setCurrentTimeSec(0);
        setIsPlaying(true);
      },
      getCurrentTimeSec: () => currentTimeSec,
      getShuffle: () => isShuffle,
      getRepeatMode: () => repeatMode,
      getCurrentTrack: () => currentTrack,
    };
  });

  // Construct the adapter layer once (mount). The PlayerManager creates
  // the single shared <audio> element and constructs all three players
  // with it. The manager calls the App callbacks through managerApiRef so
  // it always uses the latest closures.
  useEffect(() => {
    const apiProxy: PlayerManagerApi = {
      selectTrack: (t) => managerApiRef.current?.selectTrack(t),
      startAudiusTrack: (t) => managerApiRef.current?.startAudiusTrack(t),
      restartCurrent: () => managerApiRef.current?.restartCurrent(),
      getCurrentTimeSec: () => managerApiRef.current?.getCurrentTimeSec() ?? 0,
      getShuffle: () => managerApiRef.current?.getShuffle() ?? false,
      getRepeatMode: () => managerApiRef.current?.getRepeatMode() ?? 'off',
      getCurrentTrack: () => managerApiRef.current?.getCurrentTrack() ?? null,
    };
    // Media Session actions delegate to App's engine-aware handlers.
    const mediaSessionOpts = {
      getPlay: () => handlersRef.current.onPlay(),
      getPause: () => handlersRef.current.onPause(),
      getNext: () => handlersRef.current.onNextTrack(),
      getPrev: () => handlersRef.current.onPrevTrack(),
      onTimeUpdate: (cur: number, dur: number) => {
        setTimeThrottled(cur);
        setDurationThrottled(dur);
      },
    };
    const mgrConfig: PlayerManagerConfig = {
      youTubeHooks: {
        setVideoId: (id) => setCurrentYtVideoId(id),
        setCandidates: (ids) => setCurrentYtCandidates(ids),
        setPlaying: (playing) => setIsPlaying(playing),
        requestSeek: (sec) => setYtSeekRequest({ sec, nonce: Date.now() }),
      },
      audiusOptions: mediaSessionOpts,
      remoteOptions: mediaSessionOpts,
      api: apiProxy,
    };
    const mgr = new PlayerManager(mgrConfig);
    youTubePlayerRef.current = mgr.youTube;
    audiusPlayerRef.current = mgr.audius;
    remotePlayerRef.current = mgr.remote;
    playerManagerRef.current = mgr;
    dbg('adapter: PlayerManager ready (YouTube + Audius + Remote, shared <audio>)');
    return () => {
      mgr.destroy();
      youTubePlayerRef.current = null;
      audiusPlayerRef.current = null;
      remotePlayerRef.current = null;
      playerManagerRef.current = null;
    };
  }, []);

  useEffect(() => {
    backgroundAudioService.init({
      onPlay: () => handlersRef.current.onPlay(),
      onPause: () => handlersRef.current.onPause(),
      onNextTrack: () => handlersRef.current.onNextTrack(),
      onPrevTrack: () => handlersRef.current.onPrevTrack(),
      onSeekTo: (sec) => handlersRef.current.onSeekTo(sec),
    });
    return () => backgroundAudioService.destroy();
  }, []);

  // ── Media Session: Update now playing metadata on track change ──
  useEffect(() => {
    backgroundAudioService.updateNowPlaying(currentTrack);
  }, [currentTrack]);

  // ── Media Session: Update playback state + Wake Lock on play/pause ──
  useEffect(() => {
    backgroundAudioService.updatePlaybackState(isPlaying);
    if (isPlaying) {
      backgroundAudioService.acquireWakeLock();
    } else {
      backgroundAudioService.releaseWakeLock();
    }
  }, [isPlaying]);

  // ── Media Session: Update position state for lock screen progress bar ──
  useEffect(() => {
    backgroundAudioService.updatePositionState(currentTimeSec, durationSec, playbackRate);
    // Throttled — runs every time currentTimeSec changes (driven by audio engine)
  }, [currentTimeSec, durationSec, playbackRate]);

  // Initial catalog load: Fresh viral hits (Bernadya, Sal Priadi, Juicy Luicy, Mahalini, Nadin Amizah)
  useEffect(() => {
    let cancelled = false;
    async function loadInitialCatalog() {
      try {
        const [bernadyaRes, salPriadiRes, juicyLuicyRes] = await Promise.all([
          searchCatalogWithMeta('Bernadya', 8),
          searchCatalogWithMeta('Sal Priadi', 8),
          searchCatalogWithMeta('Juicy Luicy', 8),
        ]);

        if (cancelled) return;

        const merged: Track[] = [];
        const seen = new Set<string>();
        const maxLen = Math.max(
          bernadyaRes.tracks.length,
          salPriadiRes.tracks.length,
          juicyLuicyRes.tracks.length
        );

        for (let i = 0; i < maxLen; i++) {
          if (bernadyaRes.tracks[i] && !seen.has(bernadyaRes.tracks[i].id)) {
            seen.add(bernadyaRes.tracks[i].id);
            merged.push(bernadyaRes.tracks[i]);
          }
          if (salPriadiRes.tracks[i] && !seen.has(salPriadiRes.tracks[i].id)) {
            seen.add(salPriadiRes.tracks[i].id);
            merged.push(salPriadiRes.tracks[i]);
          }
          if (juicyLuicyRes.tracks[i] && !seen.has(juicyLuicyRes.tracks[i].id)) {
            seen.add(juicyLuicyRes.tracks[i].id);
            merged.push(juicyLuicyRes.tracks[i]);
          }
        }

        if (merged.length > 0) {
          setCatalogTracks(merged);
          // Only set first track as currentTrack if user does NOT have a saved track in localStorage!
          const hasSavedTrack = localStorage.getItem('mallsound_saved_track');
          if (!hasSavedTrack) {
            setCurrentTrack(merged[0]);
            setDurationSec(merged[0].durationSec);
            enrichTrackMetadata(merged[0]);
          } else {
            // Enrich the restored saved track with lyrics & video
            try {
              const saved = JSON.parse(hasSavedTrack);
              enrichTrackMetadata(saved);
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // fallback to BUILT_IN_TRACKS
      }
    }
    loadInitialCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  // Enrich track with synced lyrics (.lrc) + YouTube Music videoId
  // skipVideoResolve: used on a two-player flip — the standby player already
  // has the right video loaded, so resolving a (possibly different) videoId
  // here could reload the active player while the tab is hidden. Lyrics
  // are still fetched.
  const enrichTrackMetadata = async (track: Track, skipVideoResolve = false) => {
    if (track.audioUrl.startsWith('blob:')) {
      if (!track.youtubeVideoId) return;
    }

    if (!skipVideoResolve) {
    let instantId = track.youtubeVideoId || null;
    if (!instantId) {
      instantId = lookupVerifiedVideoId(track.title, track.artist);
    }
    if (instantId) {
      setCurrentYtVideoId(instantId);
      setCurrentYtCandidates([instantId]);
    }

    // 1. Resolve YouTube video ID in background if not instant.
    // Retries up to 3 times: in a background tab the first fetch can be
    // delayed by timer/network throttling, and a failed resolve leaves the
    // player stuck on the previous (ended) video in silence.
    if (!instantId) {
      dbg(`resolve start: "${track.title}" - ${track.artist} (hidden=${document.hidden})`);
      const startedAt = Date.now();
      const tryResolve = (attempt: number) => {
        resolveYouTubeVideoId(track.title, track.artist, track.id, track.durationSec)
          .then((ytData) => {
            // v95 — STALE RESOLVE GUARD: a slow resolve for the previous
            // track must never overwrite the video of the track playing
            // now (tap A, tap B quickly, A's resolve lands last -> the UI
            // showed B while A played). The track-state update below
            // already had this guard; the videoId setters did not.
            if (currentTrackIdRef.current !== track.id) {
              dbg(`resolve stale: "${track.title}" ignored, now on ${currentTrackIdRef.current}`);
              return;
            }
            if (ytData.videoId || (ytData.candidates && ytData.candidates.length > 0)) {
              const candidateList =
                ytData.candidates && ytData.candidates.length > 0
                  ? ytData.candidates
                  : ytData.videoId
                  ? [ytData.videoId]
                  : [];
              resolveFailSkipRef.current = 0;
              dbg(`resolve OK: "${track.title}" -> ${ytData.videoId || candidateList[0]} in ${Date.now() - startedAt}ms (attempt ${attempt})`);
              setCurrentYtVideoId(ytData.videoId || candidateList[0]);
              setCurrentYtCandidates(candidateList);
              setCurrentTrack((prev) => {
                if (prev.id !== track.id) return prev;
                return {
                  ...prev,
                  youtubeVideoId: ytData.videoId || prev.youtubeVideoId,
                };
              });
            } else if (attempt < 3) {
              dbg(`resolve empty: "${track.title}" attempt ${attempt}, retrying...`);
              window.setTimeout(() => tryResolve(attempt + 1), 2000);
            } else {
              dbg(`resolve FAILED: "${track.title}" no videoId after 3 attempts`);
              // Jangan macet diam di video lagu lama yang sudah ENDED:
              // lewati ke lagu berikutnya (maks 3 skip beruntun).
              if (currentTrackIdRef.current === track.id && resolveFailSkipRef.current < 3) {
                resolveFailSkipRef.current += 1;
                showToast('Lagu tidak termuat, memutar lagu berikutnya...');
                if (playerManagerRef.current) playerManagerRef.current.next(false);
              }
            }
          })
          .catch((err) => {
            if (attempt < 3) {
              dbg(`resolve error: "${track.title}" attempt ${attempt}, retrying...`);
              window.setTimeout(() => tryResolve(attempt + 1), 2000);
            } else {
              dbg(`resolve FAILED: "${track.title}" ${String(err)}`);
              console.warn('[App] YouTube resolution failed:', err);
              if (currentTrackIdRef.current === track.id && resolveFailSkipRef.current < 3) {
                resolveFailSkipRef.current += 1;
                showToast('Lagu tidak termuat, memutar lagu berikutnya...');
                if (playerManagerRef.current) playerManagerRef.current.next(false);
              }
            }
          });
      };
      tryResolve(1);
    } else {
      dbg(`track id instant: "${track.title}" -> ${instantId}`);
      // Enrich candidates in the background: if the instant video turns
      // out dead / non-embeddable, the player falls back to the next
      // candidate instead of erroring and skipping the song. The instant
      // video still plays first — these are only backups.
      resolveYouTubeVideoId(track.title, track.artist, track.id, track.durationSec)
        .then((ytData) => {
          // v95 — stale-resolve guard (see tryResolve above): backups for
          // a track the user already left must not touch the candidates
          // of the track playing now.
          if (currentTrackIdRef.current !== track.id) return;

          // v123 — PERBAIKI VIDEO IMPOR YANG SALAH VERSI. Lagu impor lama
          // bisa tersimpan dengan video musik yang jauh lebih panjang
          // dari lagunya (intro adegan), membuat lirik meleset total.
          // Kalau hasil pencarian durasi menemukan versi audio yang
          // durasinya pas dan berbeda dari yang tersimpan, tukar sekarang
          // (lagu baru mulai) dan simpan supaya seterusnya benar. Hanya
          // lagu impor — katalog kurasi & verified tidak disentuh.
          const bestId = ytData.videoId;
          const isImported = importedTracks.some((t) => t.id === track.id);
          const isVerified = lookupVerifiedVideoId(track.title, track.artist) === instantId;
          if (
            isImported &&
            !isVerified &&
            bestId &&
            bestId !== instantId &&
            track.durationSec > 30 &&
            track.durationSec !== 210 &&
            typeof ytData.durationSec === 'number' &&
            Math.abs(ytData.durationSec - track.durationSec) <= 12
          ) {
            dbg(
              `video impor diperbaiki: "${track.title}" ${instantId} -> ${bestId} (${ytData.durationSec}s)`,
            );
            setCurrentYtVideoId(bestId);
            setCurrentYtCandidates([
              bestId,
              instantId,
              ...(ytData.candidates || []).filter(
                (id) => id && id !== bestId && id !== instantId,
              ),
            ]);
            setCurrentTrack((prev) =>
              prev.id === track.id
                ? { ...prev, youtubeVideoId: bestId }
                : prev,
            );
            setImportedTracks((prev) => {
              const updated = prev.map((t) =>
                t.id === track.id ? { ...t, youtubeVideoId: bestId } : t,
              );
              try {
                localStorage.setItem(
                  'mallsound_imported_tracks',
                  JSON.stringify(updated),
                );
              } catch {
                // ignore
              }
              return updated;
            });
            return;
          }

          const extra = (ytData.candidates && ytData.candidates.length > 0
            ? ytData.candidates
            : ytData.videoId
            ? [ytData.videoId]
            : []
          ).filter((id) => id && id !== instantId);
          if (extra.length > 0) {
            setCurrentYtCandidates((prev) => {
              // Only enrich if we're still on this track (instantId is
              // still the first candidate). Otherwise the user already
              // moved on and these backups belong to the old track.
              if (prev.length === 0 || prev[0] !== instantId) return prev;
              return [instantId, ...extra.filter((id) => !prev.includes(id))];
            });
            dbg(`candidates enriched: "${track.title}" +${extra.length} backups`);
          }
        })
        .catch(() => {
          // Backups are best-effort; the instant video still plays.
        });
    }
    }

    // 2. Fetch lyrics independently without blocking playback
    setIsLoadingLyrics(true);
    fetchTrackLyrics(track.title, track.artist, track.durationSec)
      .then((lyricsResult) => {
        setIsLoadingLyrics(false);
        setCurrentTrack((prev) => {
          if (prev.id !== track.id) return prev;
          return {
            ...prev,
            lyrics: lyricsResult.lines,
            lyricsSourceDurationSec: lyricsResult.sourceDurationSec,
            lyricsSynced: lyricsResult.synced,
          };
        });
      })
      .catch(() => {
        setIsLoadingLyrics(false);
      });
  };

  // When every candidate video for the current track has failed, try ONE
  // fresh search before giving up and skipping. The search often returns
  // working videos the old list didn't have, so the song still plays
  // instead of erroring. Only retries with candidates we haven't tried
  // yet, so it can never loop forever.
  const handleVideoUnavailable = () => {
    const track = currentTrack;
    const skipToNext = () => {
      console.warn('[App] YouTube video unavailable, skipping to next track');
      showToast('⚠️ Lagu tidak tersedia di YouTube, memutar lagu berikutnya...');
      if (playerManagerRef.current) playerManagerRef.current.next();
      else handleNextTrack(true);
    };
    resolveYouTubeVideoId(track.title, track.artist, track.id, track.durationSec)
      .then((ytData) => {
        // v95 — stale-resolve guard: if the user already moved on, a
        // re-resolve for this track must not steal the new track's video.
        if (currentTrackIdRef.current !== track.id) return;
        const list =
          ytData.candidates && ytData.candidates.length > 0
            ? ytData.candidates
            : ytData.videoId
            ? [ytData.videoId]
            : [];
        const fresh = list.filter(
          (id) => id && id !== currentYtVideoId && !currentYtCandidates.includes(id),
        );
        if (fresh.length > 0) {
          dbg(`fallback re-resolve: retrying "${track.title}" with ${fresh[0]}`);
          setCurrentYtCandidates((prev) => [...prev, ...fresh]);
          setCurrentYtVideoId(fresh[0]);
        } else {
          skipToNext();
        }
      })
      .catch(() => {
        skipToNext();
      });
  };

  // Combined Track Dictionary
  const allKnownTracks = useMemo(() => {
    const map = new Map<string, Track>();
    // v104 — dedupe lintas sumber berdasarkan judul + artis yang
    // dinormalisasi, bukan hanya id: lagu yang sama ada dua kali dengan
    // id berbeda — mis. "Sephia" sebagai itunes_472229095 (katalog
    // iTunes) DAN mood_sheila_sephia (playlist mood) — sehingga halaman
    // artis menampilkannya dua kali. Aturan yang sama seperti dedupe
    // server v79 di /api/music/search. Entri pertama dipertahankan
    // (katalog iTunes dulu, jadi sampul album + preview tetap dipakai);
    // kalau duplikatnya membawa youtubeVideoId yang belum dimiliki
    // entri pertama, videoId itu digabungkan supaya putar YouTube
    // tetap bisa jalan tanpa resolve ulang.
    const normKey = (t: Track) =>
      `${t.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${t.artist
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()}`;
    const seenKeys = new Map<string, string>();
    [
      ...localSessionTracks,
      ...cloudCustomTracks,
      // v115 — lagu impor WAJIB ikut: dulu tidak, jadi setelah refresh
      // lagu playlist impor yang tidak ketemu lewat lookup iTunes
      // tampil sebagai placeholder angka ("6773012352 / MallSound
      // Studio"). Data impor lengkap tersimpan di localStorage.
      ...importedTracks,
      ...catalogTracks,
      ...recentlyPlayed,
      ...Object.values(resolvedSavedTracks),
      ...DJ_INDO_TRACKS,
      ...SHOEGAZE_INDO_TRACKS,
      ...MOOD_TRACKS,
      ...GENRE_TRACKS,
      ...ARTIST_CATALOG_TRACKS,
      ...BUILT_IN_TRACKS,
    ].forEach((t) => {
      const existing = map.get(t.id);
      if (existing) {
        // Prefer the entry that already has a resolved YouTube videoId
        // (e.g. from the pre-fetch into resolvedSavedTracks), so sequential
        // playback can load the next track synchronously instead of
        // re-resolving it at track-change time in a background tab.
        if (!existing.youtubeVideoId && t.youtubeVideoId) {
          map.set(t.id, t);
        }
        return;
      }
      const key = normKey(t);
      const keptId = seenKeys.get(key);
      if (keptId) {
        const kept = map.get(keptId);
        if (kept && !kept.youtubeVideoId && t.youtubeVideoId) {
          map.set(keptId, { ...kept, youtubeVideoId: t.youtubeVideoId });
        }
        return;
      }
      seenKeys.set(key, t.id);
      map.set(t.id, t);
    });
    return Array.from(map.values());
  }, [localSessionTracks, cloudCustomTracks, importedTracks, catalogTracks, recentlyPlayed, resolvedSavedTracks]);

  // Lookup saved iTunes IDs for Playlists & Favorites
  useEffect(() => {
    const neededIds = new Set<string>();
    Object.keys(favoriteIds).forEach((id) => {
      if (id.startsWith('itunes_') && !resolvedSavedTracks[id]) neededIds.add(id);
    });
    localFavorites.forEach((id) => {
      if (id.startsWith('itunes_') && !resolvedSavedTracks[id]) neededIds.add(id);
    });
    allPlaylists.forEach((pl) => {
      pl.trackIds.forEach((id) => {
        if (id.startsWith('itunes_') && !resolvedSavedTracks[id]) neededIds.add(id);
      });
    });

    const arr = Array.from(neededIds);
    if (arr.length === 0) return;

    lookupCatalogTracksByIds(arr).then((tracks) => {
      if (tracks.length > 0) {
        setResolvedSavedTracks((prev) => {
          const next = { ...prev };
          tracks.forEach((t) => {
            next[t.id] = t;
          });
          return next;
        });
      }
    });
  }, [favoriteIds, localFavorites, allPlaylists, resolvedSavedTracks]);

  // Auth Listener
  useEffect(() => {
    // Selesaikan login Google jalur redirect (dipakai di APK Android);
    // onAuthStateChanged di bawah yang memuat user + datanya.
    completeGoogleRedirectSignIn().catch((err: unknown) => {
      const msg =
        err instanceof Error ? err.message : 'Gagal masuk dengan Google';
      setAuthBannerError(msg);
    });
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Firestore Real-Time Listeners
  useEffect(() => {
    if (!isAuthReady || !user) {
      setCloudPlaylists([]);
      setCloudPlaylistsLoaded(false);
      setCloudHistoryIds([]);
      migratedUidRef.current = '';
      historyLoadedUidRef.current = '';
      historyDocExistsRef.current = false;
      lastSyncedHistoryRef.current = '';
      setFavoriteIds({});
      setCloudCustomTracks([]);
      return;
    }

    const playlistsQuery = query(
      collection(db, 'playlists'),
      where('ownerId', '==', user.uid)
    );
    const unsubPlaylists = onSnapshot(
      playlistsQuery,
      (snap) => {
        const list: Playlist[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Playlist'),
            description: String(data.description || ''),
            coverTheme: (data.coverTheme as PlaylistCoverTheme) || 'amber',
            trackIds: Array.isArray(data.trackIds) ? data.trackIds : [],
            ownerId: String(data.ownerId || user.uid),
            ownerName: String(data.ownerName || 'Pengguna'),
            isPublic: Boolean(data.isPublic),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        });
        // v118: dokumen histori bukan playlist — pisahkan.
        const hist = list.find((pl) => pl.id === `history_${user.uid}`);
        if (hist) {
          historyDocExistsRef.current = true;
          setCloudHistoryIds(hist.trackIds);
        }
        setCloudPlaylists(list.filter((pl) => !pl.id.startsWith('history_')));
        setCloudPlaylistsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'playlists');
      }
    );

    const favoritesQuery = query(
      collection(db, 'favorites'),
      where('ownerId', '==', user.uid)
    );
    const unsubFavorites = onSnapshot(
      favoritesQuery,
      (snap) => {
        const map: Record<string, string> = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          if (data.trackId) {
            map[String(data.trackId)] = d.id;
          }
        });
        setFavoriteIds(map);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'favorites');
      }
    );

    const customTracksQuery = query(
      collection(db, 'customTracks'),
      where('ownerId', '==', user.uid)
    );
    const unsubCustomTracks = onSnapshot(
      customTracksQuery,
      (snap) => {
        const tracks: Track[] = snap.docs.map((d) => {
          const data = d.data();
          const dur = Number(data.durationSec) || 160;
          const rawLyrics = String(data.lyricsText || '');
          return {
            id: d.id,
            title: String(data.title || 'Lagu Kustom'),
            artist: String(data.artist || 'Musisi Mandiri'),
            album: String(data.album || 'Single Mandiri'),
            genre: (data.genre as GenreType) || 'Indie Senja',
            durationSec: dur,
            coverUrl: COVER_INDIE_SENJA,
            audioUrl: String(data.audioUrl || 'synth://custom-studio'),
            bitrateLabel: '24-bit / Cloud Master',
            releaseYear: 2026,
            playsCount: 1,
            lyrics: parseLyricsLines(rawLyrics, dur),
            isCustom: true,
            ownerId: String(data.ownerId || user.uid),
            ownerName: String(data.ownerName || 'Pengguna'),
          };
        });
        setCloudCustomTracks(tracks);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'customTracks');
      }
    );

    return () => {
      unsubPlaylists();
      unsubFavorites();
      unsubCustomTracks();
    };
  }, [isAuthReady, user]);

  // v118 — MIGRASI PLAYLIST LOKAL KE AKUN. Playlist yang dibuat/diimpor
  // sebelum login hanya ada di localStorage perangkat ini; saat login,
  // yang belum ada di cloud diunggah ke Firestore supaya aman dan bisa
  // dibuka di perangkat lain dengan akun yang sama. Playlist lokal
  // TIDAK pernah hilang saat login (allPlaylists menggabungkan lokal +
  // cloud), migrasi ini membuatnya ikut tersimpan di akun.
  useEffect(() => {
    if (!user || !cloudPlaylistsLoaded) return;
    if (migratedUidRef.current === user.uid) return;
    migratedUidRef.current = user.uid;
    const cloudIds = new Set(cloudPlaylists.map((pl) => pl.id));
    const missing = localPlaylists.filter(
      (pl) => !cloudIds.has(pl.id) && !pl.id.startsWith('history_'),
    );
    if (missing.length === 0) return;
    (async () => {
      let ok = 0;
      for (const pl of missing) {
        try {
          await setDoc(doc(db, 'playlists', pl.id), {
            title: (pl.title || 'Playlist').slice(0, 80),
            description: (pl.description || '').slice(0, 300),
            coverTheme: ['amber', 'emerald', 'indigo', 'rose', 'slate'].includes(
              pl.coverTheme,
            )
              ? pl.coverTheme
              : 'slate',
            trackIds: pl.trackIds.slice(0, 50),
            ownerId: user.uid,
            ownerName: (user.displayName || user.email || 'Pengguna').slice(0, 80),
            isPublic: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          ok += 1;
        } catch (err) {
          console.warn('Migrasi playlist lokal ke akun gagal:', pl.id, err);
        }
      }
      if (ok > 0) {
        showToast(
          `✓ ${ok} playlist kamu tersimpan ke akun — aman dibuka di perangkat lain`,
        );
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, cloudPlaylistsLoaded]);

  // v118 — HISTORI PUTAR DARI AKUN: gabungkan histori cloud ke
  // "Dengar lagi" perangkat ini (histori lokal tetap di depan).
  useEffect(() => {
    if (!user || !cloudPlaylistsLoaded) return;
    if (historyLoadedUidRef.current === user.uid) return;
    historyLoadedUidRef.current = user.uid;
    const ids = cloudHistoryIds.filter((id) => id.startsWith('itunes_'));
    lastSyncedHistoryRef.current = ids.join(',');
    if (ids.length === 0) return;
    lookupCatalogTracksByIds(ids)
      .then((tracks) => {
        if (tracks.length === 0) return;
        const byId = new Map(tracks.map((t) => [t.id, t]));
        const ordered = ids
          .map((id) => byId.get(id))
          .filter((t): t is Track => Boolean(t));
        if (ordered.length === 0) return;
        setRecentlyPlayed((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          const merged = [
            ...prev,
            ...ordered.filter((t) => !seen.has(t.id)),
          ].slice(0, 30);
          try {
            localStorage.setItem(
              'mallsound_recently_played',
              JSON.stringify(merged),
            );
          } catch {
            // ignore
          }
          return merged;
        });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, cloudPlaylistsLoaded, cloudHistoryIds]);

  // v118 — HISTORI PUTAR KE AKUN: simpan id lagu terakhir (yang bisa
  // dicari ulang di perangkat lain) ke dokumen history_<uid>, jeda
  // 4 detik supaya tidak menulis tiap ganti lagu beruntun.
  useEffect(() => {
    if (!user || !cloudPlaylistsLoaded) return;
    if (historyLoadedUidRef.current !== user.uid) return;
    const ids = recentlyPlayed
      .map((t) => t.id)
      .filter((id) => id.startsWith('itunes_'))
      .slice(0, 30);
    const key = ids.join(',');
    if (!key || lastSyncedHistoryRef.current === key) return;
    const timer = setTimeout(async () => {
      lastSyncedHistoryRef.current = key;
      const ref = doc(db, 'playlists', `history_${user.uid}`);
      try {
        if (historyDocExistsRef.current) {
          await updateDoc(ref, {
            trackIds: ids,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            title: 'Riwayat Putar',
            description: 'Histori lagu terakhir yang kamu putar',
            coverTheme: 'slate',
            trackIds: ids,
            ownerId: user.uid,
            ownerName: (user.displayName || user.email || 'Pengguna').slice(0, 80),
            isPublic: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          historyDocExistsRef.current = true;
        }
      } catch (err) {
        console.warn('Sinkron histori ke akun gagal:', err);
        lastSyncedHistoryRef.current = '';
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, [user, cloudPlaylistsLoaded, recentlyPlayed]);

  // Wire Web Audio Engine Callbacks
  useEffect(() => {
    studioAudioEngine.setCallbacks(
      (time, dur) => {
        if (engineMode === 'hifi-eq') {
          setCurrentTimeSec(time);
          setDurationSec(dur);
        }
      },
      () => {
        if (engineMode === 'hifi-eq') {
          handleNextTrack(true);
        }
      }
    );
  });

  const handleSwitchEngineMode = (nextMode: PlaybackEngineMode) => {
    if (nextMode === engineMode) return;
    setEngineMode(nextMode);
    setCurrentTimeSec(0);
    if (nextMode === 'yt-music') {
      studioAudioEngine.pause();
      setDurationSec(currentTrack.durationSec);
      if (!currentYtVideoId) {
        const switchedTrackId = currentTrack.id;
        resolveYouTubeVideoId(currentTrack.title, currentTrack.artist, currentTrack.id, currentTrack.durationSec).then(
          (ytData) => {
            // v95 — stale-resolve guard (see enrichTrackMetadata).
            if (currentTrackIdRef.current !== switchedTrackId) return;
            setCurrentYtVideoId(ytData.videoId);
            setCurrentYtCandidates(ytData.candidates);
          }
        );
      }
    } else {
      studioAudioEngine.loadTrack(currentTrack, isPlaying);
    }
  };

  // Drive the YouTube stage through the adapter (v52). Falls back to the
  // direct state updates if the adapter is not constructed yet (only
  // possible before mount — handleSelectTrack never runs that early).
  const loadYouTubeTrack = (playerTrack: PlayerTrack) => {
    if (youTubePlayerRef.current) {
      youTubePlayerRef.current.load(playerTrack);
    } else {
      setCurrentYtVideoId(playerTrack.youtubeVideoId ?? null);
      setCurrentYtCandidates(
        playerTrack.candidateIds && playerTrack.candidateIds.length > 0
          ? playerTrack.candidateIds
          : playerTrack.youtubeVideoId
          ? [playerTrack.youtubeVideoId]
          : []
      );
    }
  };

  const handleSelectTrack = (
    track: Track,
    forceMode?: PlaybackEngineMode,
    openFullScreen = false,
    contextTracks?: Track[],
    preserveQueue = false
  ) => {
    // Add to recently played
    // v74 — dedupe berdasarkan judul + artis yang dinormalisasi, bukan
    // hanya id: lagu yang sama bisa masuk lewat dua jalur (mis. katalog
    // mood vs hasil pencarian iTunes) dengan id berbeda dan urutan nama
    // artis berbeda ("Tenxi, Naykilla & Jemsii" vs "Tenxi, Jemsii &
    // Naykilla"), sehingga "Baru Diputar" menampilkan lagu yang sama
    // dua kali.
    const normKey = (t: Track) =>
      `${t.title.trim().toLowerCase()}|${t.artist
        .split(/[, &]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .sort()
        .join(',')}`;
    setRecentlyPlayed((prev) => {
      const filtered = prev.filter((t) => normKey(t) !== normKey(track));
      const updated = [track, ...filtered].slice(0, 30);
      try {
        localStorage.setItem('mallsound_recently_played', JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    // Manage locked playback queue
    if (!preserveQueue) {
      if (contextTracks && contextTracks.length > 0) {
        const idx = contextTracks.findIndex((t) => t.id === track.id);
        const upcoming = idx !== -1
          ? contextTracks.slice(idx + 1)
          : contextTracks.filter((t) => t.id !== track.id);
        setPlaybackQueue(upcoming);
        try {
          localStorage.setItem('mallsound_playback_queue', JSON.stringify(upcoming));
        } catch {}
      } else {
        // If track was clicked directly within the active queue drawer
        const qIdx = playbackQueue.findIndex((t) => t.id === track.id);
        if (qIdx !== -1) {
          const upcoming = playbackQueue.slice(qIdx + 1);
          setPlaybackQueue(upcoming);
          try {
            localStorage.setItem('mallsound_playback_queue', JSON.stringify(upcoming));
          } catch {}
        }
      }
    }

    const isLocalBlob = track.audioUrl.startsWith('blob:');
    const targetMode: PlaybackEngineMode = isLocalBlob
      ? 'hifi-eq'
      : forceMode || 'yt-music';

    if (targetMode !== engineMode) {
      setEngineMode(targetMode);
    }
    if (forceMode === 'yt-music') {
      setStageMode('video');
    }

    if (openFullScreen) {
      setIsFullScreenPlayerOpen(true);
    }

    backgroundAudioService.ensureAudioActive();

    if (currentTrack.id === track.id && !forceMode) {
      if (!isPlaying) {
        handleTogglePlay();
      } else if (durationSec > 5 && currentTimeSec >= durationSec - 2) {
        // Advance jatuh ke lagu yang sama (antrean isi 1 / duplikat)
        // dan lagu sudah di ujung: putar ulang dari 0, jangan macet
        // diam di keadaan ENDED.
        setYtSeekRequest({ sec: 0, nonce: Date.now() });
        setCurrentTimeSec(0);
        setIsPlaying(true);
      }
      return;
    }

    // Adapter routing (v55 rollback): only Audius tracks go through the
    // PlayerManager (AudiusPlayer <audio>). Every other track falls through
    // to the YouTube flow below (YouTubeMusicPlayer IFrame, foreground).
    // The RemoteAudioPlayer route is disabled — it is not called anymore.
    if (targetMode !== 'hifi-eq' && track.audiusTrackId && playerManagerRef.current) {
      playerManagerRef.current.playTrack(track);
      return;
    }

    // Leaving an adapter track: stop the shared <audio> element and
    // re-enable the YouTube stage before the YT fallback below runs.
    if (audiusActive || remoteActive) {
      audiusPlayerRef.current?.pause();
      remotePlayerRef.current?.pause();
      setAudiusActive(false);
      setRemoteActive(false);
    }

    setResolvedSavedTracks((prev) => ({ ...prev, [track.id]: track }));
    setCurrentTrack(track);
    currentTrackIdRef.current = track.id;
    setCurrentTimeSec(0);
    setDurationSec(track.durationSec);

    // Synchronous immediate video ID resolution for seamless playback
    let immediateYtId: string | null = track.youtubeVideoId || null;
    if (!immediateYtId) {
      immediateYtId = lookupVerifiedVideoId(track.title, track.artist);
    }
    // Two-player flip: if the standby player already holds this track AND
    // is actually playing (muted), switch the audible role to it instead of
    // loading the video into the main player (which cannot start while hidden).
    // NOTE: do NOT seek to 0 here. The user's v48 log proved a seek while
    // hidden re-buffers the already-playing standby and it gets stuck at
    // BUFFERING (the hidden-tab play gate blocks the resume). Just unmute
    // and let it continue from where it already is — the song is heard from
    // mid-way instead of silence.
    const canFlip =
      targetMode !== 'hifi-eq' &&
      standbyVideoId !== null &&
      standbyTrackId === track.id &&
      standbyIsPlaying &&
      (immediateYtId === null || immediateYtId === standbyVideoId);
    if (canFlip) {
      const nextActive = activePlayer === 'A' ? 'B' : 'A';
      setActivePlayer(nextActive);
      loadYouTubeTrack({
        id: track.id,
        title: track.title,
        artist: track.artist,
        youtubeVideoId: standbyVideoId,
        candidateIds: standbyCandidates.length > 0 ? standbyCandidates : [standbyVideoId],
        coverUrl: track.coverUrl,
        durationSec: track.durationSec,
      });
      // v66 — mulai dari detik 0: standby sudah memutar lagu ini (mute) sejak
      // sebelum ganti lagu, bahkan di-loop, jadi tanpa seek lagu berikutnya
      // terdengar dari tengah-tengah, bukan dari 0:00. Seek hanya saat tab
      // tidak hidden (ekstensi Always Active Window membuat document.hidden
      // false walau di latar belakang, jadi seek jalan di sana). Saat tab
      // benar-benar hidden tanpa ekstensi, seek bisa bikin player stall
      // (bukti v48) — lewati saja, biar tetap bunyi dari tengah ketimbang diam.
      // v127 — di desktop seek ke 0 tetap dilakukan walau tab
      // tersembunyi (gerbang stall v48 itu khusus HP). Tanpa ini lagu
      // berikutnya di laptop terdengar dari bagian akhir karena
      // standby sudah memutarnya (mute) sejak lagu sebelumnya mulai.
      const isMobileUa = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
      // Di APK Android halaman dijaga selalu aktif oleh shell native,
      // sama seperti ekstensi Always Active Window di Lemur, jadi
      // seek ke 0 aman dan lagu berikutnya mulai dari awal.
      if (!document.hidden || !isMobileUa || /MallSoundAndroid/.test(navigator.userAgent)) {
        setYtSeekRequest({ sec: 0, nonce: Date.now() });
      }
      setStandbyVideoId(null);
      setStandbyTrackId(null);
      setStandbyCandidates([]);
      setStandbyIsPlaying(false);
      dbg(`flip to standby player ${nextActive}: "${track.title}" (${standbyVideoId}) hidden=${document.hidden}`);
    } else if (immediateYtId) {
      loadYouTubeTrack({
        id: track.id,
        title: track.title,
        artist: track.artist,
        youtubeVideoId: immediateYtId,
        candidateIds: [immediateYtId],
        coverUrl: track.coverUrl,
        durationSec: track.durationSec,
      });
      if (immediateYtId === currentYtVideoId) {
        // Video yang sama dengan lagu sebelumnya: prop videoId tidak
        // berubah, player tetap di ENDED lagu lama. Seek ke 0 supaya
        // lagu ini benar-benar mulai, bukan macet/ngulang diam.
        setYtSeekRequest({ sec: 0, nonce: Date.now() });
      }
    }

    setIsPlaying(true);

    dbg(`select track: "${track.title}" - ${track.artist} immediateYtId=${immediateYtId || 'NONE'} flip=${canFlip} hidden=${document.hidden}`);

    if (targetMode === 'hifi-eq') {
      studioAudioEngine.loadTrack(track, true);
    } else {
      studioAudioEngine.pause();
    }

    // On a flip, skip the video-ID resolution (the standby already has the
    // right video loaded) but still fetch lyrics.
    enrichTrackMetadata(track, canFlip);
  };

  const handleTogglePlay = () => {
    backgroundAudioService.ensureAudioActive();
    if (isPlaying) {
      if (audiusActive) {
        audiusPlayerRef.current?.pause();
      } else if (engineMode === 'hifi-eq') {
        studioAudioEngine.pause();
      }
      setIsPlaying(false);
    } else {
      if (audiusActive) {
        void audiusPlayerRef.current?.play();
      } else if (engineMode === 'hifi-eq') {
        if (currentTimeSec === 0) {
          studioAudioEngine.loadTrack(currentTrack, true);
        } else {
          studioAudioEngine.play();
        }
      } else {
        // Ensure YouTube player has a valid non-null videoId
        if (!currentYtVideoId) {
          let fallbackId = currentTrack.youtubeVideoId || null;
          if (!fallbackId) {
            fallbackId = lookupVerifiedVideoId(currentTrack.title, currentTrack.artist);
          }
          if (!fallbackId) fallbackId = 'Ch3l_Q9PxpQ';
          loadYouTubeTrack({
            id: currentTrack.id,
            title: currentTrack.title,
            artist: currentTrack.artist,
            youtubeVideoId: fallbackId,
            candidateIds: [fallbackId],
            coverUrl: currentTrack.coverUrl,
            durationSec: currentTrack.durationSec,
          });
        }
      }
      setIsPlaying(true);
    }
  };

  // v108 — Sleep timer: jeda musik otomatis setelah X menit.
  // Diatur dari menu titik tiga pemutar layar penuh; tetap berjalan
  // walau pemutar ditutup. Ref dipakai supaya callback timeout membaca
  // keadaan terbaru (bukan tangkapan lama saat timer dipasang).
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const sleepTimerTimeoutRef = useRef<number | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const audiusActiveRef = useRef(audiusActive);
  const engineModeRef = useRef(engineMode);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => { audiusActiveRef.current = audiusActive; }, [audiusActive]);
  useEffect(() => { engineModeRef.current = engineMode; }, [engineMode]);

  const handleSetSleepTimer = (minutes: number | null) => {
    if (sleepTimerTimeoutRef.current) {
      window.clearTimeout(sleepTimerTimeoutRef.current);
      sleepTimerTimeoutRef.current = null;
    }
    if (!minutes) {
      setSleepTimerEndsAt(null);
      setSleepTimerMinutes(null);
      return;
    }
    setSleepTimerMinutes(minutes);
    setSleepTimerEndsAt(Date.now() + minutes * 60000);
    sleepTimerTimeoutRef.current = window.setTimeout(() => {
      sleepTimerTimeoutRef.current = null;
      setSleepTimerEndsAt(null);
      setSleepTimerMinutes(null);
      if (isPlayingRef.current) {
        if (audiusActiveRef.current) {
          audiusPlayerRef.current?.pause();
        } else if (engineModeRef.current === 'hifi-eq') {
          studioAudioEngine.pause();
        }
        setIsPlaying(false);
        showToast('Sleep timer selesai — musik dijeda');
      }
    }, minutes * 60000);
  };

  const displayedTracks = useMemo(() => {
    const activePlaylist = allPlaylists.find((p) => p.id === activePlaylistId) || null;
    if (activePlaylist) {
      return allKnownTracks.filter((t) => activePlaylist.trackIds.includes(t.id));
    }
    return allKnownTracks;
  }, [allPlaylists, activePlaylistId, allKnownTracks]);

  // Pre-fetch YouTube video ID for the upcoming track in queue + arm the
  // standby (pre-roll) player with it, so the next track is already playing
  // (muted) before the tab is hidden.
  // MUST be placed AFTER displayedTracks & allKnownTracks declarations to avoid TDZ error
  useEffect(() => {
    // v95 — generation for the stale pre-roll guard below.
    const gen = ++preloadGenRef.current;
    let nextTrackToPreload: Track | null = null;
    if (playbackQueue.length > 0) {
      nextTrackToPreload = playbackQueue[0];
    } else {
      const queue = displayedTracks.length > 0 ? displayedTracks : allKnownTracks;
      const idx = queue.findIndex((t) => t.id === currentTrack.id);
      if (idx !== -1 && idx + 1 < queue.length) {
        nextTrackToPreload = queue[idx + 1];
      }
    }

    if (!nextTrackToPreload) return;

    // Arm the standby player with the next track's videoId so it can
    // start playing (muted) while the tab is still visible.
    const armStandby = (vid: string, candidates: string[]) => {
      if (vid && vid !== currentYtVideoId) {
        setStandbyTrackId(nextTrackToPreload!.id);
        setStandbyVideoId(vid);
        setStandbyCandidates(candidates.length > 0 ? candidates : [vid]);
        dbg(`standby arm: "${nextTrackToPreload!.title}" -> ${vid}`);
      }
    };

    if (nextTrackToPreload.youtubeVideoId) {
      armStandby(nextTrackToPreload.youtubeVideoId, [nextTrackToPreload.youtubeVideoId]);
      return;
    }

    const immediateId = lookupVerifiedVideoId(nextTrackToPreload.title, nextTrackToPreload.artist);
    if (immediateId) {
      armStandby(immediateId, [immediateId]);
      return;
    }

    const targetId = nextTrackToPreload.id;
    resolveYouTubeVideoId(nextTrackToPreload.title, nextTrackToPreload.artist, nextTrackToPreload.id, nextTrackToPreload.durationSec)
      .then((yt) => {
        // v95 — STALE PRE-ROLL GUARD: if the user changed track while this
        // resolve was in flight, the effect re-ran with a new generation;
        // an old resolve must not arm the standby with the old next track.
        if (gen !== preloadGenRef.current) return;
        if (yt.videoId) {
          setPlaybackQueue((prev) =>
            prev.map((t) => (t.id === targetId ? { ...t, youtubeVideoId: yt.videoId! } : t))
          );
          setResolvedSavedTracks((prev) => {
            const existing = prev[targetId];
            if (existing) {
              return { ...prev, [targetId]: { ...existing, youtubeVideoId: yt.videoId! } };
            }
            return prev;
          });
          armStandby(yt.videoId, yt.candidates && yt.candidates.length > 0 ? yt.candidates : [yt.videoId]);
        }
      })
      .catch(() => {});
  }, [currentTrack.id, playbackQueue, displayedTracks, allKnownTracks]);

  // Keep the PlayerManager's queue in sync with the app's effective
  // sequence (v52) so its next()/prev() and defer decisions walk the same
  // list the UI shows: the playback queue first, otherwise the displayed
  // list. The manager never mutates App's queue — it only reads it here.
  useEffect(() => {
    const mgr = playerManagerRef.current;
    if (!mgr) return;
    let list: Track[];
    let idx: number;
    if (playbackQueue.length > 0) {
      list = [currentTrack, ...playbackQueue];
      idx = 0;
    } else {
      list = displayedTracks.length > 0 ? displayedTracks : allKnownTracks;
      idx = list.findIndex((t) => t.id === currentTrack.id);
      if (idx === -1) {
        list = [currentTrack, ...list];
        idx = 0;
      }
    }
    mgr.setQueue(list, idx);
  }, [currentTrack.id, playbackQueue, displayedTracks, allKnownTracks]);

  const handleToggleShuffle = () => {
    const nextShuffle = !isShuffle;
    setIsShuffle(nextShuffle);
    try {
      localStorage.setItem('mallsound_is_shuffle', JSON.stringify(nextShuffle));
    } catch {}

    if (nextShuffle) {
      if (playbackQueue.length > 1) {
        setPlaybackQueue((prev) => {
          const shuffled = [...prev].sort(() => Math.random() - 0.5);
          try {
            localStorage.setItem('mallsound_playback_queue', JSON.stringify(shuffled));
          } catch {}
          return shuffled;
        });
      }
      showToast('🔀 Mode Acak (Shuffle): AKTIF');
    } else {
      showToast('➡️ Mode Acak: NONAKTIF (Putar Urut)');
    }
  };

  const handleToggleRepeat = () => {
    let nextMode: RepeatMode = 'off';
    if (repeatMode === 'off') {
      nextMode = 'all';
      showToast('🔁 Ulangi Semua: Loop Playlist Aktif');
    } else if (repeatMode === 'all') {
      nextMode = 'one';
      showToast(`🔂 Ulangi 1 Lagu: "${currentTrack.title}" diputar ulang terus`);
    } else {
      nextMode = 'off';
      showToast('➡️ Putar Ulang: NONAKTIF');
    }
    setRepeatMode(nextMode);
    try {
      localStorage.setItem('mallsound_repeat_mode', nextMode);
    } catch {}
  };

  // Autoplay cerdas: saat antrean hampir habis, tambahkan lagu mirip
  // (artis sama / genre sama) supaya musik tidak berhenti diam.
  const autoplaySeedRef = useRef<string>('');
  useEffect(() => {
    if (!isPlaying || playbackQueue.length > 2) return;
    if (!currentTrack?.id) return;
    // Seed per lagu + sisa antrean: kalau pencarian gagal/kosong,
    // antrean menyusut (2->1->0) memicu coba lagi, bukan menyerah
    // selamanya lalu lagu terakhir ngulang/macet.
    const seedKey = `${currentTrack.id}:${playbackQueue.length}`;
    if (autoplaySeedRef.current === seedKey) return;
    autoplaySeedRef.current = seedKey;
    let cancelled = false;
    (async () => {
      try {
        const queries = [currentTrack.artist, currentTrack.genre || 'Pop Indonesia'];
        const results = await Promise.all(
          queries.map((q) =>
            searchCatalogWithMeta(q, 12).then((r) => r.tracks).catch(() => [] as Track[])
          )
        );
        if (cancelled) return;
        setPlaybackQueue((prev) => {
          // Anti-ngulang: dedupe judul+artis (id bisa beda untuk lagu
          // sama) terhadap lagu sekarang, antrean, DAN yang baru saja
          // diputar. Dulu autoplay bisa memasukkan lagi lagu yang baru
          // kesetel karena id-nya berbeda.
          const normKey = (t: Track) =>
            `${t.title.trim().toLowerCase()}|${t.artist
              .split(/[, &]+/)
              .map((x) => x.trim().toLowerCase())
              .filter(Boolean)
              .sort()
              .join(',')}`;
          const knownIds = new Set([currentTrack.id, ...prev.map((t) => t.id)]);
          const knownKeys = new Set([
            normKey(currentTrack),
            ...prev.map(normKey),
            ...recentlyPlayed.slice(0, 15).map(normKey),
          ]);
          const seenFresh = new Set<string>();
          const fresh = results
            .flat()
            .filter((t) => {
              const k = normKey(t);
              if (knownIds.has(t.id) || knownKeys.has(k) || seenFresh.has(k)) return false;
              seenFresh.add(k);
              return true;
            })
            .sort(() => Math.random() - 0.5)
            .slice(0, 10);
          if (fresh.length === 0) return prev;
          const updated = [...prev, ...fresh];
          try {
            localStorage.setItem('mallsound_playback_queue', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      } catch {
        // Autoplay gagal: antrean lama tetap jalan seperti biasa.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPlaying, playbackQueue.length, currentTrack?.id, recentlyPlayed]);

  const handleNextTrack = (fromEnded = false) => {
    // Adapter path (v52): for YouTube/Audius playback the PlayerManager
    // owns the advance (queue walk + background defer rule). The legacy
    // logic below stays for the hifi-eq engine.
    if (engineMode !== 'hifi-eq' && playerManagerRef.current) {
      // fromEnded diteruskan: repeat-one hanya saat lagu habis sendiri,
      // tombol Next manual selalu pindah lagu.
      playerManagerRef.current.next(fromEnded);
      return;
    }

    // 1. REPEAT ONE check: If track finished naturally and repeat is 'one', replay current track from 0:00!
    if (fromEnded && repeatMode === 'one') {
      if (engineMode === 'hifi-eq') {
        studioAudioEngine.seek(0);
        studioAudioEngine.play();
      } else {
        setYtSeekRequest({ sec: 0, nonce: Date.now() });
      }
      setCurrentTimeSec(0);
      setIsPlaying(true);
      return;
    }

    // 2. Playback Queue priority (YouTube Music style queue)
    if (playbackQueue.length > 0) {
      let nextTrack: Track;
      if (isShuffle && playbackQueue.length > 1) {
        const randomIdx = Math.floor(Math.random() * playbackQueue.length);
        nextTrack = playbackQueue[randomIdx];
        setPlaybackQueue((prev) => {
          const updated = prev.filter((_, i) => i !== randomIdx);
          try {
            localStorage.setItem('mallsound_playback_queue', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      } else {
        nextTrack = playbackQueue[0];
        setPlaybackQueue((prev) => {
          const updated = prev.slice(1);
          try {
            localStorage.setItem('mallsound_playback_queue', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      }
      handleSelectTrack(nextTrack, undefined, isFullScreenPlayerOpen, undefined, true);
      return;
    }

    // 3. Fallback queue resolution (DJ tracks if on DJ page, playlist tracks if playlist, else catalog)
    let queue = displayedTracks;
    if (activeTab === 'dj' && DJ_INDO_TRACKS.length > 0) {
      queue = DJ_INDO_TRACKS;
    } else if (activePlaylistId) {
      const activePlaylist = allPlaylists.find((p) => p.id === activePlaylistId);
      if (activePlaylist && activePlaylist.trackIds.length > 0) {
        queue = allKnownTracks.filter((t) => activePlaylist.trackIds.includes(t.id));
      }
    }
    if (!queue || queue.length === 0) {
      queue = allKnownTracks;
    }
    if (queue.length === 0) return;

    // 4. Shuffle selection across queue
    if (isShuffle && queue.length > 1) {
      const candidates = queue.filter((t) => t.id !== currentTrack.id);
      const randomTrack = candidates[Math.floor(Math.random() * candidates.length)] || queue[0];
      handleSelectTrack(randomTrack, undefined, isFullScreenPlayerOpen);
      return;
    }

    // 5. Sequential playback
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    if (idx === -1) {
      handleSelectTrack(queue[0], undefined, isFullScreenPlayerOpen);
      return;
    }

    const nextIdx = idx + 1;
    if (nextIdx >= queue.length) {
      // Continuous Auto-Play: If queue reaches the end, loop seamlessly to start or pick from catalog
      if (queue.length > 1) {
        handleSelectTrack(queue[0], undefined, isFullScreenPlayerOpen);
      } else {
        const otherTracks = allKnownTracks.filter((t) => t.id !== currentTrack.id);
        const nextSong = otherTracks.length > 0 ? otherTracks[0] : queue[0];
        handleSelectTrack(nextSong, undefined, isFullScreenPlayerOpen);
      }
      return;
    }

    handleSelectTrack(queue[nextIdx], undefined, isFullScreenPlayerOpen);
  };

  const handlePrevTrack = () => {
    // Adapter path (v52): PlayerManager owns prev (restart / defer rule).
    // The legacy logic below stays for the hifi-eq engine.
    if (engineMode !== 'hifi-eq' && playerManagerRef.current) {
      playerManagerRef.current.prev();
      return;
    }

    if (currentTimeSec > 4) {
      if (engineMode === 'hifi-eq') {
        studioAudioEngine.seek(0);
      } else {
        setYtSeekRequest({ sec: 0, nonce: Date.now() });
      }
      setCurrentTimeSec(0);
      return;
    }

    let queue = displayedTracks;
    if (activeTab === 'dj' && DJ_INDO_TRACKS.length > 0) {
      queue = DJ_INDO_TRACKS;
    } else if (activePlaylistId) {
      const activePlaylist = allPlaylists.find((p) => p.id === activePlaylistId);
      if (activePlaylist && activePlaylist.trackIds.length > 0) {
        queue = allKnownTracks.filter((t) => activePlaylist.trackIds.includes(t.id));
      }
    }
    if (!queue || queue.length === 0) {
      queue = allKnownTracks;
    }
    if (queue.length === 0) return;

    if (isShuffle && queue.length > 1) {
      const candidates = queue.filter((t) => t.id !== currentTrack.id);
      const randomTrack = candidates[Math.floor(Math.random() * candidates.length)] || queue[0];
      handleSelectTrack(randomTrack, undefined, isFullScreenPlayerOpen);
      return;
    }

    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = (idx - 1 + queue.length) % queue.length;
    handleSelectTrack(queue[prevIdx], undefined, isFullScreenPlayerOpen);
  };

  // Unified seek (v55 rollback): Audius <audio> seeks directly; hifi-eq
  // uses the studio engine; YouTube uses the seek request prop.
  const handleSeek = (sec: number) => {
    setCurrentTimeSec(sec);
    if (audiusActive) {
      audiusPlayerRef.current?.seek(sec);
    } else if (engineMode === 'hifi-eq') {
      studioAudioEngine.seek(sec);
    } else {
      setYtSeekRequest({ sec, nonce: Date.now() });
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setVolume(val);
    setIsMuted(val === 0);
    studioAudioEngine.setMuted(val === 0);
    studioAudioEngine.setVolume(val);
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    studioAudioEngine.setMuted(nextMuted);
  };

  const handlePlaybackRateChange = (rate: number) => {
    setPlaybackRate(rate);
    studioAudioEngine.setPlaybackRate(rate);
  };

  const handleEqBandChange = (bandIndex: number, newGain: number) => {
    setEqGains((prev) => {
      const updated = [...prev] as [number, number, number, number, number];
      updated[bandIndex] = newGain;
      studioAudioEngine.setEqualizerGains(updated);
      return updated;
    });
    setActiveEqPreset('custom');
  };

  const handleApplyFullEqGains = (newGains: [number, number, number, number, number]) => {
    setEqGains(newGains);
    setActiveEqPreset('custom');
    studioAudioEngine.setEqualizerGains(newGains);
  };

  const handleApplyEqPreset = (presetId: string) => {
    const found = EQUALIZER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActiveEqPreset(found.id);
    setEqGains([...found.gains] as [number, number, number, number, number]);
    studioAudioEngine.setEqualizerGains(found.gains);
  };

  const isTrackLiked = (trackId: string): boolean => {
    if (user) {
      return Boolean(favoriteIds[trackId]);
    }
    return localFavorites.includes(trackId);
  };

  const handleToggleLike = async (track: Track, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setResolvedSavedTracks((prev) => ({ ...prev, [track.id]: track }));
    const trackId = track.id;

    if (!user) {
      setLocalFavorites((prev) =>
        prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
      );
      return;
    }

    const existingDocId = favoriteIds[trackId];
    if (existingDocId) {
      const path = `favorites/${existingDocId}`;
      try {
        await deleteDoc(doc(db, 'favorites', existingDocId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    } else {
      const cleanTrackId = trackId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      const favId = `fav_${user.uid.slice(0, 20)}_${cleanTrackId}`.slice(0, 120);
      const path = `favorites/${favId}`;
      try {
        await setDoc(doc(db, 'favorites', favId), {
          trackId: cleanTrackId,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  };

  const handleCreatePlaylist = async (data: {
    title: string;
    description: string;
    coverTheme: PlaylistCoverTheme;
    trackIds: string[];
    isPublic: boolean;
  }) => {
    const cleanTitle = data.title.trim().slice(0, 80) || 'Playlist Baru';
    const playlistId = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const newPlaylist: Playlist = {
      id: playlistId,
      title: cleanTitle,
      description: data.description.trim().slice(0, 300),
      coverTheme: data.coverTheme || 'amber',
      trackIds: data.trackIds || [],
      ownerId: user ? user.uid : 'offline_user',
      ownerName: user ? (user.displayName || user.email || 'Pengguna') : 'Saya',
      isPublic: data.isPublic,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // 1. Save locally immediately
    setLocalPlaylists((prev) => {
      const updated = [newPlaylist, ...prev];
      try {
        localStorage.setItem('mallsound_local_playlists', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setActivePlaylistId(playlistId);
    showToast(`✓ Playlist "${newPlaylist.title}" berhasil dibuat!`);

    // 2. If user is logged in, sync to Firestore
    if (user) {
      const path = `playlists/${playlistId}`;
      try {
        await setDoc(doc(db, 'playlists', playlistId), {
          title: newPlaylist.title,
          description: newPlaylist.description,
          coverTheme: newPlaylist.coverTheme,
          trackIds: newPlaylist.trackIds.slice(0, 50),
          ownerId: user.uid,
          ownerName: newPlaylist.ownerName,
          isPublic: newPlaylist.isPublic,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  };

  const handleCreatePlaylistWithTrack = (title: string, coverTheme: PlaylistCoverTheme, track: Track) => {
    setResolvedSavedTracks((prev) => ({ ...prev, [track.id]: track }));
    handleCreatePlaylist({
      title,
      description: '',
      coverTheme,
      trackIds: [track.id],
      isPublic: false,
    });
  };

  const handleDeletePlaylist = async (playlistId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    // Playlist bawaan MallSound (mis. Shoegaze Indonesia, playlist mood) tidak bisa dihapus.
    if (playlistId === SHOEGAZE_INDO_PLAYLIST_ID || MOOD_PLAYLIST_IDS.has(playlistId) || GENRE_PLAYLIST_IDS.has(playlistId)) {
      showToast('Playlist bawaan MallSound tidak bisa dihapus');
      return;
    }
    // 1. Remove from local playlists
    setLocalPlaylists((prev) => {
      const updated = prev.filter((p) => p.id !== playlistId);
      try {
        localStorage.setItem('mallsound_local_playlists', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    if (activePlaylistId === playlistId) {
      setActivePlaylistId(null);
    }
    showToast('Playlist dihapus');

    // 2. If logged in, delete from Firestore
    if (user) {
      const path = `playlists/${playlistId}`;
      try {
        await deleteDoc(doc(db, 'playlists', playlistId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  };

  const handleAddTrackToPlaylist = async (playlist: Playlist, track: Track) => {
    handleAddTrackToPlaylistById(playlist.id, track);
  };

  const handleAddTrackToPlaylistById = async (playlistId: string, track: Track) => {
    setResolvedSavedTracks((prev) => ({ ...prev, [track.id]: track }));

    setLocalPlaylists((prev) => {
      const updated = prev.map((pl) => {
        if (pl.id === playlistId) {
          const currentTracks = Array.isArray(pl.trackIds) ? pl.trackIds : [];
          const exists = currentTracks.includes(track.id);
          const nextTracks = exists
            ? currentTracks.filter((id) => id !== track.id)
            : [...currentTracks, track.id];
          return { ...pl, trackIds: nextTracks };
        }
        return pl;
      });
      try {
        localStorage.setItem('mallsound_local_playlists', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (user) {
      const targetPl = allPlaylists.find((p) => p.id === playlistId);
      if (targetPl) {
        const currentTracks = Array.isArray(targetPl.trackIds) ? targetPl.trackIds : [];
        const exists = currentTracks.includes(track.id);
        const nextTracks = exists
          ? currentTracks.filter((id) => id !== track.id)
          : [...currentTracks, track.id];
        try {
          await setDoc(
            doc(db, 'playlists', playlistId),
            {
              trackIds: nextTracks.slice(0, 50),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `playlists/${playlistId}`);
        }
      }
    }
  };

  const handleRemoveTrackFromPlaylist = async (playlistId: string, trackId: string) => {
    setLocalPlaylists((prev) => {
      const updated = prev.map((pl) => {
        if (pl.id === playlistId) {
          const currentTracks = Array.isArray(pl.trackIds) ? pl.trackIds : [];
          return { ...pl, trackIds: currentTracks.filter((id) => id !== trackId) };
        }
        return pl;
      });
      try {
        localStorage.setItem('mallsound_local_playlists', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (user) {
      const targetPl = allPlaylists.find((p) => p.id === playlistId);
      if (targetPl) {
        const currentTracks = Array.isArray(targetPl.trackIds) ? targetPl.trackIds : [];
        const nextTracks = currentTracks.filter((id) => id !== trackId);
        try {
          await setDoc(
            doc(db, 'playlists', playlistId),
            {
              trackIds: nextTracks,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `playlists/${playlistId}`);
        }
      }
    }

    showToast('Lagu dihapus dari playlist');
  };

  const handleQueueMultipleTracks = (tracks: Track[]) => {
    setPlaybackQueue(tracks);
    try {
      localStorage.setItem('mallsound_playback_queue', JSON.stringify(tracks));
    } catch {}
    showToast(`✓ ${tracks.length} lagu dimasukkan ke antrean`);
  };

  const handlePlayNext = (track: Track) => {
    setPlaybackQueue((prev) => {
      const filtered = prev.filter((t) => t.id !== track.id);
      const updated = [track, ...filtered];
      try {
        localStorage.setItem('mallsound_playback_queue', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast(`✓ "${track.title}" akan diputar setelah ini`);
  };

  const handleAddToQueue = (track: Track) => {
    setPlaybackQueue((prev) => {
      const filtered = prev.filter((t) => t.id !== track.id);
      const updated = [...filtered, track];
      try {
        localStorage.setItem('mallsound_playback_queue', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast(`✓ "${track.title}" ditambahkan ke antrean`);
  };

  const handleRemoveFromQueue = (trackId: string) => {
    setPlaybackQueue((prev) => {
      const updated = prev.filter((t) => t.id !== trackId);
      try {
        localStorage.setItem('mallsound_playback_queue', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    showToast('✓ Lagu dihapus dari antrean');
  };

  const handleClearQueue = () => {
    setPlaybackQueue([]);
    try {
      localStorage.removeItem('mallsound_playback_queue');
    } catch {}
    showToast('✓ Antrean dibersihkan');
  };

  // v100 — radio yang mirip beneran: antrean diurutkan berlapis, bukan
  // acak dari seluruh katalog: (1) lagu dari artis yang sama (pencocokan
  // seperti halaman artis v90: persis, atau salah satu pihak saat artis
  // di-split ' x ' / ', ' / ' & ' / ' feat. '), (2) lagu se-genre yang
  // sama, (3) baru sisanya dari katalog lain. Tiap lapis diacak di dalam
  // lapisnya sendiri supaya urutan tetap segar.
  const handleStartRadio = (track: Track) => {
    handleSelectTrack(track);
    const others = allKnownTracks.filter((t) => t.id !== track.id);
    const splitArtist = (raw: string): string[] =>
      raw
        .split(/\s+x\s+|\s*,\s*|\s+&\s+|\s+feat\.\s+/i)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    const seedArtists = splitArtist(track.artist);
    const isSameArtist = (candidate: Track): boolean => {
      const cand = candidate.artist.trim().toLowerCase();
      if (cand === track.artist.trim().toLowerCase()) return true;
      const parts = splitArtist(candidate.artist);
      return seedArtists.some((a) => parts.includes(a));
    };
    const shuffle = (arr: Track[]): Track[] => [...arr].sort(() => Math.random() - 0.5);
    const sameArtist = others.filter(isSameArtist);
    const sameArtistIds = new Set(sameArtist.map((t) => t.id));
    const seedGenre = (track.genre || '').trim().toLowerCase();
    const sameGenre = others.filter(
      (t) =>
        !sameArtistIds.has(t.id) &&
        seedGenre !== '' &&
        (t.genre || '').trim().toLowerCase() === seedGenre,
    );
    const sameGenreIds = new Set(sameGenre.map((t) => t.id));
    const rest = others.filter((t) => !sameArtistIds.has(t.id) && !sameGenreIds.has(t.id));
    const shuffled = [...shuffle(sameArtist), ...shuffle(sameGenre), ...shuffle(rest)].slice(0, 15);
    setPlaybackQueue(shuffled);
    try {
      localStorage.setItem('mallsound_playback_queue', JSON.stringify(shuffled));
    } catch {}
    showToast(`Campuran lagu mirip "${track.title}" dimulai`);
  };

  const handleAddCustomTrack = async (trackData: {
    title: string;
    artist: string;
    album: string;
    genre: GenreType;
    audioUrl: string;
    durationSec: number;
    lyricsText: string;
    coverUrl: string;
    isLocalBlob?: boolean;
  }) => {
    const track: Track = {
      id: `custom_${Date.now()}`,
      title: trackData.title,
      artist: trackData.artist,
      album: trackData.album,
      genre: trackData.genre,
      durationSec: trackData.durationSec,
      coverUrl: trackData.coverUrl,
      audioUrl: trackData.audioUrl,
      bitrateLabel: '24-bit / Cloud Master',
      releaseYear: new Date().getFullYear(),
      playsCount: 0,
      lyrics: parseLyricsLines(trackData.lyricsText || '', trackData.durationSec),
      isCustom: true,
    };
    setLocalSessionTracks((prev) => [track, ...prev]);
    handleSelectTrack(track);
  };

  const handleImportPlaylistComplete = async (
    tracks: Track[],
    playlistTitle: string,
    isSingleVideo = false
  ) => {
    // 1. Cache imported tracks in localSessionTracks
    setLocalSessionTracks((prev) => {
      const merged = [...tracks, ...prev];
      return merged.filter((t, idx, self) => self.findIndex((x) => x.id === t.id) === idx);
    });

    // 2. Persist in importedTracks folder state & localStorage
    setImportedTracks((prev) => {
      const merged = [...tracks, ...prev];
      const unique = merged.filter((t, idx, self) => self.findIndex((x) => x.id === t.id) === idx);
      try {
        localStorage.setItem('mallsound_imported_tracks', JSON.stringify(unique));
      } catch {
        // ignore
      }
      return unique;
    });

    tracks.forEach((t) => {
      setResolvedSavedTracks((prev) => ({ ...prev, [t.id]: t }));
    });

    // v87: 1 LAGU (link video YT) — TIDAK membuat playlist. Lagunya cukup
    // masuk folder "Lagu Diimpor" (importedTracks di atas) dan langsung
    // diputar. Playlist (Spotify/YT) tetap membuat playlist seperti biasa,
    // supaya folder "Semua Playlist" tidak tercampur 1-lagu.
    if (isSingleVideo) {
      if (tracks.length > 0) {
        handleSelectTrack(tracks[0], undefined, false);
      }
      return;
    }

    const playlistId = `pl_import_${Date.now()}`;
    const newPlaylist: Playlist = {
      id: playlistId,
      title: playlistTitle.slice(0, 80),
      description: `Diimpor dari Spotify / YouTube (${tracks.length} lagu)`,
      coverTheme: 'slate',
      trackIds: tracks.map((t) => t.id).slice(0, 50),
      ownerId: user?.uid || 'local',
      ownerName: user?.displayName || 'Kurator',
      isPublic: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // v112 — simpan ke playlist lokal + localStorage, sama seperti
    // handleCreatePlaylist. Dulu playlist impor hanya masuk state
    // cloudPlaylists (memori) + Firestore bila login, jadi HILANG saat
    // refresh kalau belum login — yang tersisa cuma lagu-lagunya di
    // folder "Lagu Diimpor", makanya terasa "cuman lagu import".
    setLocalPlaylists((prev) => {
      const updated = [newPlaylist, ...prev.filter((p) => p.id !== playlistId)];
      try {
        localStorage.setItem('mallsound_local_playlists', JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
    setActivePlaylistId(playlistId);
    setActiveTab('library');
    showToast(`✓ Playlist "${newPlaylist.title}" jadi dari link — ${tracks.length} lagu`);

    // Save as cloud playlist if user is signed in
    if (user) {
      try {
        await setDoc(doc(db, 'playlists', playlistId), {
          title: playlistTitle.slice(0, 80),
          description: `Diimpor dari Spotify / YouTube (${tracks.length} lagu)`,
          coverTheme: 'slate',
          trackIds: tracks.map((t) => t.id).slice(0, 50),
          ownerId: user.uid,
          ownerName: user.displayName || 'Kurator',
          isPublic: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Failed to save imported playlist to firestore:', err);
      }
    }

    if (tracks.length > 0) {
      handleSelectTrack(tracks[0], undefined, false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBannerError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google';
      setAuthBannerError(msg);
    }
  };

  // v90 — login email. Masuk ke state `user` yang sama seperti Google,
  // jadi sinkronisasi Firestore (playlist & favorit) langsung ikut jalan
  // tanpa perubahan data layer. Provider Email/Password mungkin belum
  // diaktifkan di Firebase console — kalau begitu Firebase mengembalikan
  // auth/operation-not-allowed dan pesan di bawah yang tampil.
  const mapEmailAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code ?? '';
    switch (code) {
      case 'auth/user-not-found':
        return 'Email belum terdaftar — ketuk Daftar dulu';
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Kata sandi salah';
      case 'auth/invalid-email':
        return 'Format email tidak valid';
      case 'auth/email-already-in-use':
        return 'Email ini sudah terdaftar — ketuk Masuk';
      case 'auth/weak-password':
        return 'Kata sandi minimal 6 karakter';
      case 'auth/operation-not-allowed':
        return 'Login email belum diaktifkan di server Firebase — beri tahu saya';
      case 'auth/too-many-requests':
        return 'Terlalu banyak percobaan, coba lagi nanti';
      case 'auth/network-request-failed':
        return 'Tidak ada koneksi internet';
      default:
        return err instanceof Error ? err.message : 'Gagal masuk';
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthBannerError(null);
    try {
      await signInWithEmail(email, password);
    } catch (err: unknown) {
      setAuthBannerError(mapEmailAuthError(err));
    }
  };

  const handleEmailSignUp = async (email: string, password: string) => {
    setAuthBannerError(null);
    try {
      await signUpWithEmail(email, password);
    } catch (err: unknown) {
      setAuthBannerError(mapEmailAuthError(err));
    }
  };

  const handleEmailResetPassword = async (email: string) => {
    setAuthBannerError(null);
    try {
      await sendPasswordReset(email);
      showToast('Link reset kata sandi dikirim ke email');
    } catch (err: unknown) {
      setAuthBannerError(mapEmailAuthError(err));
    }
  };

  // Favorite tracks derived list
  const favoriteTracks = useMemo(() => {
    return allKnownTracks.filter((t) =>
      user ? Boolean(favoriteIds[t.id]) : localFavorites.includes(t.id)
    );
  }, [allKnownTracks, user, favoriteIds, localFavorites]);

  // v90 — lagu-lagu satu artis: cocok persis, ATAU artis adalah salah satu
  // bagian saat track.artist di-split ' x ' / ', ' / ' & ' / ' feat. '
  // (kolaborasi "Tenxi x Jemsii", "Tenxi, Naykilla & Jemsii").
  const artistTracks = useMemo(() => {
    if (!selectedArtist) return [] as typeof allKnownTracks;
    const target = selectedArtist.trim().toLowerCase();
    const splitArtist = (raw: string): string[] =>
      raw
        .split(/\s+x\s+|\s*,\s*|\s+&\s+|\s+feat\.\s+/i)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    return allKnownTracks.filter((t) => {
      if (t.artist.trim().toLowerCase() === target) return true;
      return splitArtist(t.artist).includes(target);
    });
  }, [selectedArtist, allKnownTracks]);

  // Active lyric index calculation
  const activeLyricIndex = useMemo(() => {
    if (!currentTrack.lyrics || currentTrack.lyrics.length === 0) return -1;
    if (currentTrack.lyricsSynced === false) return -1;
    // Penyelarasan subtitle: video resmi sering punya intro lebih
    // panjang dari versi album sumber LRC (mis. Ah: video 233 dtk,
    // LRC 228 dtk). Selisih durasi = offset intro, geser lirik
    // mundur sebesar itu (dibatasi 0-20 dtk, hanya bila >=2 dtk).
    // Tepat saat vokal: lead kecil 0,10 dtk hanya mengompensasi
    // latensi poll posisi (150ms), bukan mendahului bunyi secara
    // terasa. Jeda 0,35 lama bikin lirik telat. Tanpa skala tempo.
    const srcDur = currentTrack.lyricsSourceDurationSec || 0;
    const introOffset = srcDur > 0 && durationSec - srcDur >= 2 ? Math.min(20, durationSec - srcDur) : 0;
    const t = currentTimeSec - introOffset + 0.10;
    for (let i = currentTrack.lyrics.length - 1; i >= 0; i--) {
      if (t >= currentTrack.lyrics[i].timeSec) {
        return i;
      }
    }
    // v124 — masih intro/musik, vokal belum masuk: tidak ada baris
    // aktif, jadi lirik tidak disorot dan tidak digulir. Dulu kembali
    // ke baris 0 sehingga guliran jalan padahal belum ada yang nyanyi.
    return -1;
  }, [currentTrack.lyrics, currentTrack.lyricsSynced, currentTrack.lyricsSourceDurationSec, currentTimeSec, durationSec]);

  // Progress percentage for mini player
  const progressPercent = durationSec > 0 ? (currentTimeSec / durationSec) * 100 : 0;

  return (
    <div
      style={{
        backgroundColor: currentThemeConfig.bgHex,
        color: currentThemeConfig.textPrimary,
      }}
      className={`min-h-screen flex flex-col md:flex-row font-sans transition-colors duration-300 ${
        currentThemeConfig.isLight ? 'light' : 'dark'
      }`}
    >
      {/* Offline PWA Indicator */}
      <OfflineIndicator />

      {/* Desktop Left Navigation Sidebar (Hidden on Mobile) */}
      <DesktopSidebar
        activeTab={activeTab}
        onTabChange={(tab) => {
          setIsDesktopNowPlayingExpanded(false);
          // v90 — pindah tab keluar dari halaman artis.
          setSelectedArtist(null);
          // v71 — ketuk Library harus kembali ke DAFTAR koleksi, bukan
          // nyangkut di detail playlist yang terakhir dibuka. Kalau
          // activePlaylistId tidak dibersihkan, LibraryPage tetap
          // menampilkan detail playlist lama walau tab sudah 'library'.
          if (tab === 'library') setActivePlaylistId(null);
          setActiveTab(tab);
        }}
        playlists={userPlaylists}
        onSelectPlaylist={(plId) => {
          setIsDesktopNowPlayingExpanded(false);
          // v74 — buka detail playlist: set activePlaylistId DAN tab library
          // langsung (jangan lewat onTabChange, karena handler v71 di sana
          // membersihkan activePlaylistId saat tab === 'library' — itu
          // untuk tombol tab Library, bukan untuk membuka playlist).
          setActivePlaylistId(plId);
          setActiveTab('library');
        }}
        onOpenCreatePlaylist={() => setIsPlaylistModalOpen(true)}
        onOpenImportPlaylist={() => setIsImportModalOpen(true)}
        user={user}
        onSignIn={handleGoogleSignIn}
        accentColor={accentColor}
        isNowPlayingExpanded={isDesktopNowPlayingExpanded}
        onToggleNowPlaying={() => setIsDesktopNowPlayingExpanded(!isDesktopNowPlayingExpanded)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Desktop Top Header Bar (Search & Actions, hidden on Mobile) */}
        <DesktopTopBar
          onSearch={(queryTerm) => {
            setIsDesktopNowPlayingExpanded(false);
            setSearchQueryFromExternal(queryTerm);
            setActiveTab('search');
          }}
          onOpenSettings={() => setIsSettingsModalOpen(true)}
          onOpenTheme={() => setActiveTab('profile')}
          onSignIn={handleGoogleSignIn}
          user={user}
          accentColor={accentColor}
        />

        {/* Main Page Body (Scrollable container with bottom padding for mini player & nav) */}
        <main className="flex-1 pb-36 md:pb-24">
        {/* v90 — halaman artis menggantikan cabang tab (activeTab tidak diubah,
            supaya bottom nav / sidebar tetap menunjuk tab yang benar). */}
        {selectedUserProfile ? (
          <UserProfile
            profileUid={selectedUserProfile}
            currentUser={effectiveUser}
            onBack={() => setSelectedUserProfile(null)}
            onSelectTrack={(trk, ctx) => handleSelectTrack(trk, undefined, false, ctx)}
            onShowToast={showToast}
            onEditProfile={() => {
              setSelectedUserProfile(null);
              setActiveTab('profile');
            }}
            playlists={userPlaylists}
            recentlyPlayed={recentlyPlayed}
            favoriteCount={
              Object.keys(favoriteIds).length + localFavorites.length
            }
            allTracks={allKnownTracks}
            onOpenPlaylist={(plId) => {
              setSelectedUserProfile(null);
              setActivePlaylistId(plId);
              setActiveTab('library');
            }}
            onOpenArtist={(name) => {
              setSelectedUserProfile(null);
              setSelectedArtist(name);
            }}
          />
        ) : selectedArtist ? (
          <Suspense fallback={<TabLoading />}>
            <ArtistPage
              artist={selectedArtist}
              tracks={artistTracks}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              isTrackLiked={isTrackLiked}
              onToggleLike={handleToggleLike}
              onSelectTrack={(trk, ctx) => handleSelectTrack(trk, undefined, false, ctx)}
              onBack={() => setSelectedArtist(null)}
            />
          </Suspense>
        ) : (
          <>
        {activeTab === 'home' && (
          <HomePage
            onSelectTrack={(trk, ctx) => handleSelectTrack(trk, undefined, false, ctx)}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            isTrackLiked={isTrackLiked}
            onToggleLike={handleToggleLike}
            onOpenActions={(trk) => setActionModalTrack(trk)}
            onNavigateToSearch={(queryTerm) => {
              if (queryTerm) setSearchQueryFromExternal(queryTerm);
              setActiveTab('search');
            }}
            onNavigateToDJ={() => setActiveTab('dj')}
            onNavigateToGuide={() => setActiveTab('profile')}
            onOpenPlaylist={(plId) => {
              setActivePlaylistId(plId);
              setActiveTab('library');
            }}
            // v102 — seksi ala Spotify di Beranda: mulai radio artis,
            // buka halaman artis, + katalog untuk foto/kesamaan artis.
            allTracks={allKnownTracks}
            onStartRadio={handleStartRadio}
            onOpenArtist={(name) => setSelectedArtist(name)}
            userPlaylists={userPlaylists}
            profileUser={effectiveUser}
            onOpenOwnProfile={
              effectiveUser
                ? () => setSelectedUserProfile(effectiveUser.uid)
                : undefined
            }
          />
        )}

        {activeTab === 'search' && (
          <Suspense fallback={<TabLoading />}>
            <SearchPage
            onSelectTrack={(trk, ctx) => handleSelectTrack(trk, undefined, false, ctx)}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            isTrackLiked={isTrackLiked}
            onToggleLike={handleToggleLike}
            onOpenActions={(trk) => setActionModalTrack(trk)}
            initialQuery={searchQueryFromExternal}
            onOpenArtist={(artistName) => setSelectedArtist(artistName)}
            onOpenPlaylist={(plId) => {
              setActivePlaylistId(plId);
              setActiveTab('library');
            }}
          />
          </Suspense>
        )}

        {activeTab === 'dj' && (
          <Suspense fallback={<TabLoading />}>
            <DJPage
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            currentTimeSec={currentTimeSec}
            durationSec={durationSec}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onNextTrack={() => handleNextTrack()}
            onPrevTrack={handlePrevTrack}
            playbackRate={playbackRate}
            onPlaybackRateChange={handlePlaybackRateChange}
            volume={volume}
            onVolumeChange={handleVolumeChange}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            eqGains={eqGains}
            onEqBandChange={handleEqBandChange}
            onApplyEqGains={handleApplyFullEqGains}
            queueTracks={playbackQueue.length > 0 ? playbackQueue : (displayedTracks.length > 0 ? displayedTracks : allKnownTracks)}
            onSelectTrack={(trk, ctx) => handleSelectTrack(trk, undefined, false, ctx || DJ_INDO_TRACKS)}
            isTrackLiked={isTrackLiked}
            onToggleLike={handleToggleLike}
            onOpenActions={(trk) => setActionModalTrack(trk)}
            isShuffle={isShuffle}
            onToggleShuffle={handleToggleShuffle}
            isRepeat={isRepeat}
            repeatMode={repeatMode}
            onToggleRepeat={handleToggleRepeat}
            stageMode={stageMode}
            onSwitchStageMode={(mode) => setStageMode(mode)}
          />
          </Suspense>
        )}

        {activeTab === 'library' && (
          <Suspense fallback={<TabLoading />}>
            <LibraryPage
            playlists={allPlaylists}
            activePlaylistId={activePlaylistId}
            onSelectPlaylist={(plId) => {
              setActivePlaylistId(plId);
            }}
            onClearActivePlaylist={() => setActivePlaylistId(null)}
            onDeletePlaylist={handleDeletePlaylist}
            onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
            onOpenCreatePlaylist={() => setIsPlaylistModalOpen(true)}
            onOpenImportPlaylist={() => setIsImportModalOpen(true)}
            favoriteTracks={favoriteTracks}
            recentlyPlayed={recentlyPlayed}
            importedTracks={importedTracks}
            allTracks={allKnownTracks}
            accentColor={accentColor}
            onSelectTrack={(trk, ctx) => handleSelectTrack(trk, undefined, false, ctx)}
            onQueueTracks={handleQueueMultipleTracks}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            isTrackLiked={isTrackLiked}
            onToggleLike={handleToggleLike}
            onOpenActions={(trk) => setActionModalTrack(trk)}
            onOpenAddCustomTrack={() => setIsAddTrackModalOpen(true)}
            customTracks={cloudCustomTracks}
            onNavigateToSearch={(query) => {
              if (query) setSearchQueryFromExternal(query);
              setActiveTab('search');
            }}
            onShowToast={showToast}
          />
          </Suspense>
        )}

        {activeTab === 'profile' && (
          <Suspense fallback={<TabLoading />}>
            <ProfilePage
            user={effectiveUser}
            onSignIn={handleGoogleSignIn}
            onSignOut={() => signOutUser()}
            authBannerError={authBannerError}
            cloudPlaylistCount={cloudPlaylists.length}
            onEmailSignIn={handleEmailSignIn}
            onEmailSignUp={handleEmailSignUp}
            onPasswordReset={handleEmailResetPassword}
            onOpenArtist={(artistName) => setSelectedArtist(artistName)}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            currentTimeSec={currentTimeSec}
            onSelectTrack={(trk, ctx) => handleSelectTrack(trk, undefined, false, ctx)}
            onSeek={handleSeek}
            onShowToast={showToast}
            onUpdateProfile={handleUpdateProfile}
            onOpenUserProfile={(uid) => setSelectedUserProfile(uid)}
            isDark={isDark}
            onToggleTheme={() => handleThemeChange(isDark ? 'light' : 'dark')}
            currentTheme={appTheme}
            onSelectTheme={handleThemeChange}
            accentColor={accentColor}
            onAccentColorChange={(hex) => setAccentColor(hex)}
            eqGains={eqGains}
            activeEqPreset={activeEqPreset}
            onEqBandChange={handleEqBandChange}
            onApplyEqPreset={handleApplyEqPreset}
            playbackRate={playbackRate}
            onPlaybackRateChange={handlePlaybackRateChange}
            sleepTimerMinutes={sleepTimerMinutes}
            onSetSleepTimer={handleSetSleepTimer}
            crossfadeSec={crossfadeSec}
            onCrossfadeChange={setCrossfadeSec}
          />
          </Suspense>
        )}
          </>
        )}
      </main>
      </div>

      {/* =====================================================================
          FLOATING MINI PLAYER (Docked right above BottomNav on Mobile, hidden on DJ tab)
      ===================================================================== */}
      {activeTab !== 'dj' && currentTrack && (
        <aside
          aria-label="Pemutar Musik Cepat"
          className="md:hidden fixed bottom-18 left-3 right-3 z-40 max-w-xl mx-auto bg-neutral-900/95 border border-white/10 rounded-2xl overflow-hidden cursor-pointer transition-all duration-200 hover:border-white/30"
          onClick={() => setIsFullScreenPlayerOpen(true)}
        >
          {/* Top border progress bar */}
          <div className="w-full h-1 bg-white/10">
            <div
              className="h-full transition-[width] duration-500 ease-linear"
              style={{
                width: `${progressPercent}%`,
                backgroundColor: accentColor || '#8b5cf6',
              }}
            />
          </div>

          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
            {/* Left: Cover & Title */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="relative w-11 h-11 rounded-xl overflow-hidden bg-neutral-800 flex-shrink-0">
                {currentTrack.coverUrl ? (
                  <img
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div
                    className="w-full h-full flex items-center justify-center"
                    style={{ color: accentColor || '#8b5cf6' }}
                  >
                    <Disc className="w-5 h-5 animate-spin" />
                  </div>
                )}
                {isPlaying && (
                  <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                    <div
                      className="w-2 h-2 rounded-full animate-ping"
                      style={{ backgroundColor: accentColor || '#8b5cf6' }}
                    />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate leading-tight">
                  {currentTrack.title}
                </p>
                <p className="text-xs text-neutral-400 truncate mt-0.5">
                  {currentTrack.artist}
                </p>
              </div>
            </div>

            {/* Right: Actions */}
            <div
              className="flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={(e) => handleToggleLike(currentTrack, e)}
                className={`p-2 rounded-full transition-colors ${
                  isTrackLiked(currentTrack.id)
                    ? 'text-pink-500'
                    : 'text-neutral-400 hover:text-white'
                }`}
                title={isTrackLiked(currentTrack.id) ? 'Hapus dari Favorit' : 'Suka'}
              >
                <Heart
                  className="w-5 h-5"
                  fill={isTrackLiked(currentTrack.id) ? 'currentColor' : 'none'}
                />
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                className="w-10 h-10 rounded-full text-white flex items-center justify-center hover:brightness-110 active:scale-95 transition-all"
                style={{
                  backgroundColor: accentColor || '#8b5cf6',
                }}
                title={isPlaying ? 'Jeda' : 'Putar'}
              >
                {isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleNextTrack()}
                className="p-2 text-neutral-400 hover:text-white transition-colors"
                title="Lagu Berikutnya"
              >
                <SkipForward className="w-5 h-5 fill-current" />
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* =====================================================================
          BOTTOM NAVIGATION BAR (Mobile Only)
      ===================================================================== */}
      <div className="md:hidden">
        <BottomNav
          activeTab={activeTab}
          accentColor={accentColor}
          onTabChange={(tab) => {
            // v90 — pindah tab keluar dari halaman artis.
            setSelectedArtist(null);
            // v71 — sama seperti sidebar desktop: ketuk Koleksi harus
            // kembali ke daftar koleksi (bersihkan detail playlist).
            if (tab === 'library') setActivePlaylistId(null);
            setActiveTab(tab);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </div>

      {/* =====================================================================
          DESKTOP PERSISTENT PLAYER BAR (YouTube Music Desktop layout)
      ===================================================================== */}
      <DesktopPlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onPrevTrack={handlePrevTrack}
        onNextTrack={handleNextTrack}
        currentTimeSec={currentTimeSec}
        durationSec={durationSec}
        onSeek={handleSeek}
        volume={volume}
        isMuted={isMuted}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        isRepeat={isRepeat}
        repeatMode={repeatMode}
        onToggleRepeat={handleToggleRepeat}
        isShuffle={isShuffle}
        onToggleShuffle={handleToggleShuffle}
        isLiked={isTrackLiked(currentTrack.id)}
        onToggleLike={handleToggleLike}
        isNowPlayingExpanded={isDesktopNowPlayingExpanded}
        onToggleNowPlaying={() => setIsDesktopNowPlayingExpanded(!isDesktopNowPlayingExpanded)}
        stageMode={stageMode}
        onSwitchStageMode={(mode) => {
          setStageMode(mode);
          if (mode === 'video') {
            setIsDesktopNowPlayingExpanded(true);
            if (engineMode !== 'yt-music') {
              handleSwitchEngineMode('yt-music');
            }
          }
        }}
        accentColor={accentColor}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
      />

      {/* =====================================================================
          DESKTOP NOW PLAYING STAGE (Center Artwork + Right Queue/Lyrics/Related)
      ===================================================================== */}
      <DesktopNowPlayingStage
        isOpen={isDesktopNowPlayingExpanded}
        onClose={() => setIsDesktopNowPlayingExpanded(false)}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        onSelectTrack={(trk) => handleSelectTrack(trk, undefined, true)}
        queueTracks={playbackQueue.length > 0 ? playbackQueue : (displayedTracks.length > 0 ? displayedTracks : allKnownTracks)}
        allTracks={allKnownTracks}
        stageMode={stageMode}
        onSwitchStageMode={(mode) => {
          setStageMode(mode);
          if (mode === 'video' && engineMode !== 'yt-music') {
            handleSwitchEngineMode('yt-music');
          }
        }}
        activeLyricIndex={activeLyricIndex}
        isLoadingLyrics={isLoadingLyrics}
        accentColor={accentColor}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        // v99 — tombol "..." di pemutar layar penuh desktop: buka menu aksi
        // lagu yang sama seperti di daftar lagu & pemutar mobile (Bagikan =
        // link YouTube lagu ini). Handler sama dengan FullScreenPlayer (v98).
        onOpenTrackActions={(trk) => setActionModalTrack(trk)}
        // v102 — ketuk nama artis: tutup stage desktop, buka halaman
        // artis (pola yang sama dengan FullScreenPlayer v90).
        onSelectArtist={(a) => { setIsDesktopNowPlayingExpanded(false); setSelectedArtist(a); }}
      />

      {/* =====================================================================
          FULLSCREEN PLAYER MODAL (Holds YouTube Stage Slot for continuity)
      ===================================================================== */}
      <FullScreenPlayer
        isOpen={isFullScreenPlayerOpen}
        onClose={() => setIsFullScreenPlayerOpen(false)}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTimeSec={currentTimeSec}
        durationSec={durationSec}
        stageMode={stageMode}
        onSwitchStageMode={(mode) => {
          setStageMode(mode);
          if (mode === 'video') {
            setIsFullScreenPlayerOpen(true);
            if (engineMode !== 'yt-music') {
              handleSwitchEngineMode('yt-music');
            }
          }
        }}
        onTogglePlay={handleTogglePlay}
        onPrevTrack={handlePrevTrack}
        onNextTrack={handleNextTrack}
        onSeek={handleSeek}
        isShuffle={isShuffle}
        onToggleShuffle={handleToggleShuffle}
        isRepeat={isRepeat}
        repeatMode={repeatMode}
        onToggleRepeat={handleToggleRepeat}
        volume={volume}
        isMuted={isMuted}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        activeLyricIndex={activeLyricIndex}
        isLoadingLyrics={isLoadingLyrics}
        queueTracks={playbackQueue}
        onSelectTrack={(trk) => handleSelectTrack(trk, undefined, true)}
        onRemoveFromQueue={handleRemoveFromQueue}
        onReorderQueue={(tracks) => {
          setPlaybackQueue(tracks);
          try { localStorage.setItem('mallsound_playback_queue', JSON.stringify(tracks)); } catch {}
        }}
        onClearQueue={handleClearQueue}
        onAddToQueue={handleAddToQueue}
        allAvailableTracks={allKnownTracks}
        playlists={userPlaylists}
        onAddTrackToPlaylist={handleAddTrackToPlaylist}
        onOpenCreatePlaylist={() => setIsPlaylistModalOpen(true)}
        eqGains={eqGains}
        activeEqPreset={activeEqPreset}
        onEqBandChange={handleEqBandChange}
        onApplyEqPreset={handleApplyEqPreset}
        // v90 — ketuk nama artis: tutup pemutar, buka halaman artis.
        onSelectArtist={(a) => { setIsFullScreenPlayerOpen(false); setSelectedArtist(a); }}
        // v98 — tombol "..." pemutar layar penuh: buka menu aksi lagu yang
        // sama seperti di daftar lagu (Bagikan = link YouTube lagu ini).
        onOpenTrackActions={(trk) => setActionModalTrack(trk)}
        sleepTimerEndsAt={sleepTimerEndsAt}
        sleepTimerMinutes={sleepTimerMinutes}
        onSetSleepTimer={handleSetSleepTimer}
        onShowToast={showToast}
      />

      {/* =====================================================================
          SETTINGS MODAL
      ===================================================================== */}
      <Suspense fallback={null}>
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        isDark={isDark}
        onToggleDark={() => handleThemeChange(isDark ? 'light' : 'dark')}
        currentTheme={appTheme}
        onSelectTheme={handleThemeChange}
        accentColor={accentColor}
        onAccentColorChange={(hex) => setAccentColor(hex)}
        engineMode={engineMode}
        onSwitchEngineMode={handleSwitchEngineMode}
        eqGains={eqGains}
        activeEqPreset={activeEqPreset}
        onEqBandChange={handleEqBandChange}
        onApplyEqPreset={handleApplyEqPreset}
        playbackRate={playbackRate}
        onPlaybackRateChange={handlePlaybackRateChange}
        sleepTimerMinutes={sleepTimerMinutes}
        onSleepTimerChange={setSleepTimerMinutes}
        user={user}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={() => signOutUser()}
        authBannerError={authBannerError}
            cloudPlaylistCount={cloudPlaylists.length}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onEmailResetPassword={handleEmailResetPassword}
        onOpenUploadModal={() => setIsAddTrackModalOpen(true)}
        onOpenCreatePlaylistModal={() => setIsPlaylistModalOpen(true)}
      />
      </Suspense>

      {/* =====================================================================
          PLAYLIST IMPORT MODAL (Spotify & YouTube Music URLs)
      ===================================================================== */}
      <Suspense fallback={null}>
      <PlaylistImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportComplete={handleImportPlaylistComplete}
      />
      </Suspense>

      {/* =====================================================================
          PLAYLIST CREATION MODAL
      ===================================================================== */}
      <Suspense fallback={null}>
      <CreatePlaylistModal
        isOpen={isPlaylistModalOpen}
        onClose={() => setIsPlaylistModalOpen(false)}
        allTracks={allKnownTracks}
        onSave={handleCreatePlaylist}
        onOpenImport={() => setIsImportModalOpen(true)}
      />
      </Suspense>

      {/* =====================================================================
          CUSTOM TRACK UPLOAD MODAL
      ===================================================================== */}
      <Suspense fallback={null}>
      <AddCustomTrackModal
        isOpen={isAddTrackModalOpen}
        onClose={() => setIsAddTrackModalOpen(false)}
        onAddTrack={handleAddCustomTrack}
      />
      </Suspense>

      {/* =====================================================================
          SINGLETON GLOBAL YOUTUBE AUDIO/VIDEO ENGINE (Continuous Playback)
          Single permanent instance at app root, rendered top-most in DOM.
          - Stays continuously mounted across ALL screens (Home, Search, Library, DJ, Profile).
          - Holds active background playback on mobile and desktop without freezing.
          - When stageMode === 'video', matches the exact pixel bounds of the stage target!
      ===================================================================== */}
      {engineMode === 'yt-music' && (() => {
        const isVideoStageActive = Boolean(
          videoStageRect &&
          stageMode === 'video' &&
          // v92 — DJ masuk sebagai tempat video tampil: tab DJ aktif dan
          // halaman artis tidak sedang terbuka (halaman artis menggantikan
          // konten tab, jadi target DJ memang tidak ada saat itu).
          (isFullScreenPlayerOpen || isDesktopNowPlayingExpanded || (activeTab === 'dj' && !selectedArtist))
        );
        return (
          <div
            id="mallsound-global-youtube-engine"
            aria-hidden={!isVideoStageActive}
            style={
              isVideoStageActive && videoStageRect
                ? {
                    position: 'fixed',
                    top: `${videoStageRect.top}px`,
                    left: `${videoStageRect.left}px`,
                    width: `${videoStageRect.width}px`,
                    height: `${videoStageRect.height}px`,
                    zIndex: 75,
                    opacity: 1,
                    pointerEvents: 'auto',
                  }
                : {
                    position: 'fixed',
                    bottom: '0px',
                    right: '0px',
                    width: '4px',
                    height: '4px',
                    zIndex: 1,
                    opacity: 0.05,
                    pointerEvents: 'none',
                    overflow: 'hidden',
                  }
            }
            className={
              isVideoStageActive
                ? "transition-all duration-300 rounded-3xl overflow-hidden border border-white/10"
                : "pointer-events-none border-0 shadow-none"
            }
          >
          {/* Two YouTube players: A and B. One is the audible "active" player,
              the other is the muted "standby" (pre-roll) player that is already
              playing the next track so a track change in the background only
              needs a seek + unmute on a playing player. */}
          <div
            className="absolute inset-0"
            style={{ opacity: activePlayer === 'A' ? 1 : 0, pointerEvents: activePlayer === 'A' ? 'auto' : 'none' }}
          >
          <YouTubeMusicPlayer
            label="A"
            videoQuality={activePlayer === 'A' && stageMode === 'video' ? 'hd720' : 'tiny'}
            videoId={activePlayer === 'A' ? currentYtVideoId : standbyVideoId}
            candidateIds={activePlayer === 'A' ? currentYtCandidates : standbyCandidates}
            isPlaying={activePlayer === 'A' ? (isPlaying && ytActive) : ((isPlaying || !hasPlayedOnce) && ytActive)}
            volume={activePlayer === 'A' ? volume : 0}
            isMuted={activePlayer === 'A' ? isMuted : true}
            seekRequest={activePlayer === 'A' ? ytSeekRequest : standbySeekRequest}
            onTimeUpdate={(cur, dur) => {
              if (activePlayer === 'A') {
                setTimeThrottled(cur);
                if (dur > 0) {
                  // v88: lagu impor fallback (id imported_*) durasinya cuma
                  // tebakan 210 dtk (3:30) — JANGAN dikunci. Lagu sejam
                  // (DJ mixtape) harus pakai durasi asli YouTube, kalau
                  // tidak progress bar mentok di 3:30 padahal lagu jalan
                  // terus. Guard "prefer stored" hanya untuk lagu yang
                  // durasi tersimpannya dari metadata asli.
                  // v116: 210 dtk = placeholder tebakan untuk id APA
                  // PUN (mix panjang dari pencarian id-nya bukan
                  // imported_* tapi durasinya tebakan 3:30 — kasus
                  // "30:09 dari 3:30"). Lagu katalog yang memang
                  // ±210 dtk tidak dirugikan, durasi YouTube-nya
                  // memang sekitar itu.
                  const isImportedFallback = currentTrack.durationSec === 210;
                  if (
                    !isImportedFallback &&
                    currentTrack.durationSec > 30 &&
                    dur > currentTrack.durationSec * 2.2
                  ) {
                    setDurationThrottled(currentTrack.durationSec);
                  } else {
                    setDurationThrottled(dur);
                  }
                }
              } else {
                // Standby loop guard: keep the pre-roll playing forever so it
                // never reaches ENDED before the flip.
                if (
                  dur > 0 &&
                  cur > dur - 15 &&
                  (!document.hidden ||
                    !/android|iphone|ipad|ipod/i.test(navigator.userAgent) ||
                    /MallSoundAndroid/.test(navigator.userAgent))
                ) {
                  setStandbySeekRequest({ sec: 0, nonce: Date.now() });
                }
              }
            }}
            onEnded={() => {
              if (activePlayer === 'A') {
                // Adapter (v52): route through the manager so the defer rule
                // applies (hidden + next track is YouTube -> wait for visible).
                if (playerManagerRef.current) playerManagerRef.current.handleEnded();
                else handleNextTrack(true);
              }
            }}
            onStateChange={(state) => {
              // Raw state is the source of truth for the standby gate.
              if (activePlayer !== 'A') {
                setStandbyIsPlaying(state === 1);
              }
            }}
            onPlayingChange={(playing) => {
              if (activePlayer === 'A') {
                if (playing) {
                  setIsPlaying(true);
                }
              } else if (playing) {
                dbg(`standby playing: ${standbyVideoId}`);
              }
            }}
            onFallbackToPreview={() => {
              if (activePlayer === 'A') {
                handleVideoUnavailable();
              } else {
                dbg('standby fallback: video unavailable');
              }
            }}
          />
          </div>
          <div
            className="absolute inset-0"
            style={{ opacity: activePlayer === 'B' ? 1 : 0, pointerEvents: activePlayer === 'B' ? 'auto' : 'none' }}
          >
          <YouTubeMusicPlayer
            label="B"
            videoQuality={activePlayer === 'B' && stageMode === 'video' ? 'hd720' : 'tiny'}
            videoId={activePlayer === 'B' ? currentYtVideoId : standbyVideoId}
            candidateIds={activePlayer === 'B' ? currentYtCandidates : standbyCandidates}
            isPlaying={activePlayer === 'B' ? (isPlaying && ytActive) : ((isPlaying || !hasPlayedOnce) && ytActive)}
            volume={activePlayer === 'B' ? volume : 0}
            isMuted={activePlayer === 'B' ? isMuted : true}
            seekRequest={activePlayer === 'B' ? ytSeekRequest : standbySeekRequest}
            onTimeUpdate={(cur, dur) => {
              if (activePlayer === 'B') {
                setTimeThrottled(cur);
                if (dur > 0) {
                  // v88: sama seperti player A — lagu impor fallback jangan dikunci di 210.
                  // v116: 210 dtk = placeholder tebakan untuk id APA
                  // PUN (mix panjang dari pencarian id-nya bukan
                  // imported_* tapi durasinya tebakan 3:30 — kasus
                  // "30:09 dari 3:30"). Lagu katalog yang memang
                  // ±210 dtk tidak dirugikan, durasi YouTube-nya
                  // memang sekitar itu.
                  const isImportedFallback = currentTrack.durationSec === 210;
                  if (
                    !isImportedFallback &&
                    currentTrack.durationSec > 30 &&
                    dur > currentTrack.durationSec * 2.2
                  ) {
                    setDurationThrottled(currentTrack.durationSec);
                  } else {
                    setDurationThrottled(dur);
                  }
                }
              } else {
                if (
                  dur > 0 &&
                  cur > dur - 15 &&
                  (!document.hidden ||
                    !/android|iphone|ipad|ipod/i.test(navigator.userAgent) ||
                    /MallSoundAndroid/.test(navigator.userAgent))
                ) {
                  setStandbySeekRequest({ sec: 0, nonce: Date.now() });
                }
              }
            }}
            onEnded={() => {
              if (activePlayer === 'B') {
                if (playerManagerRef.current) playerManagerRef.current.handleEnded();
                else handleNextTrack(true);
              }
            }}
            onStateChange={(state) => {
              if (activePlayer !== 'B') {
                setStandbyIsPlaying(state === 1);
              }
            }}
            onPlayingChange={(playing) => {
              if (activePlayer === 'B') {
                if (playing) {
                  setIsPlaying(true);
                }
              } else if (playing) {
                dbg(`standby playing: ${standbyVideoId}`);
              }
            }}
            onFallbackToPreview={() => {
              if (activePlayer === 'B') {
                handleVideoUnavailable();
              } else {
                dbg('standby fallback: video unavailable');
              }
            }}
          />
          </div>
        </div>
      );
    })()}

      {/* =====================================================================
          YOUTUBE MUSIC STYLE TRACK ACTION MODAL (Bottom Sheet)
      ===================================================================== */}
      <Suspense fallback={null}>
      <TrackActionModal
        isOpen={Boolean(actionModalTrack)}
        onClose={() => setActionModalTrack(null)}
        track={actionModalTrack}
        isLiked={actionModalTrack ? isTrackLiked(actionModalTrack.id) : false}
        onToggleLike={(trk) => handleToggleLike(trk)}
        onPlayNext={handlePlayNext}
        onAddToQueue={handleAddToQueue}
        onStartRadio={handleStartRadio}
        playlists={userPlaylists}
        onAddTrackToPlaylist={handleAddTrackToPlaylistById}
        onCreatePlaylistWithTrack={handleCreatePlaylistWithTrack}
        onShowToast={showToast}
      />
      </Suspense>

      {/* =====================================================================
          FLOATING TOAST NOTIFICATION
      ===================================================================== */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="toast-in fixed bottom-24 sm:bottom-28 left-1/2 z-50 max-w-[92vw] bg-neutral-900 text-white text-[13px] sm:text-sm font-semibold pl-4 pr-5 py-3 rounded-2xl border border-white/10 shadow-2xl shadow-black/60 flex items-center gap-3 pointer-events-none"
        >
          <span className="flex items-end gap-[3px] h-4 shrink-0" aria-hidden="true">
            <span className="toast-bar w-[3px] h-4 rounded-full bg-emerald-400" style={{ animationDelay: '0ms' }} />
            <span className="toast-bar w-[3px] h-4 rounded-full bg-emerald-400" style={{ animationDelay: '140ms' }} />
            <span className="toast-bar w-[3px] h-4 rounded-full bg-emerald-400" style={{ animationDelay: '280ms' }} />
          </span>
          <span className="leading-snug">{toastMessage}</span>
        </div>
      )}
      {/* Debug panel (?debug=1) — shows what the player did in background */}
      {typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug') && <DebugPanel />}
    </div>
  );
}

export default App;
