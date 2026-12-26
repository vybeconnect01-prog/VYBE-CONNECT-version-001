import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildScopedMediaId,
  claimAudioFocus,
  getActiveFeedVideoId,
  getActivePlaybackId,
  getSectionActivePostId,
  getSectionPausedState,
  getSectionPlaybackTimestamp,
  getSectionScrollTop,
  normalizePlaybackScope,
  registerMediaElement,
  resetPlaybackControllerForTests,
  resetSectionPlayback,
  setActiveFeedVideoId,
  setSectionActivePostId,
  setSectionPausedState,
  setSectionPlaybackTimestamp,
  setSectionScrollTop,
  stopAllPlayback,
  unregisterMediaElement,
} from '../src/lib/mediaPlaybackManager';

function createMockVideo() {
  const el = {
    paused: false,
    muted: false,
    currentTime: 0,
    pause() {
      el.paused = true;
    },
    removeAttribute() {},
    load() {},
  };
  return el;
}

async function runTests() {
  resetPlaybackControllerForTests();

  // 1. Scope normalization & unique player identities
  assert.equal(normalizePlaybackScope('foryou'), 'feed');
  assert.equal(normalizePlaybackScope('home'), 'feed');
  assert.equal(normalizePlaybackScope('trending'), 'trending');
  assert.equal(normalizePlaybackScope('recommendations'), 'discover');
  assert.equal(normalizePlaybackScope('sounds'), 'discover');
  assert.equal(normalizePlaybackScope('creator_profile'), 'profile');
  assert.notEqual(
    buildScopedMediaId('feed', 'post_1'),
    buildScopedMediaId('trending', 'post_1'),
    'Feed and Trending must have distinct player identities for the same video'
  );
  assert.notEqual(
    buildScopedMediaId('trending', 'post_1'),
    buildScopedMediaId('discover', 'post_1'),
    'Trending and Discover must have distinct player identities'
  );
  assert.notEqual(
    buildScopedMediaId('discover', 'post_1'),
    buildScopedMediaId('profile', 'post_1'),
    'Discover and Profile must have distinct player identities'
  );
  console.log('✓ Test 1: Distinct section-scoped player identities passed');

  // 2. Scenario: Play Feed video to 3:14 (194s), navigate to Trending -> Trending starts at 0:00
  const feedVideo = createMockVideo();
  const trendingVideo = createMockVideo();
  registerMediaElement(buildScopedMediaId('feed', 'post_A'), feedVideo as unknown as HTMLMediaElement, () => feedVideo.pause(), 'feed_video');
  setActiveFeedVideoId('post_A', 'feed');
  setSectionActivePostId('feed', 'post_A');
  setSectionScrollTop('feed', 640);
  setSectionPlaybackTimestamp('feed', 'post_A', 194); // 3:14
  setSectionPausedState('feed', 'post_A', false);
  feedVideo.currentTime = 194;

  // Navigate to Trending: stop previous playback, reset Trending entry, mount Trending player
  stopAllPlayback();
  assert.equal(feedVideo.paused, true, 'Feed video must pause when leaving Feed');
  assert.equal(feedVideo.muted, true, 'Feed video must mute when leaving Feed');
  resetSectionPlayback('trending');
  registerMediaElement(buildScopedMediaId('trending', 'post_A'), trendingVideo as unknown as HTMLMediaElement, () => trendingVideo.pause(), 'feed_video');
  setActiveFeedVideoId('post_A', 'trending');
  assert.equal(getSectionPlaybackTimestamp('trending', 'post_A'), 0, 'Trending video MUST start at 0:00 even after Feed reached 3:14');
  assert.equal(getSectionPlaybackTimestamp('feed', 'post_A'), 194, 'Feed timestamp 3:14 must remain preserved independently');
  assert.equal(getActiveFeedVideoId(), buildScopedMediaId('trending', 'post_A'));
  console.log('✓ Test 2: Feed 3:14 -> Trending starts at 0:00 passed');

  // 3. Scenario: Play Trending video to 1:20 (80s), navigate to Discover -> Discover starts at 0:00
  setSectionActivePostId('trending', 'post_B');
  setSectionPlaybackTimestamp('trending', 'post_B', 80); // 1:20
  trendingVideo.currentTime = 80;

  stopAllPlayback();
  resetSectionPlayback('discover');
  const discoverVideo = createMockVideo();
  registerMediaElement(buildScopedMediaId('discover', 'post_B'), discoverVideo as unknown as HTMLMediaElement, () => discoverVideo.pause(), 'feed_video');
  setActiveFeedVideoId('post_B', 'discover');
  assert.equal(trendingVideo.paused, true, 'Trending video must pause when leaving Trending');
  assert.equal(getSectionPlaybackTimestamp('discover', 'post_B'), 0, 'Discover video MUST start at 0:00 even after Trending reached 1:20');
  assert.equal(getSectionPlaybackTimestamp('trending', 'post_B'), 80, 'Trending timestamp must remain isolated');
  console.log('✓ Test 3: Trending 1:20 -> Discover starts at 0:00 passed');

  // 4. Scenario: Return to Feed -> Feed retains activePostId, scrollTop, and 3:14 timestamp
  stopAllPlayback();
  assert.equal(discoverVideo.paused, true, 'Discover video must pause when leaving Discover');
  assert.equal(getSectionActivePostId('feed'), 'post_A', 'Feed activePostId must be preserved');
  assert.equal(getSectionScrollTop('feed'), 640, 'Feed scrollTop must be preserved');
  assert.equal(getSectionPlaybackTimestamp('feed', 'post_A'), 194, 'Feed timestamp 3:14 must still be intact upon return');
  assert.equal(getSectionPausedState('feed', 'post_A'), false);
  console.log('✓ Test 4: Returning to Feed retains Feed position & timestamp passed');

  // 5. Scenario: Scrolling between videos in the same section preserves per-video state independently
  setSectionPlaybackTimestamp('feed', 'post_1', 25.5);
  setSectionPlaybackTimestamp('feed', 'post_2', 62.2);
  setSectionPausedState('feed', 'post_1', true);
  setSectionPausedState('feed', 'post_2', false);
  assert.equal(getSectionPlaybackTimestamp('feed', 'post_1'), 25.5);
  assert.equal(getSectionPlaybackTimestamp('feed', 'post_2'), 62.2);
  assert.equal(getSectionPausedState('feed', 'post_1'), true);
  assert.equal(getSectionPausedState('feed', 'post_2'), false);
  assert.equal(getSectionPlaybackTimestamp('profile', 'post_1'), 0, 'Profile must not inherit Feed post_1 timestamp');
  assert.equal(getSectionPausedState('profile', 'post_1'), false, 'Profile must not inherit Feed post_1 pause state');
  console.log('✓ Test 5: Independent per-video state within same section passed');

  // 6. Scenario: Rapid switching across Feed -> Trending -> Discover -> Profile -> Feed never overlaps audio
  const profileVideo = createMockVideo();
  registerMediaElement(buildScopedMediaId('profile', 'post_A'), profileVideo as unknown as HTMLMediaElement, () => profileVideo.pause(), 'feed_video');
  const allVideos = [
    { scope: 'feed', id: 'post_A', el: feedVideo },
    { scope: 'trending', id: 'post_A', el: trendingVideo },
    { scope: 'discover', id: 'post_B', el: discoverVideo },
    { scope: 'profile', id: 'post_A', el: profileVideo },
  ];
  for (const item of allVideos) {
    item.el.paused = false;
    item.el.muted = false;
    setActiveFeedVideoId(item.id, item.scope);
    claimAudioFocus(buildScopedMediaId(item.scope, item.id), () => item.el.pause());
    for (const other of allVideos) {
      if (other !== item) {
        assert.equal(other.el.paused, true, `${other.scope} must be paused when ${item.scope} is active`);
        assert.equal(other.el.muted, true, `${other.scope} must be muted when ${item.scope} is active`);
      }
    }
    assert.equal(getActivePlaybackId(), buildScopedMediaId(item.scope, item.id));
  }
  unregisterMediaElement(buildScopedMediaId('profile', 'post_A'));
  stopAllPlayback();
  assert.equal(getActivePlaybackId(), null);
  console.log('✓ Test 6: Rapid cross-section switching prevents overlapping audio passed');

  // 7. Static wiring invariants in FeedView.tsx & App.tsx
  const feedViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/FeedView.tsx'), 'utf8');
  assert(feedViewSrc.includes('key={`${resolvedScope}:${post.id}`}'), 'FeedPostSlide must be keyed by playbackScope + post.id');
  assert(feedViewSrc.includes('key={resolvedScope}'), 'feed-snap-container must be keyed by playbackScope');
  assert(feedViewSrc.includes('buildScopedMediaId(playbackScope, postId)'), 'ManagedFeedVideo must use scoped player ID');
  assert(feedViewSrc.includes('applyInitialPlaybackTimestamp'), 'ManagedFeedVideo must apply scoped initial timestamp on metadata/canplay');
  assert(feedViewSrc.includes('data-playback-scope={playbackScope}'), 'video element must expose playback scope');

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  assert(appSrc.includes("handleJumpToPostFromScope(postId, 'discover')"), 'Discover must open videos in discover scope');
  assert(appSrc.includes("handleJumpToPostFromScope(postId, 'profile')"), 'Profile must open videos in profile scope');
  assert(appSrc.includes('playbackScope={activeFeedPlaybackScope}'), 'App must pass activeFeedPlaybackScope to FeedView');
  assert(appSrc.includes('`${activeFeedPlaybackScope}:${activePost?.id ?? \'\'}`'), 'home-bg-audio tracking must be scoped by playbackScope');
  console.log('✓ Test 7: Static wiring invariants in FeedView.tsx & App.tsx passed');

  resetPlaybackControllerForTests();
  console.log('\nALL 7 VIDEO PLAYBACK STATE ISOLATION TESTS PASSED');
}

runTests().catch((err) => {
  console.error('VIDEO PLAYBACK ISOLATION TEST FAILED:', err);
  process.exit(1);
});
