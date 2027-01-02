type StopCallback = () => void;

interface FocusEntry {
  id: string;
  stop: StopCallback;
  pauseOnHidden: boolean;
}

interface RegisteredMediaEntry {
  id: string;
  element: HTMLMediaElement | null;
  stop: StopCallback;
  kind: 'feed_video' | 'feed_audio' | 'other';
}

export type PlaybackScope =
  | 'feed'
  | 'following'
  | 'trending'
  | 'discover'
  | 'profile'
  | 'creator_profile'
  | 'sounds'
  | 'other';

interface SectionPlaybackState {
  activePostId: string | null;
  positions: Map<string, number>;
  scrollTop: number;
  pausedPostIds: Set<string>;
  qualityPreference: 'auto' | '360p' | '480p' | '720p' | '1080p' | '1440p' | '2160p';
}

const VOLUME_STORAGE_KEY = 'vybe_media_volume';
let activeEntry: FocusEntry | null = null;
let activeFeedVideoId: string | null = null;
const registeredMedia = new Map<string, RegisteredMediaEntry>();
const sectionStates = new Map<string, SectionPlaybackState>();

export function normalizePlaybackScope(scope?: string | null): string {
  const clean = String(scope || '').trim().toLowerCase();
  if (!clean || clean === 'home' || clean === 'foryou' || clean === 'feed') return 'feed';
  if (clean === 'recommendations' || clean === 'sounds' || clean === 'discover') return 'discover';
  if (clean === 'creator_profile' || clean === 'profile') return 'profile';
  return clean;
}

export function buildScopedMediaId(scope: string, postId: string): string {
  return `feed-video-${normalizePlaybackScope(scope)}:${postId}`;
}

function getOrCreateSectionState(scope: string): SectionPlaybackState {
  const key = normalizePlaybackScope(scope);
  let state = sectionStates.get(key);
  if (!state) {
    state = {
      activePostId: null,
      positions: new Map<string, number>(),
      scrollTop: 0,
      pausedPostIds: new Set<string>(),
      qualityPreference: 'auto',
    };
    sectionStates.set(key, state);
  }
  return state;
}

