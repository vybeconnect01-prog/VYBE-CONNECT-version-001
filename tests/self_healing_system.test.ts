import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DecodedIdToken } from 'firebase-admin/auth';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-self-healing-test-'));
process.env.NODE_ENV = 'test';
process.env.VYBE_NO_AUTO_START = '1';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-self-healing.sqlite');
process.env.VYBE_ENCRYPTION_KEY = 'vybe-test-self-healing-key-do-not-use-prod-2026!';
process.env.VYBE_BACKUP_KEY = 'vybe-test-self-healing-backup-do-not-use-prod-2026!';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function runTests() {
  const {
    redactSensitiveData,
    recordDiagnosticEvent,
    markDiagnosticIssueResolved,
    buildDiagnosticReport,
    retryWithBackoff,
    isCircuitOpen,
    resetCircuitBreaker,
    fetchWithSelfHealing,
    createWsReconnectController,
    refreshFirebaseSessionSafely,
    registerSafeCleanupHook,
    runSafeSelfRepair,
    resetSelfHealingForTest,
  } = await import('../src/lib/selfHealing');

  const { resetSqlDbForTest, getSqlDb } = await import('../server/sqlDb');
  const { upsertServerUserAccount, recordWalletLedgerEntry } = await import('../server/store');
  const { startServer } = await import('../server');

  resetSqlDbForTest();
  resetSelfHealingForTest();

  let passed = 0;
  async function test(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    await test('1. Secret redaction scrubs Bearer tokens, JWTs, passwords, payment keys, cards, and emails', () => {
      const sample =
        'Auth failed Authorization: Bearer abc.def.ghi token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U password=superSecret! sk_live_1234567890abcdef 4111 2222 3333 4444 alice@example.com';
      const cleaned = redactSensitiveData(sample);
      assert.ok(!cleaned.includes('superSecret'), 'password must be scrubbed');
      assert.ok(!cleaned.includes('abc.def.ghi'), 'Bearer token must be scrubbed');
      assert.ok(!cleaned.includes('sk_live_1234567890abcdef'), 'Stripe/payment key must be scrubbed');
      assert.ok(!cleaned.includes('4111 2222 3333 4444'), 'Card number must be scrubbed');
      assert.ok(!cleaned.includes('alice@example.com'), 'Email PII must be scrubbed');
      assert.ok(!cleaned.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'), 'JWT must be scrubbed');
    });

    await test('2. Error grouping, regression detection, and local recommended fixes', () => {
      resetSelfHealingForTest();
      const first = recordDiagnosticEvent({
        category: 'video_playback',
        severity: 'error',
        component: 'FeedVideoPlayer',
        message: 'Failed loading chunk 42',
        recoveryStatus: 'detected',
        reportToServer: false,
      });
      const second = recordDiagnosticEvent({
        category: 'video_playback',
        severity: 'error',
        component: 'FeedVideoPlayer',
        message: 'Failed loading chunk 99',
        recoveryStatus: 'detected',
        reportToServer: false,
      });
      assert.equal(first.fingerprint, second.fingerprint, 'Dynamic numbers should group into one fingerprint');
      assert.equal(second.occurrenceCount, 2);
      assert.ok(second.recommendedFix.length > 20, 'Must include local permanent fix guidance');

      assert.equal(markDiagnosticIssueResolved(first.fingerprint), true);
      const regressed = recordDiagnosticEvent({
        category: 'video_playback',
        severity: 'error',
        component: 'FeedVideoPlayer',
        message: 'Failed loading chunk 123',
        recoveryStatus: 'detected',
        reportToServer: false,
      });
      assert.equal(regressed.status, 'regressed', 'Resolved issue recurring must be marked regressed');

      const report = buildDiagnosticReport();
      assert.equal(report.regressedIssues, 1);
      assert.equal(report.overallStatus, 'attention');
    });

    await test('3. retryWithBackoff recovers transient errors and circuit breaker halts retry loops', async () => {
      resetSelfHealingForTest();
      let tries = 0;
      const recoveredValue = await retryWithBackoff(
        async () => {
          tries += 1;
          if (tries < 3) throw new Error('temporary hiccup');
          return 'ok';
        },
        { key: 'temp-op', maxRetries: 2, baseDelayMs: 20, maxDelayMs: 40 }
      );
      assert.equal(recoveredValue, 'ok');
      assert.equal(tries, 3);

      // Force circuit breaker open after 4 consecutive exhausted failures
      for (let i = 0; i < 4; i++) {
        await assert.rejects(() =>
          retryWithBackoff(
            async () => {
              throw new Error('persistent failure');
            },
            { key: 'loop-guard', maxRetries: 0, baseDelayMs: 20, maxDelayMs: 40 }
          )
        );
      }
      assert.equal(isCircuitOpen('loop-guard'), true, 'Circuit breaker must open after threshold');
      await assert.rejects(
        () =>
          retryWithBackoff(async () => 'should-not-run', {
            key: 'loop-guard',
            maxRetries: 2,
            baseDelayMs: 20,
          }),
        /Recovery paused temporarily/
      );
      resetCircuitBreaker('loop-guard');
      assert.equal(isCircuitOpen('loop-guard'), false);
    });

    await test('4. fetchWithSelfHealing never auto-retries non-GET financial/payment/wallet/gift mutations', async () => {
      resetSelfHealingForTest();
      const origFetch = globalThis.fetch;
      let postAttempts = 0;
      globalThis.fetch = (async () => {
        postAttempts += 1;
        return new Response('Service Unavailable', { status: 503 });
      }) as typeof fetch;
      try {
        const res = await fetchWithSelfHealing('/api/payments/checkout', {
          method: 'POST',
          body: JSON.stringify({ amount: 100 }),
        });
        assert.equal(res.status, 503);
        assert.equal(postAttempts, 1, 'Financial POST must execute strictly once');

        let giftAttempts = 0;
        globalThis.fetch = (async () => {
          giftAttempts += 1;
          return new Response('Service Unavailable', { status: 503 });
        }) as typeof fetch;
        await fetchWithSelfHealing('/api/gifts/send', { method: 'POST', body: '{}' });
        assert.equal(giftAttempts, 1, 'Gift mutation must execute strictly once');
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    await test('5. WebSocket reconnect controller uses bounded exponential backoff, reset, and cap', () => {
      resetSelfHealingForTest();
      const ctrl = createWsReconnectController({
        baseDelayMs: 1000,
        maxDelayMs: 4000,
        maxConsecutiveFailures: 3,
      });
      const d1 = ctrl.nextDelayMs();
      const d2 = ctrl.nextDelayMs();
      const d3 = ctrl.nextDelayMs();
      const d4 = ctrl.nextDelayMs();
      assert.ok(d1 !== null && d1 >= 1000 && d1 <= 1200);
      assert.ok(d2 !== null && d2 >= 2000 && d2 <= 2400);
      assert.ok(d3 !== null && d3 >= 4000 && d3 <= 4800);
      assert.equal(d4, null, 'Controller must stop reconnecting at cap to avoid storms');

      ctrl.onConnected();
      assert.equal(ctrl.getAttempts(), 0, 'Reconnect counter resets cleanly on open');
      const dAfterReset = ctrl.nextDelayMs();
      assert.ok(dAfterReset !== null && dAfterReset >= 1000 && dAfterReset <= 1200);
    });

    await test('6. refreshFirebaseSessionSafely deduplicates concurrent calls and enforces cooldown', async () => {
      resetSelfHealingForTest();
      let forcedCalls = 0;
      let cachedCalls = 0;
      const fakeUser = {
        getIdToken: async (force?: boolean) => {
          if (force) {
            forcedCalls += 1;
            await new Promise((r) => setTimeout(r, 25));
            return 'fresh-token-1';
          }
          cachedCalls += 1;
          return 'cached-token-1';
        },
      };
      const [t1, t2, t3] = await Promise.all([
        refreshFirebaseSessionSafely(fakeUser),
        refreshFirebaseSessionSafely(fakeUser),
        refreshFirebaseSessionSafely(fakeUser),
      ]);
      assert.equal(forcedCalls, 1, 'Concurrent refreshes must share one single-flight call');
      assert.equal(t1, 'fresh-token-1');
      assert.equal(t2, 'fresh-token-1');
      assert.equal(t3, 'fresh-token-1');

      const cooled = await refreshFirebaseSessionSafely(fakeUser);
      assert.equal(cooled, 'cached-token-1');
      assert.equal(forcedCalls, 1, 'Immediate follow-up must respect cooldown');
      assert.equal(cachedCalls, 1);
    });

    await test('7. runSafeSelfRepair executes cleanup hooks and resets circuit breakers cleanly', () => {
      resetSelfHealingForTest();
      let cleaned = 0;
      const unregister = registerSafeCleanupHook(() => {
        cleaned += 1;
      });
      const result = runSafeSelfRepair();
      assert.equal(result.clearedCaches, true);
      assert.equal(result.resetCircuitBreakers, true);
      assert.equal(result.cleanupHooksRun, 1);
      assert.equal(cleaned, 1);
      unregister();
      assert.equal(runSafeSelfRepair().cleanupHooksRun, 0);
    });

    await test('8. Client wiring checks preserve ErrorBoundary recovery, WS controller, video diagnostics, and admin panel', () => {
      const boundarySrc = read('src/components/ErrorBoundary.tsx');
      assert.ok(boundarySrc.includes('Try Recover'), 'ErrorBoundary must offer Try Recover');
      assert.ok(boundarySrc.includes('MAX_BOUNDARY_RECOVERIES'), 'ErrorBoundary must cap recovery loops');
      assert.ok(boundarySrc.includes('recordDiagnosticEvent'), 'ErrorBoundary must record crashes');

      const fsErrSrc = read('src/lib/firestoreError.ts');
      assert.ok(fsErrSrc.includes('recordDiagnosticEvent'), 'firestoreError must record redacted errors');

      const appSrc = read('src/App.tsx');
      assert.ok(appSrc.includes('createWsReconnectController'), 'App.tsx must use exponential WS reconnect controller');
      assert.ok(appSrc.includes('startSelfHealingMonitors'), 'App.tsx must start global self-healing monitors');

      const feedSrc = read('src/components/FeedView.tsx');
      assert.ok(feedSrc.includes('recordDiagnosticEvent'), 'FeedView must record video playback recovery events');

      const adminSrc = read('src/components/LegalSupportAdminViews.tsx');
      assert.ok(adminSrc.includes("id: 'health' as const, label: 'System Health'"), 'Admin dashboard must expose System Health tab');
      assert.ok(adminSrc.includes('<AdminSystemHealthPanel'), 'Admin dashboard must mount AdminSystemHealthPanel');
    });

    await test('9. HTTP endpoints enforce auth/admin RBAC, scrub secrets, detect regressions, and leave financial data untouched', async () => {
      // Seed protected user & wallet balance BEFORE diagnostics maintenance
      upsertServerUserAccount({
        uid: 'uid_protected_creator',
        handle: '@protected_creator',
        displayName: 'Protected Creator',
        email: 'creator@example.com',
      });
      const seedDb = getSqlDb();
      const nowIso = new Date().toISOString();
      seedDb
        .prepare(
          `INSERT OR REPLACE INTO wallets (uid, handle, purchased_coins, total_earnings_kes, available_earnings_kes, daily_reset_key, monthly_reset_key, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'uid_protected_creator',
          '@protected_creator',
          500,
          1250,
          1250,
          nowIso.slice(0, 10),
          nowIso.slice(0, 7),
          nowIso
        );
      recordWalletLedgerEntry({
        uid: 'uid_protected_creator',
        walletBucket: 'creator_earnings',
        entryType: 'gift_received',
        deltaAmount: 1250,
        balanceAfter: 1250,
        reference: 'ref_protected_1',
        idempotencyKey: 'idem_protected_1',
      });

      const tokens: Record<string, DecodedIdToken> = {
        'user-token': {
          uid: 'uid_regular_user',
          email: 'user@example.com',
          email_verified: true,
        } as DecodedIdToken,
        'admin-unverified-token': {
          uid: 'uid_admin_unverified',
          email: 'vybeconnect01@gmail.com',
          email_verified: false,
        } as DecodedIdToken,
        'admin-token': {
          uid: 'uid_admin_verified',
          email: 'vybeconnect01@gmail.com',
          email_verified: true,
        } as DecodedIdToken,
      };

      const handle = await startServer({
        port: 0,
        skipStatic: true,
        verifyIdTokenOverride: async (token: string) => {
          const match = tokens[token];
          if (!match) throw new Error('Invalid token');
          return match;
        },
      });

      try {
        const addr = handle.server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        const base = `http://127.0.0.1:${port}`;

        // Invalid report payload rejected with 400
        const badRes = await fetch(`${base}/api/diagnostics/report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notIssues: true }),
        });
        assert.equal(badRes.status, 400);

        // Client report intake scrubs secrets
        const fp = 'api::testcomp::token_leak_check';
        const ingestRes = await fetch(`${base}/api/diagnostics/report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'client',
            issues: [
              {
                fingerprint: fp,
                category: 'api',
                severity: 'error',
                component: 'TestComp',
                message: 'Failed with Bearer superSecretToken123 password=myPass! alice@example.com',
                occurrenceCount: 2,
                recoveryAttempts: 1,
                recoverySuccesses: 0,
                recoveryFailures: 1,
                status: 'open',
                lastRecoveryAction: 'retry_exhausted',
              },
            ],
          }),
        });
        assert.equal(ingestRes.status, 202);
        const ingestBody = (await ingestRes.json()) as { ok: boolean; accepted: number };
        assert.equal(ingestBody.accepted, 1);

        // Admin routes reject unauthenticated (401), regular user (403), unverified admin email (403)
        const unauthRes = await fetch(`${base}/api/admin/diagnostics/overview`);
        assert.equal(unauthRes.status, 401);

        const userRes = await fetch(`${base}/api/admin/diagnostics/overview`, {
          headers: { Authorization: 'Bearer user-token' },
        });
        assert.equal(userRes.status, 403);

        const unverifiedAdminRes = await fetch(`${base}/api/admin/diagnostics/overview`, {
          headers: { Authorization: 'Bearer admin-unverified-token' },
        });
        assert.equal(unverifiedAdminRes.status, 403);

        const userRepairRes = await fetch(`${base}/api/admin/diagnostics/safe-repair`, {
          method: 'POST',
          headers: { Authorization: 'Bearer user-token' },
        });
        assert.equal(userRepairRes.status, 403);

        const userResolveRes = await fetch(
          `${base}/api/admin/diagnostics/issues/${encodeURIComponent(fp)}/resolve`,
          {
            method: 'POST',
            headers: { Authorization: 'Bearer user-token' },
          }
        );
        assert.equal(userResolveRes.status, 403);

        // Verified admin receives overview with scrubbed message and protection policy
        const adminRes = await fetch(`${base}/api/admin/diagnostics/overview`, {
          headers: { Authorization: 'Bearer admin-token' },
        });
        assert.equal(adminRes.status, 200);
        const overview = (await adminRes.json()) as {
          overallStatus: string;
          services: Array<{ id: string; status: string }>;
          issues: Array<{ fingerprint: string; message: string; status: string }>;
          protectionPolicy: { autoSourceCodeEdits: boolean; autoFinancialDataEdits: boolean };
        };
        assert.equal(overview.services.length, 6);
        assert.equal(overview.protectionPolicy.autoSourceCodeEdits, false);
        assert.equal(overview.protectionPolicy.autoFinancialDataEdits, false);
        const saved = overview.issues.find((i) => i.fingerprint === fp);
        assert.ok(saved, 'Ingested issue must appear in admin overview');
        assert.ok(!saved.message.includes('superSecretToken123'), 'Server must scrub Bearer token');
        assert.ok(!saved.message.includes('myPass!'), 'Server must scrub password');
        assert.ok(!saved.message.includes('alice@example.com'), 'Server must scrub email');

        // Resolve issue as verified admin
        const resolveRes = await fetch(
          `${base}/api/admin/diagnostics/issues/${encodeURIComponent(fp)}/resolve`,
          {
            method: 'POST',
            headers: { Authorization: 'Bearer admin-token' },
          }
        );
        assert.equal(resolveRes.status, 200);

        // Re-reporting the resolved issue marks it regressed on server
        await fetch(`${base}/api/diagnostics/report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            issues: [
              {
                fingerprint: fp,
                category: 'api',
                severity: 'error',
                component: 'TestComp',
                message: 'Failed again',
                status: 'open',
              },
            ],
          }),
        });
        const afterRegress = (await (
          await fetch(`${base}/api/admin/diagnostics/overview`, {
            headers: { Authorization: 'Bearer admin-token' },
          })
        ).json()) as { issues: Array<{ fingerprint: string; status: string }> };
        assert.equal(
          afterRegress.issues.find((i) => i.fingerprint === fp)?.status,
          'regressed',
          'Re-occurring resolved issue must be marked regressed on server'
        );

        // Safe maintenance writes audit log and leaves wallet/user data untouched
        const repairRes = await fetch(`${base}/api/admin/diagnostics/safe-repair`, {
          method: 'POST',
          headers: { Authorization: 'Bearer admin-token' },
        });
        assert.equal(repairRes.status, 200);
        const repairBody = (await repairRes.json()) as {
          ok: boolean;
          protectedAssetsUntouched: boolean;
        };
        assert.equal(repairBody.ok, true);
        assert.equal(repairBody.protectedAssetsUntouched, true);

        const db = getSqlDb();
        const walletRow = db
          .prepare('SELECT purchased_coins, available_earnings_kes FROM wallets WHERE uid = ?')
          .get('uid_protected_creator') as {
          purchased_coins: number;
          available_earnings_kes: number;
        };
        assert.equal(walletRow.purchased_coins, 500, 'Wallet coins must be untouched');
        assert.equal(walletRow.available_earnings_kes, 1250, 'Creator earnings must be untouched');

        const auditRow = db
          .prepare(
            "SELECT action FROM admin_audit_logs WHERE action = 'diagnostic_safe_maintenance' LIMIT 1"
          )
          .get() as { action: string } | undefined;
        assert.equal(auditRow?.action, 'diagnostic_safe_maintenance', 'Safe repair must log audit entry');
      } finally {
        await handle.close();
      }
    });

    console.log(`\nSelf-healing system suite passed (${passed}/${passed})`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Self-healing test suite failed:', err);
  process.exit(1);
});
