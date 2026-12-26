import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-notifs-suite-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'notifications.test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';
process.env.ADMIN_STEP_UP_SECRET = 'test-step-up-secret-123';

async function openWsClient(wsUrl: string, token: string): Promise<{
  ws: WebSocket;
  events: Array<{ type: string; payload?: any; ok?: boolean }>;
  close: () => Promise<void>;
}> {
  const events: Array<{ type: string; payload?: any; ok?: boolean }> = [];
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg && typeof msg.type === 'string') {
        events.push(msg);
      }
    } catch {
      // ignore non-json
    }
  });
  ws.send(
    JSON.stringify({
      type: 'chat:register',
      payload: {
        token,
        sessionId: `sess_${token}_${Date.now()}`,
      },
    })
  );
  await waitFor(
    () => events.find((e) => e.type === 'chat:registered' && e.ok === true),
    'chat:registered confirmation'
  );
  return {
    ws,
    events,
    close: async () => {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise<void>((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

async function waitFor<T>(fn: () => T | undefined | false, label: string, timeoutMs = 3000): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function run() {
  const { startServer } = await import('../server');
  const {
    upsertServerUserAccount,
    ensureServerWallet,
    createServerSocialPost,
    createUserNotification,
    createPendingPaymentTransaction,
  } = await import('../server/store');
  const { getSqlDb } = await import('../server/sqlDb');

  const TOKENS: Record<string, { uid: string; email: string }> = {
    tok_alice: { uid: 'uid_notif_alice', email: 'alice@example.com' },
    tok_bob: { uid: 'uid_notif_bob', email: 'bob@example.com' },
    tok_carol: { uid: 'uid_notif_carol', email: 'carol@example.com' },
    tok_dave: { uid: 'uid_notif_dave', email: 'dave@example.com' },
    tok_admin: { uid: 'uid_notif_admin', email: 'vybeconnect01@gmail.com' },
  };

  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    skipStatic: true,
    verifyIdTokenOverride: async (token: string) => {
      const match = TOKENS[token];
      if (!match) throw new Error('Invalid token');
      return { uid: match.uid, email: match.email, email_verified: true } as any;
    },
  });

  const addr = srv.server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  const req = async (
    urlPath: string,
    token: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: any }> => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };

  let aliceWs: Awaited<ReturnType<typeof openWsClient>> | null = null;

  try {
    // Setup genuine accounts
    upsertServerUserAccount({
      uid: 'uid_notif_alice',
      handle: '@alice_n',
      displayName: 'Alice Creator',
      email: 'alice@example.com',
      avatarUrl: 'https://cdn.example.com/alice.png',
      ageVerified: true,
    });
    upsertServerUserAccount({
      uid: 'uid_notif_bob',
      handle: '@bob_n',
      displayName: 'Bob Viewer',
      email: 'bob@example.com',
      avatarUrl: 'https://cdn.example.com/bob.png',
      ageVerified: true,
    });
    upsertServerUserAccount({
      uid: 'uid_notif_carol',
      handle: '@carol_n',
      displayName: 'Carol Friend',
      email: 'carol@example.com',
      avatarUrl: 'https://cdn.example.com/carol.png',
      ageVerified: true,
    });
    upsertServerUserAccount({
      uid: 'uid_notif_dave',
      handle: '@dave_blocked',
      displayName: 'Dave Blocked',
      email: 'dave@example.com',
      ageVerified: true,
    });
    ensureServerWallet('uid_notif_alice', '@alice_n');
    ensureServerWallet('uid_notif_bob', '@bob_n');
    ensureServerWallet('uid_notif_carol', '@carol_n');
    ensureServerWallet('uid_notif_dave', '@dave_blocked');
    getSqlDb()
      .prepare('UPDATE wallets SET purchased_coins = 500, gift_spending_vc = 500 WHERE uid = ?')
      .run('uid_notif_bob');

    // Create a post owned by Alice
    const post = createServerSocialPost({
      authorUid: 'uid_notif_alice',
      authorHandle: '@alice_n',
      authorName: 'Alice Creator',
      caption: 'Notification suite post',
      category: 'Music',
      hashtags: ['#vybe'],
      mediaUrl: 'https://cdn.example.com/alice-post.mp4',
      mediaType: 'video',
      isPrivate: false,
    });

    // Connect Alice over WebSocket for real-time delivery verification
    aliceWs = await openWsClient(wsUrl, 'tok_alice');

    // 1. Follow notification + real-time WS delivery
    const followRes = await req('/api/social/follows/toggle', 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({ targetHandle: '@alice_n', targetUid: 'uid_notif_alice', desiredState: true }),
    });
    assert.equal(followRes.status, 200);
    const followWs = await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.category === 'follow'),
      'follow notification over WS'
    );
    assert.equal(followWs.payload.notification.kind, 'social');
    assert.equal(followWs.payload.notification.deepLink, 'profile:@bob_n');

    // 2. Like & Comment notifications
    const likeRes = await req(`/api/social/posts/${encodeURIComponent(post.id)}/interact`, 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({ action: 'like', desiredState: true }),
    });
    assert.equal(likeRes.status, 200);
    await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.category === 'like'),
      'like notification over WS'
    );

    const commentRes = await req(`/api/social/posts/${encodeURIComponent(post.id)}/interact`, 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({
        action: 'comment',
        text: 'Love this track @carol_n!',
      }),
    });
    assert.equal(commentRes.status, 200);
    await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.category === 'comment'),
      'comment notification over WS'
    );

    // 3. Reply & @mention notifications (Carol is offline — verifies offline persistence too!)
    const replyRes = await req(`/api/social/posts/${encodeURIComponent(post.id)}/interact`, 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({
        action: 'comment',
        text: 'Replying back to @carol_n',
        replyToHandle: '@carol_n',
      }),
    });
    assert.equal(replyRes.status, 200);
    const carolNotifs = await req('/api/notifications?limit=50', 'tok_carol');
    assert.equal(carolNotifs.status, 200);
    const carolCats = (carolNotifs.body.notifications as any[]).map((n) => n.category);
    assert(carolCats.includes('mention'), 'Carol should receive offline mention notification');
    assert(carolCats.includes('reply'), 'Carol should receive offline reply notification');

    // 4. Friend request & accepted friend request notifications
    const frRes = await req('/api/friends/request', 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({ targetHandle: '@alice_n', handle: '@bob_n' }),
    });
    assert.equal(frRes.status, 200);
    const frRow = getSqlDb()
      .prepare('SELECT id FROM friendships WHERE requester_uid = ? AND target_handle = ? LIMIT 1')
      .get('uid_notif_bob', '@alice_n') as { id: string } | undefined;
    assert(frRow?.id, 'Friend request row should exist');
    const frAccept = await req('/api/friends/respond', 'tok_alice', {
      method: 'POST',
      body: JSON.stringify({ requestId: frRow.id, action: 'accept', handle: '@alice_n' }),
    });
    assert.equal(frAccept.status, 200);
    const bobAfterAccept = await req('/api/notifications?limit=50', 'tok_bob');
    assert(
      (bobAfterAccept.body.notifications as any[]).some((n) => n.category === 'friend_accepted'),
      'Bob should receive friend_accepted notification'
    );

    // 5. Direct message notification
    const dmRes = await req('/api/social/messages', 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({
        threadId: 'dm_bob_alice',
        recipientHandle: '@alice_n',
        recipientUid: 'uid_notif_alice',
        text: 'Hey Alice, real DM test!',
        messageType: 'text',
      }),
    });
    assert.equal(dmRes.status, 201);
    await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.kind === 'dm'),
      'DM notification over WS'
    );

    // 6. Profile view tracking + avatar/handle/name + real-time notification
    const visit1 = await req('/api/profile/visit', 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({
        targetUid: 'uid_notif_alice',
        targetHandle: '@alice_n',
      }),
    });
    assert.equal(visit1.status, 200);
    assert.equal(visit1.body.recorded, true);
    const viewWs = await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.kind === 'profile_view'),
      'profile_view notification over WS'
    );
    assert.equal(viewWs.payload.notification.senderHandle, '@bob_n');
    assert.equal(viewWs.payload.notification.senderAvatarUrl, 'https://cdn.example.com/bob.png');

    // 7. Profile view 30-min dedupe & self-view guard
    const visitDup = await req('/api/profile/visit', 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({ targetUid: 'uid_notif_alice', targetHandle: '@alice_n' }),
    });
    assert.equal(visitDup.status, 200);
    assert.equal(visitDup.body.recorded, false);
    assert.equal(visitDup.body.reason, 'deduplicated');

    const selfVisit = await req('/api/profile/visit', 'tok_alice', {
      method: 'POST',
      body: JSON.stringify({ targetUid: 'uid_notif_alice', targetHandle: '@alice_n' }),
    });
    assert.equal(selfVisit.status, 200);
    assert.equal(selfVisit.body.recorded, false);
    assert.equal(selfVisit.body.reason, 'self');

    const aliceViews = await req('/api/profile/views?limit=20', 'tok_alice');
    assert.equal(aliceViews.status, 200);
    assert.equal(aliceViews.body.visitors.length, 1);
    assert.equal(aliceViews.body.visitors[0].viewerHandle, '@bob_n');
    assert.equal(aliceViews.body.visitors[0].viewerAvatarUrl, 'https://cdn.example.com/bob.png');

    // 8. Profile-view privacy (nobody & followers)
    const privacyOff = await req('/api/economy/profile-sync', 'tok_carol', {
      method: 'POST',
      body: JSON.stringify({
        handle: '@carol_n',
        displayName: 'Carol Friend',
        profileViewsVisibility: 'nobody',
        profileViewNotifications: false,
      }),
    });
    assert.equal(privacyOff.status, 200);
    assert.equal(privacyOff.body.account.profileViewsVisibility, 'nobody');
    assert.equal(privacyOff.body.account.profileViewNotifications, false);

    const hiddenVisit = await req('/api/profile/visit', 'tok_carol', {
      method: 'POST',
      body: JSON.stringify({ targetUid: 'uid_notif_alice', targetHandle: '@alice_n' }),
    });
    assert.equal(hiddenVisit.status, 200);
    assert.equal(hiddenVisit.body.recorded, false);
    assert.equal(hiddenVisit.body.reason, 'privacy_disabled');

    // Followers-only: Alice sets followers-only; Bob follows Alice so Bob sees, Carol (not follower) wouldn't
    const privacyFollowers = await req('/api/economy/profile-sync', 'tok_alice', {
      method: 'POST',
      body: JSON.stringify({
        handle: '@alice_n',
        displayName: 'Alice Creator',
        profileViewsVisibility: 'followers',
        profileViewNotifications: true,
      }),
    });
    assert.equal(privacyFollowers.status, 200);
    assert.equal(privacyFollowers.body.account.profileViewsVisibility, 'followers');

    // 9. Blocked user suppression (Alice blocks Dave)
    getSqlDb()
      .prepare(
        `INSERT INTO user_content_feedback (id, uid, target_type, target_id, target_handle, action, created_at)
         VALUES (?, ?, 'user', ?, ?, 'block', ?)`
      )
      .run(
        `fb_block_${Date.now()}`,
        'uid_notif_alice',
        'uid_notif_dave',
        '@dave_blocked',
        new Date().toISOString()
      );
    const blockedVisit = await req('/api/profile/visit', 'tok_dave', {
      method: 'POST',
      body: JSON.stringify({ targetUid: 'uid_notif_alice', targetHandle: '@alice_n' }),
    });
    assert.equal(blockedVisit.status, 200);
    assert.equal(blockedVisit.body.recorded, false);
    assert.equal(blockedVisit.body.reason, 'blocked');

    const blockedNotif = createUserNotification({
      uid: 'uid_notif_alice',
      kind: 'social',
      category: 'like',
      senderUid: 'uid_notif_dave',
      senderHandle: '@dave_blocked',
      title: 'Should be suppressed',
      body: 'Blocked user alert',
    });
    assert.equal(blockedNotif.notification, null, 'Notifications from blocked user must be suppressed');
    assert.equal(blockedNotif.created, false);

    // 10. Calls incoming notification
    const callRes = await req('/api/calls/start', 'tok_bob', {
      method: 'POST',
      body: JSON.stringify({
        recipientUid: 'uid_notif_alice',
        recipientHandle: '@alice_n',
        callType: 'voice',
        consentConfirmed: true,
      }),
    });
    assert.equal(callRes.status, 200);
    await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.category === 'incoming_call'),
      'incoming_call notification over WS'
    );

    // 11. Wallet payment cancellation notification
    createPendingPaymentTransaction({
      reference: 'PAY_CANCEL_TEST_1',
      uid: 'uid_notif_alice',
      handle: '@alice_n',
      provider: 'paystack',
      kind: 'coin_package',
      packageId: 'starter',
      baseCoins: 100,
      bonusCoins: 0,
      amount: 100,
      currency: 'KES',
      amountKes: 100,
      usdAmount: 0.77,
      description: 'Test starter coin pack',
    });
    const cancelRes = await req('/api/payments/cancel', 'tok_alice', {
      method: 'POST',
      body: JSON.stringify({ reference: 'PAY_CANCEL_TEST_1', reason: 'User closed checkout' }),
    });
    assert.equal(cancelRes.status, 200);
    await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.kind === 'wallet'),
      'wallet cancellation notification over WS'
    );

    // 12. Security login alert notification
    const loginEv = await req('/api/auth/login-event', 'tok_alice', {
      method: 'POST',
      body: JSON.stringify({ eventType: 'login', deviceId: 'dev_test_01' }),
    });
    assert.equal(loginEv.status, 200);
    await waitFor(
      () => aliceWs!.events.find((e) => e.type === 'notification:new' && e.payload?.notification?.kind === 'security'),
      'security login notification over WS'
    );

    // 13. Unique eventKey idempotency (duplicate prevention)
    const idem1 = createUserNotification({
      uid: 'uid_notif_alice',
      kind: 'creator',
      category: 'creator_earning',
      eventKey: 'idem_test_key_001',
      title: 'Earnings credited',
      body: 'You earned 50 VC',
      bypassBlockCheck: true,
    });
    const idem2 = createUserNotification({
      uid: 'uid_notif_alice',
      kind: 'creator',
      category: 'creator_earning',
      eventKey: 'idem_test_key_001',
      title: 'Earnings credited',
      body: 'Duplicate should be ignored',
      bypassBlockCheck: true,
    });
    assert(idem1.created && idem1.notification?.id, 'First notification with eventKey must succeed');
    assert.equal(idem2.created, false, 'Second notification with same eventKey must be deduplicated');

    // 14. Filter queries (all | unread | read | profile_view) & accurate unread count
    const allRes = await req('/api/notifications?filter=all&limit=100', 'tok_alice');
    assert.equal(allRes.status, 200);
    const allNotifs = allRes.body.notifications as any[];
    assert(allNotifs.length >= 8, `Expected >= 8 notifications for Alice, got ${allNotifs.length}`);
    assert.equal(allRes.body.unreadTotal, allNotifs.filter((n) => !n.read).length);

    const pvRes = await req('/api/notifications?filter=profile_view&limit=50', 'tok_alice');
    assert.equal(pvRes.status, 200);
    assert.equal(pvRes.body.notifications.length, 1, 'Exactly one deduplicated profile_view notification expected');
    assert.equal(pvRes.body.notifications[0].kind, 'profile_view');

    // 15. Mark single notification read
    const firstId = allNotifs[0].id as string;
    const markOneRes = await req('/api/notifications/read', 'tok_alice', {
      method: 'POST',
      body: JSON.stringify({ notificationIds: [firstId] }),
    });
    assert.equal(markOneRes.status, 200);

    const readOnlyRes = await req('/api/notifications?filter=read&limit=50', 'tok_alice');
    assert.equal(readOnlyRes.status, 200);
    assert((readOnlyRes.body.notifications as any[]).some((n) => n.id === firstId));

    // 16. Delete single notification & clear read notifications
    const delOne = await req(`/api/notifications/${encodeURIComponent(firstId)}`, 'tok_alice', {
      method: 'DELETE',
    });
    assert.equal(delOne.status, 200);
    assert.equal(delOne.body.deletedIds.length, 1);

    const markAll = await req('/api/notifications/read', 'tok_alice', {
      method: 'POST',
      body: JSON.stringify({ all: true }),
    });
    assert.equal(markAll.status, 200);
    assert.equal(markAll.body.unreadTotal, 0);

    // Clear read notifications removes only read rows
    const clearRead = await req('/api/notifications?mode=read', 'tok_alice', {
      method: 'DELETE',
    });
    assert.equal(clearRead.status, 200);
    assert(clearRead.body.deletedIds.length >= 1);

    const afterClear = await req('/api/notifications?limit=50', 'tok_alice');
    assert.equal(afterClear.status, 200);
    assert.equal(afterClear.body.notifications.length, 0);

    // 17. Persistence after fresh fetch (Carol offline notifications still intact)
    const carolFresh = await req('/api/notifications?limit=50', 'tok_carol');
    assert.equal(carolFresh.status, 200);
    assert((carolFresh.body.notifications as any[]).length >= 2);

    // 18. Unauthenticated access rejected
    const unauthNotif = await fetch(`${baseUrl}/api/notifications`);
    assert.equal(unauthNotif.status, 401);
    const unauthViews = await fetch(`${baseUrl}/api/profile/views`);
    assert.equal(unauthViews.status, 401);

    console.log('✓ notifications_complete_suite.test.ts passed (all notification categories, profile views, privacy, dedupe, blocks, WS, persistence, CRUD)');
  } finally {
    if (aliceWs) await aliceWs.close();
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
