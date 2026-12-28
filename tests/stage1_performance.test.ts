import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  cachedDedupeRequest,
  clearUserScopedPerfCaches,
  dedupeInFlight,
  getPerfSnapshot,
  markAppShellMounted,
  markFirstMeaningfulFeed,
  markFirstVideoReady,
  recordApiLatency,
  recordButtonFeedbackDone,
  recordButtonFeedbackStart,
  recordFirestoreLatency,
  recordVideoBufferEvent,
  resetPerfCountersForTest,
} from '../src/lib/perfMonitor';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function run() {
  // 1. Instant App Shell, Preconnects, and Non-Blocking Fonts
  const indexHtml = read('index.html');
  assert(indexHtml.includes('vybe-boot-shell'), 'index.html must include instant inline app shell');
  assert(
    indexHtml.includes('https://firebasestorage.googleapis.com'),
    'index.html must preconnect to Firebase Storage'
  );
  assert(
    indexHtml.includes('https://firestore.googleapis.com'),
    'index.html must preconnect to Firestore'
  );
  assert(
    indexHtml.includes('rel="preload"') && indexHtml.includes('as="style"'),
    'index.html must load Google Fonts non-blocking'
  );

  // 2. Production dist/index.html must NOT preload heavy deferred chunks on startup
  const distIndexPath = path.resolve(process.cwd(), 'dist/index.html');
  if (fs.existsSync(distIndexPath)) {
    const distHtml = fs.readFileSync(distIndexPath, 'utf8');
    for (const forbidden of [
      'vendor-three',
      'vendor-charts',
      'CreatorStudioView',
      'InboxView',
      'CameraCreateStudio',
      'LegalSupportAdminViews',
      'EconomyAndCreatorViews',
      'DiscoverView',
      'ProfileView',
    ]) {
      assert(
        !distHtml.includes(forbidden),
        `dist/index.html must NOT eagerly load/preload ${forbidden} on cold startup`
      );
    }
    const entryMatch = distHtml.match(/src="\/assets\/(index-[^"]+\.js)"/);
    assert(entryMatch, 'dist/index.html must reference entry JS bundle');
    const entryBytes = fs.statSync(path.resolve(process.cwd(), 'dist/assets', entryMatch[1])).size;
    assert(
      entryBytes < 900 * 1024,
      `Entry JS chunk must stay under 900 KB after code splitting (got ${Math.round(entryBytes / 1024)} KB)`
    );
  }

  // 3. Video Preloading, Buffering & Android Rendering Optimizations
  const feedSrc = read('src/components/FeedView.tsx');
  assert(feedSrc.includes('shouldPreloadNext'), 'FeedView must defer next-video auto preload until active frame ready');
  assert(feedSrc.includes('isSlowOrConstrainedNetwork()'), 'FeedView must guard next-video preload on slow networks');
  assert(feedSrc.includes('[content-visibility:auto]'), 'FeedView must skip offscreen layout/paint for distant slides');
  assert(feedSrc.includes('markFirstVideoReady()'), 'FeedView must record first video ready metric');
  assert(feedSrc.includes('recordVideoBufferEvent()'), 'FeedView must record video buffering events');
  assert(feedSrc.includes("fetchPriority={isActive ? 'high' : 'low'}"), 'FeedView must prioritize active posters');

  // 4. Deferred Startup Initialization, Code Splitting & Account-Switch Cache Clearing
  const firebaseSrc = read('src/lib/firebase.ts');
  assert(
    firebaseSrc.includes('requestIdleCallback'),
    'firebase.ts must defer startup connection probe off the critical path'
  );
  const appSrc = read('src/App.tsx');
  assert(appSrc.includes('const InboxView = React.lazy('), 'InboxView must be lazy-loaded');
  assert(appSrc.includes('const CameraCreateStudio = React.lazy('), 'CameraCreateStudio must be lazy-loaded');
  assert(appSrc.includes('const CreatorStudioView = React.lazy('), 'CreatorStudioView must be lazy-loaded');
  assert(appSrc.includes('preloadSectionChunk('), 'App.tsx must preload key routes on idle/hover');
  assert(appSrc.includes('clearUserScopedPerfCaches()'), 'App.tsx must clear account-scoped caches on sign-out');
  assert(appSrc.includes('runWhenIdle('), 'App.tsx must defer non-critical boot fetches');

  const viteSrc = read('vite.config.ts');
  assert(viteSrc.includes('vybe-poster-cache'), 'vite.config.ts must cache Firebase Storage poster images safely');
  assert(
    !viteSrc.includes('social/posts'),
    'vite.config.ts must NOT cache private authenticated /api/social/posts in SW cache'
  );

  // 5. Runtime Benchmarks: Deduplication, TTL Cache, Two-Account Isolation & Latency Tracking
  resetPerfCountersForTest();
  markAppShellMounted();
  markFirstMeaningfulFeed();
  markFirstVideoReady();
  recordVideoBufferEvent();
  const btnStart = recordButtonFeedbackStart();
  recordButtonFeedbackDone(btnStart);
  recordApiLatency(42);
  recordApiLatency(58);
  recordFirestoreLatency(95);

  let upstreamCalls = 0;
  const concurrentResults = await Promise.all(
    Array.from({ length: 5 }, () =>
      dedupeInFlight('fs:videos:userA', async () => {
        upstreamCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return ['v1', 'v2'];
      })
    )
  );
  assert.equal(upstreamCalls, 1, '5 concurrent identical calls must deduplicate into 1 upstream call');
  assert.equal(concurrentResults.length, 5);

  const a1 = await cachedDedupeRequest('account:uid_A:feed', 10_000, async () => 'DATA_FOR_A');
  const a2 = await cachedDedupeRequest('account:uid_A:feed', 10_000, async () => 'STALE_A');
  const b1 = await cachedDedupeRequest('account:uid_B:feed', 10_000, async () => 'DATA_FOR_B');
  assert.equal(a1, 'DATA_FOR_A');
  assert.equal(a2, 'DATA_FOR_A', 'Repeated read within TTL must return cached value');
  assert.equal(b1, 'DATA_FOR_B', 'Two accounts must never share cached entries');

  clearUserScopedPerfCaches('account:uid_A:');
  const aAfterClear = await cachedDedupeRequest('account:uid_A:feed', 10_000, async () => 'FRESH_A');
  assert.equal(aAfterClear, 'FRESH_A', 'Account-scoped cache clear must evict Account A entries');

  const snap = getPerfSnapshot();
  assert(snap.appShellMs !== null && snap.appShellMs >= 0);
  assert(snap.firstMeaningfulFeedMs !== null);
  assert(snap.firstVideoReadyMs !== null);
  assert.equal(snap.videoBufferEvents, 1);
  assert(snap.lastButtonFeedbackMs !== null && snap.lastButtonFeedbackMs < 100);
  assert.equal(snap.apiLatencyP50Ms, 50);
  assert.equal(snap.firestoreLatencyP50Ms, 95);
  assert.equal(snap.dedupedRequestHits, 4);
  assert.equal(snap.cacheHits, 1);

  console.log(
    `✓ stage1_performance.test.ts passed (dedup=${snap.dedupedRequestHits}, cacheHits=${snap.cacheHits}, apiP50=${snap.apiLatencyP50Ms}ms, fsP50=${snap.firestoreLatencyP50Ms}ms, btn=${snap.lastButtonFeedbackMs}ms)`
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