export function getSectionPlaybackTimestamp(scope: string, postId: string): number {
  if (!postId) return 0;
  const state = sectionStates.get(normalizePlaybackScope(scope));
  if (!state) return 0;
  const val = state.positions.get(postId);
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

export function setSectionPlaybackTimestamp(scope: string, postId: string, timeSec: number): void {
  if (!postId) return;
  const state = getOrCreateSectionState(scope);
  if (!Number.isFinite(timeSec) || timeSec <= 0) {
    state.positions.delete(postId);
    return;
  }
  state.positions.set(postId, timeSec);
}

export function resetSectionPlaybackTimestamp(scope: string, postId: string): void {
  if (!postId) return;
  const state = sectionStates.get(normalizePlaybackScope(scope));
  state?.positions.delete(postId);
}

export function clearSectionPlaybackTimestamps(scope: string): void {
  const state = sectionStates.get(normalizePlaybackScope(scope));
  state?.positions.clear();
}

export function getSectionActivePostId(scope: string): string | null {
  return sectionStates.get(normalizePlaybackScope(scope))?.activePostId ?? null;
}

export function setSectionActivePostId(scope: string, postId: string | null): void {
  getOrCreateSectionState(scope).activePostId = postId;
}

export function getSectionScrollTop(scope: string): number {
  return sectionStates.get(normalizePlaybackScope(scope))?.scrollTop ?? 0;
}

export function setSectionScrollTop(scope: string, scrollTop: number): void {
  getOrCreateSectionState(scope).scrollTop =
    Number.isFinite(scrollTop) && scrollTop > 0 ? scrollTop : 0;
}

export function getSectionPausedState(scope: string, postId: string): boolean {
  if (!postId) return false;
  return sectionStates.get(normalizePlaybackScope(scope))?.pausedPostIds.has(postId) ?? false;
}

export function setSectionPausedState(scope: string, postId: string, paused: boolean): void {
  if (!postId) return;
  const state = getOrCreateSectionState(scope);
  if (paused) {
    state.pausedPostIds.add(postId);
  } else {
    state.pausedPostIds.delete(postId);
  }
}

export function clearSectionPausedStates(scope: string): void {
  sectionStates.get(normalizePlaybackScope(scope))?.pausedPostIds.clear();
}

export function getSectionQualityPreference(
  scope: string
): 'auto' | '360p' | '480p' | '720p' | '1080p' | '1440p' | '2160p' {
  return sectionStates.get(normalizePlaybackScope(scope))?.qualityPreference ?? 'auto';
}

export function setSectionQualityPreference(
  scope: string,
  quality: 'auto' | '360p' | '480p' | '720p' | '1080p' | '1440p' | '2160p'
): void {
  getOrCreateSectionState(scope).qualityPreference = quality;
}

export function resetSectionPlayback(scope: string): void {
  const key = normalizePlaybackScope(scope);
  sectionStates.delete(key);
}

let currentVolume = (() => {
  if (typeof window === 'undefined') return 0.9;
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return 0.9;
})();

const volumeListeners = new Set<(volume: number) => void>();
let lifecycleListenersAttached = false;

export function pauseAndReleaseMediaElement(
  el: HTMLMediaElement | null | undefined,
  options?: { releaseSource?: boolean }
): void {
  if (!el) return;
  try {
    el.pause();
  } catch {
    // ignore pause errors
  }
  try {
    el.muted = true;
  } catch {
    // ignore mute errors
  }
  if (options?.releaseSource) {
    try {
      el.removeAttribute('src');
      if (typeof el.load === 'function') {
        el.load();
      }
    } catch {
      // ignore release errors in non-DOM/legacy WebViews
    }
  }
}

function sweepStrayFeedVideos(exceptEl?: HTMLMediaElement | null): void {
  if (typeof document === 'undefined') return;
  const nodes = document.querySelectorAll<HTMLVideoElement>('video[data-feed-video="true"]');
  nodes.forEach((node) => {
    if (exceptEl && node === exceptEl) return;
    if (!node.paused) {
      try {
        node.pause();
      } catch {
        // ignore pause errors
      }
    }
    try {
      node.muted = true;
    } catch {
      // ignore
    }
  });
}

function ensureLifecycleListeners() {
  if (lifecycleListenersAttached || typeof document === 'undefined') return;
  lifecycleListenersAttached = true;

  const stopVisibleSensitivePlayback = () => {
    stopAllPlayback();
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (activeEntry && activeEntry.pauseOnHidden) {
        const entry = activeEntry;
        activeEntry = null;
        try {
          entry.stop();
        } catch {
          // ignore stop errors
        }
      }
      // Always stop all feed videos/audio when app moves to background
      registeredMedia.forEach((entry) => {
        if (entry.kind === 'feed_video' || entry.kind === 'feed_audio') {
          try {
            entry.stop();
          } catch {
            // ignore
          }
          pauseAndReleaseMediaElement(entry.element);
        }
      });
      sweepStrayFeedVideos(null);
    }
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', stopVisibleSensitivePlayback);
  }
}

/**
 * Register a mounted media element with the centralized playback controller so it can
 * always be cleanly paused when another video plays, when scrolling away, or on navigation.
 */
export function registerMediaElement(
  id: string,
  element: HTMLMediaElement | null,
  stopCallback: StopCallback,
  kind: 'feed_video' | 'feed_audio' | 'other' = 'other'
): void {
  ensureLifecycleListeners();
  registeredMedia.set(id, { id, element, stop: stopCallback, kind });
}

export function unregisterMediaElement(id: string): void {
  const entry = registeredMedia.get(id);
  if (entry) {
    registeredMedia.delete(id);
    if (entry.kind === 'feed_video' && activeFeedVideoId === id) {
      activeFeedVideoId = null;
    }
  }
  releaseAudioFocus(id);
}

export function setActiveFeedVideoId(postId: string | null, scope?: string): void {
  activeFeedVideoId = postId
    ? scope
      ? buildScopedMediaId(scope, postId)
      : `feed-video-${postId}`
    : null;
  // Pause every other registered feed video immediately
  registeredMedia.forEach((entry, entryId) => {
    if (entry.kind === 'feed_video' && entryId !== activeFeedVideoId) {
      try {
        entry.stop();
      } catch {
        // ignore
      }
      pauseAndReleaseMediaElement(entry.element);
    }
  });
  const keepEl = activeFeedVideoId ? registeredMedia.get(activeFeedVideoId)?.element ?? null : null;
  sweepStrayFeedVideos(keepEl);
}

export function getActiveFeedVideoId(): string | null {
  return activeFeedVideoId;
}

