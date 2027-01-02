import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate SQLite test DB in tmp directory so real app data is never touched
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-membership-test-'));
process.env.VYBE_DATA_DIR = tmpDir;
process.env.NODE_ENV = 'test';

import {
  A_LA_CARTE_ADDONS,
  LOYALTY_PERK_POLICY,
  MEMBERSHIP_TIER_DEFINITIONS,
  REGIONAL_DISPLAY_PRICES,
  RETENTION_SAVE_OFFERS,
  SMART_TRIAL_POLICY,
  SUPPORTED_DISPLAY_CURRENCIES,
  buildGlobalMembershipPlans,
  getBillingCycleFromPlanId,
  resolveMembershipTierFromPlanId,
} from '../src/data/premiumConfig';
import {
  DEFAULT_ECONOMY_CONFIG,
  GIFT_ANIMATION_PIPELINE_SPEC,
  LIVE_GIFT_FANOUT_POLICY,
  VIRTUAL_GIFTS_ECONOMY_POLICY,
} from '../src/data/giftCatalogue';
import {
  activateOrRenewSubscriptionFromVerifiedPayment,
  cancelUserSubscription,
  ensureServerWallet,
  getCreatorClearanceBreakdown,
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

  await test('1. Official 4-tier Global VIP catalog, USD anchor & East Africa PPP pricing', () => {
    assert.equal(MEMBERSHIP_TIER_DEFINITIONS.length, 4);
    const tiers = Object.fromEntries(MEMBERSHIP_TIER_DEFINITIONS.map((t) => [t.tier, t]));

    assert.equal(tiers.free.monthlyPriceUsd, 0);
    assert.equal(tiers.free.monthlyPriceKesPpp, 0);

    assert.equal(tiers.plus.monthlyPriceUsd, 7.99);
    assert.equal(tiers.plus.annualPriceUsd, 59.99);
    assert.equal(tiers.plus.monthlyPriceKesPpp, 450);
    assert.equal(tiers.plus.monthlyBoosts, 1);
    assert.equal(tiers.plus.globalPassport, true);
    assert.equal(tiers.plus.seeWhoViewed, true);
    assert.equal(tiers.plus.adExperience, 'ad_free');

    assert.equal(tiers.pro.monthlyPriceUsd, 19.99);
    assert.equal(tiers.pro.annualPriceUsd, 149.99);
    assert.equal(tiers.pro.monthlyPriceKesPpp, 1200);
    assert.equal(tiers.pro.monthlyBoosts, 5);
    assert.equal(tiers.pro.priorityMessaging, true);
    assert.equal(tiers.pro.incognitoMode, true);

    assert.equal(tiers.black.monthlyPriceUsd, 49.99);
    assert.equal(tiers.black.annualPriceUsd, 399.99);
    assert.equal(tiers.black.monthlyPriceKesPpp, 3500);
    assert.equal(tiers.black.vipLoungesAccess, true);
    assert.equal(tiers.black.dedicatedSupport, true);
    assert.equal(tiers.black.animatedProfileEffects, true);
    assert.equal(tiers.black.giftablePlusPassesPerMonth, 2);
  });

  await test('2. International display currencies, add-ons, retention policies & 6-plan catalogs', () => {
    const codes = SUPPORTED_DISPLAY_CURRENCIES.map((c) => c.code);
    for (const c of ['USD', 'KES', 'NGN', 'UGX', 'TZS', 'ZAR', 'GBP', 'EUR']) {
      assert.ok(codes.includes(c as any), `Missing display currency ${c}`);
      assert.ok(REGIONAL_DISPLAY_PRICES[c as keyof typeof REGIONAL_DISPLAY_PRICES], `Missing matrix for ${c}`);
    }
    const plans = buildGlobalMembershipPlans(undefined, 130);
    assert.equal(plans.length, 6);
    assert.equal(getPayPalSubscriptionCatalog().length, 6);
    assert.equal(getPaystackSubscriptionCatalog().length, 6);

    assert.equal(A_LA_CARTE_ADDONS.length, 3);
    assert.equal(SMART_TRIAL_POLICY.annualPlansOnly, true);
    assert.equal(SMART_TRIAL_POLICY.trialDays, 7);
    assert.equal(SMART_TRIAL_POLICY.reminderDay, 5);
    assert.equal(RETENTION_SAVE_OFFERS.length, 2);
    assert.equal(LOYALTY_PERK_POLICY.consecutiveMonthsRequired, 6);
    assert.equal(LOYALTY_PERK_POLICY.extraMonthlyBoosts, 1);
  });

  await test('3. Plan normalization & billing cycle helpers preserve legacy IDs', () => {
    assert.equal(normalizeSubscriptionPlanId('vybe_plus_monthly'), 'vybe_plus_monthly');
    assert.equal(normalizeSubscriptionPlanId('vybe_pro_annual'), 'vybe_pro_annual');
    assert.equal(normalizeSubscriptionPlanId('vybe_black_monthly'), 'vybe_black_monthly');
    assert.equal(normalizeSubscriptionPlanId('vybe_black_annual'), 'vybe_black_annual');
    // Legacy preserved
    assert.equal(normalizeSubscriptionPlanId('vybe_vip_monthly'), 'vybe_vip_monthly');
    assert.equal(normalizeSubscriptionPlanId('vybe_elite_annual'), 'vybe_elite_annual');
    assert.equal(normalizeSubscriptionPlanId('vybe_ultra_annual'), 'vybe_ultra_annual');

    assert.equal(getBillingCycleFromPlanId('vybe_pro_annual'), 'annual');
    assert.equal(getBillingCycleFromPlanId('vybe_black_annual'), 'annual');
    assert.equal(getBillingCycleFromPlanId('vybe_black_monthly'), 'monthly');

    assert.equal(resolveMembershipTierFromPlanId('vybe_plus_monthly'), 'plus');
    assert.equal(resolveMembershipTierFromPlanId('vybe_pro_annual'), 'pro');
    assert.equal(resolveMembershipTierFromPlanId('vybe_vip_annual'), 'pro');
    assert.equal(resolveMembershipTierFromPlanId('vybe_elite_monthly'), 'pro');
    assert.equal(resolveMembershipTierFromPlanId('vybe_black_annual'), 'black');
    assert.equal(resolveMembershipTierFromPlanId('vybe_ultra_annual'), 'black');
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

  await test('5. Plus, Pro & Black activation + idempotent duplicate protection + zero coin credit', () => {
    const uid = 'u_tiers_test';
    const beforeWallet = ensureServerWallet(uid);

    const plus = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_plus_monthly',
      provider: 'paypal',
      reference: 'ref_plus_1',
      amountKes: 450,
      usdAmount: 7.99,
      currency: 'USD',
    });
    assert.equal(plus.duplicate, false);
    assert.equal(plus.state.tier, 'plus');
    assert.equal(plus.state.entitlements.globalPassport, true);
    assert.equal(plus.state.entitlements.monthlyBoosts, 1);

    const dup = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_plus_monthly',
      provider: 'paypal',
      reference: 'ref_plus_1',
      amountKes: 450,
      usdAmount: 7.99,
      currency: 'USD',
    });
    assert.equal(dup.duplicate, true);

    const pro = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_pro_annual',
      provider: 'paystack',
      reference: 'ref_pro_1',
      amountKes: 9000,
      usdAmount: 149.99,
      currency: 'KES',
    });
    assert.equal(pro.state.tier, 'pro');
    assert.equal(pro.state.entitlements.priorityMessaging, true);
    assert.equal(pro.state.entitlements.incognitoMode, true);
    assert.equal(pro.state.entitlements.monthlyBoosts, 5);

    const black = activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_black_annual',
      provider: 'paypal',
      reference: 'ref_black_ann_1',
      amountKes: 28000,
      usdAmount: 399.99,
      currency: 'USD',
    });
    assert.equal(black.state.tier, 'black');
    assert.equal(black.state.entitlements.vipLoungesAccess, true);
    assert.equal(black.state.entitlements.dedicatedSupport, true);
    assert.equal(black.state.entitlements.giftablePlusPassesPerMonth, 2);

    const afterWallet = ensureServerWallet(uid);
    assert.equal(afterWallet.purchasedCoins, beforeWallet.purchasedCoins);
    assert.equal(afterWallet.bonusCoins, beforeWallet.bonusCoins);
  });

  await test('6. Scheduled downgrade keeps active higher tier benefits until period end', () => {
    const uid = 'u_tiers_test';
    const sched = scheduleMembershipDowngrade({ uid, targetPlanId: 'vybe_pro_monthly' });
    assert.equal(sched.ok, true);
    assert.equal(sched.state.tier, 'black');
    assert.equal(sched.state.scheduledPlanId, 'vybe_pro_monthly');
    assert.equal(sched.state.entitlements.isActive, true);

    const plusUid = 'u_no_free_upgrade';
    activateOrRenewSubscriptionFromVerifiedPayment({
      uid: plusUid,
      planId: 'vybe_plus_monthly',
      provider: 'paypal',
      reference: 'ref_plus_only',
      amountKes: 450,
      usdAmount: 7.99,
      currency: 'USD',
    });
    const invalid = scheduleMembershipDowngrade({ uid: plusUid, targetPlanId: 'vybe_black_monthly' });
    assert.equal(invalid.ok, false);
  });

  await test('7. Cancellation preserves remaining access; expiry returns cleanly to Free', () => {
    const uid = 'u_cancel_expire';
    activateOrRenewSubscriptionFromVerifiedPayment({
      uid,
      planId: 'vybe_pro_monthly',
      provider: 'paystack',
      reference: 'ref_cancel_1',
      amountKes: 1200,
      usdAmount: 19.99,
      currency: 'KES',
    });

    const canceled = cancelUserSubscription({ uid, reason: 'Testing cancellation' });
    assert.equal(canceled.ok, true);
    assert.equal(canceled.state.status, 'canceled');
    assert.equal(canceled.state.autoRenew, false);
    assert.equal(canceled.state.entitlements.isActive, true);
    assert.equal(canceled.state.tier, 'pro');

    getSqlDb()
      .prepare('UPDATE user_subscriptions SET expiration_date = ? WHERE uid = ?')
      .run(new Date(Date.now() - 86_400_000).toISOString(), uid);

    const expired = getUserPremiumState(uid);
    assert.equal(expired.status, 'expired');
    assert.equal(expired.entitlements.isActive, false);
    assert.equal(expired.tier, 'free');
    assert.equal(expired.boostQuota.totalDailyLimit, 1);
  });

  await test('8. Virtual Gifts audit policies & 7-14 day chargeback clearance helper', () => {
    assert.equal(VIRTUAL_GIFTS_ECONOMY_POLICY.authoritativeLedgerDb, 'sqlite');
    assert.equal(VIRTUAL_GIFTS_ECONOMY_POLICY.deductionOrder, 'bonus_first');
    assert.equal(VIRTUAL_GIFTS_ECONOMY_POLICY.bonusVcCashEligibilityPercent, 0);
    assert.equal(VIRTUAL_GIFTS_ECONOMY_POLICY.splitBasis, 'net_post_fee_revenue');
    assert.equal(DEFAULT_ECONOMY_CONFIG.creatorEarningsHoldDays, 7);
    assert.equal(GIFT_ANIMATION_PIPELINE_SPEC.honorPrefersReducedMotion, true);
    assert.equal(GIFT_ANIMATION_PIPELINE_SPEC.disallowRaw4kVideoOnMobilePwa, true);
    assert.equal(LIVE_GIFT_FANOUT_POLICY.requireIdempotencyKey, true);

    const clearance = getCreatorClearanceBreakdown('u_clearance_test', '@clearance_test');
    assert.equal(clearance.holdDays, 7);
    assert.equal(clearance.heldForChargebackKes, 0);
    assert.equal(clearance.clearedEarningsKes, 0);
  });

  console.log(`\nALL ${passed}/8 GLOBAL VIP & VIRTUAL GIFTS AUDIT TESTS PASSED.`);
}

run()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
