import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DecodedIdToken } from 'firebase-admin/auth';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-pay-test-'));
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-payments-test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';
process.env.NODE_ENV = 'test';

async function main() {
  const { startServer } = await import('../server');
  const {
    ensureServerWallet,
    getUserPremiumState,
    getWebhookLogs,
    listUserWalletLedger,
    listUserWalletTransactions,
    reloadStateForTest,
  } = await import('../server/store');
  const {
    getSafeAppOrigin,
    initializePaystackCheckout,
    inspectPaystackSecretKey,
    kesToSubunits,
    processPaystackWebhook,
    verifyAndSettlePaystackReference,
  } = await import('../server/paystack');
  const {
    captureAndSettlePayPalOrder,
    createPayPalCheckoutOrder,
    inspectPayPalConfig,
    processPayPalWebhook,
  } = await import('../server/paypal');

  reloadStateForTest();

  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL: ${name}`);
      console.error(err);
    }
  }

  function makeFakeUser(uid: string, email: string): DecodedIdToken {
    return {
      uid,
      email,
      aud: 'test-project',
      auth_time: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
      firebase: { identities: {}, sign_in_provider: 'password' },
      iat: Math.floor(Date.now() / 1000),
      iss: 'https://securetoken.google.com/test-project',
      sub: uid,
    };
  }

  await test('1. No hardcoded secrets in src/ and Railway placeholders resolve safely as unconfigured', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.resolve(process.cwd(), 'src'));

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        /PAYSTACK_SECRET_KEY|PAYPAL_CLIENT_SECRET|PAYPAL_SANDBOX_CLIENT_SECRET|PAYPAL_LIVE_CLIENT_SECRET|sk_live_[A-Za-z0-9]{8,}|sk_test_[A-Za-z0-9]{8,}/.test(
          content
        ),
        false,
        `Secret pattern found in frontend file: ${file}`
      );
    }

    const psPlaceholder = inspectPaystackSecretKey({
      PAYSTACK_SECRET_KEY: 'VALUE or ${{REF}}',
      PAYSTACK_MODE: 'test',
    } as NodeJS.ProcessEnv);
    assert.equal(psPlaceholder.configured, false);
    assert.equal(psPlaceholder.reason, 'missing');

    const ppPlaceholder = inspectPayPalConfig({
      NODE_ENV: 'production',
      PAYPAL_MODE: 'sandbox',
      PAYPAL_CLIENT_ID: 'VALUE or ${{REF}}',
      PAYPAL_CLIENT_SECRET: 'VALUE or ${{REF}}',
      PAYPAL_WEBHOOK_ID: 'VALUE or ${{REF}}',
    } as NodeJS.ProcessEnv);
    assert.equal(ppPlaceholder.configured, false);
    assert.equal(ppPlaceholder.mode, 'unconfigured');
    assert.equal(ppPlaceholder.webhookConfigured, false);
  });

  await test('2. Paystack & PayPal mode guards (sandbox on Railway production + live/test mismatch blocking)', () => {
    const blockedLiveInTest = inspectPaystackSecretKey({
      PAYSTACK_SECRET_KEY: 'sk_live_sample_secret_key_123456',
      PAYSTACK_MODE: 'test',
    } as NodeJS.ProcessEnv);
    assert.equal(blockedLiveInTest.configured, false);
    assert.equal(blockedLiveInTest.reason, 'live_mode_blocked_by_test_setting');

    const blockedTestInLive = inspectPaystackSecretKey({
      PAYSTACK_SECRET_KEY: 'sk_test_sample_secret_key_123456',
      PAYSTACK_MODE: 'live',
    } as NodeJS.ProcessEnv);
    assert.equal(blockedTestInLive.configured, false);
    assert.equal(blockedTestInLive.reason, 'test_key_blocked_by_live_setting');

    const okTest = inspectPaystackSecretKey({
      PAYSTACK_SECRET_KEY: 'sk_test_sample_secret_key_123456',
      PAYSTACK_MODE: 'test',
    } as NodeJS.ProcessEnv);
    assert.equal(okTest.configured, true);
    assert.equal(okTest.mode, 'test');

    const ppSandboxProd = inspectPayPalConfig({
      NODE_ENV: 'production',
      PAYPAL_MODE: 'sandbox',
      PAYPAL_SANDBOX_CLIENT_ID: 'sb_client_id_example',
      PAYPAL_SANDBOX_CLIENT_SECRET: 'sb_client_secret_example',
      PAYPAL_SANDBOX_WEBHOOK_ID: 'WH-SANDBOX-123',
    } as NodeJS.ProcessEnv);
    assert.equal(ppSandboxProd.configured, true);
    assert.equal(ppSandboxProd.mode, 'sandbox');
    assert.equal(ppSandboxProd.baseUrl, 'https://api-m.sandbox.paypal.com');
    assert.equal(ppSandboxProd.webhookId, 'WH-SANDBOX-123');
  });

  await test('3. Railway origin resolution ignores MY_APP_URL and uses forwarded host or RAILWAY_PUBLIC_DOMAIN', () => {
    const prevAppUrl = process.env.APP_URL;
    const prevRailway = process.env.RAILWAY_PUBLIC_DOMAIN;
    try {
      process.env.APP_URL = 'MY_APP_URL';
      process.env.RAILWAY_PUBLIC_DOMAIN = 'vybe-connect-prod.up.railway.app';

      assert.equal(
        getSafeAppOrigin({ headers: { host: 'localhost:3000' }, protocol: 'http' }),
        'https://vybe-connect-prod.up.railway.app'
      );
      assert.equal(
        getSafeAppOrigin({
          headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'vybe.example.com' },
          protocol: 'http',
        }),
        'https://vybe.example.com'
      );

      process.env.APP_URL = 'https://pay.vybeconnect.app/some/path';
      assert.equal(
        getSafeAppOrigin({ headers: { host: 'localhost:3000' }, protocol: 'http' }),
        'https://pay.vybeconnect.app'
      );
    } finally {
      if (prevAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevAppUrl;
      if (prevRailway === undefined) delete process.env.RAILWAY_PUBLIC_DOMAIN;
      else process.env.RAILWAY_PUBLIC_DOMAIN = prevRailway;
    }
  });

  await test('4. Server boots cleanly on Railway without payment credentials and exposes safe health + HTTP protections', async () => {
    reloadStateForTest();
    const savedKeys = {
      PAYSTACK_SECRET_KEY: process.env.PAYSTACK_SECRET_KEY,
      PAYSTACK_MODE: process.env.PAYSTACK_MODE,
      PAYPAL_CLIENT_ID: process.env.PAYPAL_CLIENT_ID,
      PAYPAL_CLIENT_SECRET: process.env.PAYPAL_CLIENT_SECRET,
      PAYPAL_WEBHOOK_ID: process.env.PAYPAL_WEBHOOK_ID,
      PAYPAL_SANDBOX_CLIENT_ID: process.env.PAYPAL_SANDBOX_CLIENT_ID,
      PAYPAL_SANDBOX_CLIENT_SECRET: process.env.PAYPAL_SANDBOX_CLIENT_SECRET,
      PAYPAL_SANDBOX_WEBHOOK_ID: process.env.PAYPAL_SANDBOX_WEBHOOK_ID,
      PAYPAL_LIVE_CLIENT_ID: process.env.PAYPAL_LIVE_CLIENT_ID,
      PAYPAL_LIVE_CLIENT_SECRET: process.env.PAYPAL_LIVE_CLIENT_SECRET,
      PAYPAL_LIVE_WEBHOOK_ID: process.env.PAYPAL_LIVE_WEBHOOK_ID,
    };
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYPAL_CLIENT_ID;
    delete process.env.PAYPAL_CLIENT_SECRET;
    delete process.env.PAYPAL_WEBHOOK_ID;
    delete process.env.PAYPAL_SANDBOX_CLIENT_ID;
    delete process.env.PAYPAL_SANDBOX_CLIENT_SECRET;
    delete process.env.PAYPAL_SANDBOX_WEBHOOK_ID;
    delete process.env.PAYPAL_LIVE_CLIENT_ID;
    delete process.env.PAYPAL_LIVE_CLIENT_SECRET;
    delete process.env.PAYPAL_LIVE_WEBHOOK_ID;

    const srv = await startServer({
      port: 0,
      host: '127.0.0.1',
      skipStatic: true,
      verifyIdTokenOverride: async (tok) => makeFakeUser(tok, `${tok}@test.vybe.app`),
    });

    try {
      const addr = srv.server.address();
      assert.ok(addr && typeof addr === 'object');
      const base = `http://127.0.0.1:${addr.port}`;

      const healthRes = await fetch(`${base}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = (await healthRes.json()) as Record<string, unknown>;
      assert.equal(health.status, 'ok');
      assert.equal(health.paystackConfigured, false);
      assert.equal(health.paypalConfigured, false);

      const psHealthRes = await fetch(`${base}/api/payments/paystack/health`);
      assert.equal(psHealthRes.status, 200);
      const psHealth = (await psHealthRes.json()) as Record<string, unknown>;
      assert.equal(psHealth.configured, false);
      assert.equal('secretKey' in psHealth, false);

      const ppHealthRes = await fetch(`${base}/api/payments/paypal/health`);
      assert.equal(ppHealthRes.status, 200);
      const ppHealth = (await ppHealthRes.json()) as Record<string, unknown>;
      assert.equal(ppHealth.configured, false);
      assert.equal('clientSecret' in ppHealth, false);

      const initRes = await fetch(`${base}/api/payments/paystack/initialize`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer user_unconfigured',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ packageId: 'pkg_usd_1', kind: 'coin_package' }),
      });
      assert.equal(initRes.status, 422);

      // Untrusted paypal-cert-url rejected before signature API call even if configured later
      process.env.PAYPAL_MODE = 'sandbox';
      process.env.PAYPAL_SANDBOX_CLIENT_ID = 'sb_id_check';
      process.env.PAYPAL_SANDBOX_CLIENT_SECRET = 'sb_secret_check';
      process.env.PAYPAL_SANDBOX_WEBHOOK_ID = 'WH-SB-CHECK';
      const badPpWebhook = await fetch(`${base}/api/payments/paypal/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'paypal-transmission-id': 'tx-1',
          'paypal-transmission-time': new Date().toISOString(),
          'paypal-cert-url': 'https://evil.example.com/cert.pem',
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-transmission-sig': 'sig',
        },
        body: JSON.stringify({ id: 'EVT_BAD', event_type: 'PAYMENT.CAPTURE.COMPLETED' }),
      });
      assert.equal(badPpWebhook.status, 401);
    } finally {
      await srv.close();
      for (const [k, v] of Object.entries(savedKeys)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  await test('5. Paystack Sandbox end-to-end: initialize, verify, idempotency, tampering rejection & HMAC webhook + HTTP webhook', async () => {
    reloadStateForTest();
    const prevSecret = process.env.PAYSTACK_SECRET_KEY;
    const prevMode = process.env.PAYSTACK_MODE;
    const testSecret = 'sk_test_vybe_sandbox_secret_987654321';
    process.env.PAYSTACK_SECRET_KEY = testSecret;
    process.env.PAYSTACK_MODE = 'test';

    const uid = 'uid_ps_buyer';
    const otherUid = 'uid_ps_intruder';
    const walletBefore = ensureServerWallet(uid, '@psbuyer');
    // Seed existing creator earnings to verify payment flow preserves creator earnings
    const dbMod = await import('../server/sqlDb');
    dbMod.getSqlDb().prepare('UPDATE wallets SET total_earnings_kes = ?, available_earnings_kes = ? WHERE uid = ?').run(420, 420, uid);
    assert.equal(walletBefore.purchasedCoins, 0);

    try {
      const mockGatewayState: Record<string, { amount: number; currency: string; status: string; metadata: unknown }> = {};

      const mockFetch: typeof fetch = async (input, init) => {
        const url = String(input);
        const authHeader = String((init?.headers as Record<string, string>)?.Authorization || '');
        assert.equal(authHeader, `Bearer ${testSecret}`);

        if (url === 'https://api.paystack.co/transaction/initialize') {
          const payload = JSON.parse(String(init?.body || '{}')) as {
            reference: string;
            amount: number;
            currency: string;
            metadata: unknown;
          };
          mockGatewayState[payload.reference] = {
            amount: payload.amount,
            currency: payload.currency,
            status: 'success',
            metadata: payload.metadata,
          };
          return new Response(
            JSON.stringify({
              status: true,
              data: {
                authorization_url: `https://checkout.paystack.com/sandbox/${payload.reference}`,
                reference: payload.reference,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.startsWith('https://api.paystack.co/transaction/verify/')) {
          const ref = decodeURIComponent(url.split('/').pop() || '');
          const rec = mockGatewayState[ref];
          if (!rec) {
            return new Response(JSON.stringify({ status: false, message: 'Reference not found' }), {
              status: 404,
            });
          }
          return new Response(
            JSON.stringify({
              status: true,
              data: {
                status: rec.status,
                amount: rec.amount,
                currency: rec.currency,
                reference: ref,
                metadata: rec.metadata,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        throw new Error(`Unexpected Paystack URL: ${url}`);
      };

      // A. Initialize package purchase (pkg_usd_1 -> 100 VC, 130 KES)
      const initRes = await initializePaystackCheckout({
        authUser: makeFakeUser(uid, 'buyer@vybe.test'),
        body: { packageId: 'pkg_usd_1', kind: 'coin_package' },
        origin: 'https://vybe.up.railway.app',
        biometricCheck: () => ({ ok: true }),
        deps: { fetchFn: mockFetch },
      });
      assert.equal(initRes.httpStatus, 200);
      const ref1 = String(initRes.body.reference);
      assert.equal(initRes.body.mode, 'test');
      assert.equal(initRes.body.currency, 'KES');
      assert.equal(initRes.body.amountKes, 130);
      assert.equal(initRes.body.amountSubunits, kesToSubunits(130));

      // Ownership check before verify
      const wrongUserVerify = await verifyAndSettlePaystackReference(
        ref1,
        otherUid,
        'intruder@vybe.test',
        { fetchFn: mockFetch }
      );
      assert.equal(wrongUserVerify.httpStatus, 401);

      // Legitimate verify credits exact coins once
      const verify1 = await verifyAndSettlePaystackReference(ref1, uid, 'buyer@vybe.test', {
        fetchFn: mockFetch,
      });
      assert.equal(verify1.httpStatus, 200);
      assert.equal(verify1.body.verified, true);
      assert.equal(verify1.body.alreadyCredited, false);
      assert.equal(verify1.body.purchasedVc, 100);
      const walletAfter1 = ensureServerWallet(uid);
      assert.equal(walletAfter1.purchasedCoins, 100);
      assert.equal(walletAfter1.availableEarningsKes, 420); // creator earnings preserved!

      // Duplicate verify MUST NOT double-credit
      const verifyDup = await verifyAndSettlePaystackReference(ref1, uid, 'buyer@vybe.test', {
        fetchFn: mockFetch,
      });
      assert.equal(verifyDup.httpStatus, 200);
      assert.equal(verifyDup.body.alreadyCredited, true);
      assert.equal(ensureServerWallet(uid).purchasedCoins, 100);

      // B. Tampering rejection (underpaid amount)
      const initTamper = await initializePaystackCheckout({
        authUser: makeFakeUser(uid, 'buyer@vybe.test'),
        body: { packageId: 'pkg_usd_5', kind: 'coin_package' },
        origin: 'https://vybe.up.railway.app',
        biometricCheck: () => ({ ok: true }),
        deps: { fetchFn: mockFetch },
      });
      const refTamper = String(initTamper.body.reference);
      mockGatewayState[refTamper].amount = 100; // Tampered KES 1 instead of KES 650
      const verifyTamper = await verifyAndSettlePaystackReference(refTamper, uid, 'buyer@vybe.test', {
        fetchFn: mockFetch,
      });
      assert.equal(verifyTamper.httpStatus, 400);
      assert.equal(verifyTamper.body.verified, false);
      assert.equal(ensureServerWallet(uid).purchasedCoins, 100);

      // C. Currency mismatch rejection
      const initCurr = await initializePaystackCheckout({
        authUser: makeFakeUser(uid, 'buyer@vybe.test'),
        body: { packageId: 'pkg_usd_5', kind: 'coin_package' },
        origin: 'https://vybe.up.railway.app',
        biometricCheck: () => ({ ok: true }),
        deps: { fetchFn: mockFetch },
      });
      const refCurr = String(initCurr.body.reference);
      mockGatewayState[refCurr].currency = 'NGN';
      const verifyCurr = await verifyAndSettlePaystackReference(refCurr, uid, 'buyer@vybe.test', {
        fetchFn: mockFetch,
      });
      assert.equal(verifyCurr.httpStatus, 400);
      assert.equal(ensureServerWallet(uid).purchasedCoins, 100);

      // D. Real HTTP Webhook HMAC-SHA512 signature verification + idempotent settlement + refund reversal
      const initWh = await initializePaystackCheckout({
        authUser: makeFakeUser(uid, 'buyer@vybe.test'),
        body: { packageId: 'pkg_usd_5', kind: 'coin_package' },
        origin: 'https://vybe.up.railway.app',
        biometricCheck: () => ({ ok: true }),
        deps: { fetchFn: mockFetch },
      });
      const refWh = String(initWh.body.reference);
      const expectedSubunits = Number(initWh.body.amountSubunits);
      const expectedVc = Number(initWh.body.coinsVc) + Number(initWh.body.bonusVc || 0);

      const srv = await startServer({ port: 0, host: '127.0.0.1', skipStatic: true });
      try {
        const addr = srv.server.address();
        assert.ok(addr && typeof addr === 'object');
        const webhookUrl = `http://127.0.0.1:${addr.port}/api/payments/paystack/webhook`;

        const chargeBody = JSON.stringify({
          event: 'charge.success',
          data: {
            id: 9001,
            reference: refWh,
            status: 'success',
            amount: expectedSubunits,
            currency: 'KES',
          },
        });
        const badSigRes = await fetch(webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-paystack-signature': 'deadbeef_invalid_sig',
          },
          body: chargeBody,
        });
        assert.equal(badSigRes.status, 401);

        const validSig = crypto.createHmac('sha512', testSecret).update(chargeBody).digest('hex');
        const goodWhRes = await fetch(webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-paystack-signature': validSig,
          },
          body: chargeBody,
        });
        assert.equal(goodWhRes.status, 200);
        const goodWhJson = (await goodWhRes.json()) as Record<string, unknown>;
        assert.equal(goodWhJson.creditedNow, true);

        const balanceAfterWh = ensureServerWallet(uid);
        assert.equal(balanceAfterWh.purchasedCoins + balanceAfterWh.bonusCoins, 100 + expectedVc);

        // Replay exact webhook -> zero extra credit
        const replayWhRes = await fetch(webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-paystack-signature': validSig,
          },
          body: chargeBody,
        });
        assert.equal(replayWhRes.status, 200);
        const replayWhJson = (await replayWhRes.json()) as Record<string, unknown>;
        assert.equal(replayWhJson.creditedNow, false);
        assert.equal(replayWhJson.alreadyCredited, true);
        assert.equal(
          ensureServerWallet(uid).purchasedCoins + ensureServerWallet(uid).bonusCoins,
          100 + expectedVc
        );

        // Refund webhook reverses the credited coins cleanly
        const refundBody = JSON.stringify({
          event: 'refund.processed',
          data: {
            id: 9002,
            reference: refWh,
            status: 'processed',
            amount: expectedSubunits,
            currency: 'KES',
          },
        });
        const refundSig = crypto.createHmac('sha512', testSecret).update(refundBody).digest('hex');
        const refundRes = await fetch(webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-paystack-signature': refundSig,
          },
          body: refundBody,
        });
        assert.equal(refundRes.status, 200);
        assert.equal(ensureServerWallet(uid).purchasedCoins, 100);
        assert.equal(ensureServerWallet(uid).bonusCoins, 0);
        assert.equal(ensureServerWallet(uid).availableEarningsKes, 420);
      } finally {
        await srv.close();
      }

      // Direct unit check on processPaystackWebhook rejects non-buffer body cleanly
      const badBuf = processPaystackWebhook({ signature: 'abc', rawBody: 'not-a-buffer' });
      assert.equal(badBuf.httpStatus, 401);
    } finally {
      if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
      else process.env.PAYSTACK_SECRET_KEY = prevSecret;
      if (prevMode === undefined) delete process.env.PAYSTACK_MODE;
      else process.env.PAYSTACK_MODE = prevMode;
    }
  });

  await test('6. PayPal Sandbox end-to-end: Orders v2 create, capture, subscription, underpayment rejection & verified webhook', async () => {
    reloadStateForTest();
    const prevEnv = {
      PAYPAL_MODE: process.env.PAYPAL_MODE,
      PAYPAL_SANDBOX_CLIENT_ID: process.env.PAYPAL_SANDBOX_CLIENT_ID,
      PAYPAL_SANDBOX_CLIENT_SECRET: process.env.PAYPAL_SANDBOX_CLIENT_SECRET,
      PAYPAL_SANDBOX_WEBHOOK_ID: process.env.PAYPAL_SANDBOX_WEBHOOK_ID,
    };

    process.env.PAYPAL_MODE = 'sandbox';
    process.env.PAYPAL_SANDBOX_CLIENT_ID = 'AZDxjDScFpQtjWTOUtWKbyN_test_sandbox_id';
    process.env.PAYPAL_SANDBOX_CLIENT_SECRET = 'EL1tVxAjhT7cJim_test_sandbox_secret';
    process.env.PAYPAL_SANDBOX_WEBHOOK_ID = 'WH-SANDBOX-VYBE-999';

    const uid = 'uid_pp_buyer';
    ensureServerWallet(uid, '@ppbuyer');
    const orders: Record<
      string,
      { value: string; currency: string; customId: string; referenceId: string; captured: boolean }
    > = {};
    let forceVerifyStatus: 'SUCCESS' | 'FAILURE' = 'SUCCESS';
    let orderSeq = 1;

    const mockPayPalFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      assert.ok(
        url.startsWith('https://api-m.sandbox.paypal.com/'),
        `Expected sandbox PayPal URL, got ${url}`
      );

      if (url.endsWith('/v1/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'sandbox_access_tok_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.endsWith('/v2/checkout/orders')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          purchase_units: Array<{
            reference_id: string;
            custom_id: string;
            amount: { currency_code: string; value: string };
          }>;
        };
        const unit = body.purchase_units[0];
        const orderId = `SBORDER_${orderSeq++}`;
        orders[orderId] = {
          value: unit.amount.value,
          currency: unit.amount.currency_code,
          customId: unit.custom_id,
          referenceId: unit.reference_id,
          captured: false,
        };
        return new Response(
          JSON.stringify({
            id: orderId,
            status: 'CREATED',
            links: [
              {
                rel: 'approve',
                href: `https://www.sandbox.paypal.com/checkoutnow?token=${orderId}`,
              },
            ],
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const captureMatch = url.match(/\/v2\/checkout\/orders\/([^/]+)\/capture$/);
      if (captureMatch) {
        const orderId = decodeURIComponent(captureMatch[1]);
        const ord = orders[orderId];
        if (!ord) return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
        if (ord.captured) {
          return new Response(
            JSON.stringify({ details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }),
            { status: 422, headers: { 'Content-Type': 'application/json' } }
          );
        }
        ord.captured = true;
        return new Response(
          JSON.stringify({
            id: orderId,
            status: 'COMPLETED',
            purchase_units: [
              {
                reference_id: ord.referenceId,
                custom_id: ord.customId,
                payments: {
                  captures: [
                    {
                      id: `CAP_${orderId}`,
                      status: 'COMPLETED',
                      custom_id: ord.customId,
                      amount: { currency_code: ord.currency, value: ord.value },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const getMatch = url.match(/\/v2\/checkout\/orders\/([^/]+)$/);
      if (getMatch) {
        const orderId = decodeURIComponent(getMatch[1]);
        const ord = orders[orderId];
        return new Response(
          JSON.stringify({
            id: orderId,
            status: 'COMPLETED',
            purchase_units: [
              {
                reference_id: ord.referenceId,
                custom_id: ord.customId,
                payments: {
                  captures: [
                    {
                      id: `CAP_${orderId}`,
                      status: 'COMPLETED',
                      custom_id: ord.customId,
                      amount: { currency_code: ord.currency, value: ord.value },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/v1/notifications/verify-webhook-signature')) {
        return new Response(JSON.stringify({ verification_status: forceVerifyStatus }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      throw new Error(`Unexpected PayPal URL: ${url}`);
    };

    try {
      // A. Coin package order + capture + duplicate protection
      const createCoin = await createPayPalCheckoutOrder({
        authUser: makeFakeUser(uid, 'pp@vybe.test'),
        body: { packageId: 'pkg_usd_5', kind: 'coin_package' },
        origin: 'https://vybe-connect.up.railway.app',
        biometricCheck: () => ({ ok: true }),
        deps: { fetchFn: mockPayPalFetch },
      });
      assert.equal(createCoin.httpStatus, 200);
      assert.equal(createCoin.body.mode, 'sandbox');
      const coinOrderId = String(createCoin.body.orderId);
      const expectedCoinTotal =
        Number(createCoin.body.coinsVc) + Number(createCoin.body.bonusVc || 0);

      const cap1 = await captureAndSettlePayPalOrder(coinOrderId, uid, 'pp@vybe.test', {
        fetchFn: mockPayPalFetch,
      });
      assert.equal(cap1.httpStatus, 200);
      assert.equal(cap1.body.verified, true);
      assert.equal(cap1.body.alreadyCredited, false);
      assert.equal(
        ensureServerWallet(uid).purchasedCoins + ensureServerWallet(uid).bonusCoins,
        expectedCoinTotal
      );

      // Re-capturing returns alreadyCredited: true and preserves balance
      const capDup = await captureAndSettlePayPalOrder(coinOrderId, uid, 'pp@vybe.test', {
        fetchFn: mockPayPalFetch,
      });
      assert.equal(capDup.httpStatus, 200);
      assert.equal(capDup.body.alreadyCredited, true);
      assert.equal(
        ensureServerWallet(uid).purchasedCoins + ensureServerWallet(uid).bonusCoins,
        expectedCoinTotal
      );

      // B. Tampered underpayment rejected cleanly
      const createTamper = await createPayPalCheckoutOrder({
        authUser: makeFakeUser(uid, 'pp@vybe.test'),
        body: { packageId: 'pkg_usd_5', kind: 'coin_package' },
        origin: 'https://vybe-connect.up.railway.app',
        biometricCheck: () => ({ ok: true }),
        deps: { fetchFn: mockPayPalFetch },
      });
      const tamperOrderId = String(createTamper.body.orderId);
      orders[tamperOrderId].value = '0.50'; // underpaid!
      const capTamper = await captureAndSettlePayPalOrder(tamperOrderId, uid, 'pp@vybe.test', {
        fetchFn: mockPayPalFetch,
      });
      assert.equal(capTamper.httpStatus, 400);
      assert.equal(capTamper.body.verified, false);
      assert.equal(
        ensureServerWallet(uid).purchasedCoins + ensureServerWallet(uid).bonusCoins,
        expectedCoinTotal
      );

      // C. Verified PayPal Webhook + Spoofed Signature Rejection + Subscription Activation
      const createSub = await createPayPalCheckoutOrder({
        authUser: makeFakeUser(uid, 'pp@vybe.test'),
        body: { packageId: 'vybe_plus_monthly', kind: 'subscription' },
        origin: 'https://vybe-connect.up.railway.app',
        biometricCheck: () => ({ ok: true }),
        deps: { fetchFn: mockPayPalFetch },
      });
      assert.equal(createSub.httpStatus, 200);
      const subOrderId = String(createSub.body.orderId);
      const subOrd = orders[subOrderId];

      const ppWebhookHeaders = {
        'paypal-transmission-id': 'pp-trans-100',
        'paypal-transmission-time': new Date().toISOString(),
        'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-123',
        'paypal-auth-algo': 'SHA256withRSA',
        'paypal-transmission-sig': 'valid_sig_blob',
      };
      const subWebhookPayload = Buffer.from(
        JSON.stringify({
          id: 'WH_EVT_SUB_1',
          event_type: 'PAYMENT.CAPTURE.COMPLETED',
          resource: {
            id: `CAP_${subOrderId}`,
            status: 'COMPLETED',
            custom_id: subOrd.customId,
            invoice_id: subOrd.referenceId,
            amount: { currency_code: 'USD', value: subOrd.value },
            supplementary_data: { related_ids: { order_id: subOrderId } },
          },
        }),
        'utf8'
      );

      forceVerifyStatus = 'FAILURE';
      const rejectedWh = await processPayPalWebhook({
        headers: ppWebhookHeaders,
        rawBody: subWebhookPayload,
        deps: { fetchFn: mockPayPalFetch },
      });
      assert.equal(rejectedWh.httpStatus, 401);

      forceVerifyStatus = 'SUCCESS';
      const acceptedWh = await processPayPalWebhook({
        headers: ppWebhookHeaders,
        rawBody: subWebhookPayload,
        deps: { fetchFn: mockPayPalFetch },
      });
      assert.equal(acceptedWh.httpStatus, 200);
      assert.equal(acceptedWh.body.verified, true);
      assert.equal(acceptedWh.body.duplicate, false);

      // Subscription is now active and ZERO extra coins were added!
      assert.equal(getUserPremiumState(uid).status, 'active');
      assert.equal(getUserPremiumState(uid).planId, 'vybe_plus_monthly');
      assert.equal(
        ensureServerWallet(uid).purchasedCoins + ensureServerWallet(uid).bonusCoins,
        expectedCoinTotal
      );

      // Wallet history, ledger & webhook logs persisted cleanly
      assert.ok(listUserWalletTransactions(uid).length >= 2);
      assert.ok(listUserWalletLedger(uid).length >= 1);
      assert.ok(getWebhookLogs().length >= 1);
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  console.log(`\nPayment & Railway suite finished: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
