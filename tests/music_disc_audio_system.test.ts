import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildScopedMediaId,
  claimAudioFocus,
  releaseAudioFocus,
} from '../src/lib/mediaPlaybackManager';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const feedView = read('src/components/FeedView.tsx');
const soundsView = read('src/components/SoundsDiscoverView.tsx');
const appTsx = read('src/App.tsx');
const mediaManager = read('src/lib/mediaPlaybackManager.ts');
const vybeFirestore = read('src/lib/vybeFirestore.ts');
const blueprint = JSON.parse(read('firebase-blueprint.json')) as {
  entities: Record<string, { properties: Record<string, unknown>; required: string[] }>;
  firestore: Record<string, unknown>;
};
const rules = read('firestore.rules');

const tests: Array<{ name: string; fn: () => void }> = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });

test('1. Music disc sits below Share with Disc3/artwork and synced spin play-state', () => {
  const railIds = Array.from(
    feedView.matchAll(/data-testid="rail-action-([a-z-]+)"/g)
  ).map((m) => m[1]);
  assert.deepEqual(
    railIds,
    ['profile', 'like', 'comments', 'save', 'share', 'audio'],
    'Right-side rail must keep profile, like, comments, save, share, and music disc below share'
  );
  assert.match(feedView, /const isAudioActivelyPlaying =\s*isActive && !isPaused && soundEnabled && masterVolume > 0 && !slideAutoplayMuted/);
  assert.match(feedView, /onAutoplayMutedChange\?:\s*\(muted: boolean\) => void/);
  assert.match(feedView, /onAutoplayMutedChange={setSlideAutoplayMuted}/);
  assert.match(feedView, /data-spinning={isAudioActivelyPlaying \? 'true' : 'false'}/);
  assert.match(feedView, /animationPlayState:\s*isAudioActivelyPlaying \? 'running' : 'paused'/);
  assert.match(feedView, /<Disc3/);
  assert.match(feedView, /audioMeta\.coverUrl/);
});

