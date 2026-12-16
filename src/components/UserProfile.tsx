import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Loader2,
  MessageCircle,
  Play,
  Send,
  Share2,
  UserPlus,
} from 'lucide-react';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { Playlist, Track } from '../types/music';
import { getFollowedArtists } from '../services/followedArtists';

export interface UserProfileProps {
  profileUid: string;
  currentUser: {
    uid: string;
    displayName: string | null;
    email: string | null;
    photoURL: string | null;
  } | null;
  onBack: () => void;
  onSelectTrack: (track: Track, context?: Track[]) => void;
  onShowToast: (message: string) => void;
  onEditProfile: () => void;
  playlists?: Playlist[];
  allTracks?: Track[];
  onOpenPlaylist?: (playlistId: string) => void;
  onOpenArtist?: (artistName: string) => void;
  recentlyPlayed?: Track[];
  favoriteCount?: number;
}

interface ProfileData {
  displayName: string;
  email: string;
  photoURL: string;
  followerIds?: string[];
  followedArtists?: string[];
  followingIds?: string[];
  nowPlaying?: {
    title: string;
    artist: string;
    coverUrl: string;
    playing: boolean;
    updatedAt: number;
  } | null;
}

interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt?: { seconds: number } | null;
}

// Halaman profil pengguna: foto, nama, pengikut/mengikuti, lagu yang
// sedang didengar, tombol Ikuti, dan chat langsung.
export const UserProfile: React.FC<UserProfileProps> = ({
  profileUid,
  currentUser,
  onBack,
  onSelectTrack,
  onShowToast,
  onEditProfile,
  playlists,
  allTracks,
  onOpenPlaylist,
  onOpenArtist,
  recentlyPlayed,
  favoriteCount,
}) => {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [listView, setListView] = useState<'followers' | 'following' | null>(null);
  const [listUsers, setListUsers] = useState<
    { uid: string; displayName: string; photoURL: string }[]
  >([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const isOwn = currentUser?.uid === profileUid;
  const isFollowing = Boolean(
    currentUser && profile?.followerIds?.includes(currentUser.uid)
  );
  const chatId =
    currentUser && !isOwn
      ? [currentUser.uid, profileUid].sort().join('_')
      : '';

  useEffect(() => {
    setLoading(true);
    const unsub = onSnapshot(
      doc(db, 'publicProfiles', profileUid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as ProfileData);
        } else if (currentUser && currentUser.uid === profileUid) {
          // Profil sendiri belum ada di awan: tampilkan dari akun login
          // dan buat dokumennya sekarang juga.
          const own: ProfileData = {
            displayName:
              currentUser.displayName || currentUser.email || 'Pengguna MallSound',
            email: currentUser.email || '',
            photoURL: currentUser.photoURL || '',
            followerIds: [],
            followingIds: [],
            nowPlaying: null,
          };
          setProfile(own);
          setDoc(doc(db, 'publicProfiles', profileUid), own, {
            merge: true,
          }).catch(() => {});
        } else {
          setProfile(null);
        }
        setLoading(false);
      },
      () => {
        if (currentUser && currentUser.uid === profileUid) {
          setProfile({
            displayName:
              currentUser.displayName || currentUser.email || 'Pengguna MallSound',
            email: currentUser.email || '',
            photoURL: currentUser.photoURL || '',
            followerIds: [],
            followingIds: [],
            nowPlaying: null,
          });
        }
        setLoading(false);
      }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileUid, currentUser?.uid]);

  useEffect(() => {
    if (!chatOpen || !chatId) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'chats', chatId, 'messages'),
        orderBy('createdAt', 'asc'),
        limit(100)
      ),
      (snap) => {
        setMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
        );
      },
      () => {}
    );
    return () => unsub();
  }, [chatOpen, chatId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, chatOpen]);

  useEffect(() => {
    if (!listView || !profile) return;
    const ids =
      listView === 'followers'
        ? profile.followerIds || []
        : profile.followingIds || [];
    let cancelled = false;
    Promise.all(
      ids.slice(0, 50).map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'publicProfiles', uid));
          const data = snap.exists() ? (snap.data() as ProfileData) : null;
          return {
            uid,
            displayName: data?.displayName || 'Pengguna MallSound',
            photoURL: data?.photoURL || '',
          };
        } catch {
          return { uid, displayName: 'Pengguna MallSound', photoURL: '' };
        }
      })
    ).then((rows) => {
      if (!cancelled) setListUsers(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [listView, profile]);

  const toggleFollow = async () => {
    if (!currentUser) {
      onShowToast('Login dulu untuk mengikuti pengguna');
      return;
    }
    try {
      await updateDoc(doc(db, 'publicProfiles', profileUid), {
        followerIds: isFollowing
          ? arrayRemove(currentUser.uid)
          : arrayUnion(currentUser.uid),
      });
      await setDoc(
        doc(db, 'publicProfiles', currentUser.uid),
        {
          followingIds: isFollowing
            ? arrayRemove(profileUid)
            : arrayUnion(profileUid),
        },
        { merge: true }
      );
      // Sinkron dengan daftar lokal di Sosial.
      try {
        const local: string[] = JSON.parse(
          localStorage.getItem('mallsound_followed_users') || '[]'
        );
        const next = isFollowing
          ? local.filter((id) => id !== profileUid)
          : Array.from(new Set([...local, profileUid]));
        localStorage.setItem('mallsound_followed_users', JSON.stringify(next));
      } catch {}
      onShowToast(
        isFollowing
          ? `Berhenti mengikuti ${profile?.displayName || 'pengguna ini'}`
          : `Kamu mengikuti ${profile?.displayName || 'pengguna ini'}`
      );
    } catch {
      onShowToast('Gagal mengubah status mengikuti');
    }
  };

  const sendMessage = async () => {
    if (!currentUser || !chatId || !draft.trim() || sending) return;
    setSending(true);
    try {
      await setDoc(
        doc(db, 'chats', chatId),
        {
          memberIds: [currentUser.uid, profileUid],
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await addDoc(collection(db, 'chats', chatId, 'messages'), {
        senderId: currentUser.uid,
        text: draft.trim().slice(0, 500),
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch {
      onShowToast('Gagal mengirim pesan');
    } finally {
      setSending(false);
    }
  };

  const followedArtists = isOwn
    ? Array.from(
        new Map(
          [...(profile?.followedArtists || []), ...getFollowedArtists()].map(
            (n) => [n.trim().toLowerCase(), n.trim()]
          )
        ).values()
      )
    : profile?.followedArtists || [];
  const np = profile?.nowPlaying;
  const npFresh = np && Date.now() - np.updatedAt < 10 * 60 * 1000;

  return (
    <div className="pb-28">
      <div className="relative overflow-hidden">
        {profile?.photoURL && (
          <img
            src={profile.photoURL}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover scale-110 blur-3xl opacity-35"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/60 to-[#09090b]" />
        <div className="relative px-4 sm:px-6 pt-5 pb-6 max-w-3xl mx-auto">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/70 hover:text-white cursor-pointer mb-6"
          >
            <ArrowLeft className="w-4 h-4" /> Kembali
          </button>
          {loading ? (
            <div className="flex items-center gap-2 text-white/60 text-sm py-10">
              <Loader2 className="w-4 h-4 animate-spin" /> Memuat profil…
            </div>
          ) : !profile ? (
            <p className="text-sm text-white/60 py-10">
              Profil ini belum dibuat. Pengguna perlu login dan membuka
              Pengaturan dulu supaya profilnya tampil.
            </p>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-6">
                <div className="w-32 h-32 sm:w-40 sm:h-40 rounded-full bg-neutral-900 border border-white/15 shadow-2xl overflow-hidden flex items-center justify-center shrink-0">
                  {profile.photoURL ? (
                    <img src={profile.photoURL} alt={profile.displayName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-5xl font-bold text-white/70">
                      {profile.displayName.trim().charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="min-w-0 pb-1">
                  <p className="text-xs font-semibold text-white/70">Profil</p>
                  <h1 className="text-3xl sm:text-5xl font-black text-white leading-tight break-words mt-1">
                    {profile.displayName}
                  </h1>
                  <p className="text-sm text-white/65 mt-2">
                    {(profile.followerIds || []).length} pengikut •{' '}
                    {(profile.followingIds || []).length +
                      (isOwn ? followedArtists.length : 0)}{' '}
                    mengikuti
                    {isOwn && followedArtists.length > 0
                      ? ` (${followedArtists.length} artis)`
                      : ''}
                    {isOwn && playlists
                      ? ` • ${playlists.length} playlist`
                      : ''}
                  </p>
                  {npFresh && np && (
                    <p className="text-xs text-emerald-300 mt-1.5">
                      {np.playing ? 'Sedang memutar' : 'Terakhir memutar'}:{' '}
                      {np.title} — {np.artist}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2.5 mt-6 flex-wrap">
                {isOwn ? (
                  <>
                    <button
                      type="button"
                      onClick={onEditProfile}
                      className="px-5 py-2.5 rounded-full bg-white text-black text-xs font-black cursor-pointer"
                    >
                      Edit Profil
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const url = `${window.location.origin}/?user=${profileUid}`;
                        try {
                          if (navigator.share) {
                            await navigator.share({
                              title: `Profil ${profile.displayName} di MallSound`,
                              url,
                            });
                          } else {
                            await navigator.clipboard.writeText(url);
                            onShowToast('Link profil disalin, bagikan ke temanmu');
                          }
                        } catch {}
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full border border-white/40 text-white text-xs font-bold cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" /> Bagikan Profil
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={toggleFollow}
                      className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full border text-xs font-bold cursor-pointer ${
                        isFollowing
                          ? 'border-emerald-400 text-emerald-400'
                          : 'border-white/40 text-white hover:border-white'
                      }`}
                    >
                      {isFollowing ? <Check className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      {isFollowing ? 'Mengikuti' : 'Ikuti'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUser) {
                          onShowToast('Login dulu untuk chat');
                          return;
                        }
                        setChatOpen((v) => !v);
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-emerald-500 text-black text-xs font-black cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> Chat
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="px-4 sm:px-6 max-w-3xl mx-auto space-y-6 mt-2">
        {profile && (
          <section className="grid grid-cols-4 gap-2">
            {[
              {
                label: 'Pengikut',
                value: (profile.followerIds || []).length,
              },
              {
                label: 'Mengikuti',
                value:
                  (profile.followingIds || []).length +
                  (isOwn ? followedArtists.length : 0),
              },
              {
                label: 'Playlist',
                value: isOwn && playlists ? playlists.length : 0,
              },
              {
                label: 'Favorit',
                value: isOwn ? favoriteCount || 0 : 0,
              },
            ].map((stat) => (
              <button
                key={stat.label}
                type="button"
                onClick={() => {
                  if (stat.label === 'Pengikut') {
                    setListView(listView === 'followers' ? null : 'followers');
                  } else if (stat.label === 'Mengikuti') {
                    setListView(listView === 'following' ? null : 'following');
                  }
                }}
                className={`rounded-2xl bg-white/[0.04] border py-3 text-center ${
                  (stat.label === 'Pengikut' && listView === 'followers') ||
                  (stat.label === 'Mengikuti' && listView === 'following')
                    ? 'border-emerald-400'
                    : 'border-white/10'
                } ${
                  stat.label === 'Pengikut' || stat.label === 'Mengikuti'
                    ? 'cursor-pointer hover:bg-white/[0.08]'
                    : 'cursor-default'
                }`}
              >
                <p className="text-lg font-black text-white">{stat.value}</p>
                <p className="text-[11px] text-white/50">{stat.label}</p>
              </button>
            ))}
          </section>
        )}

        {listView && profile && (
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <h2 className="text-base font-bold text-white mb-3">
              {listView === 'followers' ? 'Pengikut' : 'Mengikuti'}
            </h2>
            {listView === 'following' && isOwn && followedArtists.length > 0 && (
              <div className="mb-4">
                <p className="text-xs font-bold text-white/50 mb-2">ARTIS</p>
                <div className="flex flex-wrap gap-2">
                  {followedArtists.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => onOpenArtist?.(name)}
                      className="px-3.5 py-2 rounded-full bg-white/[0.06] border border-white/10 text-sm font-semibold text-white cursor-pointer"
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="text-xs font-bold text-white/50 mb-2">PENGGUNA</p>
            {listUsers.length === 0 ? (
              <p className="text-sm text-white/50">
                {listView === 'followers'
                  ? 'Belum ada pengikut. Bagikan link profilmu ke teman.'
                  : 'Belum mengikuti pengguna lain. Cari teman di Pengaturan > Sosial.'}
              </p>
            ) : (
              <div className="divide-y divide-white/5">
                {listUsers.map((u) => (
                  <div key={u.uid} className="flex items-center gap-3 py-2.5">
                    <span className="w-10 h-10 rounded-full overflow-hidden bg-neutral-800 border border-white/15 flex items-center justify-center text-sm font-bold text-white shrink-0">
                      {u.photoURL ? (
                        <img src={u.photoURL} alt="" className="w-full h-full object-cover" />
                      ) : (
                        u.displayName.trim().charAt(0).toUpperCase()
                      )}
                    </span>
                    <span className="text-sm font-semibold text-white truncate">
                      {u.displayName}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {isOwn && recentlyPlayed && recentlyPlayed.length > 0 && (
          <section>
            <h2 className="text-lg font-bold text-white mb-3">
              Terakhir Didengar
            </h2>
            <div className="divide-y divide-white/5">
              {recentlyPlayed.slice(0, 5).map((track) => (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onSelectTrack(track, recentlyPlayed)}
                  className="w-full flex items-center gap-3 py-2.5 text-left cursor-pointer hover:bg-white/[0.04] rounded-xl px-2"
                >
                  <img
                    src={track.coverUrl}
                    alt=""
                    className="w-11 h-11 rounded-lg object-cover shrink-0"
                    loading="lazy"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-white truncate">
                      {track.title}
                    </span>
                    <span className="block text-xs text-white/50 truncate">
                      {track.artist}
                    </span>
                  </span>
                  <Play className="w-4 h-4 text-white/60 shrink-0" />
                </button>
              ))}
            </div>
          </section>
        )}
        {isOwn && playlists && playlists.length > 0 && (
          <section>
            <h2 className="text-lg font-bold text-white mb-3">
              Playlist yang Kamu Buat
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {playlists.map((pl) => {
                const firstTrack = (allTracks || []).find((t) =>
                  pl.trackIds.includes(t.id)
                );
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => onOpenPlaylist?.(pl.id)}
                    className="text-left rounded-2xl bg-white/[0.04] border border-white/10 p-3 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <span className="block w-full aspect-square rounded-xl overflow-hidden bg-neutral-800 mb-2.5">
                      {firstTrack?.coverUrl ? (
                        <img
                          src={firstTrack.coverUrl}
                          alt=""
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="w-full h-full flex items-center justify-center text-3xl font-black text-white/40">
                          {pl.title.trim().charAt(0).toUpperCase()}
                        </span>
                      )}
                    </span>
                    <span className="block text-sm font-bold text-white truncate">
                      {pl.title}
                    </span>
                    <span className="block text-xs text-white/50 mt-0.5">
                      {pl.trackIds.length} lagu
                      {pl.isPublic ? ' • publik' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {isOwn && followedArtists.length > 0 && (
          <section>
            <h2 className="text-lg font-bold text-white mb-3">Artis yang Diikuti</h2>
            <div className="flex flex-wrap gap-2">
              {followedArtists.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => onOpenArtist?.(name)}
                  className="px-3.5 py-2 rounded-full bg-white/[0.06] border border-white/10 text-sm font-semibold text-white hover:bg-white/[0.12] cursor-pointer"
                >
                  {name}
                </button>
              ))}
            </div>
          </section>
        )}

        {chatOpen && !isOwn && profile && (
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 font-bold text-sm text-white">
              Chat dengan {profile.displayName}
            </div>
            <div className="h-80 overflow-y-auto p-4 space-y-2">
              {messages.length === 0 ? (
                <p className="text-xs text-white/45 text-center py-8">
                  Belum ada pesan. Sapa dulu, misalnya rekomendasi lagu.
                </p>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderId === currentUser?.uid;
                  return (
                    <div key={msg.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[78%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed ${
                          mine
                            ? 'bg-emerald-500 text-black rounded-br-md'
                            : 'bg-white/10 text-white rounded-bl-md'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>
            <div className="flex gap-2 p-3 border-t border-white/10">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') sendMessage();
                }}
                placeholder="Tulis pesan…"
                maxLength={500}
                className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-white/5 border border-white/10 focus:border-white/40 text-sm text-white placeholder-white/35 outline-none"
              />
              <button
                type="button"
                disabled={sending || !draft.trim()}
                onClick={sendMessage}
                className="w-11 h-11 rounded-full bg-emerald-500 text-black flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
                aria-label="Kirim pesan"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
