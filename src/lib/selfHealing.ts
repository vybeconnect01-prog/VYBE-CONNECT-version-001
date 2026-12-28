/**
 * Vybe Connect — Self-Healing, Error Learning & Runtime Diagnostics Core.
 *
 * Strict guarantees:
 * - Zero secrets, passwords, auth tokens, or payment secrets logged or transmitted.
 * - No external AI services called and no PII exported.
 * - Safe bounded retries with exponential backoff, jitter, and loop circuit breakers.
 * - NEVER auto-retries financial/payment/wallet/gift mutations.
 * - NEVER modifies wallets, earnings, transactions, withdrawals, user content, DBs, or rules.
 */

import { clearUserScopedPerfCaches, getPerfSnapshot, recordApiLatency } from './perfMonitor';

export type DiagnosticCategory =
  | 'startup'
  | 'video_playback'
  | 'video_buffering'
  | 'upload'
  | 'api'
  | 'firebase'
  | 'firestore'
  | 'websocket'
  | 'auth'
  | 'chat_delivery'
  | 'memory'
  | 'crash'
  | 'slow_navigation'
  | 'performance';

export type DiagnosticSeverity = 'info' | 'warning' | 'error' | 'critical';
export type RecoveryStatus = 'detected' | 'recovering' | 'recovered' | 'failed' | 'ignored';

export interface DiagnosticIssueRecord {
  fingerprint: string;
  category: DiagnosticCategory;
  severity: DiagnosticSeverity;
  component: string;
  message: string;
  occurrenceCount: number;
  recoveryAttempts: number;
  recoverySuccesses: number;
  recoveryFailures: number;
  status: 'open' | 'recovering' | 'resolved' | 'regressed';
  lastRecoveryAction: string;
  recommendedFix: string;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt?: string | null;
}

export interface DiagnosticEventInput {
  category: DiagnosticCategory;
  severity?: DiagnosticSeverity;
  component: string;
  message: string;
  recoveryStatus?: RecoveryStatus;
  recoveryAction?: string;
  reportToServer?: boolean;
}

export interface LocalDiagnosticReport {
  generatedAt: string;
  overallStatus: 'healthy' | 'degraded' | 'attention';
  totalIssues: number;
  openIssues: number;
  regressedIssues: number;
  totalOccurrences: number;
  recoveryAttempts: number;
  recoverySuccesses: number;
  recoverySuccessRate: number;
  topComponents: Array<{ component: string; count: number }>;
  issues: DiagnosticIssueRecord[];
  performance: ReturnType<typeof getPerfSnapshot>;
}

const MAX_LOCAL_ISSUES = 120;
const FLUSH_DEBOUNCE_MS = 3500;
const CIRCUIT_BREAKER_THRESHOLD = 4;
const CIRCUIT_BREAKER_COOLDOWN_MS = 60_000;
const AUTH_REFRESH_COOLDOWN_MS = 30_000;

