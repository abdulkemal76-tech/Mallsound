import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Headphones,
  Link2,
  Loader2,
  Play,
  Plus,
  Radio,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { Track } from '../types/music';

export interface SocialHubProps {
  user: {
    uid: string;
    displayName: string | null;
    email: string | null;
    photoURL: string | null;
  } | null;
  currentTrack: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  onSelectTrack: (track: Track, context?: Track[]) => void;
  onSeek: (sec: number) => void;
  onShowToast: (message: string) => void;
  onOpenUserProfile?: (uid: string) => void;
}

interface PublicProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  nowPlaying?: {
    title: string;
    artist: string;
    coverUrl: string;
    playing: boolean;
    updatedAt: number;
  } | null;
}

interface CollabPlaylist {
  id: string;
  title: string;
  ownerId: string;
  ownerName: string;
  memberIds: string[];
  tracks: Track[];
}

// Firestore menolak field undefined; lagu dari katalog sering punya
// field opsional kosong, jadi bersihkan dulu sebelum disimpan.
const cleanTrack = (track: Track): Track =>
  JSON.parse(JSON.stringify(track)) as Track;

interface ListenSession {
  id: string;
  hostId: string;
  hostName: string;
  track: Track | null;
  positionSec: number;
  playing: boolean;
  updatedAt: number;
}

const randomId = () =>
  Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