test('2. Audio playback remains strictly inside Vybe Connect with mute/volume controls', () => {
  assert.match(feedView, /data-testid="feed-audio-info-button"/);
  assert.match(feedView, /data-testid="feed-audio-mute-toggle"/);
  assert.match(feedView, /data-testid="feed-audio-volume-toggle"/);
  assert.match(feedView, /setPersistedVolume/);
  assert.match(feedView, /subscribeVolumeChange/);
  assert.match(mediaManager, /export function clearMediaSession/);
  assert.match(mediaManager, /export function hardenInAppMediaElement/);
  assert.match(mediaManager, /export function createInAppBufferPlayer/);
  assert.doesNotMatch(feedView, /window\.open\(/);
  assert.doesNotMatch(soundsView, /window\.open\(/);
  assert.match(appTsx, /setActiveSection\('sounds'\)/);
  assert.match(appTsx, /initialSoundTarget={requestedSoundTarget}/);
});

test('3. Music details modal shows full attribution, videos using sound, USE SOUND, and spinning disc', () => {
  assert.match(soundsView, /data-testid="sound-detail-modal"/);
  assert.match(soundsView, /data-testid="sound-detail-use-button"/);
  assert.match(soundsView, /data-testid="sound-detail-videos"/);
  assert.match(soundsView, /data-testid="sounds-mini-player-disc"/);
  assert.match(soundsView, /animationPlayState:\s*isPlaying \? 'running' : 'paused'/);
  assert.match(soundsView, /Videos Using This Sound/);
  assert.match(soundsView, /effectiveDetailTrack\.artist/);
  assert.match(soundsView, /effectiveDetailTrack\.uploaderHandle/);
  assert.match(soundsView, /effectiveDetailTrack\.coverUrl/);
  assert.match(soundsView, /USE SOUND/);
  assert.match(soundsView, /initialSoundTarget/);
});

test('4. Music discovery includes trending, popular, original creator, recently used, saved, and search', () => {
  assert.match(soundsView, /Trending Music/);
  assert.match(soundsView, /data-testid="sounds-popular-section"/);
  assert.match(soundsView, /Popular Songs/);
  assert.match(soundsView, /data-testid="sounds-original-section"/);
  assert.match(soundsView, /Original Creator Sounds/);
  assert.match(soundsView, /data-testid="sounds-recently-used-section"/);
  assert.match(soundsView, /Recently Used Sounds/);
  assert.match(soundsView, /Saved Music/);
  assert.match(soundsView, /Search songs, artists, albums, tags/);
  assert.match(soundsView, /const originalCreatorSounds = useMemo/);
  assert.match(soundsView, /const recentlyUsedSounds = useMemo/);
});

test('5. Independent playback isolation prevents timestamp leakage and duplicate audio', () => {
  const videoId = 'post_abc_123';
  const scopes = ['feed', 'discover', 'trending', 'profile'] as const;
  const scopedIds = scopes.map((scope) => buildScopedMediaId(scope, videoId));
  assert.equal(new Set(scopedIds).size, scopes.length, 'Every section must receive a distinct scoped media ID');

  let feedStopped = 0;
  let discoverStopped = 0;
  let trendingStopped = 0;

  claimAudioFocus('feed-player', () => { feedStopped += 1; });
  assert.equal(feedStopped, 0);

  claimAudioFocus('discover-player', () => { discoverStopped += 1; });
  assert.equal(feedStopped, 1, 'Entering Discover must stop active Feed audio');
  assert.equal(discoverStopped, 0);

  claimAudioFocus('trending-player', () => { trendingStopped += 1; });
  assert.equal(discoverStopped, 1, 'Entering Trending must stop active Discover audio');
  assert.equal(trendingStopped, 0);

  releaseAudioFocus('trending-player');
});

test('6. Firebase blueprint, security rules, and vybeFirestore support sound metadata and saved sounds', () => {
  assert.ok(blueprint.entities.SoundTrack, 'SoundTrack entity missing from firebase-blueprint.json');
  assert.ok(blueprint.entities.SavedSound, 'SavedSound entity missing from firebase-blueprint.json');
  assert.ok(blueprint.firestore['/sounds/{soundId}'], '/sounds/{soundId} path missing from blueprint');
  assert.ok(
    blueprint.firestore['/users/{userId}/savedSounds/{soundId}'],
    '/users/{userId}/savedSounds/{soundId} path missing from blueprint'
  );
  for (const field of ['soundId', 'soundUrl', 'soundCoverUrl', 'soundArtist', 'isOriginalSound']) {
    assert.ok(
      field in blueprint.entities.VideoPost.properties,
      `VideoPost missing ${field} in firebase-blueprint.json`
    );
    assert.ok(rules.includes(`'${field}'`), `firestore.rules missing ${field}`);
  }
  assert.match(rules, /function isValidSoundTrack\(data\)/);
  assert.match(rules, /function isValidSavedSound\(data\)/);
  assert.match(rules, /match \/sounds\/\{soundId\}/);
  assert.match(rules, /match \/savedSounds\/\{soundId\}/);
  assert.match(vybeFirestore, /export async function publishSoundToFirestore/);
  assert.match(vybeFirestore, /export async function listSoundsFromFirestore/);
  assert.match(vybeFirestore, /export async function setSavedSoundInFirestore/);
  assert.match(vybeFirestore, /export async function listSavedSoundIdsFromFirestore/);
  assert.match(soundsView, /publishSoundToFirestore/);
  assert.match(soundsView, /setSavedSoundInFirestore/);
  assert.match(soundsView, /listSavedSoundIdsFromFirestore/);
});

let passed = 0;
for (const t of tests) {
  t.fn();
  passed += 1;
  console.log(`PASS: ${t.name}`);
}
console.log(`\n${passed}/${tests.length} music disc & audio system tests passed.`);