const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]'],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[JWT_REDACTED]'],
  [/((?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|authorization|sk_live|sk_test|pk_live|paypal[_-]?secret|client[_-]?secret)["']?\s*[:=]\s*["']?)[^\s"',&;]+/gi, '$1[REDACTED]'],
  [/([?&](?:token|key|secret|sig|signature|access_token|id_token)=)[^&#\s]+/gi, '$1[REDACTED]'],
  [/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g, '[PAYMENT_KEY_REDACTED]'],
  [/\b(?:\d[ -]*?){13,16}\b/g, '[CARD_REDACTED]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_REDACTED]'],
];

export function redactSensitiveData(raw: unknown): string {
  let text =
    raw instanceof Error
      ? `${raw.name}: ${raw.message}`
      : typeof raw === 'string'
      ? raw
      : String(raw ?? '');
  for (const [pattern, replacement] of REDACTION_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 320);
}

const FIX_RECOMMENDATIONS: Record<DiagnosticCategory, string> = {
  startup:
    'Check critical boot path chunks, defer non-essential init calls, and verify Vite asset paths on a dedicated branch.',
  video_playback:
    'Inspect H.264/AAC codec compatibility, Firebase Storage URL recovery, and Range headers for the failing asset.',
  video_buffering:
    'Tune adaptive quality fallback thresholds and confirm lower-resolution renditions (360p/480p) exist for slow networks.',
  upload:
    'Verify chunked/resumable upload fallback, file size limits, and temporary network retry handling before proposing a patch.',
  api:
    'Inspect Express route latency, upstream timeouts, and add idempotent retry/caching rules where safe (never auto-retry payments).',
  firebase:
    'Verify network reachability, Firebase config IDs, and ensure offline fallback cleanly pauses background listeners.',
  firestore:
    'Audit query limits, composite indexes in firestore.indexes.json, and security rules compatibility.',
  websocket:
    'Check proxy idle timeouts, Origin allowlist, and exponential backoff jitter in the WebSocket reconnect controller.',
  auth:
    'Review Firebase token refresh lifecycle and ensure expired sessions refresh once via getIdToken(true) without loops.',
  chat_delivery:
    'Inspect optimistic DM queue reconciliation, E2EE peer key cache invalidation, and WebSocket delivery acknowledgments.',
  memory:
    'Audit unmounted React effects, media element release calls, and cache size bounds on long mobile sessions.',
  crash:
    'Reproduce stack trace locally, add a targeted unit test, fix the component boundary on a feature branch, and open a PR.',
  slow_navigation:
    'Review lazy chunk preloading, heavy render lists, and redundant effects firing on route transitions.',
  performance:
    'Profile the affected component and check background polling, listener counts, and image decoding hints.',
};

function buildFingerprint(category: DiagnosticCategory, component: string, cleanMsg: string): string {
  const normalizedMsg = cleanMsg
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/g, ':id')
    .replace(/\b\d+\b/g, ':n')
    .slice(0, 90);
  const normComp = component.toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 40) || 'app';
  return `${category}::${normComp}::${normalizedMsg}`;
}

const issueMap = new Map<string, DiagnosticIssueRecord>();
const pendingServerReports = new Map<string, DiagnosticIssueRecord>();
const circuitBreakers = new Map<string, { failures: number; openUntil: number }>();
const cleanupHooks = new Set<() => void>();

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lastAuthRefreshAt = 0;
let inFlightAuthRefresh: Promise<string | null> | null = null;
let monitorsTeardown: (() => void) | null = null;

function scheduleServerFlush(): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushDiagnosticReports();
  }, FLUSH_DEBOUNCE_MS);
}

export async function flushDiagnosticReports(
  getAuthToken?: () => Promise<string | null>
): Promise<boolean> {
  if (pendingServerReports.size === 0 || typeof fetch !== 'function') return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const batch = Array.from(pendingServerReports.values()).slice(0, 15);
  for (const item of batch) {
    pendingServerReports.delete(item.fingerprint);
  }
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (getAuthToken) {
      const token = await getAuthToken().catch(() => null);
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('/api/diagnostics/report', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        source: 'client',
        issues: batch.map((i) => ({
          fingerprint: i.fingerprint,
          category: i.category,
          severity: i.severity,
          component: i.component,
          message: i.message,
          occurrenceCount: i.occurrenceCount,
          recoveryAttempts: i.recoveryAttempts,
          recoverySuccesses: i.recoverySuccesses,
          recoveryFailures: i.recoveryFailures,
          lastRecoveryAction: i.lastRecoveryAction,
          status: i.status,
        })),
      }),
    });
    return res.ok;
  } catch {
    // Silent failure: never trigger recursive reporting loops
    return false;
  }
}

