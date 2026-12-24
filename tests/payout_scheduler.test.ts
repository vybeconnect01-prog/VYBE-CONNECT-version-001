import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-payout-sched-'));
process.env.VYBE_DB_PATH = path.join(tempDir, 'payout_test.sqlite');
process.env.VYBE_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.VYBE_NO_AUTO_START = '1';

async function runTests() {
  const { getSqlDb } = await import('../server/sqlDb');
  const {
    adminReviewCreatorKyc,
    adminVerifyCreatorPayoutMethod,
    ensureServerWallet,
    getCreatorEarningsDashboardData,
    getMonthCycleKey,
    getNextEligibleWithdrawalDate,
    getNextMonthlyPayoutDate,
    retryFailedCreatorWithdrawal,
    submitCreatorKycVerification,
    transitionWithdrawalStatus,
    upsertCreatorSavedPayoutMethod,
    upsertServerUserAccount,
  } = await import('../server/store');
  const { isMonthlyPayoutDueWindow, runMonthlyAutomatedPayoutCycle } = await import('../server/payoutScheduler');

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  PASS ${name}`);
  };

  try {
    await test('1. Date & cycle helpers calculate 5th-of-month schedule accurately', () => {
      const before5th = new Date('2026-04-02T08:00:00Z');
      assert.equal(getMonthCycleKey(before5th), '2026-04');
      assert.equal(getNextMonthlyPayoutDate(before5th, 5).toISOString(), '2026-04-05T09:00:00.000Z');
      assert.equal(isMonthlyPayoutDueWindow(before5th, 5), false);

      const on5th = new Date('2026-04-05T09:30:00Z');
      assert.equal(getNextMonthlyPayoutDate(on5th, 5).toISOString(), '2026-05-05T09:00:00.000Z');
      assert.equal(isMonthlyPayoutDueWindow(on5th, 5), true);

      const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
      assert.equal(getNextEligibleWithdrawalDate(threeDaysAgo, 7).eligibleNow, false);
      const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
      assert.equal(getNextEligibleWithdrawalDate(eightDaysAgo, 7).eligibleNow, true);
    });

    await test('2. Dry-run preview does not deduct balances or create payout receipts', async () => {
      const uid = 'uid_sched_paypal_ok';
      upsertServerUserAccount({
        uid,
        handle: '@sched_ok',
        displayName: 'Scheduled Creator',
        email: 'sched.ok@example.com',
        ageVerified: true,
      });
      ensureServerWallet(uid, '@sched_ok');
      getSqlDb()
        .prepare(
          `UPDATE wallets SET purchased_coins = 2000, bonus_coins = 500, total_earnings_kes = 6500, available_earnings_kes = 6500 WHERE uid = ?`
        )
        .run(uid);
      submitCreatorKycVerification({
        uid,
        legalName: 'Scheduled Creator',
        idNumber: '22334455',
        phone: '254700112233',
        country: 'Kenya',
        ageVerifiedConfirmed: true,
      });
      adminReviewCreatorKyc({ uid, status: 'verified' });
      upsertCreatorSavedPayoutMethod({
        uid,
        channel: 'paypal',
        destination: 'creator.paypal@example.com',
        autoPayoutEnabled: true,
      });
      adminVerifyCreatorPayoutMethod({ uid, verified: true, actorUid: 'admin_1' });

      const dry = await runMonthlyAutomatedPayoutCycle({
        triggerSource: 'admin_manual',
        dryRun: true,
        cycleKeyOverride: '2026-05',
        deps: {
          paypalPayoutsEnabled: true,
          paypalMode: 'sandbox',
          paystackTransfersEnabled: false,
          paystackMode: 'test',
          dispatchPayPalPayout: async () => {
            throw new Error('Must never dispatch during dry run');
          },
          dispatchPaystackTransfer: async () => {
            throw new Error('Must never dispatch during dry run');
          },
        },
      });
      assert.equal(dry.ok, true);
      assert.equal(dry.run?.mode, 'dry_run');
      assert.equal(dry.run?.eligibleCount, 1);
      assert.equal(dry.run?.submittedCount, 1);
      assert.equal(dry.run?.totalAmountUsd, 50);

      const dash = getCreatorEarningsDashboardData(uid, '@sched_ok');
      assert.equal(dash.wallet.availableEarningsKes, 6500);
      assert.equal(dash.withdrawals.length, 0);
    });

    await test('3. Sandbox PayPal dispatch moves to processing (never fake completed) and blocks duplicate cycle payout', async () => {
      let dispatchCalls = 0;
      const deps = {
        paypalPayoutsEnabled: true,
        paypalMode: 'sandbox' as const,
        paystackTransfersEnabled: false,
        paystackMode: 'test' as const,
        dispatchPayPalPayout: async () => {
          dispatchCalls += 1;
          return {
            ok: true,
            providerReference: 'BATCH_SANDBOX_1001',
            providerStatus: 'PENDING',
            nextStatus: 'processing' as const,
          };
        },
        dispatchPaystackTransfer: async () => ({ ok: false, error: 'unused' }),
      };

      const run1 = await runMonthlyAutomatedPayoutCycle({
        triggerSource: 'scheduler',
        cycleKeyOverride: '2026-05',
        deps,
      });
      assert.equal(run1.ok, true);
      assert.equal(run1.run?.mode, 'sandbox');
      assert.equal(run1.run?.submittedCount, 1);
      assert.equal(dispatchCalls, 1);

      const dashAfterDispatch = getCreatorEarningsDashboardData('uid_sched_paypal_ok', '@sched_ok');
      assert.equal(dashAfterDispatch.withdrawals.length, 1);
      assert.equal(dashAfterDispatch.withdrawals[0].status, 'processing');
      assert.equal(dashAfterDispatch.wallet.availableEarningsKes, 0);
      assert.equal(dashAfterDispatch.wallet.pendingEarningsKes, 6500);
      // Purchased VC and bonus VC untouched
      assert.equal(dashAfterDispatch.wallet.purchasedCoins, 2000);
      assert.equal(dashAfterDispatch.wallet.bonusCoins, 500);

      // Re-running same cycle is blocked (no duplicate payout)
      const runDup = await runMonthlyAutomatedPayoutCycle({
        triggerSource: 'scheduler',
        cycleKeyOverride: '2026-05',
        deps,
      });
      assert.equal(runDup.ok, false);
      assert.equal(dispatchCalls, 1);

      // Confirmed webhook settlement marks completed
      const settled = transitionWithdrawalStatus({
        idOrRef: dashAfterDispatch.withdrawals[0].reference,
        nextStatus: 'completed',
        actorUid: 'paypal_webhook',
        actorRole: 'system',
        providerReference: 'BATCH_SANDBOX_1001',
        verifiedProviderConfirmation: true,
        note: 'Verified PayPal webhook SUCCEEDED',
      });
      assert.equal(settled.ok, true);
      assert.equal(settled.receipt?.status, 'completed');
      assert.equal(settled.wallet?.pendingEarningsKes, 0);
      assert.equal(settled.wallet?.withdrawnKes, 6500);
    });

    await test('4. Failed automated dispatch refunds funds to available earnings and allows secure retry without double deduction', async () => {
      const uid = 'uid_sched_fail_retry';
      upsertServerUserAccount({
        uid,
        handle: '@sched_retry',
        displayName: 'Retry Creator',
        email: 'sched.retry@example.com',
        ageVerified: true,
      });
      ensureServerWallet(uid, '@sched_retry');
      getSqlDb()
        .prepare(
          `UPDATE wallets SET total_earnings_kes = 3900, available_earnings_kes = 3900, pending_earnings_kes = 0, withdrawn_kes = 0 WHERE uid = ?`
        )
        .run(uid);
      submitCreatorKycVerification({
        uid,
        legalName: 'Retry Creator',
        idNumber: '55667788',
        phone: '254799887766',
        country: 'Kenya',
        ageVerifiedConfirmed: true,
      });
      adminReviewCreatorKyc({ uid, status: 'verified' });
      upsertCreatorSavedPayoutMethod({
        uid,
        channel: 'paypal',
        destination: 'retry.paypal@example.com',
        autoPayoutEnabled: true,
      });
      adminVerifyCreatorPayoutMethod({ uid, verified: true, actorUid: 'admin_1' });

      const failedRun = await runMonthlyAutomatedPayoutCycle({
        triggerSource: 'scheduler',
        cycleKeyOverride: '2026-06',
        deps: {
          paypalPayoutsEnabled: true,
          paypalMode: 'sandbox',
          paystackTransfersEnabled: false,
          paystackMode: 'test',
          dispatchPayPalPayout: async () => ({
            ok: false,
            error: 'Sandbox provider timeout',
          }),
          dispatchPaystackTransfer: async () => ({ ok: false, error: 'unused' }),
        },
      });
      assert.equal(failedRun.ok, true);
      assert.equal(failedRun.run?.failedCount, 1);
      assert.equal(failedRun.run?.status, 'completed_with_errors');

      const dashAfterFail = getCreatorEarningsDashboardData(uid, '@sched_retry');
      assert.equal(dashAfterFail.withdrawals[0].status, 'failed');
      // Funds MUST be returned to available earnings after failure
      assert.equal(dashAfterFail.wallet.availableEarningsKes, 3900);
      assert.equal(dashAfterFail.wallet.pendingEarningsKes, 0);

      // Secure retry reserves once and does not double-deduct
      const retried = retryFailedCreatorWithdrawal({
        reference: dashAfterFail.withdrawals[0].reference,
        actorUid: uid,
        actorRole: 'creator',
      });
      assert.equal(retried.ok, true);
      assert.equal(retried.receipt?.status, 'pending');
      assert.equal(retried.wallet?.availableEarningsKes, 0);
      assert.equal(retried.wallet?.pendingEarningsKes, 3900);

      // Cannot retry someone else's failed withdrawal
      const unauth = retryFailedCreatorWithdrawal({
        reference: dashAfterFail.withdrawals[0].reference,
        actorUid: 'uid_other_user',
        actorRole: 'creator',
      });
      assert.equal(unauth.ok, false);
      assert.equal(unauth.statusCode, 403);
    });

    console.log(`\nALL ${passed} PAYOUT SCHEDULER TESTS PASSED`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('PAYOUT SCHEDULER TEST FAILED:', err);
  process.exit(1);
});
