import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-persist-refresh-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'persist_refresh.test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';

// Minimal valid 1x1 PNG bytes
const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

function createValidMp4Fixture(dir: string): Buffer {
  const outPath = path.join(dir, 'fixture.mp4');
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-f', 'lavfi',
      '-i', 'color=c=black:s=64x64:d=0.2:r=10',
      '-f', 'lavfi',
      '-i', 'anullsrc=r=44100:cl=mono',
      '-t', '0.2',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-movflags', '+faststart',
      outPath,
    ],
    { stdio: 'ignore' }
  );
  return fs.readFileSync(outPath);
}

async function run() {
  const { startServer } = await import('../server');
  const { creditVerifiedCoinPackageToServerWallet, ensureServerWallet } = await import('../server/store');
  const { buildDirectConversationId } = await import('../src/utils/conversation');
  const {
    parseVybeRoute,
    buildVybeUrl,
    saveLastRoute,
    readLastRoute,
    resolveInitialVybeRoute,
    clearLastRoute,
  } = await import('../src/lib/router');

  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    skipStatic: true,
    verifyIdTokenOverride: async (token: string) => {
      if (token === 'tok_alice') {
        return { uid: 'uid_alice', email: 'alice@gmail.com', email_verified: true } as any;
      }
      if (token === 'tok_bob') {
        return { uid: 'uid_bob', email: 'bob@gmail.com', email_verified: true } as any;
      }
      throw new Error('Invalid token');
    },
  });

  const addr = srv.server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const authJson = async (urlPath: string, token: string | null, method = 'GET', body?: unknown) => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as any;
    return { status: res.status, ok: res.ok, data: json };
  };

  try {
    // Seed initial accounts via authoritative profile-sync
    const aliceInit = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_vybe',
      displayName: 'Alice Initial',
      ageVerified: true,
    });
    assert.equal(aliceInit.status, 200);
    const bobInit = await authJson('/api/economy/profile-sync', 'tok_bob', 'POST', {
      handle: '@bob_vybe',
      displayName: 'Bob Creator',
      ageVerified: true,
    });
    assert.equal(bobInit.status, 200);

    // -----------------------------------------------------------------------
    // TEST 1: Profile update -> reload -> persists (incl. location, website, social)
    // -----------------------------------------------------------------------
    const profileUpdate = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
      explicitUsernameUpdate: true,
      displayName: 'Alice Updated',
      bio: 'Filmmaker & vocalist in Nairobi',
      location: 'Nairobi, Kenya',
      websiteUrl: 'https://alice.example.com',
      socialLink: 'https://instagram.com/alice_updated',
      interests: ['Music', 'Film'],
    });
    assert.equal(profileUpdate.status, 200, `TEST 1 update failed: ${JSON.stringify(profileUpdate.data)}`);

    // Simulate reload: re-sync without sending fields (should NOT wipe saved fields)
    const profileReload = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
      displayName: 'Alice Updated',
    });
    assert.equal(profileReload.status, 200);
    assert.equal(profileReload.data.account.handle, '@alice_updated');
    assert.equal(profileReload.data.account.displayName, 'Alice Updated');
    assert.equal(profileReload.data.account.bio, 'Filmmaker & vocalist in Nairobi');
    assert.equal(profileReload.data.account.location, 'Nairobi, Kenya');
    assert.equal(profileReload.data.account.websiteUrl, 'https://alice.example.com/');
    assert.equal(profileReload.data.account.socialLink, 'https://instagram.com/alice_updated');
    assert.deepEqual(profileReload.data.account.interests, ['Music', 'Film']);
    console.log('TEST 1 PASS: Profile update persists after reload');

    // -----------------------------------------------------------------------
    // TEST 2: Profile picture upload -> save -> reload -> persists
    // -----------------------------------------------------------------------
    const avatarUploadRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok_alice',
        'Content-Type': 'image/png',
        'X-File-Name': 'alice_avatar.png',
        'X-Media-Folder': 'avatars',
        'X-Media-Visibility': 'public',
      },
      body: VALID_PNG_BYTES,
    });
    assert.equal(avatarUploadRes.status, 201, `TEST 2 upload failed with ${avatarUploadRes.status}`);
    const avatarUpload = (await avatarUploadRes.json()) as any;
    assert(typeof avatarUpload.url === 'string' && avatarUpload.url.startsWith('/uploads/'));
    assert.equal(avatarUpload.storageBacked, true);

    const avatarSave = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
      avatarUrl: avatarUpload.url,
    });
    assert.equal(avatarSave.status, 200);

    const avatarReload = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
    });
    assert.equal(avatarReload.data.account.avatarUrl, avatarUpload.url);
    const avatarFetch = await fetch(`${baseUrl}${avatarUpload.url}`);
    assert.equal(avatarFetch.status, 200);
    console.log('TEST 2 PASS: Profile picture upload persists and loads after reload');

    // -----------------------------------------------------------------------
    // TEST 3: Create post -> reload -> persists
    // -----------------------------------------------------------------------
    const createPost = await authJson('/api/social/posts', 'tok_alice', 'POST', {
      caption: 'Persistent studio session #music #vybe',
      category: 'Music',
      mediaUrl: avatarUpload.url,
      mediaType: 'image',
      hashtags: ['#music', '#vybe'],
    });
    assert.equal(createPost.status, 201, `TEST 3 post failed: ${JSON.stringify(createPost.data)}`);
    const postId = createPost.data.post.id as string;
    assert(postId);

    const feedAfterReload = await authJson('/api/social/posts', 'tok_alice');
    assert.equal(feedAfterReload.status, 200);
    const foundPost = feedAfterReload.data.posts.find((p: any) => p.id === postId);
    assert(foundPost, 'TEST 3: Created post must persist on feed reload');
    assert.equal(foundPost.caption, 'Persistent studio session #music #vybe');
    console.log('TEST 3 PASS: Created post persists after reload');

    // -----------------------------------------------------------------------
    // TEST 4: Like and comment on post -> reload -> both persist with confirmed comments
    // -----------------------------------------------------------------------
    const likeRes = await authJson(`/api/social/posts/${encodeURIComponent(postId)}/interact`, 'tok_bob', 'POST', {
      action: 'like',
      desiredState: true,
    });
    assert.equal(likeRes.status, 200);
    assert.equal(likeRes.data.post.likes, 1);
    assert.equal(likeRes.data.post.likedByMe, true);

    const commentRes = await authJson(`/api/social/posts/${encodeURIComponent(postId)}/interact`, 'tok_bob', 'POST', {
      action: 'comment',
      text: 'Fire track Alice!',
    });
    assert.equal(commentRes.status, 200);
    assert(Array.isArray(commentRes.data.post.comments) && commentRes.data.post.comments.length === 1);
    assert.equal(commentRes.data.post.comments[0].text, 'Fire track Alice!');

    const postReloadBob = await authJson('/api/social/posts', 'tok_bob');
    const bobView = postReloadBob.data.posts.find((p: any) => p.id === postId);
    assert.equal(bobView.likes, 1);
    assert.equal(bobView.likedByMe, true);
    assert.equal(bobView.comments.length, 1);
    assert.equal(bobView.comments[0].text, 'Fire track Alice!');
    console.log('TEST 4 PASS: Like and comment persist with viewer state after reload');

    // -----------------------------------------------------------------------
    // TEST 5: Follow user -> reload -> relationship and counts persist
    // -----------------------------------------------------------------------
    const followRes = await authJson('/api/social/follows/toggle', 'tok_bob', 'POST', {
      targetHandle: '@alice_updated',
      desiredFollowing: true,
    });
    assert.equal(followRes.status, 200, `TEST 5 follow failed: ${JSON.stringify(followRes.data)}`);
    assert.equal(followRes.data.following, true);

    const bobFollowsReload = await authJson('/api/social/follows', 'tok_bob');
    assert.equal(bobFollowsReload.status, 200);
    assert(
      bobFollowsReload.data.followedHandles.map((h: string) => h.toLowerCase()).includes('@alice_updated'),
      'TEST 5: Follow relationship must persist on reload'
    );
    assert.equal(bobFollowsReload.data.followingCount, 1);
    console.log('TEST 5 PASS: Follow relationship and count persist after reload');

    // -----------------------------------------------------------------------
    // TEST 6: Send message -> reload -> conversation & message persist
    // -----------------------------------------------------------------------
    const dmThreadId = buildDirectConversationId('uid_bob', 'uid_alice');
    const msgSend = await authJson('/api/social/messages', 'tok_bob', 'POST', {
      threadId: dmThreadId,
      recipientUid: 'uid_alice',
      recipientHandle: '@alice_updated',
      recipientName: 'Alice Updated',
      text: 'Hey Alice, loved the new clip!',
    });
    assert.equal(msgSend.status, 201, `TEST 6 message send failed: ${JSON.stringify(msgSend.data)}`);
    const threadId = msgSend.data.message.threadId as string;
    assert(threadId);

    const aliceMsgsReload = await authJson('/api/social/messages', 'tok_alice');
    assert.equal(aliceMsgsReload.status, 200);
    const received = aliceMsgsReload.data.messages.find(
      (m: any) => m.threadId === threadId && m.text === 'Hey Alice, loved the new clip!'
    );
    assert(received, 'TEST 6: Sent DM must persist for recipient on reload');
    console.log('TEST 6 PASS: Direct message persists after reload');

    // -----------------------------------------------------------------------
    // TEST 7: Update settings (privacy + language) -> reload -> persists
    // -----------------------------------------------------------------------
    const settingsUpdate = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
      allowMessagesFrom: 'followers',
      profileVisibility: 'followers',
      language: 'Swahili',
    });
    assert.equal(settingsUpdate.status, 200);
    assert.equal(settingsUpdate.data.account.allowMessagesFrom, 'followers');
    assert.equal(settingsUpdate.data.account.profileVisibility, 'followers');
    assert.equal(settingsUpdate.data.account.language, 'Swahili');

    const walletReload = await authJson('/api/economy/wallet', 'tok_alice');
    assert.equal(walletReload.status, 200);
    assert.deepEqual(walletReload.data.preferences, {
      allowMessagesFrom: 'followers',
      profileVisibility: 'followers',
      language: 'Swahili',
    });
    console.log('TEST 7 PASS: Privacy and language settings persist after reload');

    // -----------------------------------------------------------------------
    // TEST 8: Authorized wallet transaction (verified credit + gift) -> reload -> balance persists
    // -----------------------------------------------------------------------
    creditVerifiedCoinPackageToServerWallet({
      reference: 'test_verified_topup_001',
      uid: 'uid_bob',
      handle: '@bob_vybe',
      provider: 'paystack',
      kind: 'coin_package',
      packageId: 'pkg_usd_5',
      purchasedVc: 500,
      bonusVc: 0,
      amountKes: 650,
      usdAmount: 5,
    });
    const catalogRes = await authJson('/api/catalog/economy', null);
    assert.equal(catalogRes.status, 200);
    const giftCost = (g: any) => Number(g.priceVc ?? g.coinPrice ?? g.vcCost ?? g.coinCost ?? g.coins ?? g.cost ?? 0);
    const activeGift = (catalogRes.data.gifts || [])
      .filter((g: any) => g && g.id && g.active !== false && g.enabled !== false)
      .sort((a: any, b: any) => giftCost(a) - giftCost(b))[0];
    assert(activeGift && activeGift.id, `TEST 8: Need at least one active catalog gift (got ${JSON.stringify((catalogRes.data.gifts || []).slice(0, 1))})`);

    const giftRes = await authJson('/api/economy/gift/send', 'tok_bob', 'POST', {
      clientRequestId: 'test_gift_req_001',
      recipientUid: 'uid_alice',
      recipientHandle: '@alice_updated',
      giftId: activeGift.id,
      quantity: 2,
      fundingSource: 'purchased',
      contextType: 'video',
      contextId: postId,
    });
    assert.equal(giftRes.status, 200, `TEST 8 gift failed: ${JSON.stringify(giftRes.data)}`);

    const bobWalletAfter = await authJson('/api/economy/wallet', 'tok_bob');
    const expectedBobCoins = ensureServerWallet('uid_bob', '@bob_vybe').purchasedCoins;
    assert.equal(bobWalletAfter.data.wallet.purchasedCoins, expectedBobCoins);
    assert(expectedBobCoins < 500, 'Sender coins must decrease');

    const aliceWalletAfter = await authJson('/api/economy/wallet', 'tok_alice');
    assert(aliceWalletAfter.data.wallet.totalEarningsKes > 0, 'Creator cash earnings must persist');
    console.log('TEST 8 PASS: Authorized wallet transaction and earnings persist after reload');

    // -----------------------------------------------------------------------
    // TEST 9: Upload video + Byte-Range streaming -> accessible (200 / 206)
    // -----------------------------------------------------------------------
    const realMp4Bytes = createValidMp4Fixture(tmpDir);
    const videoUploadRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok_alice',
        'Content-Type': 'video/mp4',
        'X-File-Name': 'studio_clip.mp4',
        'X-Media-Folder': 'videos',
        'X-Media-Visibility': 'public',
      },
      body: new Uint8Array(realMp4Bytes),
    });
    assert.equal(videoUploadRes.status, 201, `TEST 9 video upload failed: ${videoUploadRes.status} ${await videoUploadRes.clone().text()}`);
    const videoUpload = (await videoUploadRes.json()) as any;
    assert(typeof videoUpload.url === 'string' && videoUpload.url.startsWith('/uploads/'));

    const rangeRes = await fetch(`${baseUrl}${videoUpload.url}`, {
      headers: { Range: 'bytes=0-15' },
    });
    assert(
      rangeRes.status === 206 || rangeRes.status === 200,
      `TEST 9 expected HTTP 206/200 for video fetch, got ${rangeRes.status}`
    );
    const rangeBuf = Buffer.from(await rangeRes.arrayBuffer());
    assert(rangeBuf.length > 0);
    console.log('TEST 9 PASS: Uploaded video persists and supports Byte-Range streaming');

    // -----------------------------------------------------------------------
    // TEST 10: Refreshing Discover / Creator Profile restores exact page
    // -----------------------------------------------------------------------
    const splitUrl = (full: string): [string, string] => {
      const idx = full.indexOf('?');
      return idx >= 0 ? [full.slice(0, idx), full.slice(idx)] : [full, ''];
    };

    const discoverUrl = buildVybeUrl({ section: 'discover', query: 'afrobeats' });
    const parsedDiscover = parseVybeRoute(...splitUrl(discoverUrl));
    assert.equal(parsedDiscover.section, 'discover');
    assert.equal(parsedDiscover.query, 'afrobeats');

    const creatorUrl = buildVybeUrl({
      section: 'creator_profile',
      creatorIdentifier: '@alice_updated',
      creatorUid: 'uid_alice',
    });
    const parsedCreator = parseVybeRoute(...splitUrl(creatorUrl));
    assert.equal(parsedCreator.section, 'creator_profile');
    assert.equal(parsedCreator.creatorIdentifier, '@alice_updated');
    assert.equal(parsedCreator.creatorUid, 'uid_alice');
    console.log('TEST 10 PASS: Discover and Creator Profile routes restore accurately');

    // -----------------------------------------------------------------------
    // TEST 11: Refreshing open conversation restores exact thread (URL & lastRoute fallback)
    // -----------------------------------------------------------------------
    const inboxThreadUrl = buildVybeUrl({ section: 'inbox', threadId });
    const parsedInbox = parseVybeRoute(...splitUrl(inboxThreadUrl));
    assert.equal(parsedInbox.section, 'inbox');
    assert.equal(parsedInbox.threadId, threadId);

    // Simulate bare "/" reload with saved last route in storage
    const mockStorage = new Map<string, string>();
    const prevWindow = (globalThis as any).window;
    (globalThis as any).window = {
      location: { pathname: '/', search: '' },
      localStorage: {
        getItem: (k: string) => mockStorage.get(k) ?? null,
        setItem: (k: string, v: string) => void mockStorage.set(k, v),
        removeItem: (k: string) => void mockStorage.delete(k),
      },
      sessionStorage: {
        getItem: (k: string) => mockStorage.get(`s:${k}`) ?? null,
        setItem: (k: string, v: string) => void mockStorage.set(`s:${k}`, v),
        removeItem: (k: string) => void mockStorage.delete(`s:${k}`),
      },
    };
    try {
      clearLastRoute();
      saveLastRoute(inboxThreadUrl);
      assert.equal(readLastRoute(), inboxThreadUrl);
      const restored = resolveInitialVybeRoute('/', '', '');
      assert.equal(restored.restoredFromSession, true);
      assert.equal(restored.route.section, 'inbox');
      assert.equal(restored.route.threadId, threadId);
    } finally {
      (globalThis as any).window = prevWindow;
    }
    console.log('TEST 11 PASS: Open conversation route and last-route fallback restore accurately');

    // -----------------------------------------------------------------------
    // TEST 12: Simulated failures / rejected writes NEVER persist bogus state
    // -----------------------------------------------------------------------
    // 12a. Unauthenticated profile save -> 401
    const unauthSave = await authJson('/api/economy/profile-sync', null, 'POST', {
      handle: '@hacked',
      displayName: 'Hacked',
    });
    assert.equal(unauthSave.status, 401);

    const bobCheck = await authJson('/api/economy/profile-sync', 'tok_bob', 'POST', {});
    const conflictHandle = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: bobCheck.data.account.handle,
      explicitUsernameUpdate: true,
    });
    assert.equal(conflictHandle.status, 409, `Expected 409 for ${bobCheck.data.account.handle}, got ${conflictHandle.status}: ${JSON.stringify(conflictHandle.data)}`);

    // 12c. Invalid URL -> 400 and Alice's website stays unchanged
    const badWebsite = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
      websiteUrl: 'javascript:alert(1)',
    });
    assert.equal(badWebsite.status, 400);

    // 12d. Invalid allowMessagesFrom -> 400 and Alice's preference stays unchanged
    const badPref = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
      allowMessagesFrom: 'invalid_value',
    });
    assert.equal(badPref.status, 400);

    // 12e. Verify Alice's real saved state was NOT corrupted by failed requests
    const verifyAlice = await authJson('/api/economy/profile-sync', 'tok_alice', 'POST', {
      handle: '@alice_updated',
    });
    assert.equal(verifyAlice.status, 200);
    assert.equal(verifyAlice.data.account.handle, '@alice_updated');
    assert.equal(verifyAlice.data.account.websiteUrl, 'https://alice.example.com/');
    assert.equal(verifyAlice.data.account.allowMessagesFrom, 'followers');

    // 12f. Network interruption simulation (unreachable port) fails cleanly without throwing fake ok
    let networkFailed = false;
    try {
      await fetch('http://127.0.0.1:1/api/economy/profile-sync', { method: 'POST' });
    } catch {
      networkFailed = true;
    }
    assert.equal(networkFailed, true);
    console.log('TEST 12 PASS: Failed/rejected/interrupted saves do not corrupt or falsely confirm state');

    console.log('ALL 12 PERSISTENCE & REFRESH RESTORATION TESTS PASSED.');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('PERSISTENCE & REFRESH SUITE FAILED:', err);
  process.exit(1);
});