export function claimAudioFocus(
  id: string,
  stopCallback: StopCallback,
  options?: { pauseOnHidden?: boolean; preserveFeedVideo?: boolean; preserveIds?: string[] }
): void {
  ensureLifecycleListeners();
  const preserveSet =
    options?.preserveIds && options.preserveIds.length > 0
      ? new Set(options.preserveIds)
      : null;
  if (activeEntry && activeEntry.id !== id) {
    const prev = activeEntry;
    const prevEntry = registeredMedia.get(prev.id);
    const shouldPreservePrev = Boolean(
      preserveSet?.has(prev.id) ||
        (options?.preserveFeedVideo &&
          (prevEntry?.kind === 'feed_video' || prev.id === activeFeedVideoId))
    );
    activeEntry = null;
    if (!shouldPreservePrev) {
      try {
        prev.stop();
      } catch {
        // ignore previous stop failure
      }
    }
  }

  // Stop every other registered feed media element so two videos/tracks never play simultaneously
  const keepEl = registeredMedia.get(id)?.element ?? null;
  registeredMedia.forEach((entry, entryId) => {
    if (entryId === id) return;
    if (preserveSet?.has(entryId)) return;
    if (options?.preserveFeedVideo && entry.kind === 'feed_video') return;
    if (entry.kind === 'feed_video' || entry.kind === 'feed_audio' || entryId !== id) {
      try {
        entry.stop();
      } catch {
        // ignore
      }
      if (entry.element && entry.element !== keepEl) {
        pauseAndReleaseMediaElement(entry.element);
      }
    }
  });
  if (!options?.preserveFeedVideo) {
    sweepStrayFeedVideos(keepEl);
  }

  activeEntry = {
    id,
    stop: stopCallback,
    pauseOnHidden: options?.pauseOnHidden ?? true,
  };
}

export function releaseAudioFocus(id: string): void {
  if (activeEntry && activeEntry.id === id) {
    activeEntry = null;
  }
}

export function stopAllPlayback(exceptId?: string): void {
  if (activeEntry && (!exceptId || activeEntry.id !== exceptId)) {
    const entry = activeEntry;
    activeEntry = null;
    try {
      entry.stop();
    } catch {
      // ignore stop failure
    }
  }
  const keepEl = exceptId ? registeredMedia.get(exceptId)?.element ?? null : null;
  registeredMedia.forEach((entry, entryId) => {
    if (exceptId && entryId === exceptId) return;
    try {
      entry.stop();
    } catch {
      // ignore
    }
    if (entry.element && entry.element !== keepEl) {
      pauseAndReleaseMediaElement(entry.element);
    }
  });
  sweepStrayFeedVideos(keepEl);
}

export function getActivePlaybackId(): string | null {
  return activeEntry ? activeEntry.id : null;
}

export function getRegisteredMediaCount(): number {
  return registeredMedia.size;
}

export function resetPlaybackControllerForTests(): void {
  activeEntry = null;
  activeFeedVideoId = null;
  registeredMedia.clear();
  sectionStates.clear();
}

export function getPersistedVolume(): number {
  return currentVolume;
}

export function setPersistedVolume(volume: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.9));
  currentVolume = clamped;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage errors
    }
  }
  volumeListeners.forEach((listener) => {
    try {
      listener(clamped);
    } catch {
      // ignore listener errors
    }
  });
  return clamped;
}

export function subscribeVolumeChange(listener: (volume: number) => void): () => void {
  volumeListeners.add(listener);
  return () => {
    volumeListeners.delete(listener);
  };
}

export function setMediaSessionMetadata(meta: {
  title: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  playbackState?: 'playing' | 'paused' | 'none';
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
}): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    const MediaMetadataCtor = (window as unknown as { MediaMetadata?: typeof MediaMetadata }).MediaMetadata;
    if (MediaMetadataCtor) {
      navigator.mediaSession.metadata = new MediaMetadataCtor({
        title: meta.title || 'Vybe Connect Audio',
        artist: meta.artist || 'Vybe Connect',
        album: meta.album || 'Vybe Connect',
        artwork: meta.artworkUrl
          ? [
              { src: meta.artworkUrl, sizes: '192x192', type: 'image/png' },
              { src: meta.artworkUrl, sizes: '512x512', type: 'image/png' },
            ]
          : [{ src: '/pwa-192x192.png?v=3', sizes: '192x192', type: 'image/png' }],
      });
    }
    if (meta.playbackState) {
      navigator.mediaSession.playbackState = meta.playbackState;
    }
    navigator.mediaSession.setActionHandler('play', meta.onPlay || null);
    navigator.mediaSession.setActionHandler('pause', meta.onPause || null);
    navigator.mediaSession.setActionHandler('nexttrack', meta.onNext || null);
    navigator.mediaSession.setActionHandler('previoustrack', meta.onPrevious || null);
  } catch {
    // ignore unsupported mediaSession actions
  }
}

