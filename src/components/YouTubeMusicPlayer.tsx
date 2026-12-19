import React, { useEffect, useRef } from 'react';
import { dbg } from '../services/debugLog';

// Persistent play watchdog: keep retrying playVideo() (muted while the tab
// is hidden) for up to 120 s after a track load. Background tabs throttle
// timers, so the old 6 s retry window could expire before a single retry
// ran — and the later unmuted retries were blocked by autoplay policy,
// leaving the new track stuck on CUED/PAUSED until the user reopened the tab.
const WATCHDOG_MAX_MS = 120000;

// Di APK document.hidden selalu false; native memberi tahu aplikasi
// benar-benar terlihat atau tidak lewat window.__mallsoundAppVisible.
function appVisible(): boolean {
  const flag = (window as unknown as { __mallsoundAppVisible?: boolean }).__mallsoundAppVisible;
  return flag !== false && !document.hidden;
}

// Gerbang mulai bersih: audio hanya dibuka sesudah posisi menetap di
// target (PLAYING dan currentTime dekat target). Mencegah kresek/false
// start: dulu player di-unmute duluan baru seek ke 0, jadi terdengar
// potongan lagu dari tengah lalu restart dari awal.
export function isStartSettled(state: number, cur: number, targetSec: number): boolean {
  return state === 1 && cur >= targetSec - 0.25 && cur <= targetSec + 2.5;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId: string;
          /** IFrame size / host — real IFrame API options used by the call below. */
          width?: string | number;
          height?: string | number;
          host?: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  isMuted: () => boolean;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoData: () => { video_id?: string; title?: string; author?: string } | undefined;
  loadVideoById: (videoId: string) => void;
  setPlaybackQuality?: (quality: string) => void;
  cueVideoById: (videoId: string) => void;
  destroy: () => void;
}

interface YouTubeMusicPlayerProps {
  videoId: string | null;
  candidateIds?: string[];
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  seekRequest: { sec: number; nonce: number } | null;
  onTimeUpdate: (currentSec: number, durationSec: number) => void;
  onEnded: () => void;
  onPlayingChange: (playing: boolean) => void;
  onFallbackToPreview?: () => void;
  label?: string;
  onStateChange?: (state: number) => void;
  videoQuality?: string;
}