export function recordDiagnosticEvent(input: DiagnosticEventInput): DiagnosticIssueRecord {
  const nowIso = new Date().toISOString();
  const component = redactSensitiveData(input.component || 'app').slice(0, 60) || 'app';
  const message = redactSensitiveData(input.message || 'Operational event');
  const severity: DiagnosticSeverity = input.severity ?? 'warning';
  const fingerprint = buildFingerprint(input.category, component, message);

  const existing = issueMap.get(fingerprint);
  let record: DiagnosticIssueRecord;

  if (existing) {
    const wasResolved = existing.status === 'resolved';
    record = {
      ...existing,
      severity:
        severity === 'critical' || existing.severity === 'critical'
          ? 'critical'
          : severity === 'error' || existing.severity === 'error'
          ? 'error'
          : severity,
      occurrenceCount: existing.occurrenceCount + 1,
      recoveryAttempts:
        existing.recoveryAttempts +
        (input.recoveryStatus === 'recovering' ||
        input.recoveryStatus === 'recovered' ||
        input.recoveryStatus === 'failed'
          ? 1
          : 0),
      recoverySuccesses:
        existing.recoverySuccesses + (input.recoveryStatus === 'recovered' ? 1 : 0),
      recoveryFailures:
        existing.recoveryFailures + (input.recoveryStatus === 'failed' ? 1 : 0),
      status:
        input.recoveryStatus === 'recovered'
          ? 'resolved'
          : wasResolved
          ? 'regressed'
          : input.recoveryStatus === 'recovering'
          ? 'recovering'
          : 'open',
      lastRecoveryAction: input.recoveryAction
        ? redactSensitiveData(input.recoveryAction).slice(0, 140)
        : existing.lastRecoveryAction,
      lastSeenAt: nowIso,
      resolvedAt: input.recoveryStatus === 'recovered' ? nowIso : wasResolved ? null : existing.resolvedAt,
    };
  } else {
    record = {
      fingerprint,
      category: input.category,
      severity,
      component,
      message,
      occurrenceCount: 1,
      recoveryAttempts:
        input.recoveryStatus === 'recovering' ||
        input.recoveryStatus === 'recovered' ||
        input.recoveryStatus === 'failed'
          ? 1
          : 0,
      recoverySuccesses: input.recoveryStatus === 'recovered' ? 1 : 0,
      recoveryFailures: input.recoveryStatus === 'failed' ? 1 : 0,
      status:
        input.recoveryStatus === 'recovered'
          ? 'resolved'
          : input.recoveryStatus === 'recovering'
          ? 'recovering'
          : 'open',
      lastRecoveryAction: input.recoveryAction
        ? redactSensitiveData(input.recoveryAction).slice(0, 140)
        : 'Recorded for diagnostics',
      recommendedFix: FIX_RECOMMENDATIONS[input.category],
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      resolvedAt: input.recoveryStatus === 'recovered' ? nowIso : null,
    };
  }

  issueMap.set(fingerprint, record);
  if (issueMap.size > MAX_LOCAL_ISSUES) {
    const oldest = issueMap.keys().next().value;
    if (oldest !== undefined) issueMap.delete(oldest);
  }

  if (input.reportToServer !== false) {
    pendingServerReports.set(fingerprint, record);
    scheduleServerFlush();
  }

  return record;
}

export function markDiagnosticIssueResolved(fingerprint: string): boolean {
  const existing = issueMap.get(fingerprint);
  if (!existing) return false;
  issueMap.set(fingerprint, {
    ...existing,
    status: 'resolved',
    resolvedAt: new Date().toISOString(),
  });
  return true;
}

