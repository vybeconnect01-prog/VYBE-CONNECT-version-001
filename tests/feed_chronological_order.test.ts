import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { VybePost } from '../src/types/vybe';
import {
  comparePostsNewestFirst,
  comparePostsTrendingTop,
  getPostPublishedMs,
  scoreTrendingPost,
} from '../src/utils/postTimestamp';

function makePost(overrides: Partial<VybePost> & { id: string }): VybePost {
  return {
    authorUid: 'uid_test_creator',
    authorName: 'Creator',
    handle: '@creator',
    avatarInitials: 'CR',
    verified: false,
    followed: false,
    isMine: false,
    caption: 'Test clip',
    sound: 'Original Sound',
    category: 'Music',
    hashtags: ['#vybe'],
    visualTag: 'Vybe',
    themeIndex: 0,
    likes: 0,
    liked: false,
    saved: false,
    saves: 0,
    shares: 0,
    views: 0,
    reposts: 0,
    watchTimeScore: 80,
    status: 'published',
    comments: [],
    ...overrides,
  };
}

function main() {
  const nowMs = Date.parse('2026-12-31T12:00:00.000Z');

  // 1. Newest video appears first across mixed timezone offsets & fractional seconds
  const posts = [
    makePost({ id: 'p_old', publishedAt: '2026-12-30T10:00:00.000Z', likes: 50, views: 1000 }),
    makePost({ id: 'p_mid', publishedAt: '2026-12-31T13:30:00+03:00', likes: 5, views: 100 }), // 10:30 UTC
    makePost({ id: 'p_new', publishedAt: '2026-12-31T11:55:00Z', likes: 0, views: 0 }), // newest!
    makePost({ id: 'p_undated', publishedAt: undefined, likes: 999, views: 9999 }),
  ];

  assert.equal(getPostPublishedMs(posts[1]), Date.parse('2026-12-31T10:30:00.000Z'));
  assert.equal(getPostPublishedMs(posts[3]), 0);

  const chronological = [...posts].sort(comparePostsNewestFirst);
  assert.deepEqual(
    chronological.map((p) => p.id),
    ['p_new', 'p_mid', 'p_old', 'p_undated'],
    'Newest published video must appear first, older progressively below, undated last'
  );

  // 2. Deterministic tie-breaker when timestamps match
  const tiedA = makePost({ id: 'post_001', publishedAt: '2026-12-31T11:00:00.000Z' });
  const tiedB = makePost({ id: 'post_002', publishedAt: '2026-12-31T11:00:00.000Z' });
  assert.deepEqual(
    [tiedA, tiedB].sort(comparePostsNewestFirst).map((p) => p.id),
    ['post_002', 'post_001']
  );

  // 3. Trending "Top Engaged" preserves engagement score math AND tie-breaks zero-engagement newest-first
  const zeroNew = makePost({ id: 'z_new', publishedAt: '2026-12-31T11:59:00.000Z' });
  const zeroOld = makePost({ id: 'z_old', publishedAt: '2026-12-20T00:00:00.000Z' });
  const viral = makePost({
    id: 'v_top',
    publishedAt: '2026-12-30T12:00:00.000Z',
    views: 500,
    likes: 100,
    shares: 10,
    saves: 5,
    reposts: 2,
  });
  assert.ok(scoreTrendingPost(viral, nowMs) > scoreTrendingPost(zeroNew, nowMs));
  const topSorted = [zeroOld, zeroNew, viral].sort((a, b) => comparePostsTrendingTop(a, b, nowMs));
  assert.deepEqual(
    topSorted.map((p) => p.id),
    ['v_top', 'z_new', 'z_old'],
    'Trending Top Engaged must rank engaged posts higher and order equal/0-engagement posts newest-first'
  );

  // 4. Static invariants for vertical snap, zero horizontal navigation, Latest/Top toggle, and playback isolation
  const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
  assert.match(css, /\.feed-snap-container\s*\{[^}]*scroll-snap-type:\s*y mandatory/s);
  assert.match(css, /\.feed-snap-container\s*\{[^}]*overflow-x:\s*hidden/s);
  assert.match(css, /\.feed-snap-container\s*\{[^}]*overscroll-behavior-x:\s*none/s);
  assert.match(css, /\.feed-snap-container\s*\{[^}]*touch-action:\s*pan-y/s);
  assert.match(css, /\.feed-snap-item\s*\{[^}]*scroll-snap-stop:\s*always/s);
  assert.match(css, /\.feed-snap-item\s*\{[^}]*touch-action:\s*pan-y/s);
  assert.match(css, /#root\s*\{[^}]*overflow:\s*hidden/s);
  assert.match(css, /#root\s*\{[^}]*overscroll-behavior-x:\s*none/s);
  assert.match(css, /#root\s*\{[^}]*overscroll-behavior-y:\s*none/s);

  const feedViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/FeedView.tsx'), 'utf8');
  assert.ok(feedViewSrc.includes("useState<'latest' | 'top'>('latest')"), 'Trending must default to latest (newest-first)');
  assert.ok(feedViewSrc.includes('Math.abs(dx) > Math.abs(dy)'), 'Touch drag must ignore horizontal swipes');
  assert.ok(feedViewSrc.includes('Latest') && feedViewSrc.includes('Top Engaged'), 'Trending must keep both Latest and Top Engaged modes');
  const globalKeyStart = feedViewSrc.indexOf('const handleKeyDown = (e: KeyboardEvent) => {');
  assert.ok(globalKeyStart !== -1, 'FeedView must attach global vertical keyboard handler');
  const globalKeyBlock = feedViewSrc.slice(globalKeyStart, globalKeyStart + 1200);
  assert.ok(!globalKeyBlock.includes('ArrowLeft') && !globalKeyBlock.includes('ArrowRight'), 'Horizontal arrow keys must not switch feed videos');
  assert.ok(globalKeyBlock.includes("e.key === 'ArrowDown'") && globalKeyBlock.includes("e.key === 'ArrowUp'"), 'Vertical arrow keys must step feed videos');
  assert.ok(globalKeyBlock.includes("e.key === ' '") && globalKeyBlock.includes("e.key === 'm'"), 'Space and M shortcuts must control pause and mute');
  assert.ok(feedViewSrc.includes('overflow-x-hidden overscroll-x-none touch-pan-y'));
  assert.ok(feedViewSrc.includes('isTrendingHeader'), 'Top overlays must shift below Trending Latest/Top Engaged bar');
  assert.ok(feedViewSrc.includes('data-testid="feed-video-progress"'), 'Active videos must render bottom progress bar/scrubber');
  assert.ok(feedViewSrc.includes('data-testid="feed-post-more-menu"'), 'Post options menu must be wired outside right action rail');
  assert.ok(feedViewSrc.includes('data-sentinel-slide="load-more"'), 'Load More sentinel must pause departing video cleanly');
  assert.ok(feedViewSrc.includes("containerRef.current?.scrollTo({ top: 0, behavior: 'auto' })"), 'Jump to top on new Vybes must avoid intermediate autoplay churn');
  assert.ok(feedViewSrc.includes('data-testid="feed-video-error"') && feedViewSrc.includes('bg-black/75 p-6 text-center touch-pan-y'), 'Failed video overlay must allow vertical swipe scrolling');
  assert.ok(!feedViewSrc.includes('setSectionPausedState(resolvedScope, bestId, false)'), 'Scrolling back to a video must preserve its own paused state');
  assert.ok(feedViewSrc.includes('lastTapRef') && feedViewSrc.includes('triggerDoubleTapHeart'), 'Double-tap to like must work on Android touch devices even if dblclick is suppressed');

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('comparePostsNewestFirst'), 'App.tsx must sort feed with numeric UTC comparePostsNewestFirst');
  assert.ok(!appSrc.includes("(b.publishedAt || '').localeCompare(a.publishedAt || '')"), 'App.tsx must not rely on string localeCompare for feed timestamps');
  assert.ok(
    appSrc.includes('setSectionActivePostId(activeFeedPlaybackScope, newestIncoming.id)'),
    'App.tsx must update scoped activePostId when jumping to new incoming Vybes'
  );

  const fsSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/vybeFirestore.ts'), 'utf8');
  assert.ok(fsSrc.includes('comparePostsNewestFirst'), 'vybeFirestore.ts must sort published videos with numeric UTC comparePostsNewestFirst');
  assert.ok(!fsSrc.includes("where('status', '==', 'published'),\n      orderBy("), 'Must not require an undeployed Firestore composite index');

  console.log('ALL FEED CHRONOLOGICAL ORDER & VERTICAL SNAP TESTS PASSED');
}

main();
