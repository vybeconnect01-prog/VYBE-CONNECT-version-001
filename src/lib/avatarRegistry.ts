import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, isFirestoreReachable } from './firebase';
import { isFirestoreOfflineError } from './firestoreError';
import { isLikelyFirebaseUid } from '../utils/conversation';

interface AvatarCacheEntry {
  url: string | null;
  fetchedAt: number;
  version: number;
  explicitlyCleared?: boolean;
}

const FETCH_TTL_MS = 2 * 60 * 1000;
const ERROR_RETRY_MS = 30 * 1000;
const ACTIVE_USERS_SNAPSHOT_LIMIT = 120;

const firestoreAvatarCache = new Map<string, AvatarCacheEntry>();
const localAvatarOverrides = new Map<string, AvatarCacheEntry>();
const inFlightFetches = new Map<string, Promise<void>>();
const peerListeners = new Map<string, { refCount: number; unsub: Unsubscribe }>();
const subscribers = new Set<() => void>();

let globalVersion = 1;
let activeUsersUnsub: Unsubscribe | null = null;
let authWatcherStarted = false;
let currentAuthUid: string | null = null;

function notifySubscribers(): void {
  globalVersion += 1;
  subscribers.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function sanitizeAvatarUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('blob:')) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/')) {
    return trimmed;
  }
  // Allow inline data image strictly when produced as a local preview fallback
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  return '';
}

function normalizeRemoteAvatarUrl(rawUrl?: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return null;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/api/media/')
  ) {
    return trimmed;
  }
  return null;
}

function extractFirestoreAvatarUrl(data: Record<string, unknown> | undefined): unknown {
  if (!data) return undefined;
  if (typeof data.avatarUrl === 'string') {
    const trimmed = data.avatarUrl.trim();
    if (trimmed === '') return '';
    if (normalizeRemoteAvatarUrl(trimmed)) return trimmed;
  }
  if (typeof data.photoURL === 'string') {
    const trimmed = data.photoURL.trim();
    if (normalizeRemoteAvatarUrl(trimmed)) return trimmed;
  }
  return data.avatarUrl;
}

function setFirestoreAvatarEntry(uid: string, rawAvatarUrl: unknown): boolean {
  const cleanUid = uid.trim();
  if (!cleanUid) return false;
  const normalizedUrl = normalizeRemoteAvatarUrl(rawAvatarUrl);
  const existing = firestoreAvatarCache.get(cleanUid);
  const now = Date.now();
  const explicitlyCleared = typeof rawAvatarUrl === 'string' && rawAvatarUrl.trim() === '';

  if (
    existing &&
    existing.url === normalizedUrl &&
    Boolean(existing.explicitlyCleared) === explicitlyCleared
  ) {
    existing.fetchedAt = now;
    return false;
  }

  firestoreAvatarCache.set(cleanUid, {
    url: normalizedUrl,
    fetchedAt: now,
    version: globalVersion + 1,
    explicitlyCleared,
  });

  // Once Firestore confirms a newer non-empty URL (or explicit clear), drop stale local override
  // only if the override is older than the update to avoid flashing back during upload.
  const override = localAvatarOverrides.get(cleanUid);
  if (
    override &&
    override.url &&
    normalizedUrl &&
    override.url.split('?')[0] === normalizedUrl.split('?')[0]
  ) {
    localAvatarOverrides.delete(cleanUid);
  }

  return true;
}

function startActiveUsersSnapshot(): void {
  if (activeUsersUnsub || !auth.currentUser || !isFirestoreReachable()) return;
  try {
    const q = query(
      collection(db, 'users'),
      where('accountStatus', '==', 'active'),
      limit(ACTIVE_USERS_SNAPSHOT_LIMIT)
    );
    activeUsersUnsub = onSnapshot(
      q,
      (snap) => {
        let changed = false;
        snap.docChanges().forEach((change) => {
          const data = change.doc.data();
          const docUid = String(data.uid || change.doc.id || '').trim();
          if (!docUid) return;
          if (change.type === 'removed') {
            if (firestoreAvatarCache.has(docUid)) {
              firestoreAvatarCache.delete(docUid);
              changed = true;
            }
            return;
          }
          if (setFirestoreAvatarEntry(docUid, extractFirestoreAvatarUrl(data))) {
            changed = true;
          }
        });
        if (changed) {
          notifySubscribers();
        }
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          // Stop broken listener cleanly and wake subscribers so per-UID getDoc fallback runs.
          stopActiveUsersSnapshot();
          notifySubscribers();
        }
      }
    );
  } catch {
    stopActiveUsersSnapshot();
  }
}

function stopActiveUsersSnapshot(): void {
  if (activeUsersUnsub) {
    try {
      activeUsersUnsub();
    } catch {
      // ignore unsubscribe error
    }
    activeUsersUnsub = null;
  }
}

function ensureAuthWatcher(): void {
  if (authWatcherStarted || typeof window === 'undefined') return;
  authWatcherStarted = true;
  try {
    onAuthStateChanged(auth, (fbUser) => {
      const nextUid = fbUser?.uid || null;
      if (nextUid === currentAuthUid) return;
      currentAuthUid = nextUid;
      stopActiveUsersSnapshot();
      // Drop any empty/error cache entries from before auth settled so mounted avatars retry cleanly.
      let clearedAny = false;
      firestoreAvatarCache.forEach((entry, key) => {
        if (!entry.url && !entry.explicitlyCleared) {
          firestoreAvatarCache.delete(key);
          clearedAny = true;
        }
      });
      if (nextUid) {
        startActiveUsersSnapshot();
      }
      if (clearedAny || nextUid) {
        notifySubscribers();
      }
    });
  } catch {
    // Ignore if Firebase auth is unavailable in non-browser tests
  }
}

