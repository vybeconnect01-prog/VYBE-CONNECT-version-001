import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate SQLite test DB in tmp directory so real app data is never touched
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-membership-test-'));
process.env.VYBE_DATA_DIR = tmpDir;
process.env.NODE_ENV = 'test';

import {
  MEMBERSHIP_TIER_DEFINITIONS,
  REGIONAL_DISPLAY_PRICES,
  SUPPORTED_DISPLAY_CURRENCIES,
  buildGlobalMembershipPlans,
  getBillingCycleFromPlanId,
  resolveMembershipTierFromPlanId,
} from '../src/data/premiumConfig';
import {
  activateOrRenewSubscriptionFromVerifiedPayment,
  cancelUserSubscription,
  ensureServerWallet,
  getUserPremiumState,
  normalizeSubscriptionPlanId,
  scheduleMembershipDowngrade,
} from '../server/store';
import { getPayPalSubscriptionCatalog } from '../server/paypal';
import { getPaystackSubscriptionCatalog } from '../server/paystack';
import { getSqlDb } from '../server/sqlDb';

async function run() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err) {
      console.error(`FAIL: ${name}`);
      throw err;
    }
  };

  await test('1. Official 5-tier catalog & 20% annual discount pricing', () => {
    assert.equal(MEMBERSHIP_TIER_DEFINITIONS.length, 5);
    const tiers = Object.fromEntries(MEMBERSHIP_TIER_DEFINITIONS.map((t) => [t.tier, t]));
    assert.equal(tiers.free.monthlyPriceUsd, 0);
    assert.equal(tiers.free.dailyBoosts, 1);

    assert.equal(tiers.plus.monthlyPriceUsd, 0.99);
    assert.equal(tiers.plus.annualPriceUsd, 9.5);
    assert.equal(tiers.plus.dailyBoosts, 5);

    assert.equal(tiers.vip.monthlyPriceUsd, 2.49);
    assert.equal(tiers.vip.annualPriceUsd, 23.9);
    assert.equal(tiers.vip.dailyBoosts, 12);

    assert.equal(tiers.elite.monthlyPriceUsd, 4.99);
    assert.equal(tiers.elite.annualPriceUsd, 47.9);
    assert.equal(tiers.elite.dailyBoosts, 25);

    assert.equal(tiers.ultra.monthlyPriceUsd, 99);
    assert.equal(tiers.ultra.annualPriceUsd, 950);
    assert.equal(tiers.ultra.dailyBoosts, 50);
    assert.equal(tiers.ultra.ultraCommunityAccess, true);
    assert.equal(tiers.ultra.dedicatedSupport, true);
    assert.equal(tiers.ultra.animatedProfileEffects, true);
    assert.ok((tiers.ultra.promotionalToolsLimit || 0) > 0);
  });

  await test('2. International display currencies & PayPal/Paystack 8-plan catalogs', () => {
    const codes = SUPPORTED_DISPLAY_CURRENCIES.map((c) => c.code);
    for (const c of ['USD', 'KES', 'NGN', 'UGX', 'TZS', 'ZAR', 'GBP', 'EUR']) {
      assert.ok(codes.includes(c as any), `Missing display currency ${c}`);
      assert.ok(REGIONAL_DISPLAY_PRICES[c as keyof typeof REGIONAL_DISPLAY_PRICES], `Missing matrix for ${c}`);
    }
    const plans = buildGlobalMembershipPlans(undefined, 130);
    assert.equal(plans.length, 8);
    assert.equal(getPayPalSubscriptionCatalog().length, 8);
    assert.equal(getPaystackSubscriptionCatalog().length, 8);
  });

  await test('3. Plan normalization & billing cycle helpers preserve legacy IDs', () => {
    assert.equal(normalizeSubscriptionPlanId('vybe_plus_monthly'), 'vybe_plus_monthly');
    assert.equal(normalizeSubscriptionPlanId('vybe_plus_annual'), 'vybe_plus_annual');
    assert.equal(normalizeSubscriptionPlanId('vybe_vip_monthly'), 'vybe_vip_monthly');
    assert.equal(normalizeSubscriptionPlanId('vybe_vip_annual'), 'vybe_vip_annual');
    assert.equal(normalizeSubscriptionPlanId('vybe_elite_monthly'), 'vybe_elite_monthly');
    assert.equal(normalizeSubscriptionPlanId('vybe_elite_annual'), 'vybe_elite_annual');
    assert.equal(normalizeSubscriptionPlanId('vybe_ultra_monthly'), 'vybe_ultra_monthly');
    assert.equal(normalizeSubscriptionPlanId('vybe_ultra_annual'), 'vybe_ultra_annual');

    assert.equal(getBillingCycleFromPlanId('vybe_vip_annual'), 'annual');
    assert.equal(getBillingCycleFromPlanId('vybe_elite_annual'), 'annual');
    assert.equal(getBillingCycleFromPlanId('vybe_ultra_annual'), 'annual');
    assert.equal(getBillingCycleFromPlanId('vybe_ultra_monthly'), 'monthly');

    assert.equal(resolveMembershipTierFromPlanId('vybe_plus_monthly'), 'plus');
    assert.equal(resolveMembershipTierFromPlanId('vybe_vip_annual'), 'vip');
    assert.equal(resolveMembershipTierFromPlanId('vybe_elite_monthly'), 'elite');
    assert.equal(resolveMembershipTierFromPlanId('vybe_ultra_annual'), 'ultra');
  });

  await test('4. Free user defaults & wallet separation', () => {
    const uid = 'u_free_test';
    const walletBefore = ensureServerWallet(uid);
    const state = getUserPremiumState(uid);
    assert.equal(state.tier, 'free');
    assert.equal(state.entitlements.isActive, false);
    assert.equal(state.boostQuota.totalDailyLimit, 1);
    assert.equal(walletBefore.purchasedCoins, 0);
    assert.equal(walletBefore.bonusCoins, 0);
  });

  await test('5. Plus, VIP, Elite & Ultra activation + idempotent duplicate protection + zero coin credit', () => {
    const uid = 'u_tiers_test';
    const beforeWallet = ensureServerWallet(uid);

    const plus = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_plus_monthly',
      provider: 'paypal',
      reference: 'ref_plus_1',
      amountKes: 129,
      usdAmount: 0.99,
      currency: 'USD',
    });
    assert.equal(plus.duplicate, false);
    assert.equal(plus.state.tier, 'plus');
    assert.equal(plus.state.boostQuota.totalDailyLimit, 5);

    const dup = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_plus_monthly',
      provider: 'paypal',
      reference: 'ref_plus_1',
      amountKes: 129,
      usdAmount: 0.99,
      currency: 'USD',
    });
    assert.equal(dup.duplicate, true);

    const vip = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_vip_monthly',
      provider: 'paystack',
      reference: 'ref_vip_1',
      amountKes: 324,
      usdAmount: 2.49,
      currency: 'KES',
    });
    assert.equal(vip.state.tier, 'vip');
    assert.equal(vip.state.entitlements.prioritySupport, true);
    assert.equal(vip.state.boostQuota.totalDailyLimit, 12);

    const elite = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_elite_annual',
      provider: 'paypal',
      reference: 'ref_elite_ann_1',
      amountKes: 6227,
      usdAmount: 47.9,
      currency: 'USD',
    });
    assert.equal(elite.state.tier, 'elite');
    assert.equal(elite.state.billingCycle, 'annual');
    assert.equal(elite.state.boostQuota.totalDailyLimit, 25);

    const ultra = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_ultra_annual',
      provider: 'paypal',
      reference: 'ref_ultra_ann_1',
      amountKes: 123500,
      usdAmount: 950,
      currency: 'USD',
    });
    assert.equal(ultra.state.tier, 'ultra');
    assert.equal(ultra.state.entitlements.ultraCommunityAccess, true);
    assert.equal(ultra.state.entitlements.dedicatedSupport, true);
    assert.equal(ultra.state.boostQuota.totalDailyLimit, 50);

    const afterWallet = ensureServerWallet(uid);
    assert.equal(afterWallet.purchasedCoins, beforeWallet.purchasedCoins);
    assert.equal(afterWallet.bonusCoins, beforeWallet.bonusCoins);
  });

  await test('6. Scheduled downgrade keeps active higher tier benefits until period end', () => {
    const uid = 'u_tiers_test';
    const sched = scheduleMembershipDowngrade({ uid, targetPlanId: 'vybe_vip_monthly' });
    assert.equal(sched.ok, true);
    assert.equal(sched.state.tier, 'ultra');
    assert.equal(sched.state.scheduledPlanId, 'vybe_vip_monthly');
    assert.equal(sched.state.entitlements.isActive, true);

    // Reject using schedule-downgrade to jump UP from Free/Plus to Ultra
    const plusUid = 'u_no_free_upgrade';
    activateOrRenewSubscriptionFromVerifiedPayment({
      uid: plusUid,
      planId: 'vybe_plus_monthly',
      provider: 'paypal',
      reference: 'ref_plus_only',
      amountKes: 129,
      usdAmount: 0.99,
      currency: 'USD',
    });
    const invalid = scheduleMembershipDowngrade({ uid: plusUid, targetPlanId: 'vybe_ultra_monthly' });
    assert.equal(invalid.ok, false);
  });

  await test('7. Cancellation preserves remaining access; expiry returns cleanly to Free', () => {
    const uid = 'u_cancel_expire';
    activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_vip_monthly',
      provider: 'paystack',
      reference: 'ref_cancel_1',
      amountKes: 324,
      usdAmount: 2.49,
      currency: 'KES',
    });

    const canceled = cancelUserSubscription({ uid, reason: 'Testing cancellation' });
    assert.equal(canceled.ok, true);
    assert.equal(canceled.state.status, 'canceled');
    assert.equal(canceled.state.autoRenew, false);
    assert.equal(canceled.state.entitlements.isActive, true);
    assert.equal(canceled.state.tier, 'vip');

    // Simulate expiry past expiration_date
    getSqlDb()
      .prepare('UPDATE user_subscriptions SET expiration_date = ? WHERE uid = ?')
      .run(new Date(Date.now() - 86_400_000).toISOString(), uid);

    const expired = getUserPremiumState(uid);
    assert.equal(expired.status, 'expired');
    assert.equal(expired.entitlements.isActive, false);
    assert.equal(expired.tier, 'free');
    assert.equal(expired.boostQuota.totalDailyLimit, 1);
  });

  await test('8. Account switching isolation & legacy vybe_plus row preservation', () => {
    const legacyUid = 'u_legacy_plus';
    const otherUid = 'u_other_free';
    activateOrRenewSubscriptionFromVerifiedPayment({
      uid: legacyUid,
      planId: 'vybe_plus_annual',
      provider: 'paystack',
      reference: 'ref_legacy_plus_ann',
      amountKes: 3000,
      usdAmount: 23.08,
      currency: 'KES',
    });
    const legacy = getUserPremiumState(legacyUid);
    const other = getUserPremiumState(otherUid);
    assert.equal(legacy.entitlements.isActive, true);
    assert.equal(legacy.tier, 'plus');
    assert.equal(legacy.billingCycle, 'annual');
    assert.equal(other.entitlements.isActive, false);
    assert.equal(other.tier, 'free');
    assert.equal(other.transactions.length, 0);
  });

  console.log(`\nALL ${passed}/8 MEMBERSHIP TIER TESTS PASSED.`);
}

run()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
