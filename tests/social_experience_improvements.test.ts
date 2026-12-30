import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-social-exp-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'social_exp.test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function runStaticUiChecks() {
  // TASK 1 — Complete Right-Side Video Action Stack (Profile/Follow, Like, Comments, Save, Share, Audio Artwork)
  const feedSrc = readRepoFile('src/components/FeedView.tsx');
  const railStart = feedSrc.indexOf('data-testid="video-action-rail"');
  assert(railStart !== -1, 'FeedView must render data-testid="video-action-rail"');
  const railSlice = feedSrc.slice(railStart, railStart + 8200);
  const railEndMarker = railSlice.indexOf('{/* Bottom-Left Creator Info');
  const railBlock = railEndMarker !== -1 ? railSlice.slice(0, railEndMarker) : railSlice;

  const railActions = Array.from(railBlock.matchAll(/data-testid="rail-action-([a-z]+)"/g)).map(
    (m) => m[1]
  );
  assert.deepEqual(
    railActions,
    ['profile', 'like', 'comments', 'save', 'share', 'audio'],
    `Expected complete 6-item rail stack in order, got: ${JSON.stringify(railActions)}`
  );
  assert(!railBlock.includes('Repeat2'), 'Repost icon must NOT be in the right-side action rail');
  assert(!railBlock.includes('Volume2'), 'Sound On icon must NOT be in the right-side action rail');
  assert(!railBlock.includes('VolumeX'), 'Sound Off icon must NOT be in the right-side action rail');
  assert(!railBlock.includes('Music2'), 'Separate Music button must NOT be in the right-side action rail');
  assert(
    feedSrc.includes('Music2') &&
      feedSrc.includes('Volume2') &&
      feedSrc.includes('VolumeX') &&
      feedSrc.includes('feed-audio-info-button') &&
      feedSrc.includes('feed-audio-volume-toggle') &&
      feedSrc.includes('Original Sound') &&
      feedSrc.includes('Vybe Studio'),
    'Audio attribution, source labels, mute/unmute, and volume controls must remain preserved outside the rail'
  );

  // TASK 3 — Profile tabs vertical layout (Icon above Label above Count)
  const profileSrc = readRepoFile('src/components/ProfileView.tsx');
  assert(profileSrc.includes('grid-cols-6'), 'ProfileView must lay out all 6 tabs in a 6-column grid');
  assert(
    profileSrc.includes('flex flex-col items-center justify-center'),
    'ProfileView tabs must stack vertically with centered alignment'
  );
  for (const tabId of ['posted', 'videos', 'reposts', 'liked', 'private', 'saved']) {
    assert(
      profileSrc.includes(`'${tabId}'`),
      `ProfileView must preserve the ${tabId} tab`
    );
  }
  assert(
    profileSrc.includes('data-testid={`profile-tab-${t.id}`}'),
    'ProfileView tabs must expose profile-tab-* test IDs'
  );

  const creatorSrc = readRepoFile('src/components/CreatorProfileView.tsx');
  assert(creatorSrc.includes('grid-cols-4'), 'CreatorProfileView must lay out all 4 tabs in a 4-column grid');
  assert(
    creatorSrc.includes('flex flex-col items-center justify-center'),
    'CreatorProfileView tabs must stack vertically with centered alignment'
  );
  for (const tabId of ['posted', 'videos', 'reposts', 'liked']) {
    assert(
      creatorSrc.includes(`'${tabId}'`),
      `CreatorProfileView must preserve the ${tabId} tab`
    );
  }
  assert(
    creatorSrc.includes('data-testid={`creator-tab-${t.id}`}'),
    'CreatorProfileView tabs must expose creator-tab-* test IDs'
  );

  // TASK 2 — Firestore rules must support nested replies, edits, and comment likes
  const rulesSrc = readRepoFile('firestore.rules');
  for (const token of ['parentId', 'replyToHandle', 'replyToUid', 'likesCount', 'updatedAt', 'match /likes/{userId}']) {
    assert(rulesSrc.includes(token), `firestore.rules must include ${token} for nested comments`);
  }

  // TASK 2 — CommentsDrawer must include reply banner, view replies, likes, edit, delete
  const modalsSrc = readRepoFile('src/components/Modals.tsx');
  for (const marker of [
    'data-testid="replying-to-banner"',
    'View {threadReplies.length}',
    'Hide replies',
    'Load more comments',
    'comment-reply-btn-',
    'comment-like-btn-',
    'comment-edit-btn-',
    'comment-delete-btn-',
    '· edited',
  ]) {
    assert(modalsSrc.includes(marker), `CommentsDrawer must include ${marker}`);
  }
}

