type StopCallback = () => void;

interface FocusEntry {
  id: string;
  stop: StopCallback;
  pauseOnHidden: boolean;
}

const VOLUME_STORAGE_KEY = 'vybe_media_volume';
let activeEntry: FocusEntry | null = null;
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
let visibilityListenerAttached = false;

function ensureVisibilityListener() {
  if (visibilityListenerAttached || typeof document === 'undefined') return;
  visibilityListenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && activeEntry && activeEntry.pauseOnHidden) {
      const entry = activeEntry;
      activeEntry = null;
      try {
        entry.stop();
      } catch {
        // ignore stop errors
      }
    }
  });
}

export function claimAudioFocus(
  id: string,
  stopCallback: StopCallback,
  options?: { pauseOnHidden?: boolean }
): void {
  ensureVisibilityListener();
  if (activeEntry && activeEntry.id !== id) {
    const prev = activeEntry;
    activeEntry = null;
    try {
      prev.stop();
    } catch {
      // ignore previous stop failure
    }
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
  if (!activeEntry) return;
  if (exceptId && activeEntry.id === exceptId) return;
  const entry = activeEntry;
  activeEntry = null;
  try {
    entry.stop();
  } catch {
    // ignore stop failure
  }
}

export function getActivePlaybackId(): string | null {
  return activeEntry ? activeEntry.id : null;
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
