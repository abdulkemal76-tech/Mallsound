// PlayerManager (v55 rollback) — picks the playback backend per track and
// owns the queue advance + the background defer rule.
//
// Source selection (v55 rollback — RemoteAudioPlayer route DISABLED):
//   - a track with audiusTrackId -> AudiusPlayer (<audio>, Audius API).
//   - every other track -> YouTubePlayer (the existing YouTubeMusicPlayer
//     IFrame flow, foreground). The RemoteAudioPlayer route is disabled:
//     no song routes to it and remoteAudioApi.ts is never imported or
//     called (the file stays on disk, unused). The RemoteAudioPlayer
//     instance is kept only so existing App refs keep compiling; it is
//     never given a track.
//
// SINGLE <audio> INSTANCE: this manager creates ONE <audio> element and
// passes it to AudiusPlayer (RemoteAudioPlayer shares it but is idle).
// On track change only the `src` is swapped — a new Audio() is never
// created and the element is never destroyed.
//
// The defer rule — kept as a guard:
//   when a track ends or Next is pressed, if the tab is hidden AND the
//   player for the NEXT track cannot start while hidden
//   (supportsBackground === false), do NOT start it now. Park it and
//   start it when the tab becomes visible again. YouTube cannot start
//   while hidden (proven v45-v51), so a YouTube next track defers;
//   Audius (<audio>) starts immediately.
//
// Error handling: an Audius / YouTube error skips to the next track
// (stopping after 3 consecutive errors). There is no remote-backend
// toast anymore — nothing routes to the remote backend.
//
// The manager does NOT own React state. App injects its callbacks through
// PlayerManagerApi (read live via a ref so closures never go stale), and
// App syncs the manager's queue whenever its own queue / current track
// changes. Both players' 'ended' events are forwarded here, and next()
// is the single advance choke point.
import { dbg } from '../debugLog';
import type { Track } from '../../types/music';
import type { MusicPlayer, PlayerTrack } from './MusicPlayer';
import { toPlayerTrack } from './MusicPlayer';
import { YouTubePlayer, type YouTubePlayerHooks } from './YouTubePlayer';
import { AudiusPlayer, type AudiusPlayerOptions } from './AudiusPlayer';
import { RemoteAudioPlayer, type RemoteAudioPlayerOptions } from './RemoteAudioPlayer';

export type PlayerSource = 'audius' | 'youtube';

export type RepeatModeValue = 'off' | 'all' | 'one';

/** Identitas lagu untuk anti-ngulang: judul + artis ternormalisasi.
 *  Lagu yang sama bisa masuk antrean dua kali dengan id berbeda
 *  (katalog vs pencarian), jadi id saja tidak cukup. */