export const YouTubeMusicPlayer: React.FC<YouTubeMusicPlayerProps> = ({
  videoId,
  candidateIds = [],
  isPlaying,
  volume,
  isMuted,
  seekRequest,
  onTimeUpdate,
  onEnded,
  onPlayingChange,
  onFallbackToPreview,
  label = '',
  onStateChange,
  videoQuality = 'small',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const currentVideoIdRef = useRef<string | null>(null);
  const candidateIndexRef = useRef<number>(0);
  const logTag = label ? `[${label}] ` : '';
  const candidatesRef = useRef<string[]>(candidateIds);
  const isPlayingPropRef = useRef<boolean>(isPlaying);
  const isMutedPropRef = useRef<boolean>(isMuted);
  const volumePropRef = useRef<number>(volume);
  const videoQualityRef = useRef<string>(videoQuality);
  videoQualityRef.current = videoQuality;
  useEffect(() => {
    try { playerRef.current?.setPlaybackQuality?.(videoQuality); } catch {}
  }, [videoQuality]);

  // === STALE CLOSURE FIX ===
  // The YouTube player's onStateChange is a closure created once at player init.
  // If we capture `onEnded` directly, it will always see the state from the first render.
  // Using refs ensures onStateChange always calls the LATEST callback version.
  const onEndedRef = useRef(onEnded);
  const onPlayingChangeRef = useRef(onPlayingChange);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onFallbackToPreviewRef = useRef(onFallbackToPreview);
  const onStateChangeRef = useRef(onStateChange);

  const hasEndedTriggeredRef = useRef(false);
  const ignoreEndUntilRef = useRef<number>(0);
  const lastLoadedAtRef = useRef<number>(Date.now());
  const lastWatchdogLogRef = useRef<number>(0);
  // v130 — deteksi macet: posisi terakhir yang benar-benar maju.
  const lastProgressCurRef = useRef<number>(0);
  const lastProgressAtRef = useRef<number>(Date.now());
  const lastEndedAtRef = useRef<number>(0);
  const bufferingSinceRef = useRef<number>(0);
  // Gerbang audio mulai bersih (lihat isStartSettled).
  const gateClosedRef = useRef<boolean>(false);
  const gateTargetRef = useRef<number>(0);
  const gateSinceRef = useRef<number>(0);
  const rampTimerRef = useRef<number | null>(null);
  const prevAudibleRef = useRef<boolean>(false);
  const closeGate = (targetSec: number) => {
    gateClosedRef.current = true;
    gateTargetRef.current = targetSec;
    gateSinceRef.current = Date.now();
    if (rampTimerRef.current) window.clearInterval(rampTimerRef.current);
    if (playerRef.current) muteForBackground(playerRef.current);
  };
  const openGateWithRamp = () => {
    if (!gateClosedRef.current) return;
    gateClosedRef.current = false;
    const target = playerRef.current;
    if (!target || isMutedPropRef.current || volumePropRef.current === 0) return;
    const finalVol = Math.round(volumePropRef.current * 100);
    try { target.setVolume(0); target.unMute(); } catch {}
    let step = 0;
    if (rampTimerRef.current) window.clearInterval(rampTimerRef.current);
    rampTimerRef.current = window.setInterval(() => {
      step += 1;
      try { target.setVolume(Math.round((finalVol * step) / 4)); } catch {}
      if (step >= 4 && rampTimerRef.current) window.clearInterval(rampTimerRef.current);
    }, 60);
  };
  // Reset deteksi macet setiap lagu/video berganti. Dulu posisi lagu
  // lama (mis. 200 dtk) tidak pernah direset, jadi lagu baru yang
  // lebih pendek tidak pernah tercatat "maju" dan watchdog mengira
  // macet lalu men-skip lagu yang sebenarnya sehat.
  const resetProgressWatch = () => {
    lastProgressCurRef.current = 0;
    lastProgressAtRef.current = Date.now();
    bufferingSinceRef.current = 0;
  };

  // Mute state probe (for the debug log) and a "make sure this play
  // attempt is muted" helper. Chrome's autoplay check treats a video as
  // muted when it is muted OR its volume is 0, so we do both — if the
  // YT player's mute flag doesn't stick to a freshly cued video,
  // setVolume(0) is the second line of defence.
  const getMuteState = () => {
    try {
      const p = playerRef.current as unknown as { isMuted?: () => boolean; getVolume?: () => number } | null;
      return {
        muted: typeof p?.isMuted === 'function' ? p.isMuted() : null,
        vol: typeof p?.getVolume === 'function' ? p.getVolume() : null,
      };
    } catch {
      return { muted: null, vol: null };
    }
  };
  const muteForBackground = (target: YTPlayerInstance) => {
    try { target.setVolume(0); } catch {}
    try { target.mute(); } catch {}
  };

  const triggerEndedOnce = (reason: string) => {
    if (hasEndedTriggeredRef.current) return;
    if (Date.now() < ignoreEndUntilRef.current) return;
    hasEndedTriggeredRef.current = true;
    lastEndedAtRef.current = Date.now();
    console.log(`[YouTube Player] ⏩ Track ended trigger: ${reason}`);
    onEndedRef.current();
  };

  // Keep all callback refs up-to-date every render (no dep array = runs every render)
  useEffect(() => {
    onEndedRef.current = onEnded;
    onPlayingChangeRef.current = onPlayingChange;
    onTimeUpdateRef.current = onTimeUpdate;
    onFallbackToPreviewRef.current = onFallbackToPreview;
    onStateChangeRef.current = onStateChange;
    isPlayingPropRef.current = isPlaying;
    isMutedPropRef.current = isMuted;
    volumePropRef.current = volume;
  });

  useEffect(() => {
    const list = candidateIds.length > 0 ? candidateIds : videoId ? [videoId] : [];
    candidatesRef.current = list;
    const found = videoId ? list.indexOf(videoId) : -1;
    candidateIndexRef.current = found >= 0 ? found : 0;
  }, [videoId, candidateIds]);

  // Load YouTube IFrame API script once
  useEffect(() => {
    if (!document.getElementById('yt-iframe-api-script')) {
      const tag = document.createElement('script');
      tag.id = 'yt-iframe-api-script';
      tag.src = 'https://www.youtube.com/iframe_api';
      document.body.appendChild(tag);
    }
  }, []);

  // Initialize or update videoId
  useEffect(() => {
    if (!videoId) return;

    let timerId: number | null = null;

    const initOrLoad = () => {
      if (!window.YT || !window.YT.Player) {
        timerId = window.setTimeout(initOrLoad, 150);
        return;
      }

      if (playerRef.current && readyRef.current) {
        if (currentVideoIdRef.current !== videoId) {
          currentVideoIdRef.current = videoId;
          hasEndedTriggeredRef.current = false;
          lastLoadedAtRef.current = Date.now();
          ignoreEndUntilRef.current = Date.now() + 3500;
          resetProgressWatch();
          if (!isMutedPropRef.current && volumePropRef.current > 0) closeGate(0);
          dbg(`${logTag}YT loadVideoById: ${videoId} hidden=${document.hidden}`);
          try {
            // CUE instead of LOAD: loadVideoById fires an immediate (unmuted)
            // autoplay attempt that races the mute() below — in a hidden tab
            // Chrome blocks that unmuted attempt and the player gets stuck
            // on UNSTARTED (-1) while every later playVideo() is ignored.
            // cueVideoById only loads the video (state CUED); we then mute
            // first and play explicitly, so the play attempt is muted.
            const cue = (playerRef.current as unknown as { cueVideoById?: (id: string) => void }).cueVideoById;
            if (typeof cue === 'function') {
              cue.call(playerRef.current, videoId);
            } else {
              playerRef.current.loadVideoById(videoId);
            }
          } catch {
            // ignore
          }
          if (isPlayingPropRef.current) {
            try {
              // v69 — mute SEBELUM playVideo, bukan cuma saat hidden. Video
              // yang baru di-cue bisa tidak mewarisi flag mute dari video
              // sebelumnya, jadi standby (yang memang harus bisu: isMuted
              // atau volume 0) bisa terdengar = musik double. Dulu mute
              // cuma dipanggil kalau document.hidden, jadi saat tab terlihat
              // standby yang baru di-cue langsung bunyi bareng player aktif.
              if (document.hidden || isMutedPropRef.current || volumePropRef.current === 0) {
                muteForBackground(playerRef.current);
              }
              playerRef.current.playVideo();
            } catch {}
          } else {
            try {
              playerRef.current.pauseVideo();
            } catch {}
          }
          // Reset the progress display to 0:00 immediately — the poller
          // would otherwise keep reporting the previous video's time
          // until the new video starts, so the bar follows the old song.
          onTimeUpdateRef.current(0, 0);
        }
        return;
      }

      if (!containerRef.current) return;
      currentVideoIdRef.current = videoId;
      hasEndedTriggeredRef.current = false;
      lastLoadedAtRef.current = Date.now();
      ignoreEndUntilRef.current = Date.now() + 3500;
      resetProgressWatch();

      playerRef.current = new window.YT.Player(containerRef.current, {
        width: '100%',
        height: '100%',
        videoId,
        host: 'https://www.youtube.com',
        playerVars: {
          autoplay: isPlayingPropRef.current ? 1 : 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: typeof window !== 'undefined' ? window.location.origin : '',
          widget_referrer: typeof window !== 'undefined' ? window.location.origin : '',
        },
        events: {
          onReady: (e) => {
            readyRef.current = true;
            hasEndedTriggeredRef.current = false;
            lastLoadedAtRef.current = Date.now();
            ignoreEndUntilRef.current = Date.now() + 3500;
            try {
              const iframe = (e.target as any).getIframe?.();
              if (iframe) {
                iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                iframe.setAttribute(
                  'allow',
                  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
                );
              }
            } catch {
              // ignore
            }
            try { e.target.setPlaybackQuality?.(videoQualityRef.current); } catch {}
            e.target.setVolume(Math.round(volume * 100));
            if (isMuted) {
              e.target.mute();
            } else {
              e.target.unMute();
            }
            if (isPlayingPropRef.current) {
              if (document.hidden) {
                try { e.target.mute(); } catch {}
              }
              try {
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onStateChange: (e) => {
            dbg(`${logTag}YT state: ${e.data} (0=ENDED 1=PLAYING 2=PAUSED 3=BUFFERING 5=CUED -1=UNSTARTED) hidden=${document.hidden}`);
            onStateChangeRef.current?.(e.data);
            if (e.data === 0) {
              // ENDED
              triggerEndedOnce('onStateChange ENDED (data=0)');
            } else if (e.data === 5 || e.data === -1) {
              // State 5 = CUED, State -1 = UNSTARTED
              // In mobile background tabs, YouTube defaults to CUED or UNSTARTED.
              // Force playVideo() with muted bypass if document is hidden:
              if (isPlayingPropRef.current) {
                if (document.hidden) {
                  muteForBackground(e.target);
                }
                try {
                  e.target.playVideo();
                } catch {
                  // ignore
                }
              }
            } else if (e.data === 1) {
              // State 1 = PLAYING
              try { e.target.setPlaybackQuality?.(videoQualityRef.current); } catch {}
              onPlayingChangeRef.current(true);
              // v70 — JANGAN pakai isMuted/volume dari closure: callback ini
              // dibuat sekali saat player di-init, jadi nilainya STALE
              // (nilai saat player pertama dibuat). Player A dibuat saat ia
              // aktif (isMuted=false, volume>0); saat ia jadi standby dan
              // mulai memutar lagu berikutnya, handler ini mengira ia masih
              // aktif lalu memanggil unMute() + setVolume() — standby jadi
              // terdengar = musik DOUBLE. Pakai ref yang selalu mutakhir.
              if (!isMutedPropRef.current && volumePropRef.current > 0 && !gateClosedRef.current) {
                setTimeout(() => {
                  if (gateClosedRef.current) return;
                  try {
                    e.target.unMute();
                    e.target.setVolume(Math.round(volumePropRef.current * 100));
                  } catch {}
                }, 250);
              }

              const dur = e.target.getDuration();
              const cur = e.target.getCurrentTime() || 0;
              if (dur > 0) {
                onTimeUpdateRef.current(cur, dur);
                if (dur > 5 && cur < dur - 5 && Date.now() - lastEndedAtRef.current > 4000) {
                  hasEndedTriggeredRef.current = false;
                }
              }
            } else if (e.data === 2) {
              // State 2 = PAUSED
              const cur = e.target.getCurrentTime() || 0;
              const dur = e.target.getDuration() || 0;
              if (dur > 5 && cur >= dur - 1.2 && Date.now() > ignoreEndUntilRef.current) {
                triggerEndedOnce(`onStateChange PAUSED at end (cur=${cur.toFixed(1)}, dur=${dur.toFixed(1)})`);
                return;
              }

              if (isPlayingPropRef.current && Date.now() - lastLoadedAtRef.current < WATCHDOG_MAX_MS) {
                if (document.hidden) {
                  muteForBackground(e.target);
                }
                try {
                  e.target.playVideo();
                } catch {}
              }
              // Never report a background auto-pause as a user pause:
              // the app must keep expecting playback so watchdogs keep retrying.
              if (!document.hidden) {
                onPlayingChangeRef.current(false);
              }
            }
          },
          onError: (e) => {
            console.warn('[YouTube Player] Error code:', e.data, 'Current ID:', currentVideoIdRef.current);
            hasEndedTriggeredRef.current = false;
            lastLoadedAtRef.current = Date.now();
            ignoreEndUntilRef.current = Date.now() + 3500;
            resetProgressWatch();
            const list = candidatesRef.current;
            const nextIdx = candidateIndexRef.current + 1;
            if (nextIdx < list.length) {
              candidateIndexRef.current = nextIdx;
              const nextVid = list[nextIdx];
              currentVideoIdRef.current = nextVid;
              try {
                if (document.hidden) {
                  muteForBackground(e.target);
                }
                const cueNext = (e.target as unknown as { cueVideoById?: (id: string) => void }).cueVideoById;
                if (typeof cueNext === 'function') {
                  cueNext.call(e.target, nextVid);
                } else {
                  e.target.loadVideoById(nextVid);
                }
                if (isPlayingPropRef.current) {
                  if (document.hidden) {
                    muteForBackground(e.target);
                  }
                  e.target.playVideo();
                }
              } catch {
                // ignore
              }
            } else {
              console.warn('[YouTube Player] All candidate videos failed or unavailable, advancing queue');
              onFallbackToPreviewRef.current?.();
            }
          },
        },
      });
    };

    initOrLoad();
    return () => {
      if (timerId) window.clearTimeout(timerId);
    };
  }, [videoId]);

  // Sync Play / Pause state
  useEffect(() => {
    if (!playerRef.current || !readyRef.current) return;
    try {
      if (isPlaying) {
        playerRef.current.playVideo();
      } else {
        playerRef.current.pauseVideo();
      }
    } catch {
      // ignore
    }
  }, [isPlaying]);

  // Sync Volume / Mute — videoId ikut di deps supaya mute diterapkan ulang
  // setiap video baru di-cue (v69): flag mute bisa tidak terbawa ke video
  // baru, jadi tanpa ini standby bisa terdengar.
  useEffect(() => {
    if (!playerRef.current || !readyRef.current) return;
    try {
      const audible = !isMuted && volume > 0;
      const becameAudible = audible && !prevAudibleRef.current;
      prevAudibleRef.current = audible;
      if (gateClosedRef.current && audible) {
        muteForBackground(playerRef.current);
        return;
      }
      if (becameAudible) {
        // Flip standby->aktif: jangan unmute seketika. Seek ke 0 menyusul
        // di efek berikutnya dan menutup gerbang; unmute ditunda sebentar
        // dan dibatalkan bila gerbang tertutup, supaya potongan lagu dari
        // tengah tidak terdengar sebelum restart.
        muteForBackground(playerRef.current);
        window.setTimeout(() => {
          if (gateClosedRef.current || !playerRef.current) return;
          try {
            playerRef.current.setVolume(Math.round(volumePropRef.current * 100));
            if (!isMutedPropRef.current) playerRef.current.unMute();
          } catch {}
        }, 180);
        return;
      }
      playerRef.current.setVolume(Math.round(volume * 100));
      if (isMuted || volume === 0) {
        playerRef.current.mute();
      } else {
        playerRef.current.unMute();
      }
    } catch {
      // ignore
    }
  }, [volume, isMuted, videoId]);

  // Sync Seek Request
  useEffect(() => {
    if (!seekRequest || !playerRef.current || !readyRef.current) return;
    try {
      hasEndedTriggeredRef.current = false;
      ignoreEndUntilRef.current = Date.now() + 1500;
      lastProgressCurRef.current = seekRequest.sec;
      lastProgressAtRef.current = Date.now();
      bufferingSinceRef.current = 0;
      // Mute DULU sebelum seek: tanpa ini potongan posisi lama terdengar
      // (kresek/false start) lalu lagu restart dari target.
      if (!isMutedPropRef.current && volumePropRef.current > 0) closeGate(seekRequest.sec);
      playerRef.current.seekTo(seekRequest.sec, true);
      if (isPlayingPropRef.current) {
        playerRef.current.playVideo();
      }
    } catch {
      // ignore
    }
  }, [seekRequest]);

  // Active progress poller & end-of-track detection (runs every 150ms for tight lyric sync)
  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      // Layar mati/latar belakang: lirik tidak terlihat, cukup cek
      // 1x/detik; dekat akhir lagu atau gerbang mulai bersih tetap
      // rapat 150ms supaya ganti lagu tidak telat.
      let delay = appVisible() ? 150 : 1000;
      try {
        const c = playerRef.current?.getCurrentTime?.() || 0;
        const d = playerRef.current?.getDuration?.() || 0;
        if (gateClosedRef.current || (d > 5 && c >= d - 3)) delay = 150;
      } catch { /* abaikan */ }
      timer = window.setTimeout(tick, delay);
      if (!playerRef.current || !readyRef.current || !isPlaying) return;
      try {
        // Skip stale time: while the player still holds the previous video
        // (new videoId set but not yet cued), reporting its time would
        // overwrite the 0:00 reset from handleSelectTrack, so the progress
        // bar keeps following the old song's duration.
        const vid = playerRef.current.getVideoData?.()?.video_id;
        if (vid && videoId && vid !== videoId) return;
        const cur = playerRef.current.getCurrentTime() || 0;
        const dur = playerRef.current.getDuration() || 0;
        if (gateClosedRef.current) {
          const stGetter = (playerRef.current as unknown as { getPlayerState?: () => number }).getPlayerState;
          const st = typeof stGetter === 'function' ? stGetter.call(playerRef.current) : -1;
          if (isStartSettled(st, cur, gateTargetRef.current) || Date.now() - gateSinceRef.current > 4000) {
            openGateWithRamp();
          }
        }
        if (dur > 0) {
          onTimeUpdate(cur, dur);

          // Proactive queue advance if video reaches the end
          if (dur > 5 && cur >= dur - 0.75 && Date.now() > ignoreEndUntilRef.current) {
            triggerEndedOnce(`progress reached end (cur=${cur.toFixed(1)}, dur=${dur.toFixed(1)})`);
          }
        }
      } catch {
        // ignore
      }
    };
    tick();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [isPlaying, onTimeUpdate, videoId]);

  // Aggressive background playback poller & wake-up watchdog (runs every 400ms even in background tabs)
  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      // Sehat + latar belakang: watchdog cukup 2 detik sekali.
      // Baru dimuat / tidak PLAYING / dekat akhir: tetap 400ms.
      let delay = 400;
      try {
        const stGetter = (playerRef.current as unknown as { getPlayerState?: () => number } | null)?.getPlayerState;
        const stNow = playerRef.current && typeof stGetter === 'function' ? stGetter.call(playerRef.current) : -1;
        const c = playerRef.current?.getCurrentTime?.() || 0;
        const d = playerRef.current?.getDuration?.() || 0;
        const healthy = isPlayingPropRef.current && stNow === 1 && Date.now() - lastLoadedAtRef.current > WATCHDOG_MAX_MS && !(d > 5 && c >= d - 5);
        if (!appVisible() && healthy) delay = 2000;
        if (!isPlayingPropRef.current) delay = 2000;
      } catch { /* abaikan */ }
      timer = window.setTimeout(tick, delay);
      if (!isPlayingPropRef.current) {
        // Jeda oleh pengguna bukan macet: segarkan jam deteksi supaya
        // saat resume tidak langsung dianggap stall.
        lastProgressAtRef.current = Date.now();
        bufferingSinceRef.current = 0;
        return;
      }
      if (!playerRef.current || !readyRef.current) return;
      try {
        const timeSinceLoad = Date.now() - lastLoadedAtRef.current;
        const stateGetter = (playerRef.current as unknown as { getPlayerState?: () => number }).getPlayerState;
        const st = typeof stateGetter === 'function' ? stateGetter.call(playerRef.current) : -1;
        const cur = typeof playerRef.current.getCurrentTime === 'function' ? playerRef.current.getCurrentTime() || 0 : 0;
        const dur = typeof playerRef.current.getDuration === 'function' ? playerRef.current.getDuration() || 0 : 0;

        // 1. RECENTLY LOADED AUTO-START (Essential for background playback on mobile):
        // When a new video is loaded in background, mobile browsers pause or cue it (st: 5, -1, 2).
        // Force playVideo() (muted while hidden) until playback actually starts (st === 1),
        // for up to WATCHDOG_MAX_MS — background tabs throttle timers, so a 6 s window
        // could expire before a single retry ran.
        if (timeSinceLoad < WATCHDOG_MAX_MS && st !== 1) {
          if (Date.now() - lastWatchdogLogRef.current > 5000) {
            lastWatchdogLogRef.current = Date.now();
            const ms = getMuteState();
            dbg(`${logTag}watchdog retry play: st=${st} muted=${ms.muted} vol=${ms.vol} sinceLoad=${Math.round(timeSinceLoad / 1000)}s hidden=${document.hidden}`);
          }
          if (document.hidden) {
            muteForBackground(playerRef.current);
          }
          try {
            playerRef.current.playVideo();
          } catch {}
          return;
        }

        // 2. ENDED DETECTION: If state is ENDED (0), or reached end of duration in background
        if (Date.now() > ignoreEndUntilRef.current) {
          if (st === 0) {
            triggerEndedOnce('background watchdog st === 0 (ENDED)');
            return;
          }
          if (dur > 5 && (cur >= dur - 0.8 || (st === 2 && cur >= dur - 1.5))) {
            triggerEndedOnce(`background watchdog reached end (cur=${cur.toFixed(1)}, dur=${dur.toFixed(1)}, st=${st})`);
            return;
          }
        }

        // 2b. STALL SKIP (v130): lagu macet tanpa error — buffering/
        // unstarted berkepanjangan atau posisi tidak maju-maju padahal
        // seharusnya jalan. Lewati ke kandidat video berikutnya; kalau
        // kandidat habis, serahkan ke fallback (lanjut antrean).
        if (st === 1 && cur > lastProgressCurRef.current + 0.5) {
          lastProgressCurRef.current = cur;
          lastProgressAtRef.current = Date.now();
        }
        if (st === 3) {
          if (bufferingSinceRef.current === 0) bufferingSinceRef.current = Date.now();
        } else {
          bufferingSinceRef.current = 0;
        }
        const stalledMs = Date.now() - lastProgressAtRef.current;
        const bufferingMs = bufferingSinceRef.current ? Date.now() - bufferingSinceRef.current : 0;
        const notStarted = cur < 2 && timeSinceLoad > 20000 && st !== 1 && st !== 3;
        // Macet sungguhan: buffering TERUS-MENERUS >15 dtk DAN posisi
        // tidak maju >15 dtk. Buffering sesaat di tengah lagu sehat
        // tidak boleh men-skip lagu.
        const midStall = st === 3 && bufferingMs > 15000 && stalledMs > 15000 && timeSinceLoad > 15000;
        if (notStarted || midStall) {
          const list = candidatesRef.current;
          const nextIdx = candidateIndexRef.current + 1;
          dbg(
            `${logTag}stall skip: st=${st} cur=${cur.toFixed(1)} stalled=${Math.round(stalledMs / 1000)}s -> candidate ${nextIdx}/${list.length}`
          );
          lastProgressAtRef.current = Date.now();
          lastProgressCurRef.current = 0;
          bufferingSinceRef.current = 0;
          lastLoadedAtRef.current = Date.now();
          ignoreEndUntilRef.current = Date.now() + 3500;
          if (nextIdx < list.length) {
            candidateIndexRef.current = nextIdx;
            const nextVid = list[nextIdx];
            currentVideoIdRef.current = nextVid;
            if (document.hidden) muteForBackground(playerRef.current);
            const cueNext = (playerRef.current as unknown as { cueVideoById?: (id: string) => void }).cueVideoById;
            if (typeof cueNext === 'function') cueNext.call(playerRef.current, nextVid);
            else playerRef.current.loadVideoById(nextVid);
            if (document.hidden) muteForBackground(playerRef.current);
            playerRef.current.playVideo();
          } else {
            onFallbackToPreviewRef.current?.();
          }
          return;
        }

        // 3. MID-TRACK PAUSE REVIVAL: If unexpectedly paused/cued while document is hidden and NOT at track end
        const isBackground = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus());
        if (isBackground && (st === 2 || st === 5 || st === -1) && (dur <= 0 || cur < dur - 2.5)) {
          // Unmuted playVideo() is blocked by autoplay policy in background tabs —
          // always mute first while hidden; the PLAYING handler unmutes after start.
          if (document.hidden) {
            muteForBackground(playerRef.current);
          }
          playerRef.current.playVideo();
        }
      } catch {
        // ignore
      }
    };
    tick();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, []);

  // Immediate revival on visibility change or window focus
  useEffect(() => {
    const handleVisOrFocus = () => {
      dbg(`visibility: ${document.visibilityState} focus=${document.hasFocus()} isPlaying=${isPlayingPropRef.current}`);
      if (isPlayingPropRef.current && playerRef.current && readyRef.current) {
        try {
          playerRef.current.playVideo();
        } catch {
          // ignore
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisOrFocus);
    window.addEventListener('focus', handleVisOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisOrFocus);
      window.removeEventListener('focus', handleVisOrFocus);
    };
  }, []);

  return (
    <div className="w-full h-full bg-black relative overflow-hidden [&_iframe]:w-full [&_iframe]:h-full [&_iframe]:absolute [&_iframe]:inset-0 [&_iframe]:object-cover">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
};