async function runCommentRepliesApiChecks() {
  const { startServer } = await import('../server');
  const { upsertServerUserAccount, createServerSocialPost, listUserNotificationsForUid } = await import(
    '../server/store'
  );

  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    skipStatic: true,
    verifyIdTokenOverride: async (token: string) => {
      if (token === 'tok_author') {
        return { uid: 'uid_author', email: 'author@example.com', email_verified: true } as any;
      }
      if (token === 'tok_commenter') {
        return { uid: 'uid_commenter', email: 'commenter@example.com', email_verified: true } as any;
      }
      if (token === 'tok_replier') {
        return { uid: 'uid_replier', email: 'replier@example.com', email_verified: true } as any;
      }
      throw new Error('Invalid token');
    },
  });

  const addr = srv.server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    upsertServerUserAccount({
      uid: 'uid_author',
      handle: '@post_author',
      displayName: 'Post Author',
      email: 'author@example.com',
      ageVerified: true,
    });
    upsertServerUserAccount({
      uid: 'uid_commenter',
      handle: '@first_commenter',
      displayName: 'First Commenter',
      email: 'commenter@example.com',
      avatarUrl: 'https://cdn.example.com/commenter.png',
      ageVerified: true,
    });
    upsertServerUserAccount({
      uid: 'uid_replier',
      handle: '@thread_replier',
      displayName: 'Thread Replier',
      email: 'replier@example.com',
      avatarUrl: 'https://cdn.example.com/replier.png',
      ageVerified: true,
    });

    const post = createServerSocialPost({
      authorUid: 'uid_author',
      authorHandle: '@post_author',
      authorName: 'Post Author',
      caption: 'Testing nested comments #vybe',
      category: 'Creators',
      hashtags: ['#vybe'],
      mediaUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/nested.mp4?alt=media',
      mediaType: 'video',
    });

    // 1. Empty comment must be rejected
    const emptyRes = await fetch(`${baseUrl}/api/social/posts/${post.id}/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_commenter',
      },
      body: JSON.stringify({ action: 'comment', text: '   ' }),
    });
    assert.equal(emptyRes.status, 400, 'Whitespace-only comment must be rejected with 400');

    // 2. Top-level comment by @first_commenter
    const c1Res = await fetch(`${baseUrl}/api/social/posts/${post.id}/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_commenter',
      },
      body: JSON.stringify({ action: 'comment', text: 'First top-level comment!' }),
    });
    assert.equal(c1Res.status, 200);
    const c1Json = (await c1Res.json()) as any;
    const c1Id = c1Json.post.createdCommentId as string;
    assert(c1Id, 'Server must return createdCommentId');
    const c1 = c1Json.post.comments.find((c: any) => c.id === c1Id);
    assert.equal(c1.authorUid, 'uid_commenter');
    assert.equal(c1.userHandle, '@first_commenter');
    assert.equal(c1.authorAvatarUrl, 'https://cdn.example.com/commenter.png');
    assert.equal(c1.parentId, null);
    assert.equal(c1.likesCount, 0);

    // 3. Reply by @thread_replier to c1
    const r1Res = await fetch(`${baseUrl}/api/social/posts/${post.id}/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_replier',
      },
      body: JSON.stringify({
        action: 'comment',
        text: 'Great point!',
        parentId: c1Id,
        replyToHandle: '@first_commenter',
        replyToUid: 'uid_commenter',
      }),
    });
    assert.equal(r1Res.status, 200);
    const r1Json = (await r1Res.json()) as any;
    const r1Id = r1Json.post.createdCommentId as string;
    const r1 = r1Json.post.comments.find((c: any) => c.id === r1Id);
    assert.equal(r1.parentId, c1Id);
    assert.equal(r1.replyToHandle, '@first_commenter');
    assert.equal(r1.replyToUid, 'uid_commenter');

    // 4. Reply-to-reply by @post_author flattens under root parent c1
    const r2Res = await fetch(`${baseUrl}/api/social/posts/${post.id}/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_author',
      },
      body: JSON.stringify({
        action: 'comment',
        text: 'Thanks both!',
        parentId: r1Id,
        replyToHandle: '@thread_replier',
        replyToUid: 'uid_replier',
      }),
    });
    assert.equal(r2Res.status, 200);
    const r2Json = (await r2Res.json()) as any;
    const r2Id = r2Json.post.createdCommentId as string;
    const r2 = r2Json.post.comments.find((c: any) => c.id === r2Id);
    assert.equal(r2.parentId, c1Id, 'Reply-to-reply must flatten under the root parent comment');
    assert.equal(r2.replyToHandle, '@thread_replier');

    // 5. Verify original commenter received reply notification (and no self-notification)
    const commenterNotifs = listUserNotificationsForUid('uid_commenter', 20);
    const replyNotif = commenterNotifs.find(
      (n) => n.category === 'reply' && n.senderUid === 'uid_replier'
    );
    assert(replyNotif, 'Original commenter must receive a reply notification');

    // Self-reply must not notify self
    await fetch(`${baseUrl}/api/social/posts/${post.id}/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_commenter',
      },
      body: JSON.stringify({
        action: 'comment',
        text: 'Adding a follow-up to myself',
        parentId: c1Id,
        replyToHandle: '@first_commenter',
        replyToUid: 'uid_commenter',
      }),
    });
    const commenterNotifsAfterSelf = listUserNotificationsForUid('uid_commenter', 20);
    assert(
      !commenterNotifsAfterSelf.some(
        (n) => n.category === 'reply' && n.senderUid === 'uid_commenter'
      ),
      'Self-reply must NOT generate a notification'
    );

    // 6. Like toggle on reply (idempotent + unlike)
    const likeOn = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments/${r1Id}/like`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_commenter',
      },
      body: JSON.stringify({ desiredState: true }),
    });
    assert.equal(likeOn.status, 200);
    const likeOnJson = (await likeOn.json()) as any;
    assert.equal(likeOnJson.liked, true);
    assert.equal(likeOnJson.likesCount, 1);

    const likeDup = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments/${r1Id}/like`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_commenter',
      },
      body: JSON.stringify({ desiredState: true }),
    });
    const likeDupJson = (await likeDup.json()) as any;
    assert.equal(likeDupJson.likesCount, 1, 'Duplicate like must stay idempotent');

    const likeOff = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments/${r1Id}/like`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_commenter',
      },
      body: JSON.stringify({ desiredState: false }),
    });
    const likeOffJson = (await likeOff.json()) as any;
    assert.equal(likeOffJson.liked, false);
    assert.equal(likeOffJson.likesCount, 0);

    // 7. Edit authorization: non-owner gets 403, owner succeeds
    const badEdit = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments/${c1Id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_replier',
      },
      body: JSON.stringify({ text: 'Unauthorized edit' }),
    });
    assert.equal(badEdit.status, 403, 'Non-owner edit must return 403');

    const goodEdit = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments/${c1Id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_commenter',
      },
      body: JSON.stringify({ text: 'Edited top-level comment!' }),
    });
    assert.equal(goodEdit.status, 200);
    const goodEditJson = (await goodEdit.json()) as any;
    const editedC1 = goodEditJson.comments.find((c: any) => c.id === c1Id);
    assert.equal(editedC1.text, 'Edited top-level comment!');
    assert.equal(editedC1.edited, true);
    assert(editedC1.updatedAt, 'Edited comment must include updatedAt');

    // 8. Pagination across multiple parent comments
    for (let i = 2; i <= 5; i++) {
      const pRes = await fetch(`${baseUrl}/api/social/posts/${post.id}/interact`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_commenter',
        },
        body: JSON.stringify({ action: 'comment', text: `Parent comment #${i}` }),
      });
      assert.equal(pRes.status, 200);
    }
    const page1Res = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments?limit=2&offset=0`, {
      headers: { Authorization: 'Bearer tok_commenter' },
    });
    assert.equal(page1Res.status, 200);
    const page1 = (await page1Res.json()) as any;
    assert.equal(page1.parentTotal, 5);
    assert.equal(page1.comments.filter((c: any) => !c.parentId).length, 2);
    assert.equal(page1.hasMore, true);
    // Replies under parent c1 must be included on page 1
    assert(
      page1.comments.some((c: any) => c.parentId === c1Id),
      'Paginated thread response must include nested replies for returned parents'
    );

    // 9. Delete authorization: non-owner gets 403, owner deleting parent cascades child replies
    const badDel = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments/${c1Id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok_replier' },
    });
    assert.equal(badDel.status, 403, 'Non-owner delete must return 403');

    const goodDel = await fetch(`${baseUrl}/api/social/posts/${post.id}/comments/${c1Id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok_commenter' },
    });
    assert.equal(goodDel.status, 200);
    const goodDelJson = (await goodDel.json()) as any;
    assert(
      goodDelJson.deletedCount >= 4,
      `Deleting parent must cascade all 3 replies (deletedCount=${goodDelJson.deletedCount})`
    );
    assert(
      !goodDelJson.comments.some((c: any) => c.id === c1Id || c.parentId === c1Id),
      'Deleted parent and child replies must no longer be returned'
    );
  } finally {
    await new Promise<void>((resolve) => srv.server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function run() {
  await runStaticUiChecks();
  await runCommentRepliesApiChecks();
  console.log('✓ social_experience_improvements.test.ts passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
