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
          : [{ src: '/pwa-192x192.png?v=2', sizes: '192x192', type: 'image/png' }],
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
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.setActionHandler('play', null);
    navigator.mediaSession.setActionHandler('pause', null);
    navigator.mediaSession.setActionHandler('nexttrack', null);
    navigator.mediaSession.setActionHandler('previoustrack', null);
  } catch {
    // ignore
  }
}