// Hub sosial MallSound: ikuti pengguna + lihat yang didengar (25),
// playlist kolaboratif (23), dan dengarkan bareng sinkron (27).
// Semua butuh login; data disimpan di Firestore.
export const SocialHub: React.FC<SocialHubProps> = ({
  user,
  currentTrack,
  isPlaying,
  currentTimeSec,
  onSelectTrack,
  onSeek,
  onShowToast,
  onOpenUserProfile,
}) => {
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [following, setFollowing] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('mallsound_followed_users') || '[]');
    } catch {
      return [];
    }
  });
  const [shareListening, setShareListening] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mallsound_share_listening') === '1';
    } catch {
      return false;
    }
  });
  const [searchUser, setSearchUser] = useState('');
  const [collabs, setCollabs] = useState<CollabPlaylist[]>([]);
  const [newCollabTitle, setNewCollabTitle] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState('');
  const [session, setSession] = useState<ListenSession | null>(null);
  const [joinSessionCode, setJoinSessionCode] = useState('');
  const sessionRef = useRef<ListenSession | null>(null);
  sessionRef.current = session;
  const lastSyncRef = useRef<string>('');

  // Baca kode undangan dari link (?collab= / ?party=)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const collab = params.get('collab');
    const party = params.get('party');
    if (collab) setJoinCode(collab);
    if (party) setJoinSessionCode(party);
  }, []);

  // Profil publik semua pengguna (untuk cari & ikuti).
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(
      query(collection(db, 'publicProfiles'), limit(100)),
      (snap) => {
        setProfiles(
          snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<PublicProfile, 'uid'>) }))
        );
      },
      () => {
        // Aturan Firestore mungkin belum mengizinkan; hub tetap tampil.
      }
    );
    return () => unsub();
  }, [user?.uid]);

  // Terbitkan profil + lagu yang sedang didengar (kalau diizinkan).
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      setDoc(
        doc(db, 'publicProfiles', user.uid),
        {
          displayName: user.displayName || user.email || 'Pengguna MallSound',
          email: user.email || '',
          photoURL: user.photoURL || '',
          nowPlaying: shareListening
            ? {
                title: currentTrack.title,
                artist: currentTrack.artist,
                coverUrl: currentTrack.coverUrl,
                playing: isPlaying,
                updatedAt: Date.now(),
              }
            : null,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [user?.uid, shareListening, currentTrack.id, isPlaying]);

  // Playlist kolaboratif yang saya ikuti.
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(
      query(collection(db, 'collabPlaylists'), limit(50)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CollabPlaylist, 'id'>) }))
          .filter(
            (pl) =>
              pl.ownerId === user.uid ||
              (Array.isArray(pl.memberIds) && pl.memberIds.includes(user.uid))
          );
        setCollabs(list);
      },
      () => {}
    );
    return () => unsub();
  }, [user?.uid]);

  // Dengarkan bareng: tamu mengikuti host.
  useEffect(() => {
    if (!session || !user || session.hostId === user.uid) return;
    const unsub = onSnapshot(doc(db, 'listenSessions', session.id), (snap) => {
      if (!snap.exists()) {
        setSession(null);
        onShowToast('Sesi dengarkan bareng berakhir');
        return;
      }
      const data = { id: snap.id, ...(snap.data() as Omit<ListenSession, 'id'>) };
      setSession(data);
      if (!data.track) return;
      const syncKey = `${data.track.id}|${Math.round(data.positionSec)}|${data.playing}`;
      if (lastSyncRef.current === syncKey) return;
      lastSyncRef.current = syncKey;
      const drift = Math.abs(currentTimeSec - data.positionSec);
      if (currentTrack.id !== data.track.id) {
        onSelectTrack(data.track, [data.track]);
        window.setTimeout(() => onSeek(data.positionSec), 1200);
      } else if (drift > 4) {
        onSeek(data.positionSec);
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, user?.uid]);

  // Host menyiarkan posisi tiap beberapa detik.
  useEffect(() => {
    if (!session || !user || session.hostId !== user.uid) return;
    const timer = window.setInterval(() => {
      updateDoc(doc(db, 'listenSessions', session.id), {
        track: cleanTrack(currentTrack),
        positionSec: Math.floor(currentTimeSec),
        playing: isPlaying,
        updatedAt: Date.now(),
      }).catch(() => {});
    }, 4000);
    return () => window.clearInterval(timer);
  }, [session?.id, user?.uid, currentTrack.id, isPlaying]);

  const toggleFollowUser = (uid: string) => {
    const wasFollowing = following.includes(uid);
    if (user) {
      updateDoc(doc(db, 'publicProfiles', uid), {
        followerIds: wasFollowing ? arrayRemove(user.uid) : arrayUnion(user.uid),
      }).catch(() => {});
      setDoc(
        doc(db, 'publicProfiles', user.uid),
        { followingIds: wasFollowing ? arrayRemove(uid) : arrayUnion(uid) },
        { merge: true }
      ).catch(() => {});
    }
    setFollowing((prev) => {
      const next = prev.includes(uid)
        ? prev.filter((id) => id !== uid)
        : [...prev, uid];
      try {
        localStorage.setItem('mallsound_followed_users', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const copyLink = async (url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url);
      onShowToast(`${label} disalin — kirim ke temanmu`);
    } catch {
      onShowToast(url);
    }
  };

  const createCollab = async () => {
    if (!user || !newCollabTitle.trim()) return;
    setBusy('collab');
    try {
      const id = randomId();
      await setDoc(doc(db, 'collabPlaylists', id), {
        title: newCollabTitle.trim().slice(0, 80),
        ownerId: user.uid,
        ownerName: user.displayName || user.email || 'Pengguna',
        memberIds: [user.uid],
        tracks: [],
        createdAt: serverTimestamp(),
      });
      setNewCollabTitle('');
      await copyLink(
        `${window.location.origin}${window.location.pathname}?collab=${id}`,
        'Link undangan playlist kolaboratif'
      );
    } catch {
      onShowToast('Gagal membuat playlist kolaboratif. Pastikan sudah login.');
    } finally {
      setBusy('');
    }
  };

  const joinCollab = async (code: string) => {
    if (!user || !code.trim()) return;
    setBusy('join');
    try {
      const ref = doc(db, 'collabPlaylists', code.trim());
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        onShowToast('Kode playlist tidak ditemukan');
        return;
      }
      const data = snap.data() as Omit<CollabPlaylist, 'id'>;
      const members = Array.from(new Set([...(data.memberIds || []), user.uid]));
      await updateDoc(ref, { memberIds: members });
      setJoinCode('');
      onShowToast(`Kamu bergabung ke playlist "${data.title}"`);
    } catch {
      onShowToast('Gagal bergabung. Cek kodenya dan pastikan sudah login.');
    } finally {
      setBusy('');
    }
  };

  const addCurrentToCollab = async (pl: CollabPlaylist) => {
    if ((pl.tracks || []).some((t) => t.id === currentTrack.id)) {
      onShowToast('Lagu ini sudah ada di playlist itu');
      return;
    }
    try {
      await updateDoc(doc(db, 'collabPlaylists', pl.id), {
        tracks: [...(pl.tracks || []), cleanTrack(currentTrack)].slice(0, 100),
      });
      onShowToast(`"${currentTrack.title}" ditambahkan ke ${pl.title}`);
    } catch {
      onShowToast('Gagal menambah lagu ke playlist kolaboratif');
    }
  };

  const startSession = async () => {
    if (!user) return;
    setBusy('party');
    try {
      const id = randomId();
      const data: ListenSession = {
        id,
        hostId: user.uid,
        hostName: user.displayName || user.email || 'Pengguna',
        track: cleanTrack(currentTrack),
        positionSec: Math.floor(currentTimeSec),
        playing: isPlaying,
        updatedAt: Date.now(),
      };
      await setDoc(doc(db, 'listenSessions', id), data);
      setSession(data);
      await copyLink(
        `${window.location.origin}${window.location.pathname}?party=${id}`,
        'Link dengarkan bareng'
      );
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code: unknown }).code)
          : err instanceof Error
            ? err.message.slice(0, 60)
            : 'tidak diketahui';
      onShowToast(`Gagal memulai sesi (${code})`);
    } finally {
      setBusy('');
    }
  };

  const joinSession = async (code: string) => {
    if (!user || !code.trim()) return;
    setBusy('joinparty');
    try {
      const snap = await getDoc(doc(db, 'listenSessions', code.trim()));
      if (!snap.exists()) {
        onShowToast('Kode sesi tidak ditemukan');
        return;
      }
      const data = { id: snap.id, ...(snap.data() as Omit<ListenSession, 'id'>) };
      setSession(data);
      onShowToast(`Dengarkan bareng ${data.hostName} dimulai`);
    } catch {
      onShowToast('Gagal bergabung ke sesi');
    } finally {
      setBusy('');
    }
  };

  const endSession = async () => {
    if (!session || !user) return;
    if (session.hostId === user.uid) {
      await deleteDoc(doc(db, 'listenSessions', session.id)).catch(() => {});
    }
    setSession(null);
  };

  const visibleProfiles = useMemo(() => {
    const q = searchUser.trim().toLowerCase();
    return profiles
      .filter((p) => p.uid !== user?.uid)
      .filter(
        (p) =>
          !q ||
          p.displayName.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const af = following.includes(a.uid) ? 0 : 1;
        const bf = following.includes(b.uid) ? 0 : 1;
        return af - bf;
      })
      .slice(0, 20);
  }, [profiles, searchUser, following, user?.uid]);

  if (!user) {
    return (
      <section className="rounded-2xl border border-white/10 p-5 sm:p-6">
        <h2 className="text-base sm:text-lg font-bold text-white font-display flex items-center gap-2">
          <Users className="w-5 h-5 text-sky-400" /> Sosial
        </h2>
        <p className="text-sm text-white/60 mt-2">
          Login dulu untuk mengikuti pengguna lain, membuat playlist
          kolaboratif, dan dengarkan bareng teman.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-white/10 p-5 sm:p-6 space-y-6">
      <div>
        <h2 className="text-base sm:text-lg font-bold text-white font-display flex items-center gap-2">
          <Users className="w-5 h-5 text-sky-400" /> Sosial
        </h2>
        <p className="text-xs text-white/60 mt-1">
          Temukan teman, ikuti mereka, lalu chat dan dengarkan lagu bareng.
        </p>
      </div>

      {/* Bagikan yang sedang didengar */}
      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span className="text-sm text-white/85">
          Tampilkan lagu yang sedang kuputar
          <span className="block text-xs text-white/45">
            Teman yang mengikutimu bisa lihat kamu lagi dengar apa
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            const next = !shareListening;
            setShareListening(next);
            try {
              localStorage.setItem('mallsound_share_listening', next ? '1' : '0');
            } catch {}
          }}
          className={`w-12 h-7 rounded-full transition-colors shrink-0 ${
            shareListening ? 'bg-emerald-500' : 'bg-white/15'
          }`}
          aria-label="Bagikan lagu yang sedang didengar"
        >
          <span
            className={`block w-5 h-5 rounded-full bg-white transition-transform ${
              shareListening ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </label>

      {/* Ikuti pengguna */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-white">Cari Teman</h3><p className="text-xs text-white/45">Ketuk nama teman buat lihat profilnya, ikuti, atau chat.</p>
        <input
          type="text"
          value={searchUser}
          onChange={(e) => setSearchUser(e.target.value)}
          placeholder="Cari nama atau email pengguna…"
          className="w-full px-4 py-2.5 rounded-full bg-white/5 border border-white/10 focus:border-white/40 text-sm text-white placeholder-white/35 outline-none"
        />
        {visibleProfiles.length === 0 ? (
          <p className="text-xs text-white/45">
            Belum ada teman lain di sini. Bagikan link profilmu ke teman, ajak mereka login di MallSound.
          </p>
        ) : (
          <div className="space-y-2">
            {visibleProfiles.map((profile) => {
              const followed = following.includes(profile.uid);
              const np = profile.nowPlaying;
              const fresh = np && Date.now() - np.updatedAt < 10 * 60 * 1000;
              return (
                <div
                  key={profile.uid}
                  onClick={() => onOpenUserProfile?.(profile.uid)}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-2xl bg-white/[0.03] border border-white/5 cursor-pointer hover:bg-white/[0.06]"
                >
                  <span className="w-11 h-11 rounded-full bg-neutral-900 border border-white/10 overflow-hidden flex items-center justify-center text-base font-bold text-white/70 shrink-0">
                    {profile.photoURL ? (
                      <img src={profile.photoURL} alt="" className="w-full h-full object-cover" />
                    ) : (
                      profile.displayName.trim().charAt(0).toUpperCase()
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-sm text-white truncate">
                      {profile.displayName}
                    </span>
                    <span className="block text-xs text-white/50 truncate">
                      {followed && fresh && np
                        ? `${np.playing ? 'Sedang memutar' : 'Terakhir memutar'}: ${np.title} — ${np.artist}`
                        : profile.email}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); toggleFollowUser(profile.uid); }}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-[11px] font-bold shrink-0 cursor-pointer ${
                      followed
                        ? 'border-emerald-400 text-emerald-400'
                        : 'border-white/25 text-white/80 hover:border-white'
                    }`}
                  >
                    {followed ? <Check className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                    {followed ? 'Mengikuti' : 'Ikuti'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Playlist kolaboratif */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-white">Playlist Bareng Teman</h3><p className="text-xs text-white/45">Buat satu playlist, kirim linknya, temanmu bisa ikut nambah lagu.</p>
        <div className="flex gap-2">
          <input
            type="text"
            value={newCollabTitle}
            onChange={(e) => setNewCollabTitle(e.target.value)}
            placeholder="Nama playlist bareng…"
            className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-white/5 border border-white/10 focus:border-white/40 text-sm text-white placeholder-white/35 outline-none"
          />
          <button
            type="button"
            disabled={busy === 'collab' || !newCollabTitle.trim()}
            onClick={createCollab}
            className="px-4 py-2.5 rounded-full bg-emerald-500 text-black text-xs font-black disabled:opacity-40 cursor-pointer shrink-0"
          >
            {busy === 'collab' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Buat'}
          </button>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="Kode undangan playlist…"
            className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-white/5 border border-white/10 focus:border-white/40 text-sm text-white placeholder-white/35 outline-none"
          />
          <button
            type="button"
            disabled={busy === 'join' || !joinCode.trim()}
            onClick={() => joinCollab(joinCode)}
            className="px-4 py-2.5 rounded-full border border-white/25 text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
          >
            Gabung
          </button>
        </div>
        {collabs.map((pl) => (
          <div key={pl.id} className="rounded-2xl bg-white/[0.03] border border-white/5 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-sm text-white truncate">{pl.title}</p>
                <p className="text-xs text-white/45">
                  {(pl.tracks || []).length} lagu • {(pl.memberIds || []).length} anggota • oleh {pl.ownerName}
                </p>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    copyLink(
                      `${window.location.origin}${window.location.pathname}?collab=${pl.id}`,
                      'Link undangan playlist'
                    )
                  }
                  className="p-2 rounded-full border border-white/15 text-white/70 hover:text-white cursor-pointer"
                  title="Salin link undangan"
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => addCurrentToCollab(pl)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-white/10 text-white text-[11px] font-bold cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Lagu ini
                </button>
              </div>
            </div>
            {(pl.tracks || []).slice(0, 8).map((track) => (
              <button
                key={track.id}
                type="button"
                onClick={() => onSelectTrack(track, pl.tracks)}
                className="w-full flex items-center gap-2.5 text-left px-2 py-1.5 rounded-xl hover:bg-white/5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 text-white/50 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm text-white truncate">{track.title}</span>
                  <span className="block text-xs text-white/45 truncate">{track.artist}</span>
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* Dengarkan bareng */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Headphones className="w-4 h-4 text-emerald-400" /> Dengarkan Bareng
        </h3><p className="text-xs text-white/45">Putar lagu yang sama di waktu yang sama dengan temanmu.</p>
        {session ? (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">
                {session.hostId === user.uid
                  ? 'Kamu host sesi ini'
                  : `Mengikuti ${session.hostName}`}
              </p>
              <p className="text-xs text-white/55 truncate">
                Kode: {session.id} • {session.track?.title || '—'}
              </p>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  copyLink(
                    `${window.location.origin}${window.location.pathname}?party=${session.id}`,
                    'Link dengarkan bareng'
                  )
                }
                className="p-2 rounded-full border border-white/20 text-white cursor-pointer"
                title="Salin link sesi"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={endSession}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-rose-500/20 text-rose-300 text-[11px] font-bold cursor-pointer"
              >
                <X className="w-3 h-3" /> Keluar
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              disabled={busy === 'party'}
              onClick={startSession}
              className="w-full py-3 rounded-full bg-emerald-500 text-black text-sm font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2"
            >
              <Radio className="w-4 h-4" /> Mulai Sesi & Salin Link
            </button>
            <div className="flex gap-2">
              <input
                type="text"
                value={joinSessionCode}
                onChange={(e) => setJoinSessionCode(e.target.value)}
                placeholder="Kode sesi teman…"
                className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-white/5 border border-white/10 focus:border-white/40 text-sm text-white placeholder-white/35 outline-none"
              />
              <button
                type="button"
                disabled={busy === 'joinparty' || !joinSessionCode.trim()}
                onClick={() => joinSession(joinSessionCode)}
                className="px-4 py-2.5 rounded-full border border-white/25 text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
              >
                Gabung
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