export function clearMediaSession(): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = null;
  } catch {
    // ignore
  }
  try {
    navigator.mediaSession.playbackState = 'none';
  } catch {
    // ignore
  }
  const actions: MediaSessionAction[] = [
    'play',
    'pause',
    'stop',
    'seekbackward',
    'seekforward',
    'seekto',
    'previoustrack',
    'nexttrack',
  ];
  for (const action of actions) {
    try {
      navigator.mediaSession.setActionHandler(action, null);
    } catch {
      // ignore unsupported mediaSession actions
    }
  }
}

/**
 * Applies browser attributes and properties that keep video/audio playback strictly inside
 * the app (disables Cast/Remote Playback, Picture-in-Picture, AirPlay, and download chrome).
 */
const hardenedMediaElements = new WeakSet<HTMLMediaElement>();

export function hardenInAppMediaElement(el: HTMLMediaElement | null | undefined): void {
  if (!el) return;
  try {
    (el as HTMLMediaElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
  } catch {
    // ignore
  }
  try {
    el.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback');
    el.setAttribute('x-webkit-airplay', 'deny');
    el.setAttribute('playsInline', '');
  } catch {
    // ignore
  }
  if (el.tagName === 'VIDEO') {
    const vid = el as HTMLVideoElement;
    try {
      vid.playsInline = true;
      vid.disablePictureInPicture = true;
      vid.setAttribute('disablePictureInPicture', '');
    } catch {
      // ignore
    }
  }
  if (!hardenedMediaElements.has(el)) {
    hardenedMediaElements.add(el);
    const suppressExternalSession = () => {
      clearMediaSession();
    };
    try {
      el.addEventListener('play', suppressExternalSession, { passive: true });
      el.addEventListener('playing', suppressExternalSession, { passive: true });
      el.addEventListener('pause', suppressExternalSession, { passive: true });
      el.addEventListener('ended', suppressExternalSession, { passive: true });
    } catch {
      // ignore
    }
  }
}

let sharedInAppAudioCtx: AudioContext | null = null;
let audioUnlockListenerAttached = false;
const inAppAudioNodes = new WeakMap<
  HTMLMediaElement,
  { ctx: AudioContext; source: MediaElementAudioSourceNode; gain: GainNode }
>();

export function isSameOriginMediaUrl(rawUrl?: string | null): boolean {
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('data:')) return true;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  if (typeof window === 'undefined' || !window.location?.origin) return false;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Returns true for same-origin media URLs and trusted CORS-enabled Firebase Storage HTTPS URLs
 * so createInAppBufferPlayer can decode and play audio inside the app via Web Audio API
 * (preventing Chrome from showing external OS Media Output controls).
 */
export function isInAppDecodableMediaUrl(rawUrl?: string | null): boolean {
  if (isSameOriginMediaUrl(rawUrl)) return true;
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'firebasestorage.googleapis.com' ||
      host.endsWith('.firebasestorage.app')
    );
  } catch {
    return false;
  }
}

function getOrCreateInAppAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedInAppAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      sharedInAppAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedInAppAudioCtx;
}

