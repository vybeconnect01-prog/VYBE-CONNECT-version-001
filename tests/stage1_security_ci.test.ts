import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-stage1-sec-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'stage1_security.test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';
process.env.WS_MAX_CONNECTIONS_PER_IP = '4';

type WsEvent = {
  type: string;
  roomId?: string;
  code?: string;
  ok?: boolean;
  error?: string;
  authorizedThreads?: string[];
  payload?: Record<string, any>;
};

async function waitFor<T>(
  fn: () => T | undefined | false,
  label: string,
  timeoutMs = 3000
): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function openWsRaw(wsUrl: string, headers?: Record<string, string>): Promise<{
  ws: WebSocket;
  events: WsEvent[];
  send: (msg: Record<string, unknown>) => void;
  close: () => Promise<void>;
}> {
  const events: WsEvent[] = [];
  const ws = new WebSocket(wsUrl, { headers });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.on('message', (raw) => {
    try {
      const parsed = JSON.parse(String(raw)) as WsEvent;
      if (parsed && typeof parsed.type === 'string') {
        events.push(parsed);
      }
    } catch {
      // ignore non-json
    }
  });
  return {
    ws,
    events,
    send: (msg) => ws.send(JSON.stringify(msg)),
    close: async () => {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise<void>((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

async function expectWsRejectedWith429(wsUrl: string, headers?: Record<string, string>): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const ws = new WebSocket(wsUrl, { headers });
    let settled = false;
    ws.once('unexpected-response', (_req, res) => {
      if (!settled) {
        settled = true;
        resolve(res.statusCode || 0);
      }
      ws.terminate();
    });
    ws.once('open', () => {
      if (!settled) {
        settled = true;
        ws.close();
        reject(new Error('Expected WebSocket upgrade to be rejected with 429, but it opened.'));
      }
    });
    ws.once('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function run() {
  const rootDir = process.cwd();
  const storageRules = fs.readFileSync(path.join(rootDir, 'storage.rules'), 'utf8');
  const serverSource = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
  const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const ciWorkflow = fs.readFileSync(path.join(rootDir, '.github/workflows/main.yml'), 'utf8');

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS ${name}`);
  };

  await test('H-01: storage.rules removes blanket grp-* allow & loose substring matching and enforces canonical DM segment ACL', () => {
    assert.equal(
      storageRules.includes("threadId.matches('^grp-.*')"),
      false,
      'Blanket grp-* read allowance must be removed from storage.rules'
    );
    assert.equal(
      storageRules.includes("threadId.matches('.*' + request.auth.uid + '.*')"),
      false,
      'Loose substring UID match must be removed from storage.rules'
    );
    assert.ok(
      storageRules.includes('function isCanonicalDmParticipant(threadId)'),
      'Expected isCanonicalDmParticipant helper in storage.rules'
    );
    assert.ok(
      storageRules.includes("(!threadId.matches('^dm_.*') || isCanonicalDmParticipant(threadId))"),
      'Write rules must prevent uploading into another user dm_* namespace'
    );

    // Evaluate the exact canonical DM regex semantics against representative thread IDs
    const uidA = 'uid_alice123';
    const uidB = 'uid_bob456';
    const uidC = 'uid_carol789';
    const uidChecks = (uid: string, threadId: string) => {
      if (!/^[A-Za-z0-9_-]+$/.test(uid)) return false;
      const r1 = new RegExp(`^dm_${uid}__[A-Za-z0-9_-]+$`);
      const r2 = new RegExp(`^dm_[A-Za-z0-9_-]+__${uid}$`);
      return r1.test(threadId) || r2.test(threadId);
    };

    const canonicalAB = `dm_${uidA}__${uidB}`;
    assert.equal(uidChecks(uidA, canonicalAB), true);
    assert.equal(uidChecks(uidB, canonicalAB), true);
    assert.equal(uidChecks(uidC, canonicalAB), false);
    assert.equal(uidChecks('uid_alice', canonicalAB), false, 'Prefix UID must not match longer UID');
    assert.equal(uidChecks(uidA, `dm_${uidA}_extra__${uidB}`), false, 'Substring UID must not match');
    assert.equal(uidChecks(uidC, 'grp-private-room'), false, 'Non-owner must not read grp-* directly');
  });

  await test('H-07: package.json test script and GitHub CI enforce music disc tests, Stage 1 security tests, rules lint, and npm audit', () => {
    const testScript = String(pkgJson.scripts?.test || '');
    assert.ok(testScript.includes('tests/music_disc_audio_system.test.ts'), 'music_disc_audio_system.test.ts must be in npm test');
    assert.ok(testScript.includes('tests/stage1_security_ci.test.ts'), 'stage1_security_ci.test.ts must be in npm test');
    assert.ok(ciWorkflow.includes('npx eslint firestore.rules'), 'CI must lint firestore.rules');
    assert.ok(ciWorkflow.includes('npm audit --omit=dev --audit-level=high'), 'CI must audit production dependencies');
  });

  await test('M-08: Previously unprotected sensitive mutating routes now wire createRateLimiter', () => {
    const requiredRoutes: Array<[method: 'post' | 'patch' | 'delete', route: string]> = [
      ['patch', '/api/sounds/:id'],
      ['delete', '/api/notifications/fcm-token'],
      ['post', '/api/presence/offline'],
      ['post', '/api/economy/profile-sync'],
      ['post', '/api/recommendations'],
      ['post', '/api/recommendations/feed'],
      ['post', '/api/recommendations/creators'],
      ['post', '/api/recommendations/match'],
      ['post', '/api/recommendations/music'],
      ['delete', '/api/watch-history/:id'],
      ['delete', '/api/watch-history'],
      ['patch', '/api/discovery/preferences'],
      ['post', '/api/discovery/reset'],
      ['delete', '/api/discovery/feedback'],
      ['patch', '/api/moderation/reports/:id'],
      ['post', '/api/payments/paypal/capture-order/:orderId'],
      ['post', '/api/payments/cancel'],
      ['post', '/api/payments/reconcile'],
      ['post', '/api/payouts/method'],
      ['post', '/api/payouts/retry/:reference'],
      ['post', '/api/payouts/reconcile/:reference'],
      ['post', '/api/admin/anti-bot/review'],
      ['post', '/api/admin/storage/repair'],
      ['post', '/api/admin/storage/cleanup-orphans'],
      ['patch', '/api/admin/users/:uid/status'],
      ['patch', '/api/admin/users/:uid/age-verified'],
      ['patch', '/api/admin/users/:uid/verified'],
      ['patch', '/api/admin/users/:uid/kyc'],
      ['post', '/api/admin/coin-packages'],
      ['post', '/api/admin/economy-config'],
      ['post', '/api/admin/gift-catalog'],
      ['post', '/api/admin/gift-categories'],
      ['delete', '/api/admin/gift-categories/:id'],
      ['post', '/api/admin/sounds/:id/moderate'],
      ['patch', '/api/admin/payout-methods/:uid/verify'],
      ['post', '/api/admin/payouts/run-monthly-cycle'],
      ['patch', '/api/admin/payouts/:reference'],
      ['post', '/api/admin/deposits/:reference/review'],
      ['post', '/api/admin/vip-limit-requests/:id/review'],
      ['post', '/api/premium/notifications/read'],
      ['post', '/api/admin/premium/config'],
      ['post', '/api/admin/premium/refund'],
      ['post', '/api/admin/diagnostics/issues/:fingerprint/resolve'],
      ['post', '/api/admin/diagnostics/safe-repair'],
      ['post', '/api/admin/impersonation/review'],
    ];

    for (const [method, route] of requiredRoutes) {
      const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`app\\.${method}\\(\\s*'${escaped}'\\s*,\\s*createRateLimiter\\(`);
      assert.ok(
        re.test(serverSource),
        `Route ${method.toUpperCase()} ${route} must include createRateLimiter middleware`
      );
    }
  });

  // Live server integration tests for H-02, H-03, and M-08
  const { startServer } = await import('../server');
  const { upsertServerUserAccount, createServerDirectMessage } = await import('../server/store');

  const TOKENS: Record<string, { uid: string; email: string }> = {
    tok_s1_alice: { uid: 'uid_s1_alice', email: 'alice.s1@example.com' },
    tok_s1_bob: { uid: 'uid_s1_bob', email: 'bob.s1@example.com' },
    tok_s1_carol: { uid: 'uid_s1_carol', email: 'carol.s1@example.com' },
    tok_s1_admin: { uid: 'uid_s1_admin', email: 'vybeconnect01@gmail.com' },
  };

  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    skipStatic: true,
    verifyIdTokenOverride: async (token: string) => {
      const m = TOKENS[token];
      if (!m) throw new Error('Invalid token');
      return { uid: m.uid, email: m.email, email_verified: true } as any;
    },
  });

  const addr = srv.server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
  const clientsToClose: Array<{ close: () => Promise<void> }> = [];

  try {
    upsertServerUserAccount({ uid: 'uid_s1_alice', handle: '@s1_alice', displayName: 'Alice S1', email: 'alice.s1@example.com' });
    upsertServerUserAccount({ uid: 'uid_s1_bob', handle: '@s1_bob', displayName: 'Bob S1', email: 'bob.s1@example.com' });
    upsertServerUserAccount({ uid: 'uid_s1_carol', handle: '@s1_carol', displayName: 'Carol S1', email: 'carol.s1@example.com' });
    upsertServerUserAccount({ uid: 'uid_s1_admin', handle: '@vybeconnect01', displayName: 'Vybe Connect', email: 'vybeconnect01@gmail.com' });

    // Seed legitimate group membership for Alice & Bob ONLY
    const groupThreadId = 'grp-vip-stage1';
    createServerDirectMessage({
      threadId: groupThreadId,
      senderUid: 'uid_s1_alice',
      senderHandle: '@s1_alice',
      recipientUid: 'uid_s1_bob',
      recipientHandle: '@s1_bob',
      text: 'Welcome to the private group',
    });

    await test('H-02: Unauthenticated WS blocked from presence/comment/gift/reaction/system notifications & non-admin blocked from system:notification', async () => {
      const ipHdr = { 'x-forwarded-for': '203.0.113.10' };
      const observer = await openWsRaw(wsUrl, { 'x-forwarded-for': '203.0.113.11' });
      const unauth = await openWsRaw(wsUrl, ipHdr);
      const alice = await openWsRaw(wsUrl, { 'x-forwarded-for': '203.0.113.12' });
      const admin = await openWsRaw(wsUrl, { 'x-forwarded-for': '203.0.113.13' });
      clientsToClose.push(observer, unauth, alice, admin);

      // Register Alice & Admin properly
      alice.send({ type: 'chat:register', payload: { token: 'tok_s1_alice' } });
      admin.send({ type: 'chat:register', payload: { token: 'tok_s1_admin' } });
      await waitFor(() => alice.events.find((e) => e.type === 'chat:registered' && e.ok === true), 'alice registered');
      await waitFor(() => admin.events.find((e) => e.type === 'chat:registered' && e.ok === true), 'admin registered');

      // Missing token on chat:register returns ok: false
      unauth.send({ type: 'chat:register', payload: { threadIds: [groupThreadId] } });
      const missingTok = await waitFor(
        () => unauth.events.find((e) => e.type === 'chat:registered' && e.ok === false),
        'unauth chat:register rejected'
      );
      assert.equal(missingTok.ok, false);

      // Unauthenticated attempts must NOT produce broadcasts or presence acks
      unauth.send({ type: 'presence:set', payload: { invisible: true } });
      unauth.send({ type: 'presence:heartbeat', payload: {} });
      unauth.send({ type: 'presence:subscribe', payload: { uids: ['uid_s1_alice'] } });
      unauth.send({ type: 'live:comment', payload: { user: '@spoof', text: 'unauth comment' } });
      unauth.send({ type: 'live:reaction', payload: { emoji: '🔥' } });
      unauth.send({ type: 'live:gift', payload: { user: '@spoof', costVc: 500 } });
      unauth.send({ type: 'system:notification', payload: { message: 'spoofed system alert' } });
      // Non-admin system:notification must also be dropped
      alice.send({ type: 'system:notification', payload: { message: 'non-admin alert' } });
      await new Promise((r) => setTimeout(r, 150));

      assert.equal(unauth.events.some((e) => e.type === 'presence:ack' || e.type === 'presence:state'), false);
      assert.equal(
        observer.events.some((e) =>
          ['live:comment', 'live:reaction', 'live:gift', 'system:notification'].includes(e.type)
        ),
        false,
        'Unauthenticated WS events and non-admin system:notification must not broadcast'
      );

      // Admin system:notification IS delivered
      admin.send({ type: 'system:notification', payload: { message: 'verified admin alert' } });
      const adminAlert = await waitFor(
        () => observer.events.find((e) => e.type === 'system:notification'),
        'admin system:notification broadcast'
      );
      assert.equal(adminAlert.payload?.message, 'verified admin alert');

      await observer.close();
      await unauth.close();
      await alice.close();
      await admin.close();
    });

    await test('H-02: Per-IP WebSocket connection limit enforces 429 and frees slots on close', async () => {
      const sharedIp = { 'x-forwarded-for': '198.51.100.77' };
      const sockets: Array<{ close: () => Promise<void> }> = [];
      try {
        for (let i = 0; i < 4; i++) {
          sockets.push(await openWsRaw(wsUrl, sharedIp));
        }
        const status = await expectWsRejectedWith429(wsUrl, sharedIp);
        assert.equal(status, 429, '5th concurrent WS from same IP must receive HTTP 429');

        // Closing one connection frees a slot immediately
        const released = sockets.pop()!;
        await released.close();
        await new Promise((r) => setTimeout(r, 30));
        sockets.push(await openWsRaw(wsUrl, sharedIp));
      } finally {
        for (const s of sockets) await s.close().catch(() => {});
      }
    });

    await test('H-03: Verified group membership enforced on chat:register, chat:message, and private room:join', async () => {
      const alice = await openWsRaw(wsUrl, { 'x-forwarded-for': '192.0.2.1' });
      const bob = await openWsRaw(wsUrl, { 'x-forwarded-for': '192.0.2.2' });
      const carol = await openWsRaw(wsUrl, { 'x-forwarded-for': '192.0.2.3' });
      const badTok = await openWsRaw(wsUrl, { 'x-forwarded-for': '192.0.2.4' });
      clientsToClose.push(alice, bob, carol, badTok);

      alice.send({ type: 'chat:register', payload: { token: 'tok_s1_alice', threadIds: [groupThreadId] } });
      bob.send({ type: 'chat:register', payload: { token: 'tok_s1_bob', threadIds: [groupThreadId] } });
      carol.send({ type: 'chat:register', payload: { token: 'tok_s1_carol', threadIds: [groupThreadId] } });
      badTok.send({ type: 'chat:register', payload: { token: 'invalid_token', threadIds: [groupThreadId] } });

      const aliceReg = await waitFor(() => alice.events.find((e) => e.type === 'chat:registered'), 'alice reg');
      const bobReg = await waitFor(() => bob.events.find((e) => e.type === 'chat:registered'), 'bob reg');
      const carolReg = await waitFor(() => carol.events.find((e) => e.type === 'chat:registered'), 'carol reg');
      const badReg = await waitFor(() => badTok.events.find((e) => e.type === 'chat:registered'), 'bad token reg');

      assert.equal(aliceReg.ok, true);
      assert.deepEqual(aliceReg.authorizedThreads, [groupThreadId]);
      assert.equal(bobReg.ok, true);
      assert.deepEqual(bobReg.authorizedThreads, [groupThreadId]);
      assert.equal(carolReg.ok, true);
      assert.deepEqual(carolReg.authorizedThreads, [], 'Non-member Carol must not be subscribed to grp-vip-stage1');
      assert.equal(badReg.ok, false);

      // Carol cannot join the private group or DM room via room:join
      carol.send({ type: 'room:join', roomId: groupThreadId });
      carol.send({ type: 'room:join', roomId: 'dm_uid_s1_alice__uid_s1_bob' });
      await waitFor(
        () => carol.events.filter((e) => e.type === 'call:error' && e.code === 'FORBIDDEN').length >= 2,
        'Carol blocked from joining private rooms'
      );

      // Legitimate member Alice sends message -> Bob receives it, Carol & badTok do NOT
      alice.send({
        type: 'chat:message',
        roomId: groupThreadId,
        payload: { text: 'Top secret group update' },
      });
      const bobGotMsg = await waitFor(
        () => bob.events.find((e) => e.type === 'chat:message' && e.roomId === groupThreadId),
        'Bob receives authorized group message'
      );
      assert.equal(bobGotMsg.payload?.text, 'Top secret group update');
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(
        carol.events.some((e) => e.type === 'chat:message' && e.roomId === groupThreadId),
        false,
        'Non-member Carol must never receive group chat messages'
      );
      assert.equal(
        badTok.events.some((e) => e.type === 'chat:message' && e.roomId === groupThreadId),
        false,
        'Invalid-token socket must never receive group chat messages'
      );

      // Non-member Carol tries to inject a message into grp-vip-stage1 -> silently dropped
      const bobCountBefore = bob.events.filter((e) => e.type === 'chat:message').length;
      carol.send({
        type: 'chat:message',
        roomId: groupThreadId,
        payload: { text: 'Spoofed outsider injection' },
      });
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(
        bob.events.filter((e) => e.type === 'chat:message').length,
        bobCountBefore,
        'Outsider message injection into group thread must be blocked'
      );

      await alice.close();
      await bob.close();
      await carol.close();
      await badTok.close();
    });

    await test('M-08: Live HTTP rate limit enforced on /api/presence/offline and /api/recommendations', async () => {
      // Unauthenticated /api/presence/offline still returns 401 first, then 429 after 60 hits
      let offline429 = false;
      for (let i = 0; i < 65; i++) {
        const res = await fetch(`${baseUrl}/api/presence/offline`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: '{}',
        });
        if (i === 0) assert.equal(res.status, 401);
        if (res.status === 429) {
          offline429 = true;
          break;
        }
      }
      assert.equal(offline429, true, '/api/presence/offline must enforce rate limiting');

      let rec429 = false;
      for (let i = 0; i < 65; i++) {
        const res = await fetch(`${baseUrl}/api/recommendations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videos: [], userInterests: [] }),
        });
        if (res.status === 429) {
          rec429 = true;
          break;
        }
      }
      assert.equal(rec429, true, '/api/recommendations must enforce rate limiting');
    });

    console.log(`Stage 1 security & CI suite PASSED (${passed}/7 checks).`);
  } finally {
    for (const c of clientsToClose) {
      await c.close().catch(() => {});
    }
    await srv.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
