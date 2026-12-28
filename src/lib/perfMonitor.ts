/**
 * Lightweight, zero-dependency performance instrumentation, request deduplication,
 * network-aware helpers, and account-scoped short-TTL caching for Vybe Connect.
 *
 * Strictly memory-only (no PII stored, no UI telemetry clutter, cleared on account switch).
 */

export interface VybePerfSnapshot {
  coldStartMs: number | null;
  appShellMs: number | null;
  firstMeaningfulFeedMs: number | null;
  firstVideoReadyMs: number | null;
  videoBufferEvents: number;
  lastButtonFeedbackMs: number | null;
  lastNavTransitionMs: number | null;
  apiLatencyP50Ms: number | null;
  apiLatencyCount: number;
  firestoreLatencyP50Ms: number | null;
  firestoreLatencyCount: number;
  dedupedRequestHits: number;
  cacheHits: number;
  jsHeapUsedMb: number | null;
}

const MAX_SAMPLES = 40;

interface PerfState {
  bootOriginMs: number;
  appShellMs: number | null;
  firstMeaningfulFeedMs: number | null;
  firstVideoReadyMs: number | null;
  videoBufferEvents: number;
  lastButtonFeedbackMs: number | null;
  lastNavTransitionMs: number | null;
  apiLatencies: number[];
  firestoreLatencies: number[];
  dedupedRequestHits: number;
  cacheHits: number;
}

const perfNow = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const state: PerfState = {
  bootOriginMs: 0,
  appShellMs: null,
  firstMeaningfulFeedMs: null,
  firstVideoReadyMs: null,
  videoBufferEvents: 0,
  lastButtonFeedbackMs: null,
  lastNavTransitionMs: null,
  apiLatencies: [],
  firestoreLatencies: [],
  dedupedRequestHits: 0,
  cacheHits: 0,
};

function pushSample(arr: number[], value: number): void {
  if (!Number.isFinite(value) || value < 0) return;
  arr.push(Math.round(value * 100) / 100);
  if (arr.length > MAX_SAMPLES) {
    arr.shift();
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100
    : sorted[mid];
}

function markSafe(name: string): void {
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
    try {
      performance.mark(name);
    } catch {
      // ignore unsupported environments
    }
  }
}

export function markAppShellMounted(): void {
  if (state.appShellMs !== null) return;
  state.appShellMs = Math.round(perfNow() - state.bootOriginMs);
  markSafe('vybe:app-shell');
}

export function markFirstMeaningfulFeed(): void {
  if (state.firstMeaningfulFeedMs !== null) return;
  state.firstMeaningfulFeedMs = Math.round(perfNow() - state.bootOriginMs);
  markSafe('vybe:first-feed-content');
}

export function markFirstVideoReady(): void {
  if (state.firstVideoReadyMs !== null) return;
  state.firstVideoReadyMs = Math.round(perfNow() - state.bootOriginMs);
  markSafe('vybe:first-video-ready');
}

export function recordVideoBufferEvent(): void {
  state.videoBufferEvents += 1;
}

export function recordButtonFeedbackStart(): number {
  return perfNow();
}

export function recordButtonFeedbackDone(startMs: number): void {
  const delta = Math.max(0, perfNow() - startMs);
  state.lastButtonFeedbackMs = Math.round(delta * 100) / 100;
}

export function recordNavTransition(startMs: number): void {
  const delta = Math.max(0, perfNow() - startMs);
  state.lastNavTransitionMs = Math.round(delta * 100) / 100;
}

export function recordApiLatency(durationMs: number): void {
  pushSample(state.apiLatencies, durationMs);
}

export function recordFirestoreLatency(durationMs: number): void {
  pushSample(state.firestoreLatencies, durationMs);
}

export function getPerfSnapshot(): VybePerfSnapshot {
  let jsHeapUsedMb: number | null = null;
  if (typeof performance !== 'undefined') {
    const mem = (performance as { memory?: { usedJSHeapSize?: number } }).memory;
    if (mem && typeof mem.usedJSHeapSize === 'number') {
      jsHeapUsedMb = Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 100) / 100;
    }
  }
  return {
    coldStartMs: state.firstMeaningfulFeedMs ?? state.appShellMs,
    appShellMs: state.appShellMs,
    firstMeaningfulFeedMs: state.firstMeaningfulFeedMs,
    firstVideoReadyMs: state.firstVideoReadyMs,
    videoBufferEvents: state.videoBufferEvents,
    lastButtonFeedbackMs: state.lastButtonFeedbackMs,
    lastNavTransitionMs: state.lastNavTransitionMs,
    apiLatencyP50Ms: median(state.apiLatencies),
    apiLatencyCount: state.apiLatencies.length,
    firestoreLatencyP50Ms: median(state.firestoreLatencies),
    firestoreLatencyCount: state.firestoreLatencies.length,
    dedupedRequestHits: state.dedupedRequestHits,
    cacheHits: state.cacheHits,
    jsHeapUsedMb,
  };
}

/**
 * Schedule non-critical startup work after the first frame without blocking input or feed load.
 */
export function runWhenIdle(task: () => void, timeoutMs = 1500): () => void {
  if (typeof window === 'undefined') {
    const id = setTimeout(task, 0);
    return () => clearTimeout(id);
  }
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(task, { timeout: timeoutMs });
    return () => win.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(task, Math.min(350, timeoutMs));
  return () => window.clearTimeout(id);
}

/**
 * Detect constrained/slow networks (Save-Data, 2G, slow-3G) safely across browsers.
 */
export function isSlowOrConstrainedNetwork(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
    }
  ).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return true;
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 1.2) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Request Deduplication & Account-Scoped Short-TTL Cache
// ---------------------------------------------------------------------------

const inFlightRequests = new Map<string, Promise<unknown>>();
const userScopedCache = new Map<string, { value: unknown; expiresAt: number }>();

export function dedupeInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    state.dedupedRequestHits += 1;
    return existing;
  }
  const promise = factory().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

export async function cachedDedupeRequest<T>(
  key: string,
  ttlMs: number,
  factory: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const cached = userScopedCache.get(key);
  if (cached && cached.expiresAt > now) {
    state.cacheHits += 1;
    return cached.value as T;
  }
  return dedupeInFlight(key, async () => {
    const fresh = await factory();
    if (ttlMs > 0) {
      userScopedCache.set(key, { value: fresh, expiresAt: Date.now() + ttlMs });
      // Bound cache size to keep mobile memory lean
      if (userScopedCache.size > 80) {
        const oldestKey = userScopedCache.keys().next().value;
        if (oldestKey !== undefined) {
          userScopedCache.delete(oldestKey);
        }
      }
    }
    return fresh;
  });
}

export function clearUserScopedPerfCaches(prefix?: string): void {
  if (!prefix) {
    userScopedCache.clear();
    inFlightRequests.clear();
    return;
  }
  for (const key of userScopedCache.keys()) {
    if (key.startsWith(prefix)) userScopedCache.delete(key);
  }
  for (const key of inFlightRequests.keys()) {
    if (key.startsWith(prefix)) inFlightRequests.delete(key);
  }
}

export function resetPerfCountersForTest(): void {
  state.appShellMs = null;
  state.firstMeaningfulFeedMs = null;
  state.firstVideoReadyMs = null;
  state.videoBufferEvents = 0;
  state.lastButtonFeedbackMs = null;
  state.lastNavTransitionMs = null;
  state.apiLatencies = [];
  state.firestoreLatencies = [];
  state.dedupedRequestHits = 0;
  state.cacheHits = 0;
  clearUserScopedPerfCaches();
}