export function subscribeAvatarRegistry(callback: () => void): () => void {
  ensureAuthWatcher();
  if (auth.currentUser && !activeUsersUnsub) {
    startActiveUsersSnapshot();
  }
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}

export function getAvatarRegistryVersion(): number {
  return globalVersion;
}

export function setLocalAvatarOverrideByUid(
  uid: string | null | undefined,
  url: string,
  version = Date.now()
): void {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return;
  const trimmed = String(url || '').trim();
  if (!trimmed) {
    localAvatarOverrides.set(cleanUid, {
      url: null,
      fetchedAt: version,
      version,
      explicitlyCleared: true,
    });
    firestoreAvatarCache.set(cleanUid, {
      url: null,
      fetchedAt: version,
      version,
      explicitlyCleared: true,
    });
  } else {
    localAvatarOverrides.set(cleanUid, {
      url: sanitizeAvatarUrl(trimmed) || null,
      fetchedAt: version,
      version,
      explicitlyCleared: false,
    });
  }
  notifySubscribers();
}

export function getResolvedAvatarFromRegistry(
  uid?: string | null,
  fallbackSrc?: string | null
): { url: string; shouldFetch: boolean } {
  const cleanUid = String(uid || '').trim();
  const safeFallback = sanitizeAvatarUrl(fallbackSrc);

  if (!cleanUid) {
    return { url: safeFallback, shouldFetch: false };
  }

  // 1. Explicit local override for THIS exact UID (e.g., user just changed/removed photo)
  const override = localAvatarOverrides.get(cleanUid);
  if (override) {
    if (override.explicitlyCleared) {
      return { url: '', shouldFetch: false };
    }
    if (override.url) {
      return { url: override.url, shouldFetch: false };
    }
  }

  // 2. Live Firestore profile avatar strictly matched by UID
  const cached = firestoreAvatarCache.get(cleanUid);
  const now = Date.now();
  const canQueryRemote = isLikelyFirebaseUid(cleanUid);

  if (cached) {
    const isStale = now - cached.fetchedAt > FETCH_TTL_MS;
    const shouldFetch = canQueryRemote && isStale && !activeUsersUnsub;
    if (cached.explicitlyCleared) {
      return { url: '', shouldFetch };
    }
    if (cached.url) {
      return { url: cached.url, shouldFetch };
    }
    // Firestore has no avatarUrl for this UID — keep a valid explicit src prop only if present
    // (never another user's avatar).
    return { url: safeFallback, shouldFetch };
  }

  return {
    url: safeFallback,
    shouldFetch: canQueryRemote,
  };
}

export function requestUserAvatarFromFirestore(
  uid: string | null | undefined,
  options?: { force?: boolean }
): void {
  const cleanUid = String(uid || '').trim();
  if (!isLikelyFirebaseUid(cleanUid) || !isFirestoreReachable()) return;
  if (inFlightFetches.has(cleanUid)) return;

  const existing = firestoreAvatarCache.get(cleanUid);
  if (!options?.force && existing && Date.now() - existing.fetchedAt < FETCH_TTL_MS) return;

  ensureAuthWatcher();
  const promise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'users', cleanUid));
      if (!snap.exists()) {
        firestoreAvatarCache.set(cleanUid, {
          url: null,
          fetchedAt: Date.now(),
          version: globalVersion,
        });
        return;
      }
      const data = snap.data();
      if (setFirestoreAvatarEntry(cleanUid, extractFirestoreAvatarUrl(data))) {
        notifySubscribers();
      }
    } catch (error) {
      if (!isFirestoreOfflineError(error)) {
        // Short cooldown before retrying a failed read
        firestoreAvatarCache.set(cleanUid, {
          url: existing?.url ?? null,
          fetchedAt: Date.now() - FETCH_TTL_MS + ERROR_RETRY_MS,
          version: globalVersion,
        });
      }
    } finally {
      inFlightFetches.delete(cleanUid);
    }
  })();

  inFlightFetches.set(cleanUid, promise);
}

/**
 * Reference-counted live listener for a single peer (e.g., active chat partner)
 * so profile photo changes propagate instantly even if the peer is outside the
 * bounded active-users collection snapshot.
 */
export function subscribeLivePeerAvatar(uid: string | null | undefined): () => void {
  const cleanUid = String(uid || '').trim();
  if (!isLikelyFirebaseUid(cleanUid) || !isFirestoreReachable()) {
    return () => {};
  }

  ensureAuthWatcher();
  const existing = peerListeners.get(cleanUid);
  if (existing) {
    existing.refCount += 1;
    return () => releasePeerListener(cleanUid);
  }

  try {
    const unsub = onSnapshot(
      doc(db, 'users', cleanUid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (setFirestoreAvatarEntry(cleanUid, extractFirestoreAvatarUrl(data))) {
          notifySubscribers();
        }
      },
      () => {
        // Non-fatal: keep cached/fallback avatar
      }
    );
    peerListeners.set(cleanUid, { refCount: 1, unsub });
  } catch {
    return () => {};
  }

  return () => releasePeerListener(cleanUid);
}

function releasePeerListener(cleanUid: string): void {
  const entry = peerListeners.get(cleanUid);
  if (!entry) return;
  entry.refCount -= 1;
  if (entry.refCount <= 0) {
    peerListeners.delete(cleanUid);
    try {
      entry.unsub();
    } catch {
      // ignore unsubscribe error
    }
  }
}