export function buildDiagnosticReport(): LocalDiagnosticReport {
  const issues = Array.from(issueMap.values()).sort((a, b) =>
    b.lastSeenAt.localeCompare(a.lastSeenAt)
  );
  let openIssues = 0;
  let regressedIssues = 0;
  let totalOccurrences = 0;
  let recoveryAttempts = 0;
  let recoverySuccesses = 0;
  const compCounts = new Map<string, number>();

  for (const item of issues) {
    if (item.status === 'open' || item.status === 'recovering') openIssues += 1;
    if (item.status === 'regressed') {
      openIssues += 1;
      regressedIssues += 1;
    }
    totalOccurrences += item.occurrenceCount;
    recoveryAttempts += item.recoveryAttempts;
    recoverySuccesses += item.recoverySuccesses;
    compCounts.set(item.component, (compCounts.get(item.component) ?? 0) + item.occurrenceCount);
  }

  const recoverySuccessRate =
    recoveryAttempts > 0 ? Math.round((recoverySuccesses / recoveryAttempts) * 100) : 100;
  const hasCritical = issues.some(
    (i) => (i.status === 'open' || i.status === 'regressed') && i.severity === 'critical'
  );
  const overallStatus: LocalDiagnosticReport['overallStatus'] = hasCritical || regressedIssues > 0
    ? 'attention'
    : openIssues > 3
    ? 'degraded'
    : 'healthy';

  return {
    generatedAt: new Date().toISOString(),
    overallStatus,
    totalIssues: issues.length,
    openIssues,
    regressedIssues,
    totalOccurrences,
    recoveryAttempts,
    recoverySuccesses,
    recoverySuccessRate,
    topComponents: Array.from(compCounts.entries())
      .map(([component, count]) => ({ component, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    issues,
    performance: getPerfSnapshot(),
  };
}

// ---------------------------------------------------------------------------
// Circuit Breaker & Bounded Exponential Backoff Retry
// ---------------------------------------------------------------------------

export function isCircuitOpen(key: string): boolean {
  const entry = circuitBreakers.get(key);
  if (!entry || entry.failures < CIRCUIT_BREAKER_THRESHOLD) return false;
  if (Date.now() >= entry.openUntil) {
    circuitBreakers.delete(key);
    return false;
  }
  return true;
}

export function resetCircuitBreaker(key?: string): void {
  if (!key) {
    circuitBreakers.clear();
    return;
  }
  circuitBreakers.delete(key);
}

function recordCircuitFailure(key: string): boolean {
  const existing = circuitBreakers.get(key) ?? { failures: 0, openUntil: 0 };
  const failures = existing.failures + 1;
  const openUntil =
    failures >= CIRCUIT_BREAKER_THRESHOLD ? Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS : 0;
  circuitBreakers.set(key, { failures, openUntil });
  return failures >= CIRCUIT_BREAKER_THRESHOLD;
}

export interface RetryOptions {
  key: string;
  category?: DiagnosticCategory;
  component?: string;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (err: unknown, attempt: number) => boolean;
}

export async function retryWithBackoff<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions
): Promise<T> {
  const maxRetries = Math.max(0, Math.min(5, options.maxRetries ?? 2));
  const baseDelayMs = Math.max(20, options.baseDelayMs ?? 250);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 4000);
  const category = options.category ?? 'api';
  const component = options.component ?? options.key;

  if (isCircuitOpen(options.key)) {
    const err = new Error(`Recovery paused temporarily for ${component} to prevent retry loop.`);
    recordDiagnosticEvent({
      category,
      severity: 'warning',
      component,
      message: err.message,
      recoveryStatus: 'ignored',
      recoveryAction: 'Circuit breaker open',
      reportToServer: false,
    });
    throw err;
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await operation(attempt);
      if (attempt > 0) {
        resetCircuitBreaker(options.key);
        recordDiagnosticEvent({
          category,
          severity: 'info',
          component,
          message: `Recovered after ${attempt} retry attempt(s)`,
          recoveryStatus: 'recovered',
          recoveryAction: `exponential_backoff_retry_${attempt}`,
          reportToServer: false,
        });
      } else {
        resetCircuitBreaker(options.key);
      }
      return result;
    } catch (err) {
      lastError = err;
      const canRetry =
        attempt < maxRetries && (options.shouldRetry ? options.shouldRetry(err, attempt) : true);
      if (!canRetry) {
        recordCircuitFailure(options.key);
        recordDiagnosticEvent({
          category,
          severity: 'error',
          component,
          message: redactSensitiveData(err),
          recoveryStatus: 'failed',
          recoveryAction: `exhausted_${attempt}_retries`,
          reportToServer: false,
        });
        throw err;
      }
      const rawDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
      const jitter = Math.round(rawDelay * 0.2 * Math.random());
      await new Promise((resolve) => setTimeout(resolve, rawDelay + jitter));
    }
  }
  throw lastError;
}

const NON_RETRYABLE_FINANCIAL_PATH_RE =
  /\/api\/(?:payments|checkout|payouts|wallet|withdraw|gifts|billing|subscriptions|monetization)/i;