export function attachInAppAudioUnlockListener(): void {
  if (audioUnlockListenerAttached || typeof window === 'undefined') return;
  audioUnlockListenerAttached = true;
  const unlockOnce = () => {
    const ctx = getOrCreateInAppAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
  window.addEventListener('keydown', unlockOnce, { once: true, passive: true });
}

export function isInAppAudioRunning(): boolean {
  return Boolean(sharedInAppAudioCtx && sharedInAppAudioCtx.state === 'running');
}

export function unlockInAppAudioSync(): boolean {
  attachInAppAudioUnlockListener();
  const ctx = getOrCreateInAppAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      void ctx.resume().catch(() => {});
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

export async function unlockInAppAudio(): Promise<boolean> {
  attachInAppAudioUnlockListener();
  const ctx = getOrCreateInAppAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

export function syncInAppAudioVolume(
  el: HTMLMediaElement | null | undefined,
  volume: number,
  muted = false
): void {
  if (!el) return;
  const clamped = muted ? 0 : Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
  const node = inAppAudioNodes.get(el);
  if (node) {
    try {
      node.gain.gain.setTargetAtTime(clamped, node.ctx.currentTime, 0.015);
    } catch {
      node.gain.gain.value = clamped;
    }
    el.muted = false;
    el.volume = 1;
    return;
  }
  el.muted = muted || clamped === 0;
  el.volume = clamped;
}

/**
 * Routes a single-source keyed same-origin (e.g. blob: upload) media element through the
 * app's own Web Audio API graph ONLY when AudioContext is ALREADY running synchronously.
 * NEVER call this on a reusable <audio>/<video> element that might later switch to a
 * cross-origin URL (like Firebase Storage), or Chromium will permanently silence that element.
 */
export function routeElementToInAppAudio(
  el: HTMLMediaElement | null | undefined,
  options?: { volume?: number; muted?: boolean; srcOverride?: string }
): boolean {
  if (!el) return false;
  hardenInAppMediaElement(el);
  const volume =
    typeof options?.volume === 'number' && Number.isFinite(options.volume)
      ? Math.max(0, Math.min(1, options.volume))
      : el.volume;
  const muted = options?.muted === true || volume === 0;

  const existing = inAppAudioNodes.get(el);
  if (existing) {
    if (existing.ctx.state === 'suspended') {
      void existing.ctx.resume().catch(() => {});
    }
    syncInAppAudioVolume(el, volume, muted);
    return true;
  }

  const candidateSrc = options?.srcOverride || el.currentSrc || el.getAttribute('src') || el.src;
  if (!isSameOriginMediaUrl(candidateSrc)) {
    syncInAppAudioVolume(el, volume, muted);
    return false;
  }

  const ctx = getOrCreateInAppAudioContext();
  if (!ctx || ctx.state !== 'running') {
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    syncInAppAudioVolume(el, volume, muted);
    return false;
  }

  try {
    const source = ctx.createMediaElementSource(el);
    const gain = ctx.createGain();
    gain.gain.value = muted ? 0 : volume;
    source.connect(gain);
    gain.connect(ctx.destination);
    inAppAudioNodes.set(el, { ctx, source, gain });
    // Keep element unmuted at unity gain; loudness is controlled solely inside the Web Audio graph
    el.muted = false;
    el.volume = 1;
    return true;
  } catch {
    // Graceful fallback to normal HTML5 element audio if Web Audio routing is unsupported
    syncInAppAudioVolume(el, volume, muted);
    return false;
  }
}

export function isElementRoutedInApp(el: HTMLMediaElement | null | undefined): boolean {
  return Boolean(el && inAppAudioNodes.has(el));
}

const decodedBufferCache = new Map<string, AudioBuffer>();
const MAX_DECODED_AUDIO_CACHE = 8;

function cacheDecodedBuffer(url: string, buffer: AudioBuffer): void {
  if (decodedBufferCache.has(url)) {
    decodedBufferCache.delete(url);
  }
  decodedBufferCache.set(url, buffer);
  if (decodedBufferCache.size > MAX_DECODED_AUDIO_CACHE) {
    const oldestKey = decodedBufferCache.keys().next().value;
    if (oldestKey) decodedBufferCache.delete(oldestKey);
  }
}

export interface InAppBufferPlayer {
  play: (opts: {
    url: string;
    offsetSec?: number;
    loop?: boolean;
    volume?: number;
    onEnded?: () => void;
    onFallback: () => void;
  }) => void;
  stop: () => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  isPlaying: () => boolean;
}

/**
 * Pure Web Audio API player for same-origin uploaded music (blob: or /api/sounds/file/...).
 * Uses fetch -> decodeAudioData -> AudioBufferSourceNode so Chrome does NOT create an
 * external Media Output notification card and NEVER locks any <audio> element.
 * Calls onFallback() cleanly if decoding fails or URL is cross-origin.
 */
export function createInAppBufferPlayer(): InAppBufferPlayer {
  let activeSource: AudioBufferSourceNode | null = null;
  let activeGain: GainNode | null = null;
  let activeBuffer: AudioBuffer | null = null;
  let activeLoop = false;
  let activeVolume = 0.85;
  let startedAtCtxTime = 0;
  let startedOffsetSec = 0;
  let playing = false;
  let playSeq = 0;

  const stopInternal = () => {
    playSeq += 1;
    playing = false;
    if (activeSource) {
      activeSource.onended = null;
      try {
        activeSource.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        activeSource.disconnect();
      } catch {
        // ignore
      }
      activeSource = null;
    }
    if (activeGain) {
      try {
        activeGain.disconnect();
      } catch {
        // ignore
      }
      activeGain = null;
    }
  };

  const startBufferNow = (
    ctx: AudioContext,
    buffer: AudioBuffer,
    offsetSec: number,
    loop: boolean,
    volume: number,
    onEnded?: () => void
  ) => {
    const clampedVol = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.85));
    const safeOffset =
      buffer.duration > 0 ? Math.max(0, offsetSec % buffer.duration) : Math.max(0, offsetSec);
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = loop;
    gain.gain.setValueAtTime(clampedVol, ctx.currentTime);
    source.connect(gain);
    gain.connect(ctx.destination);
    activeSource = source;
    activeGain = gain;
    activeBuffer = buffer;
    activeLoop = loop;
    activeVolume = clampedVol;
    startedAtCtxTime = ctx.currentTime;
    startedOffsetSec = safeOffset;
    playing = true;
    source.onended = () => {
      if (activeSource === source) {
        activeSource = null;
        playing = false;
        if (!loop) onEnded?.();
      }
    };
    source.start(0, safeOffset);
    clearMediaSession();
  };

  return {
    play: ({ url, offsetSec = 0, loop = false, volume = 0.85, onEnded, onFallback }) => {
      stopInternal();
      if (!isInAppDecodableMediaUrl(url)) {
        onFallback();
        return;
      }
      clearMediaSession();
      unlockInAppAudioSync();
      const ctx = getOrCreateInAppAudioContext();
      if (!ctx || typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
        onFallback();
        return;
      }

      const seq = playSeq;
      const cached = decodedBufferCache.get(url);
      if (cached) {
        if (ctx.state === 'suspended') {
          void ctx.resume().then(() => {
            if (playSeq !== seq) return;
            if (ctx.state === 'running') {
              startBufferNow(ctx, cached, offsetSec, loop, volume, onEnded);
            } else {
              onFallback();
            }
          }).catch(() => {
            if (playSeq === seq) onFallback();
          });
          return;
        }
        startBufferNow(ctx, cached, offsetSec, loop, volume, onEnded);
        return;
      }

      const fetchInit: RequestInit = isSameOriginMediaUrl(url) ? {} : { mode: 'cors' };
      void fetch(url, fetchInit)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((arr) => ctx.decodeAudioData(arr))
        .then((decoded) => {
          if (playSeq !== seq) return;
          cacheDecodedBuffer(url, decoded);
          if (ctx.state === 'suspended') {
            return ctx.resume().then(() => {
              if (playSeq !== seq) return;
              if (ctx.state === 'running') {
                startBufferNow(ctx, decoded, offsetSec, loop, volume, onEnded);
              } else {
                onFallback();
              }
            });
          }
          startBufferNow(ctx, decoded, offsetSec, loop, volume, onEnded);
        })
        .catch(() => {
          if (playSeq === seq) onFallback();
        });
    },
    stop: stopInternal,
    setVolume: (volume: number) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.85));
      activeVolume = clamped;
      if (activeGain && sharedInAppAudioCtx) {
        try {
          activeGain.gain.setTargetAtTime(clamped, sharedInAppAudioCtx.currentTime, 0.015);
        } catch {
          activeGain.gain.value = clamped;
        }
      }
    },
    getCurrentTime: () => {
      if (!playing || !sharedInAppAudioCtx) return startedOffsetSec;
      const raw = startedOffsetSec + Math.max(0, sharedInAppAudioCtx.currentTime - startedAtCtxTime);
      if (activeLoop && activeBuffer && activeBuffer.duration > 0) {
        return raw % activeBuffer.duration;
      }
      return activeBuffer && activeBuffer.duration > 0 ? Math.min(activeBuffer.duration, raw) : raw;
    },
    getDuration: () => activeBuffer?.duration || 0,
    isPlaying: () => playing,
  };
}


