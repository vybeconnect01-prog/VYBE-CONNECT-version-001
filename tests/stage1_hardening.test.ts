import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import WebSocket from 'ws';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-stage1-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'stage1.test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';
process.env.ADMIN_STEP_UP_SECRET = 'test-step-up-secret-stage1';

async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  console.log(`PASS ${name}`);
}

function loadServiceWorkerHarness(origin = 'https://vybe-connect.example') {
  const swPath = path.resolve(process.cwd(), 'public/firebase-messaging-sw.js');
  const code = fs.readFileSync(swPath, 'utf8');
  const listeners = new Map<string, (event: any) => void>();
  const shownNotifications: Array<{ title: string; options: any }> = [];
  const openedWindows: string[] = [];

  let mockClients: Array<{
    url: string;
    messages: any[];
    focused: boolean;
    focus: () => Promise<void>;
    postMessage: (msg: any) => void;
  }> = [];

  const sandbox: Record<string, any> = {
    console,
    Date,
    Set,
    Map,
    URLSearchParams,
    decodeURIComponent,
    encodeURIComponent,
    globalThis: null,
    self: {
      location: { origin },
      addEventListener: (type: string, handler: (event: any) => void) => {
        listeners.set(type, handler);
      },
      registration: {
        showNotification: async (title: string, options: any) => {
          shownNotifications.push({ title, options });
        },
      },
      clients: {
        matchAll: async () => mockClients,
        openWindow: async (url: string) => {
          openedWindows.push(url);
          return null;
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'firebase-messaging-sw.js' });

  return {
    resolve: sandbox.__vybeResolveNotificationTarget as (data: any) => {
      url: string;
      deepLink: string;
      threadId: string;
      postId: string;
      profileHandle: string;
    },
    shownNotifications,
    openedWindows,
    setClients: (next: typeof mockClients) => {
      mockClients = next;
    },
    dispatchPush: async (payload: any) => {
      const handler = listeners.get('push');
      assert.ok(handler, 'push listener must be registered');
      let waitPromise: Promise<any> = Promise.resolve();
      handler({
        data: {
          json: () => payload,
          text: () => JSON.stringify(payload),
        },
        waitUntil: (p: Promise<any>) => {
          waitPromise = p;
        },
      });
      await waitPromise;
    },
    dispatchClick: async (data: any) => {
      const handler = listeners.get('notificationclick');
      assert.ok(handler, 'notificationclick listener must be registered');
      let closed = false;
      let waitPromise: Promise<any> = Promise.resolve();
      handler({
        notification: {
          data,
          close: () => {
            closed = true;
          },
        },
        waitUntil: (p: Promise<any>) => {
          waitPromise = p;
        },
      });
      await waitPromise;
      assert.equal(closed, true, 'notification should be closed on click');
    },
  };
}

async function run() {
  const { startServer } = await import('../server');
  const { closeSqlDb, getSqlDb } = await import('../server/sqlDb');
  const {
    DEFAULT_ECONOMY_CONFIG,
    MAX_WITHDRAWAL_KES,
    MIN_WITHDRAWAL_KES,
  } = await import('../src/data/giftCatalogue');
  const { parseVybeRoute } = await import('../src/lib/router');
  const {
    adminReviewCreatorKyc,
    createCreatorWithdrawalRequest,
    ensureServerWallet,
    getWithdrawalPolicyBounds,
    submitCreatorKycVerification,
    updateEconomyConfig,
    upsertServerUserAccount,
  } = await import('../server/store');

  const TOKENS: Record<string, { uid: string; email: string }> = {
    tok_creator_min: { uid: 'uid_s1_min', email: 's1min@example.com' },
    tok_creator_api: { uid: 'uid_s1_api', email: 's1api@example.com' },
  };

  const serverRef: { current: Awaited<ReturnType<typeof startServer>> | null } = {
    current: null,
  };

  try {
    await test('1. Stray malformed root directory is removed', () => {
      const strayPath = path.resolve(
        process.cwd(),
        'APP_ENV=staging NODE_ENV=production VYBE_DB_PATH=.vybe-data'
      );
      assert.equal(fs.existsSync(strayPath), false, 'Malformed stray directory must not exist');
    });

    await test('2. Withdrawal policy constants, config clamping, and Firestore rules match KES 500–500,000', () => {
      assert.equal(MIN_WITHDRAWAL_KES, 500);
      assert.equal(MAX_WITHDRAWAL_KES, 500_000);
      assert.equal(DEFAULT_ECONOMY_CONFIG.minWithdrawalKes, 500);
      assert.equal(DEFAULT_ECONOMY_CONFIG.maxWithdrawalKes, 500_000);

      // Even stale lower/higher config values are strictly clamped
      const clampedFromStale = getWithdrawalPolicyBounds({
        ...DEFAULT_ECONOMY_CONFIG,
        minWithdrawalKes: 100,
        maxWithdrawalKes: 1_950_000,
      });
      assert.equal(clampedFromStale.minKes, 500);
      assert.equal(clampedFromStale.maxKes, 500_000);

      // Admin updateEconomyConfig cannot bypass KES 500–500,000 bounds
      const updated = updateEconomyConfig({
        minWithdrawalKes: 50,
        maxWithdrawalKes: 9_999_999,
      });
      assert.equal(updated.minWithdrawalKes, 500);
      assert.equal(updated.maxWithdrawalKes, 500_000);

      // Verify firestore.rules enforces exact same bounds
      const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
      assert.match(
        rules,
        /data\.amountKes\s+is\s+number\s*&&\s*data\.amountKes\s*>=\s*500\s*&&\s*data\.amountKes\s*<=\s*500000/,
        'firestore.rules must enforce KES 500–500,000 withdrawal range'
      );
    });

    await test('3. Creator withdrawal boundary tests (below-min, valid min, max, above-max, invalid)', () => {
      const setupVerifiedCreator = (uid: string, handle: string, balanceKes: number) => {
        upsertServerUserAccount({
          uid,
          handle,
          displayName: `Creator ${uid}`,
          email: `${uid}@example.com`,
          ageVerified: true,
        });
        ensureServerWallet(uid, handle);
        getSqlDb()
          .prepare(
            `UPDATE wallets
             SET total_earnings_kes = ?, available_earnings_kes = ?, pending_earnings_kes = 0, withdrawn_kes = 0
             WHERE uid = ?`
          )
          .run(balanceKes, balanceKes, uid);
        submitCreatorKycVerification({
          uid,
          legalName: `Legal ${uid}`,
          idNumber: '22334455',
          phone: '254712345678',
          country: 'Kenya',
          ageVerifiedConfirmed: true,
        });
        adminReviewCreatorKyc({ uid, status: 'verified' });
      };

      setupVerifiedCreator('uid_s1_min', '@s1_min', 600_000);
      setupVerifiedCreator('uid_s1_max', '@s1_max', 600_000);
      setupVerifiedCreator('uid_s1_api', '@s1_api', 600_000);

      // Invalid & below-minimum values rejected
      for (const badAmount of [0, -500, Number.NaN, 100, 499, 499.99, 500_000.01, 500_001, 2_000_000]) {
        const res = createCreatorWithdrawalRequest({
          uid: 'uid_s1_min',
          handle: '@s1_min',
          amountKes: badAmount,
          channel: 'mpesa',
          destination: '254712345678',
          clientRequestId: `s1_bad_${String(badAmount)}`,
          ageVerifiedConfirmed: true,
        });
        assert.equal(res.ok, false, `Expected amountKes=${badAmount} to be rejected`);
        assert.equal(res.statusCode, 400);
      }

      // Exact minimum KES 500 accepted
      const minOk = createCreatorWithdrawalRequest({
        uid: 'uid_s1_min',
        handle: '@s1_min',
        amountKes: 500,
        channel: 'mpesa',
        destination: '254712345678',
        clientRequestId: 's1_exact_min',
        ageVerifiedConfirmed: true,
      });
      assert.equal(minOk.ok, true);
      assert.equal(minOk.receipt?.amountKes, 500);
      assert.equal(minOk.wallet?.availableEarningsKes, 599_500);

      // Exact maximum KES 500,000 accepted (enters under_review due to high-value review threshold)
      const maxOk = createCreatorWithdrawalRequest({
        uid: 'uid_s1_max',
        handle: '@s1_max',
        amountKes: 500_000,
        channel: 'bank',
        destination: '0110099887766',
        channelDetails: { bankCode: '01', bankName: 'KCB', accountName: 'Legal uid_s1_max' },
        clientRequestId: 's1_exact_max',
        ageVerifiedConfirmed: true,
      });
      assert.equal(maxOk.ok, true);
      assert.equal(maxOk.receipt?.amountKes, 500_000);
      assert.equal(maxOk.receipt?.status, 'under_review');
      assert.equal(maxOk.wallet?.availableEarningsKes, 100_000);
    });

    await test('4. Direct API withdrawal bypass attempts blocked on POST /api/payouts/withdraw', async () => {
      const started = await startServer({
        port: 0,
        host: '127.0.0.1',
        skipStatic: true,
        verifyIdTokenOverride: async (token: string) => {
          const match = TOKENS[token];
          if (!match) throw new Error('Invalid token');
          return { uid: match.uid, email: match.email, email_verified: true } as any;
        },
      });
      serverRef.current = started;
      const addr = started.server.address();
      assert(addr && typeof addr === 'object');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const postWithdraw = async (body: Record<string, unknown>) => {
        const res = await fetch(`${baseUrl}/api/payouts/withdraw`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok_creator_api',
          },
          body: JSON.stringify(body),
        });
        const json = await res.json().catch(() => ({}));
        return { status: res.status, body: json };
      };

      const badPayloads = [
        { amountKes: 499, channel: 'mpesa', destination: '254712345678' },
        { amountKes: 500_001, channel: 'mpesa', destination: '254712345678' },
        { amountKes: -1000, channel: 'mpesa', destination: '254712345678' },
        { amountKes: 0, channel: 'mpesa', destination: '254712345678' },
        { amountKes: 'not-a-number', channel: 'mpesa', destination: '254712345678' },
        { amountUsd: 1, channel: 'mpesa', destination: '254712345678' },
        { amountUsd: 5000, channel: 'mpesa', destination: '254712345678' },
      ];
      for (const payload of badPayloads) {
        const res = await postWithdraw(payload);
        assert.equal(res.status, 400, `Expected HTTP 400 for payload ${JSON.stringify(payload)}`);
      }

      // Valid exact KES 500 request succeeds via API
      const okRes = await postWithdraw({
        amountKes: 500,
        channel: 'mpesa',
        destination: '254712345678',
        clientRequestId: 's1_api_valid_500',
      });
      assert.ok(okRes.status === 200 || okRes.status === 201, `Expected 200/201, got ${okRes.status}`);
      assert.equal(okRes.body.receipt?.amountKes, 500);
    });

    await test('5. firestore.indexes.json contains valid composite indexes including notifications', () => {
      const raw = fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8');
      const parsed = JSON.parse(raw) as {
        indexes: Array<{
          collectionGroup: string;
          queryScope: string;
          fields: Array<{ fieldPath: string; order: string }>;
        }>;
      };
      assert.ok(Array.isArray(parsed.indexes) && parsed.indexes.length >= 4);

      const hasIndex = (
        group: string,
        expectedFields: Array<[string, string]>,
        scope = 'COLLECTION'
      ) =>
        parsed.indexes.some(
          (idx) =>
            idx.collectionGroup === group &&
            idx.queryScope === scope &&
            idx.fields.length === expectedFields.length &&
            idx.fields.every((f, i) => f.fieldPath === expectedFields[i][0] && f.order === expectedFields[i][1])
        );

      assert.ok(hasIndex('users', [['accountStatus', 'ASCENDING'], ['username', 'ASCENDING']]));
      assert.ok(hasIndex('messages', [['senderUid', 'ASCENDING'], ['threadId', 'ASCENDING']]));
      assert.ok(hasIndex('transactions', [['uid', 'ASCENDING'], ['reference', 'ASCENDING']]));
      assert.ok(hasIndex('notifications', [['uid', 'ASCENDING'], ['createdAt', 'DESCENDING']]));
    });

    await test('6. Push service worker validates deep links and blocks unsafe external redirects', async () => {
      const sw = loadServiceWorkerHarness('https://vybe-connect.example');

      // Valid structured deep links
      assert.equal(sw.resolve({ deepLink: 'thread:dm_alice_bob' }).url, '/inbox/dm_alice_bob');
      assert.equal(sw.resolve({ threadId: 'dm_123' }).url, '/inbox/dm_123');
      assert.equal(sw.resolve({ deepLink: 'inbox' }).url, '/inbox');
      assert.equal(sw.resolve({ deepLink: 'profile:@vybe_star' }).url, '/creator/vybe_star');
      assert.equal(sw.resolve({ deepLink: 'profile' }).url, '/profile');
      assert.equal(sw.resolve({ deepLink: 'post:post_abc_123' }).url, '/discover?post=post_abc_123');
      assert.equal(sw.resolve({ deepLink: 'wallet' }).url, '/wallet');
      assert.equal(sw.resolve({ deepLink: 'settings' }).url, '/settings');

      // Unsafe external / injection attempts fall back strictly to /inbox
      const unsafeInputs = [
        { deepLink: 'https://evil.example/phish' },
        { deepLink: 'http://evil.example' },
        { deepLink: '//evil.example/phish' },
        { deepLink: 'javascript:alert(1)' },
        { deepLink: 'data:text/html,<script>alert(1)</script>' },
        { url: 'https://evil.example/steal' },
        { url: '//evil.example/x' },
        { url: '/inbox/abc\r\nSet-Cookie:evil=1' },
        { url: '\\evil.example\\share' },
        { deepLink: '/unknown/external/../../etc/passwd' },
      ];
      for (const bad of unsafeInputs) {
        assert.equal(
          sw.resolve(bad).url,
          '/inbox',
          `Unsafe notification target must fall back to /inbox: ${JSON.stringify(bad)}`
        );
      }

      // Push event stores sanitized deep-link data
      await sw.dispatchPush({
        notification: { title: 'New Follower', body: '@vybe_star followed you' },
        data: { deepLink: 'profile:@vybe_star', notificationId: 'n_1' },
      });
      assert.equal(sw.shownNotifications.length, 1);
      assert.equal(sw.shownNotifications[0].options.data.url, '/creator/vybe_star');

      // Duplicate push tag is deduplicated
      await sw.dispatchPush({
        notification: { title: 'New Follower', body: '@vybe_star followed you' },
        data: { deepLink: 'profile:@vybe_star', notificationId: 'n_1' },
      });
      assert.equal(sw.shownNotifications.length, 1);

      // Click with existing same-origin client posts vybe-open-notification & focuses it
      const sameOriginClient = {
        url: 'https://vybe-connect.example/home',
        messages: [] as any[],
        focused: false,
        focus: async () => {
          sameOriginClient.focused = true;
        },
        postMessage: (msg: any) => {
          sameOriginClient.messages.push(msg);
        },
      };
      sw.setClients([sameOriginClient]);
      await sw.dispatchClick({ deepLink: 'wallet' });
      assert.equal(sameOriginClient.focused, true);
      assert.equal(sameOriginClient.messages[0].type, 'vybe-open-notification');
      assert.equal(sameOriginClient.messages[0].deepLink, 'wallet');
      assert.equal(sameOriginClient.messages[0].url, '/wallet');

      // Click ignores cross-origin client and calls openWindow with validated relative URL
      const crossOriginClient = {
        url: 'https://evil.example/',
        messages: [] as any[],
        focused: false,
        focus: async () => {
          crossOriginClient.focused = true;
        },
        postMessage: (msg: any) => {
          crossOriginClient.messages.push(msg);
        },
      };
      sw.setClients([crossOriginClient]);
      await sw.dispatchClick({ deepLink: 'post:post_99', url: 'https://evil.example' });
      assert.equal(crossOriginClient.focused, false);
      assert.equal(crossOriginClient.messages.length, 0);
      assert.equal(sw.openedWindows[0], '/discover?post=post_99');

      // Client router parses ?post= on /discover cold start
      const parsed = parseVybeRoute('/discover', '?post=post_99');
      assert.equal(parsed.section, 'discover');
      assert.equal(parsed.postId, 'post_99');
    });

    await test('7. Graceful server shutdown closes WebSocket cleanly, stops HTTP, closes SQLite, and is idempotent', async () => {
      const srv = serverRef.current;
      assert.ok(srv, 'server instance should be running from test 4');
      const addr = srv.server.address();
      assert(addr && typeof addr === 'object');
      const port = addr.port;

      // Connect a WebSocket client and capture its close code
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });
      const wsClosePromise = new Promise<number>((resolve) => {
        ws.once('close', (code) => resolve(code));
      });

      // Double-close concurrently must succeed cleanly and be idempotent
      await Promise.all([srv.close(), srv.close()]);
      const closeCode = await wsClosePromise;
      assert.equal(closeCode, 1001, 'WebSocket should receive 1001 Going Away on shutdown');
      assert.equal(srv.server.listening, false, 'HTTP server must stop listening');

      // SQLite handle was already closed during srv.close()
      assert.equal(closeSqlDb().closed, false, 'SQLite should already be closed by graceful shutdown');

      // Confirm new HTTP requests are rejected after shutdown
      await assert.rejects(() => fetch(`http://127.0.0.1:${port}/api/health`));

      // Confirm server.ts wires process signal & fatal handlers when auto-starting
      const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
      assert.match(serverSrc, /process\.once\('SIGTERM'/);
      assert.match(serverSrc, /process\.once\('SIGINT'/);
      assert.match(serverSrc, /process\.once\('unhandledRejection'/);
      assert.match(serverSrc, /process\.once\('uncaughtException'/);
    });

    console.log('\nStage 1 hardening suite PASSED (7/7 checks).');
  } finally {
    if (serverRef.current) {
      await serverRef.current.close();
    }
    closeSqlDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('Stage 1 hardening suite FAILED:', err);
  process.exit(1);
});