export function trackIdentityKey(track: { title: string; artist: string }): string {
  const artist = track.artist
    .split(/[, &]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');
  return `${track.title.trim().toLowerCase()}|${artist}`;
}

/** Indeks lagu berikutnya yang BUKAN lagu yang sedang diputar.
 *  Jalan maju dari index+1 (wrap), melewati duplikat lagu sama.
 *  -1 bila antrean kosong / isinya cuma lagu yang sama. */
export function pickNextIndex(
  queue: Array<{ id: string; title: string; artist: string }>,
  index: number,
  shuffle: boolean,
  rand: () => number = Math.random
): number {
  if (queue.length === 0) return -1;
  const current = queue[index];
  const currentKey = current ? trackIdentityKey(current) : null;
  const isDifferent = (t: { id: string; title: string; artist: string }) =>
    !current || (t.id !== current.id && trackIdentityKey(t) !== currentKey);
  if (shuffle && queue.length > 1) {
    const candidates = queue
      .map((t, i) => ({ t, i }))
      .filter(({ t, i }) => i !== index && isDifferent(t));
    if (candidates.length === 0) return -1;
    return candidates[Math.floor(rand() * candidates.length)].i;
  }
  for (let step = 1; step <= queue.length; step++) {
    const i = (index + step) % queue.length;
    if (isDifferent(queue[i])) return i;
  }
  return -1;
}

/** Ended dobel / basi harus diabaikan: event ended dari lagu lama
 *  sering tiba sesudah advance (state ENDED + watchdog + poller),
 *  dan tanpa penjaga ini lagu baru ikut ter-skip atau ngulang. */
export function shouldIgnoreEnded(
  now: number,
  lastAdvanceAt: number,
  lastEndedHandledAt: number
): boolean {
  if (lastEndedHandledAt > 0 && now - lastEndedHandledAt < 3000) return true;
  if (lastAdvanceAt > 0 && now - lastAdvanceAt < 3500) return true;
  return false;
}

export interface PlayerManagerApi {
  /** Start a track through App's existing selection machinery (YT path). */
  selectTrack: (track: Track) => void;
  /** App starts an Audius track: update App state, then the manager loads + plays it. */
  startAudiusTrack: (track: Track) => void;
  /** Restart the current track from 0 (repeat-one / prev within 4 s). */
  restartCurrent: () => void;
  /** Current playback position in seconds (prev restart check). */
  getCurrentTimeSec: () => number;
  /** True when shuffle is on (manager picks a random next/prev). */
  getShuffle: () => boolean;
  /** Current repeat mode. */
  getRepeatMode: () => RepeatModeValue;
  /** Current track (for logging / replay detection). */
  getCurrentTrack: () => Track | null;
}

export interface PlayerManagerConfig {
  youTubeHooks: YouTubePlayerHooks;
  audiusOptions: Omit<AudiusPlayerOptions, 'audio'>;
  remoteOptions: Omit<RemoteAudioPlayerOptions, 'audio'>;
  api: PlayerManagerApi;
}

export class PlayerManager {
  /** The three adapters. The manager owns them (and the shared element). */
  readonly youTube: YouTubePlayer;
  readonly audius: AudiusPlayer;
  readonly remote: RemoteAudioPlayer;

  /** App callbacks (selectTrack / startAudiusTrack / queue state).
   *  Stored from config.api — every method below reads through this. */
  private api: PlayerManagerApi;

  /** The single shared <audio> element for Audius (Remote shares it but
   *  is idle — its route is disabled in v55). */
  private sharedAudio: HTMLAudioElement;
  /** Which adapter currently owns the shared element / YT stage. */
  private activePlayer: 'audius' | 'remote' | 'youtube' | null = null;

  private queue: Track[] = [];
  private index = -1;
  private pendingTrack: Track | null = null;
  private consecutiveErrors = 0;
  private currentTrack: Track | null = null;
  /** Kapan terakhir advance (next/prev/ended/error) — penjaga ended basi. */
  private lastAdvanceAt = 0;
  /** Kapan terakhir ended benar-benar ditangani — penjaga ended dobel. */
  private lastEndedHandledAt = 0;
  private lastErrorHandledAt = 0;

  constructor(config: PlayerManagerConfig) {
    // App callbacks (config.api) — stored once; every method reads via this.api.
    this.api = config.api;
    // ONE <audio> element, shared by AudiusPlayer and RemoteAudioPlayer.
    this.sharedAudio = new Audio();
    this.sharedAudio.preload = 'auto';

    this.youTube = new YouTubePlayer(config.youTubeHooks);
    this.audius = new AudiusPlayer({ ...config.audiusOptions, audio: this.sharedAudio });
    this.remote = new RemoteAudioPlayer({ ...config.remoteOptions, audio: this.sharedAudio });

    this.audius.on('ended', () => this.handleEnded());
    this.remote.on('ended', () => this.handleEnded());
    this.youTube.on('ended', () => this.handleEnded());
    this.audius.on('error', () => this.handlePlayerError('audius'));
    this.remote.on('error', () => this.handlePlayerError('remote'));
    this.youTube.on('error', () => this.handlePlayerError('youtube'));
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  sourceOf(track: Track | PlayerTrack): PlayerSource {
    if (track.audiusTrackId) return 'audius';
    return 'youtube';
  }

  playerFor(track: Track | PlayerTrack): MusicPlayer {
    return this.sourceOf(track) === 'audius' ? this.audius : this.youTube;
  }

  /** App syncs the effective sequence here (current track + what follows it). */
  setQueue(tracks: Track[], currentIndex: number): void {
    this.queue = tracks;
    this.index = currentIndex;
  }

  getQueue(): Track[] {
    return this.queue;
  }

  getIndex(): number {
    return this.index;
  }

  getPendingTrack(): Track | null {
    return this.pendingTrack;
  }

  getActivePlayer(): 'audius' | 'remote' | 'youtube' | null {
    return this.activePlayer;
  }

  playTrack(track: Track): void {
    const source = this.sourceOf(track);
    this.currentTrack = track;
    dbg(
      `adapter: playTrack "${track.title}" via ${source} (hidden=${document.hidden})`
    );
    if (source === 'audius') {
      this.setActivePlayer('audius');
      this.api.startAudiusTrack(track);
      this.audius.load(toPlayerTrack(track));
      void this.audius.play();
    } else {
      // YouTube (v55 rollback): run App's existing YouTube selection flow
      // (handleSelectTrack — flip / pre-roll / watchdog) via selectTrack.
      // handleSelectTrack no longer delegates YouTube tracks back to the
      // manager, so there is no recursion.
      this.setActivePlayer('youtube');
      this.api.selectTrack(track);
    }
    this.consecutiveErrors = 0;
  }

  play(): void {
    if (this.activePlayer === 'audius') {
      void this.audius.play();
      return;
    }
    if (this.activePlayer === 'remote') {
      void this.remote.play();
      return;
    }
    if (this.activePlayer === 'youtube') {
      this.youTube.play();
      return;
    }
    const track = this.currentTrack || this.api.getCurrentTrack();
    if (!track) return;
    if (this.sourceOf(track) === 'audius') void this.audius.play();
    else this.youTube.play();
  }

  pause(): void {
    this.audius.pause();
    this.remote.pause();
    this.youTube.pause();
  }

  /** Advance to the next track, applying the background defer rule.
   *  repeat-one HANYA berlaku saat lagu habis sendiri (fromEnded).
   *  Tombol Next manual harus tetap pindah lagu — dulu next() tidak
   *  membedakan keduanya, jadi selama repeat-one tersimpan, tombol
   *  Next selalu mengulang lagu yang sama. */
  next(fromEnded = false): void {
    const repeat = this.api.getRepeatMode();
    if (fromEnded && repeat === 'one') {
      dbg('adapter: ended — repeat-one, restarting current track');
      this.lastAdvanceAt = Date.now();
      this.api.restartCurrent();
      return;
    }
    const nextTrack = this.pickNextTrack();
    if (!nextTrack) {
      // Antrean kosong / isinya cuma lagu yang sama. Kalau lagu habis
      // sendiri, putar ulang dari awal daripada macet diam di akhir;
      // autoplay di App akan mengisi antrean untuk giliran berikutnya.
      dbg('adapter: next() — no different track in queue');
      if (fromEnded) {
        this.lastAdvanceAt = Date.now();
        this.api.restartCurrent();
      }
      return;
    }
    this.advanceTo(nextTrack);
  }

  prev(): void {
    if (this.api.getCurrentTimeSec() > 4) {
      dbg('adapter: prev() — >4s in, restarting current track');
      this.api.restartCurrent();
      return;
    }
    const prevTrack = this.pickPrevTrack();
    if (!prevTrack) return;
    this.advanceTo(prevTrack);
  }

  /** Called when the active player's track ends. */
  handleEnded(): void {
    const now = Date.now();
    if (shouldIgnoreEnded(now, this.lastAdvanceAt, this.lastEndedHandledAt)) {
      dbg('adapter: ended ignored (double/stale, baru saja advance)');
      return;
    }
    this.lastEndedHandledAt = now;
    dbg(`adapter: ended received (hidden=${document.hidden})`);
    this.next(true);
  }

  private setActivePlayer(player: 'audius' | 'remote' | 'youtube'): void {
    this.activePlayer = player;
    // Only the active player forwards events from the shared <audio>.
    this.audius.setActive(player === 'audius');
    this.remote.setActive(player === 'remote');
  }

  private pickNextTrack(): Track | null {
    const idx = pickNextIndex(this.queue, this.index, this.api.getShuffle());
    return idx === -1 ? null : this.queue[idx];
  }

  private pickPrevTrack(): Track | null {
    if (this.queue.length === 0) return null;
    const current = this.queue[this.index];
    const currentKey = current ? trackIdentityKey(current) : null;
    const isDifferent = (t: Track) =>
      !current || (t.id !== current.id && trackIdentityKey(t) !== currentKey);
    if (this.api.getShuffle() && this.queue.length > 1) {
      const candidates = this.queue.filter((t, i) => i !== this.index && isDifferent(t));
      return candidates[Math.floor(Math.random() * candidates.length)] || null;
    }
    for (let step = 1; step <= this.queue.length; step++) {
      const i = (this.index - step + this.queue.length * step) % this.queue.length;
      if (isDifferent(this.queue[i])) return this.queue[i];
    }
    return null;
  }

  /**
   * The defer rule: a track whose player cannot start while hidden must
   * NOT be started while hidden — it is parked and started when the tab
   * becomes visible. A background-capable player (Audius / Remote <audio>)
   * starts immediately, so with the current routing defer is only a
   * fallback guard, not the normal path.
   */
  private advanceTo(track: Track): void {
    const player = this.playerFor(track);
    // v125 — aturan tunda ini dibuat untuk HP (Chrome Android melarang
    // video baru mulai di tab tersembunyi), tapi dulu berlaku di semua
    // perangkat, jadi di laptop/PC pun antrean berhenti begitu tab
    // ditinggal. Sekarang tunda hanya untuk perangkat mobile; di
    // desktop lagu berikutnya langsung dicoba mulai walau tab
    // tersembunyi (mesin pemutar sudah punya jalur mute+watchdog).
    const isMobileUa = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    // APK MallSound (WebView native) menjaga halaman + iframe YouTube
    // selalu "terlihat" dan prosesnya hidup lewat foreground service,
    // jadi lagu berikutnya boleh langsung mulai di latar belakang.
    // Tanpa pengecualian ini antrean ditunda menunggu tab terlihat =
    // stuck diam saja setelah lagu habis.
    const isMallSoundAndroid = /MallSoundAndroid/.test(navigator.userAgent);
    if (!isMallSoundAndroid && document.hidden && !player.supportsBackground && isMobileUa) {
      this.pendingTrack = track;
      dbg(
        `adapter: DEFER next track "${track.title}" (${this.sourceOf(track)}) — hidden + no background support, waiting for visible`
      );
      return;
    }
    if (document.hidden && !player.supportsBackground) {
      // Desktop, tab tersembunyi: coba mulai sekarang. Fallback aman —
      // kalau beberapa detik kemudian posisinya belum bergerak sama
      // sekali, parkir sebagai pendingTrack seperti aturan lama, jadi
      // lagu tetap mulai begitu tab dibuka lagi (tidak lebih buruk).
      window.setTimeout(() => {
        if (
          document.hidden &&
          this.currentTrack?.id === track.id &&
          this.api.getCurrentTimeSec() < 1
        ) {
          this.pendingTrack = track;
          dbg(
            `adapter: desktop hidden start did not take for "${track.title}" — parked until visible`
          );
        }
      }, 8000);
    }
    this.pendingTrack = null;
    this.lastAdvanceAt = Date.now();
    // Cari indeks mulai dari posisi sekarang ke depan (wrap) supaya
    // duplikat id di antrean tidak menarik indeks mundur ke lagu lama.
    for (let step = 0; step < this.queue.length; step++) {
      const i = (this.index + step) % this.queue.length;
      if (this.queue[i].id === track.id) {
        this.index = i;
        break;
      }
    }
    this.playTrack(track);
  }

  private onVisibilityChange = (): void => {
    if (document.visibilityState !== 'visible') return;
    if (!this.pendingTrack) return;
    const track = this.pendingTrack;
    this.pendingTrack = null;
    dbg(`adapter: tab visible — starting deferred track "${track.title}"`);
    this.playTrack(track);
  };

  private handlePlayerError(source: string): void {
    const now = Date.now();
    if (now - this.lastErrorHandledAt < 2000) {
      dbg(`adapter: player error (${source}) ignored (double)`);
      return;
    }
    this.lastErrorHandledAt = now;
    this.consecutiveErrors += 1;
    dbg(`adapter: player error (${source}), consecutive=${this.consecutiveErrors}`);
    if (this.consecutiveErrors >= 3) {
      dbg('adapter: too many consecutive player errors, stopping auto-advance');
      this.consecutiveErrors = 0;
      return;
    }
    // Audius / YouTube error: skip to the next track (defer rule still
    // applies inside next()). Bukan fromEnded: repeat-one tidak boleh
    // mengulang lagu yang error.
    this.next(false);
  }

  destroy(): void {
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.audius.destroy();
    this.remote.destroy();
    try {
      this.sharedAudio.pause();
    } catch {
      // ignore
    }
  }
}
