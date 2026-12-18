import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-upgrade-test-'));
process.env.NODE_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-upgrade.sqlite');
process.env.VYBE_ENCRYPTION_KEY = 'vybe-test-master-key-do-not-use-in-prod-2026!';
process.env.VYBE_BACKUP_KEY = 'vybe-test-backup-key-do-not-use-in-prod-2026!';

async function runTests() {
  const { getSqlDb, resetSqlDbForTest } = await import('../server/sqlDb');
  const {
    upsertServerUserAccount,
    setUserVerifiedByAdmin,
    searchPublicVybeUsers,
    getPublicVerificationRegistry,
    upsertMediaAsset,
    recordMediaStorageEvent,
    getAdminStorageSummary,
    cleanupOrphanedMediaAssets,
    createServerSocialPost,
  } = await import('../server/store');
  const { rankForYouFeed } = await import('../server/recommendationEngine');
  const { OFFICIAL_VYBE_UID, isOfficialVybeAccount } = await import('../src/utils/verification');
  const { claimAudioFocus, releaseAudioFocus, getActivePlaybackId, stopAllPlayback } = await import(
    '../src/lib/mediaPlaybackManager'
  );
  const { isAudioFileNameOrMime } = await import('../src/lib/mediaUpload');

  resetSqlDbForTest();
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    await test('1. Exclusive @vybeconnect01 verification badge enforcement', () => {
      assert.equal(isOfficialVybeAccount({ uid: OFFICIAL_VYBE_UID }), true);
      assert.equal(
        isOfficialVybeAccount({ email: 'vybeconnect01@gmail.com', emailVerified: true }),
        true
      );
      // Editable handle alone must NEVER grant verification on a personal UID
      assert.equal(
        isOfficialVybeAccount({ uid: 'uid_personal_1', handle: '@vybeconnect01' }),
        false
      );

      const personal = upsertServerUserAccount({
        uid: 'uid_personal_1',
        handle: '@personal_creator',
        displayName: 'Personal Creator',
        email: 'personal@example.com',
      });
      assert.equal(personal.verified, false);
      assert.equal(personal.isOfficialAccount, false);

      const attempt = setUserVerifiedByAdmin('uid_personal_1', true);
      assert.equal(attempt.ok, false);
      assert.equal(attempt.status, 403);

      const official = upsertServerUserAccount({
        uid: 'uid_official_real',
        handle: '@vybeconnect01',
        displayName: 'Vybe Connect',
        email: 'vybeconnect01@gmail.com',
        isOfficialVerifiedEmail: true,
      });
      assert.equal(official.verified, true);
      assert.equal(official.isOfficialAccount, true);

      const reg = getPublicVerificationRegistry();
      assert.equal(reg.officialUid, 'uid_official_real');
      assert.equal(reg.verifiedUids.includes('uid_official_real'), true);
      assert.equal(reg.verifiedUids.includes('uid_personal_1'), false);
      assert.equal(
        reg.verifiedUids.every((id) => id === 'uid_official_real' || id === OFFICIAL_VYBE_UID),
        true
      );

      const searchResults = searchPublicVybeUsers({ query: 'Creator', limit: 20 });
      for (const row of searchResults) {
        if (row.uid !== 'uid_official_real') {
          assert.equal(row.verified, false);
        }
      }
    });

    await test('2. Feed recommendation ranking surfaces newest uploads via recencyBoost', () => {
      const nowIso = new Date().toISOString();
      const weekOldIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const result = rankForYouFeed({
        userInterests: ['Creators'],
        followedHandles: [],
        videos: [
          {
            id: 'old_post',
            category: 'Creators',
            handle: '@older',
            sound: 'Original Sound',
            hashtags: ['#Vybe'],
            watchTimeScore: 80,
            likes: 12,
            shares: 1,
            commentsCount: 2,
            saves: 1,
            publishedAt: weekOldIso,
          },
          {
            id: 'fresh_upload',
            category: 'Creators',
            handle: '@newer',
            sound: 'Original Sound',
            hashtags: ['#Vybe'],
            watchTimeScore: 80,
            likes: 1,
            shares: 0,
            commentsCount: 0,
            saves: 0,
            publishedAt: nowIso,
          },
        ],
      });

      assert.equal(result.ranked[0].id, 'fresh_upload');
    });

    await test('3. Media storage telemetry, orphan detection & safe orphan cleanup', () => {
      upsertServerUserAccount({
        uid: 'uid_media_1',
        handle: '@media_tester',
        displayName: 'Media Tester',
        email: 'media@example.com',
      });

      const oldDate = new Date(Date.now() - 60 * 60 * 1000).toISOString();

      const activeAsset = upsertMediaAsset({
        id: 'med_active_1',
        ownerUid: 'uid_media_1',
        kind: 'video',
        visibility: 'public',
        category: 'videos',
        storageProvider: 'firebase_storage',
        originalName: 'active.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 2_500_000,
        sha256: 'abc123active',
        transcoded: false,
        status: 'ready',
        storagePath: 'vybe-uploads/videos/uid_media_1/active.mp4',
        playbackUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/active.mp4',
      });

      createServerSocialPost({
        authorUid: 'uid_media_1',
        authorHandle: '@media_tester',
        authorName: 'Media Tester',
        caption: 'Active post',
        category: 'Creators',
        hashtags: ['#VybeConnect'],
        mediaUrl: activeAsset.playbackUrl,
        mediaType: 'video',
        mediaId: activeAsset.id,
        storagePath: activeAsset.storagePath,
      });

      const orphanAsset = upsertMediaAsset({
        id: 'med_orphan_1',
        ownerUid: 'uid_media_1',
        kind: 'image',
        visibility: 'public',
        category: 'images',
        storageProvider: 'vybe_persistent_server',
        originalName: 'orphan.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 512_000,
        sha256: 'def456orphan',
        transcoded: false,
        status: 'ready',
        storagePath: 'uploads/orphan_test_file.jpg',
        playbackUrl: '/uploads/orphan_test_file.jpg',
      });
      getSqlDb()
        .prepare('UPDATE media_assets SET created_at = ? WHERE id = ?')
        .run(oldDate, orphanAsset.id);

      recordMediaStorageEvent({
        eventType: 'byte_range_served',
        category: 'videos',
        provider: 'vybe_persistent_server',
        bytes: 1_048_576,
      });

      const summaryBefore = getAdminStorageSummary();
      assert.ok(summaryBefore.totalBytesUsed >= 3_012_000);
      assert.equal(summaryBefore.orphanCount, 1);
      assert.equal(summaryBefore.orphanBytes, 512_000);
      assert.equal(summaryBefore.bandwidthBytesServed, 1_048_576);
      assert.ok(summaryBefore.breakdownByProvider.some((p) => p.provider === 'firebase_storage'));

      const cleaned = cleanupOrphanedMediaAssets();
      assert.equal(cleaned.cleanedCount, 1);
      assert.equal(cleaned.reclaimedBytes, 512_000);

      const summaryAfter = getAdminStorageSummary();
      assert.equal(summaryAfter.orphanCount, 0);
      const stillActive = getSqlDb()
        .prepare('SELECT id FROM media_assets WHERE id = ?')
        .get(activeAsset.id) as { id?: string } | undefined;
      assert.equal(stillActive?.id, activeAsset.id);
    });

    await test('4. Audio file classification & single-active playback focus manager', () => {
      assert.equal(isAudioFileNameOrMime('audio/mpeg', 'track.mp3'), true);
      assert.equal(isAudioFileNameOrMime('application/octet-stream', 'voice_note.m4a'), true);
      assert.equal(isAudioFileNameOrMime('video/mp4', 'clip.mp4'), false);

      let stoppedA = false;
      let stoppedB = false;

      claimAudioFocus('feed-video-1', () => {
        stoppedA = true;
      });
      assert.equal(getActivePlaybackId(), 'feed-video-1');
      assert.equal(stoppedA, false);

      claimAudioFocus('inbox-voice-1', () => {
        stoppedB = true;
      });
      assert.equal(stoppedA, true);
      assert.equal(stoppedB, false);
      assert.equal(getActivePlaybackId(), 'inbox-voice-1');

      releaseAudioFocus('inbox-voice-1');
      assert.equal(getActivePlaybackId(), null);

      claimAudioFocus('sounds-track-1', () => {
        stoppedB = true;
      });
      stopAllPlayback();
      assert.equal(stoppedB, true);
      assert.equal(getActivePlaybackId(), null);
    });

    await test('5. Complete PWA PNG icon suite and official branding metadata present', () => {
      const expectedPngFiles = [
        'favicon-32x32.png',
        'pwa-72x72.png',
        'pwa-96x96.png',
        'pwa-128x128.png',
        'pwa-144x144.png',
        'pwa-152x152.png',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-384x384.png',
        'pwa-512x512.png',
        'pwa-maskable-192x192.png',
        'pwa-maskable-512x512.png',
      ];
      for (const file of expectedPngFiles) {
        const fullPath = path.resolve(process.cwd(), 'public', file);
        assert.equal(fs.existsSync(fullPath), true, `Missing ${file}`);
        const buf = fs.readFileSync(fullPath);
        assert.equal(buf[0], 0x89);
        assert.equal(buf[1], 0x50);
        assert.equal(buf[2], 0x4e);
        assert.equal(buf[3], 0x47);
      }
    });

    console.log(`\nALL ${passed} PLATFORM UPGRADE TESTS PASSED.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
