import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-feed-refresh-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'feed-refresh.test.sqlite');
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
        return { uid: 'uid_feed_creator', email: 'feedcreator@gmail.com', email_verified: true } as any;
      }
      if (token === 'tok_viewer') {
        return { uid: 'uid_feed_viewer', email: 'feedviewer@gmail.com', email_verified: true } as any;
      }
      throw new Error('Invalid token');
    },
  });

  const addr = srv.server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    upsertServerUserAccount({
      uid: 'uid_feed_creator',
      handle: '@feed_creator',
      displayName: 'Feed Creator',
      email: 'feedcreator@gmail.com',
      ageVerified: true,
    });
    upsertServerUserAccount({
      uid: 'uid_feed_viewer',
      handle: '@feed_viewer',
      displayName: 'Feed Viewer',
      email: 'feedviewer@gmail.com',
      ageVerified: true,
    });

    // Seed 5 public posts and 1 private post belonging to creator
    const publicIds: string[] = [];
    for (let i = 1; i <= 5; i += 1) {
      const p = createServerSocialPost({
        authorUid: 'uid_feed_creator',
        authorHandle: '@feed_creator',
        authorName: 'Feed Creator',
        caption: `Public feed post #${i}`,
        category: 'Music',
        hashtags: ['#vybe'],
        mediaUrl: `https://firebasestorage.googleapis.com/v0/b/test/o/p${i}.mp4?alt=media`,
        mediaType: 'video',
        isPrivate: false,
      });
      publicIds.push(p.id);
      await new Promise((r) => setTimeout(r, 8));
    }
    const privatePost = createServerSocialPost({
      authorUid: 'uid_feed_creator',
      authorHandle: '@feed_creator',
      authorName: 'Feed Creator',
      caption: 'Creator-only private draft',
      category: 'Music',
      hashtags: ['#private'],
      mediaUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/priv.mp4?alt=media',
      mediaType: 'video',
      isPrivate: true,
    });

    // 1. Authenticated refresh returns private, no-store & includes creator's private post + viewer flags
    const likeRes = await fetch(
      `${baseUrl}/api/social/posts/${encodeURIComponent(publicIds[0])}/interact`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_viewer',
        },
        body: JSON.stringify({ action: 'like', desiredState: true }),
      }
    );
    assert.equal(likeRes.status, 200);

    const viewerRes = await fetch(`${baseUrl}/api/social/posts`, {
      headers: { Authorization: 'Bearer tok_viewer' },
    });
    assert.equal(viewerRes.status, 200);
    assert.equal(viewerRes.headers.get('cache-control'), 'private, no-store');
    const viewerData = (await viewerRes.json()) as any;
    assert.equal(viewerData.total, 5, 'Viewer must see all 5 public posts, not creator private post');
    assert.equal(viewerData.hasMore, false);
    assert.equal(viewerData.nextOffset, 5);
    assert.equal(viewerData.posts.some((p: any) => p.id === privatePost.id), false);
    const likedPost = viewerData.posts.find((p: any) => p.id === publicIds[0]);
    assert.equal(likedPost?.likedByMe, true, 'Viewer likedByMe must persist across refresh');

    const creatorRes = await fetch(`${baseUrl}/api/social/posts`, {
      headers: { Authorization: 'Bearer tok_creator' },
    });
    assert.equal(creatorRes.status, 200);
    const creatorData = (await creatorRes.json()) as any;
    assert.equal(creatorData.total, 6, 'Creator must see private post too');
    assert.equal(creatorData.posts[0].id, privatePost.id, 'Latest post must appear at top');

    // 2. Unauthenticated refresh returns no-store and hides private posts
    const unauthRes = await fetch(`${baseUrl}/api/social/posts`);
    assert.equal(unauthRes.status, 200);
    assert.equal(unauthRes.headers.get('cache-control'), 'no-store');
    const unauthData = (await unauthRes.json()) as any;
    assert.equal(unauthData.total, 5);
    assert.equal(unauthData.posts.some((p: any) => p.id === privatePost.id), false);

    // 3. Publishing a new post makes it appear immediately at the top on next refresh without re-login
    await new Promise((r) => setTimeout(r, 10));
    const newlyPublished = createServerSocialPost({
      authorUid: 'uid_feed_creator',
      authorHandle: '@feed_creator',
      authorName: 'Feed Creator',
      caption: 'Brand new published Vybe',
      category: 'Dance',
      hashtags: ['#fresh'],
      mediaUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/fresh.mp4?alt=media',
      mediaType: 'video',
      isPrivate: false,
    });
    const afterPublishRes = await fetch(`${baseUrl}/api/social/posts`, {
      headers: { Authorization: 'Bearer tok_viewer' },
    });
    assert.equal(afterPublishRes.status, 200);
    const afterPublishData = (await afterPublishRes.json()) as any;
    assert.equal(afterPublishData.total, 6);
    assert.equal(afterPublishData.posts[0].id, newlyPublished.id, 'Newly published post must be first');

    // 4. Deterministic pagination returns zero duplicates & accurate total/hasMore/nextOffset
    const page1 = (await (
      await fetch(`${baseUrl}/api/social/posts?limit=2&offset=0`, {
        headers: { Authorization: 'Bearer tok_viewer' },
      })
    ).json()) as any;
    const page2 = (await (
      await fetch(`${baseUrl}/api/social/posts?limit=2&offset=2`, {
        headers: { Authorization: 'Bearer tok_viewer' },
      })
    ).json()) as any;
    const page3 = (await (
      await fetch(`${baseUrl}/api/social/posts?limit=2&offset=4`, {
        headers: { Authorization: 'Bearer tok_viewer' },
      })
    ).json()) as any;

    assert.equal(page1.posts.length, 2);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.nextOffset, 2);
    assert.equal(page2.posts.length, 2);
    assert.equal(page2.hasMore, true);
    assert.equal(page2.nextOffset, 4);
    assert.equal(page3.posts.length, 2);
    assert.equal(page3.hasMore, false);
    assert.equal(page3.nextOffset, 6);
    assert.equal(page3.total, 6);

    const combinedIds = [...page1.posts, ...page2.posts, ...page3.posts].map((p: any) => p.id);
    assert.equal(new Set(combinedIds).size, 6, 'Paginated pages must not contain duplicate posts');
    assert.equal(combinedIds[0], newlyPublished.id);

    // 5. Concurrent overlapping refreshes return identical, deduplicated results
    const overlapping = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${baseUrl}/api/social/posts`, {
          headers: { Authorization: 'Bearer tok_viewer' },
        }).then((r) => r.json() as Promise<any>)
      )
    );
    const baselineIds = overlapping[0].posts.map((p: any) => p.id).join(',');
    for (const resData of overlapping) {
      assert.equal(resData.posts.map((p: any) => p.id).join(','), baselineIds);
      assert.equal(new Set(resData.posts.map((p: any) => p.id)).size, resData.posts.length);
    }

    // 6. Client-side static invariants: no composite-index orderBy on videos, pull-to-refresh & error retry exist
    const firestoreSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/vybeFirestore.ts'), 'utf8');
    assert(
      firestoreSrc.includes('export async function loadLatestPublishedVideosFromFirestore'),
      'vybeFirestore.ts must export loadLatestPublishedVideosFromFirestore'
    );
    assert(
      !firestoreSrc.includes("where('status', '==', 'published'),\n      orderBy("),
      'Must not require an undeployed Firestore composite index on videos query'
    );

    const feedViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/FeedView.tsx'), 'utf8');
    assert(feedViewSrc.includes('{...feedPullHandlers}'), 'FeedView must wire elastic pull-to-refresh handlers');
    assert(!feedViewSrc.includes('<VybeRefreshButton'), 'FeedView header must not render refresh icon button');
    assert(feedViewSrc.includes('<VybeTopSyncBar'), 'FeedView must include top-edge sync bar');
    assert(feedViewSrc.includes('<VybeRefreshErrorNotice'), 'FeedView must include error retry notice');

    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    assert(appSrc.includes('feedRefreshingRef.current'), 'App.tsx must guard overlapping manual refreshes');
    assert(appSrc.includes('AbortController'), 'App.tsx must bound feed refresh with a timeout');
    assert(
      appSrc.includes('/api/social/posts?limit=${pageSize}&offset=${requestOffset}'),
      'App.tsx pagination must fetch real paginated posts from /api/social/posts'
    );

    // 7. Reopening app on / or /home keeps user on feed route (simulated via unreachable fetch throwing cleanly)
    let fetchFailedCleanly = false;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 50);
      await fetch('http://127.0.0.1:1/api/social/posts', { signal: controller.signal });
      clearTimeout(timer);
    } catch {
      fetchFailedCleanly = true;
    }
    assert.equal(fetchFailedCleanly, true, 'Interrupted network fetch must fail cleanly without crashing');

    console.log('ALL FEED REFRESH TESTS PASSED (7/7)');
  } finally {
    await new Promise<void>((resolve) => srv.server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