export async function fetchWithSelfHealing(
  url: string,
  init: RequestInit = {},
  options?: { timeoutMs?: number; maxRetries?: number; component?: string }
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const isFinancialMutation =
    method !== 'GET' && method !== 'HEAD' && NON_RETRYABLE_FINANCIAL_PATH_RE.test(url);
  const isSafeToRetry = (method === 'GET' || method === 'HEAD') && !isFinancialMutation;
  const timeoutMs = Math.max(1000, options?.timeoutMs ?? 12_000);
  const component = options?.component || url.split('?')[0].slice(0, 60);

  return retryWithBackoff(
    async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const res = await fetch(url, {
          ...init,
          signal: init.signal ?? controller.signal,
        });
        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
        recordApiLatency(elapsed);
        if (
          isSafeToRetry &&
          (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504)
        ) {
          throw new Error(`HTTP ${res.status} temporary failure on ${component}`);
        }
        return res;
      } finally {
        clearTimeout(timeoutId);
      }
    },
    {
      key: `fetch:${method}:${component}`,
      category: 'api',
      component,
      maxRetries: isSafeToRetry ? options?.maxRetries ?? 2 : 0,
      baseDelayMs: 300,
      maxDelayMs: 3000,
      shouldRetry: () => isSafeToRetry && (typeof navigator === 'undefined' || navigator.onLine !== false),
    }
  );
}

// ---------------------------------------------------------------------------
// WebSocket Exponential Backoff Reconnect Controller
// ---------------------------------------------------------------------------

