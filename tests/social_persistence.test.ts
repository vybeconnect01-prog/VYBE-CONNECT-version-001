import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-social-persist-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'social.test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';

async function run() {
  const { startServer } = await import('../server');
  const { upsertServerUserAccount, createServerSocialPost } = await import('../server/store');

  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    skipStatic: true,
    verifyIdTokenOverride: async (token: string) => {
      if (token === 'tok_creator') {
        return { uid: 'uid_creator_1', email: 'creator1@gmail.com', email_verified: true } as any;
      }
      if (token === 'tok_viewer') {
        return { uid: 'uid_viewer_1', email: 'viewer1@gmail.com', email_verified: true } as any;
      }
      throw new Error('Invalid token');
    },
  });

  const addr = srv.server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    upsertServerUserAccount({
      uid: 'uid_creator_1',
      handle: '@creator_one',
      displayName: 'Creator One',
      email: 'creator1@gmail.com',
      ageVerified: true,
    });
    upsertServerUserAccount({
      uid: 'uid_viewer_1',
      handle: '@viewer_one',
      displayName: 'Viewer One',
      email: 'viewer1@gmail.com',
      ageVerified: true,
    });

    const post = createServerSocialPost({
      authorUid: 'uid_creator_1',
      authorHandle: '@creator_one',
      authorName: 'Creator One',
      caption: 'Real persisted video post #vybe',
      category: 'Music',
      hashtags: ['#vybe'],
      mediaUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/clip.mp4?alt=media',
      mediaType: 'video',
    });

    // 1. Unauthenticated interaction MUST be rejected (401)
    const unauthRes = await fetch(`${baseUrl}/api/social/posts/${encodeURIComponent(post.id)}/interact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save', desiredState: true }),
    });
    assert.equal(unauthRes.status, 401, 'Unauthenticated save must return 401');

    // 2. Viewer likes, saves, reposts, shares, and comments
    for (const payload of [
      { action: 'like', desiredState: true },
      { action: 'save', desiredState: true },
      { action: 'repost', desiredState: true },
      { action: 'share' },
      { action: 'comment', text: 'Great video!' },
    ]) {
      const res = await fetch(`${baseUrl}/api/social/posts/${encodeURIComponent(post.id)}/interact`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_viewer',
        },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 200, `Interaction ${payload.action} must succeed`);
    }

    // 3. Duplicate save must stay idempotent (saves count = 1)
    const dupSave = await fetch(`${baseUrl}/api/social/posts/${encodeURIComponent(post.id)}/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_viewer',
      },
      body: JSON.stringify({ action: 'save', desiredState: true }),
    });
    assert.equal(dupSave.status, 200);
    const dupSaveJson = (await dupSave.json()) as any;
    assert.equal(dupSaveJson.post.saves, 1, 'Duplicate save must not double-increment');
    assert.equal(dupSaveJson.post.savedByMe, true);

    // 4. Reload feed as viewer -> likedByMe, savedByMe, repostedByMe, counts & comments persist
    const viewerFeedRes = await fetch(`${baseUrl}/api/social/posts`, {
      headers: { Authorization: 'Bearer tok_viewer' },
    });
    assert.equal(viewerFeedRes.status, 200);
    const viewerFeed = (await viewerFeedRes.json()) as any;
    const foundForViewer = viewerFeed.posts.find((p: any) => p.id === post.id);
    assert(foundForViewer, 'Post must exist in viewer feed');
    assert.equal(foundForViewer.likes, 1);
    assert.equal(foundForViewer.saves, 1);
    assert.equal(foundForViewer.reposts, 1);
    assert.equal(foundForViewer.shares, 1);
    assert.equal(foundForViewer.likedByMe, true);
    assert.equal(foundForViewer.savedByMe, true);
    assert.equal(foundForViewer.repostedByMe, true);
    assert.equal(foundForViewer.comments.length, 1);
    assert.equal(foundForViewer.comments[0].text, 'Great video!');

    // 5. Reload feed as another user (creator) -> personal flags are false while aggregate counts are real
    const creatorFeedRes = await fetch(`${baseUrl}/api/social/posts`, {
      headers: { Authorization: 'Bearer tok_creator' },
    });
    const creatorFeed = (await creatorFeedRes.json()) as any;
    const foundForCreator = creatorFeed.posts.find((p: any) => p.id === post.id);
    assert.equal(foundForCreator.likes, 1);
    assert.equal(foundForCreator.saves, 1);
    assert.equal(foundForCreator.shares, 1);
    assert.equal(foundForCreator.likedByMe, false);
    assert.equal(foundForCreator.savedByMe, false);
    assert.equal(foundForCreator.repostedByMe, false);

    // 6. Unsaving removes viewer's bookmark cleanly
    const unsaveRes = await fetch(`${baseUrl}/api/social/posts/${encodeURIComponent(post.id)}/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_viewer',
      },
      body: JSON.stringify({ action: 'save', desiredState: false }),
    });
    const unsaveJson = (await unsaveRes.json()) as any;
    assert.equal(unsaveJson.post.saves, 0);
    assert.equal(unsaveJson.post.savedByMe, false);

    console.log('ALL 6 SOCIAL ENGAGEMENT PERSISTENCE TESTS PASSED.');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('SOCIAL PERSISTENCE TEST FAILED:', err);
  process.exit(1);
});