export function createWsReconnectController(options?: {
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxConsecutiveFailures?: number;
}) {
  const baseDelayMs = options?.baseDelayMs ?? 1500;
  const maxDelayMs = options?.maxDelayMs ?? 30_000;
  const maxConsecutiveFailures = options?.maxConsecutiveFailures ?? 8;
  let attempts = 0;

  return {
    getAttempts: () => attempts,
    onConnected: () => {
      if (attempts > 0) {
        recordDiagnosticEvent({
          category: 'websocket',
          severity: 'info',
          component: 'WebSocketClient',
          message: `Reconnected cleanly after ${attempts} attempt(s)`,
          recoveryStatus: 'recovered',
          recoveryAction: 'ws_exponential_reconnect',
          reportToServer: false,
        });
      }
      attempts = 0;
    },
    nextDelayMs: (): number | null => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return null; // Pause reconnect loop while offline; resume on 'online' event
      }
      if (attempts >= maxConsecutiveFailures) {
        recordDiagnosticEvent({
          category: 'websocket',
          severity: 'warning',
          component: 'WebSocketClient',
          message: `Paused reconnect after ${attempts} consecutive disconnects`,
          recoveryStatus: 'failed',
          recoveryAction: 'ws_backoff_cap_reached',
          reportToServer: true,
        });
        return null;
      }
      const raw = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempts));
      const jitter = Math.round(raw * 0.2 * Math.random());
      attempts += 1;
      return raw + jitter;
    },
    reset: () => {
      attempts = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Safe Auth Session Refresh (Single-Flight + Cooldown)
// ---------------------------------------------------------------------------

export async function refreshFirebaseSessionSafely(
  user: { getIdToken: (forceRefresh?: boolean) => Promise<string> } | null
): Promise<string | null> {
  if (!user) return null;
  if (inFlightAuthRefresh) return inFlightAuthRefresh;
  const now = Date.now();
  if (now - lastAuthRefreshAt < AUTH_REFRESH_COOLDOWN_MS) {
    return user.getIdToken(false).catch(() => null);
  }
  lastAuthRefreshAt = now;
  inFlightAuthRefresh = user
    .getIdToken(true)
    .then((token) => {
      recordDiagnosticEvent({
        category: 'auth',
        severity: 'info',
        component: 'FirebaseAuth',
        message: 'Refreshed expired auth session token',
        recoveryStatus: 'recovered',
        recoveryAction: 'firebase_getIdToken_refresh',
        reportToServer: false,
      });
      return token;
    })
    .catch((err) => {
      recordDiagnosticEvent({
        category: 'auth',
        severity: 'warning',
        component: 'FirebaseAuth',
        message: redactSensitiveData(err),
        recoveryStatus: 'failed',
        recoveryAction: 'firebase_token_refresh_failed',
        reportToServer: false,
      });
      return null;
    })
    .finally(() => {
      inFlightAuthRefresh = null;
    });
  return inFlightAuthRefresh;
}

// ---------------------------------------------------------------------------
// Safe Runtime Maintenance & Listener Cleanup
// ---------------------------------------------------------------------------

export function registerSafeCleanupHook(fn: () => void): () => void {
  cleanupHooks.add(fn);
  return () => {
    cleanupHooks.delete(fn);
  };
}

export function runSafeSelfRepair(): {
  clearedCaches: boolean;
  resetCircuitBreakers: boolean;
  cleanupHooksRun: number;
} {
  clearUserScopedPerfCaches();
  resetCircuitBreaker();
  let cleanupHooksRun = 0;
  for (const hook of cleanupHooks) {
    try {
      hook();
      cleanupHooksRun += 1;
    } catch {
      // keep maintenance isolated
    }
  }
  return {
    clearedCaches: true,
    resetCircuitBreakers: true,
    cleanupHooksRun,
  };
}

export function startSelfHealingMonitors(
  getAuthToken?: () => Promise<string | null>
): () => void {
  if (typeof window === 'undefined') return () => {};
  if (monitorsTeardown) return monitorsTeardown;

  const onError = (e: ErrorEvent) => {
    recordDiagnosticEvent({
      category: 'crash',
      severity: 'error',
      component: e.filename ? e.filename.split('/').pop() || 'window' : 'window',
      message: e.message || 'Uncaught runtime error',
      recoveryStatus: 'detected',
      recoveryAction: 'captured_window_error',
    });
  };
  const onRejection = (e: PromiseRejectionEvent) => {
    recordDiagnosticEvent({
      category: 'crash',
      severity: 'warning',
      component: 'promise',
      message: redactSensitiveData(e.reason),
      recoveryStatus: 'detected',
      recoveryAction: 'captured_unhandled_rejection',
    });
  };
  const onOffline = () => {
    recordDiagnosticEvent({
      category: 'firebase',
      severity: 'warning',
      component: 'Network',
      message: 'Device went offline; switching to graceful offline mode',
      recoveryStatus: 'recovering',
      recoveryAction: 'offline_mode_engaged',
      reportToServer: false,
    });
  };
  const onOnline = () => {
    resetCircuitBreaker();
    recordDiagnosticEvent({
      category: 'firebase',
      severity: 'info',
      component: 'Network',
      message: 'Network restored; flushing queued diagnostics',
      recoveryStatus: 'recovered',
      recoveryAction: 'online_recovery',
      reportToServer: false,
    });
    void flushDiagnosticReports(getAuthToken);
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  window.addEventListener('offline', onOffline);
  window.addEventListener('online', onOnline);

  // Periodic low-overhead memory & slow-startup check (every 60s, cleaned up on unmount)
  const memoryCheckTimer = window.setInterval(() => {
    const mem = (
      performance as { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } }
    ).memory;
    if (
      mem &&
      typeof mem.usedJSHeapSize === 'number' &&
      typeof mem.jsHeapSizeLimit === 'number' &&
      mem.jsHeapSizeLimit > 0
    ) {
      const ratio = mem.usedJSHeapSize / mem.jsHeapSizeLimit;
      if (ratio >= 0.8) {
        clearUserScopedPerfCaches();
        recordDiagnosticEvent({
          category: 'memory',
          severity: 'warning',
          component: 'MemoryGuard',
          message: `High JS heap usage detected (${Math.round(ratio * 100)}%); cleared temporary caches`,
          recoveryStatus: 'recovered',
          recoveryAction: 'cleared_temp_caches_on_heap_pressure',
        });
      }
    }
  }, 60_000);

  monitorsTeardown = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('online', onOnline);
    window.clearInterval(memoryCheckTimer);
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    monitorsTeardown = null;
  };
  return monitorsTeardown;
}

export function resetSelfHealingForTest(): void {
  issueMap.clear();
  pendingServerReports.clear();
  circuitBreakers.clear();
  cleanupHooks.clear();
  lastAuthRefreshAt = 0;
  inFlightAuthRefresh = null;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}
