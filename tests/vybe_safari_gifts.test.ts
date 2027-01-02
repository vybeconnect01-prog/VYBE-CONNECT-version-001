import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate SQLite strictly to a temp directory before importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-safari-test-'));
process.env.NODE_ENV = 'test';
process.env.VYBE_DATA_DIR = tmpDir;
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-safari-test.sqlite');
process.env.VYBE_ENCRYPTION_KEY = 'vybe-safari-test-master-key-2026!';
process.env.VYBE_BACKUP_KEY = 'vybe-safari-test-backup-key-2026!';

async function runTests() {
  const {
    INITIAL_GIFT_CATALOGUE,
    DEFAULT_ECONOMY_CONFIG,
    calculateGiftCommission,
    giftMatchesCategory,
  } = await import('../src/data/giftCatalogue');
  const {
    VYBE_SAFARI_CATEGORY_NAMES,
    VYBE_SAFARI_CATEGORY_CONFIGS,
    isSafariGift,
  } = await import('../src/data/vybeSafariCatalogue');
  const {
    SAFARI_ANIMATION_LIST,
    SAFARI_ANIMATION_BY_ID,
    getSafariAnimationSpec,
  } = await import('../src/data/vybeSafariAnimations');
  const { getSqlDb, resetSqlDbForTest } = await import('../server/sqlDb');
  const {
    OFFICIAL_DEMO_VC_ALLOCATION,
    upsertServerUserAccount,
    ensureServerWallet,
    provisionOfficialDemoVc,
    sendAuthoritativeGift,
    getCreatorGiftDashboard,
    getGiftLeaderboard,
  } = await import('../server/store');

  resetSqlDbForTest();
  const db = getSqlDb();

  // 1. Catalogue completeness & preservation of all 47 existing gifts
  const safariGifts = INITIAL_GIFT_CATALOGUE.filter((g) => isSafariGift(g));
  const legacyGifts = INITIAL_GIFT_CATALOGUE.filter((g) => !isSafariGift(g));
  assert.equal(safariGifts.length, 150, `Expected exactly 150 Safari gifts, got ${safariGifts.length}`);
  assert.equal(legacyGifts.length, 47, `Expected all 47 existing gifts preserved, got ${legacyGifts.length}`);
  assert.equal(INITIAL_GIFT_CATALOGUE.length, 197, 'Total catalogue must be 197 (47 legacy + 150 Safari)');

  // Unique canonical gift IDs across the entire catalogue
  const allIds = new Set(INITIAL_GIFT_CATALOGUE.map((g) => g.id));
  assert.equal(allIds.size, INITIAL_GIFT_CATALOGUE.length, 'Every gift must have a single unique canonical ID');

  // Exact sequential IDs safari_001 .. safari_150
  for (let i = 1; i <= 150; i++) {
    const num = String(i).padStart(3, '0');
    const id = `safari_${num}`;
    const gift = safariGifts.find((g) => g.id === id);
    assert.ok(gift, `Missing canonical gift ${id}`);
    assert.equal(gift.safariId, num, `safariId mismatch for ${id}`);
    assert.ok(gift.name && gift.name.length >= 2, `Invalid name for ${id}`);
    assert.ok(gift.usdValue && gift.usdValue >= 1 && gift.usdValue <= 500, `Invalid USD price for ${id}: ${gift.usdValue}`);
    assert.equal(gift.costVc, Math.round(gift.usdValue * 100), `100 VC = $1 conversion mismatch for ${id}`);
    assert.ok(gift.speciesBehavior && gift.speciesBehavior.length > 10, `Missing species behavior for ${id}`);
    assert.ok(gift.reservedModelPath?.includes(`${id}.glb`), `Missing reserved GLB slot for ${id}`);
    assert.ok(gift.reservedArtworkPath?.includes(`${id}.webp`), `Missing reserved WebP slot for ${id}`);
  }

  // Exact Collection counts (A=18, B=32, C=50, D=50)
  const colCounts = safariGifts.reduce<Record<string, number>>((acc, g) => {
    const k = g.collection || 'unknown';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
  assert.equal(colCounts.A, 18, 'Collection A must have 18 gifts');
  assert.equal(colCounts.B, 32, 'Collection B must have 32 gifts');
  assert.equal(colCounts.C, 50, 'Collection C must have 50 gifts');
  assert.equal(colCounts.D, 50, 'Collection D must have 50 gifts');

  // Spot-check exact canonical blueprint prices
  const byId = new Map(safariGifts.map((g) => [g.id, g]));
  assert.equal(byId.get('safari_001')?.name, 'Chameleon');
  assert.equal(byId.get('safari_001')?.costVc, 100);
  assert.equal(byId.get('safari_013')?.name, 'Lion');
  assert.equal(byId.get('safari_013')?.costVc, 15000);
  assert.equal(byId.get('safari_018')?.name, 'African Elephant');
  assert.equal(byId.get('safari_018')?.costVc, 50000);
  assert.equal(byId.get('safari_050')?.name, 'Golden Eagle');
  assert.equal(byId.get('safari_050')?.costVc, 50000);
  assert.equal(byId.get('safari_083')?.name, 'Blue Whale');
  assert.equal(byId.get('safari_083')?.costVc, 50000);
  assert.equal(byId.get('safari_150')?.name, 'Giant Tortoise');
  assert.equal(byId.get('safari_150')?.usdValue, 200);
  assert.equal(byId.get('safari_150')?.costVc, 20000);

  // 2. All 10 Safari categories present & multi-category search returns unique IDs
  assert.equal(VYBE_SAFARI_CATEGORY_NAMES.length, 10);
  assert.equal(VYBE_SAFARI_CATEGORY_CONFIGS.length, 10);
  for (const cat of VYBE_SAFARI_CATEGORY_NAMES) {
    const matches = safariGifts.filter((g) => giftMatchesCategory(g, cat));
    assert.ok(matches.length > 0, `Safari category "${cat}" must contain at least one gift`);
    const uniqueMatchIds = new Set(matches.map((m) => m.id));
    assert.equal(uniqueMatchIds.size, matches.length, `Category "${cat}" returned duplicate IDs`);
  }
  // Lion should match African Safari, Predators, African Wildlife, and Rare and Premium Animals
  const lion = byId.get('safari_013')!;
  assert.ok(giftMatchesCategory(lion, 'African Safari'));
  assert.ok(giftMatchesCategory(lion, 'Predators'));
  assert.ok(giftMatchesCategory(lion, 'African Wildlife'));
  assert.ok(giftMatchesCategory(lion, 'Rare and Premium Animals'));

  // 3. Unique species-specific 3D animation specs for all 150 animals
  assert.equal(SAFARI_ANIMATION_LIST.length, 150, 'Must define exactly 150 animation specs');
  assert.equal(Object.keys(SAFARI_ANIMATION_BY_ID).length, 150, 'Must index exactly 150 unique animation IDs');
  for (let i = 1; i <= 150; i++) {
    const num = String(i).padStart(3, '0');
    const spec = getSafariAnimationSpec(`safari_${num}`);
    assert.ok(spec, `Missing 3D animation spec for safari_${num}`);
    assert.equal(spec.safariId, num);
    assert.ok(spec.motion, `Missing motion script for safari_${num}`);
    assert.ok(spec.rig, `Missing rig kind for safari_${num}`);
  }

  // 4. Commission calculation isolates bonus & demo funding sources
  const realSplit = calculateGiftCommission({
    unitCostVc: 15000,
    quantity: 1,
    fundingSource: 'purchased',
    config: DEFAULT_ECONOMY_CONFIG,
  });
  assert.equal(realSplit.usdValue, 150);
  assert.equal(realSplit.creatorShareKes, Math.round(realSplit.grossKes * 0.7 * 100) / 100);
  assert.equal(realSplit.platformShareKes, Math.round(realSplit.grossKes * 0.3 * 100) / 100);

  const demoSplit = calculateGiftCommission({
    unitCostVc: 50000,
    quantity: 1,
    fundingSource: 'demo',
    config: DEFAULT_ECONOMY_CONFIG,
  });
  assert.equal(demoSplit.grossKes, 0);
  assert.equal(demoSplit.usdValue, 0);
  assert.equal(demoSplit.creatorShareKes, 0);
  assert.equal(demoSplit.platformShareKes, 0);

  // 5. Real vs. Demo VC Authoritative Ledger & Security Isolation
  const officialUid = 'official-vybeconnect01';
  const regularUid = 'regular-sender-01';
  const creatorUid = 'creator-recipient-01';

  upsertServerUserAccount({
    uid: officialUid,
    handle: '@vybeconnect01',
    displayName: 'Vybe Connect Official',
    email: 'vybeconnect01@gmail.com',
    isOfficialVerifiedEmail: true,
    role: 'admin',
  });
  upsertServerUserAccount({
    uid: regularUid,
    handle: '@regularfan',
    displayName: 'Regular Fan',
    email: 'fan@example.com',
    role: 'user',
  });
  upsertServerUserAccount({
    uid: creatorUid,
    handle: '@safaricreator',
    displayName: 'Safari Creator',
    email: 'creator@example.com',
    role: 'user',
  });

  // Seed regular user with 20,000 purchased VC directly in isolated test DB
  ensureServerWallet(regularUid, '@regularfan');
  db.prepare('UPDATE wallets SET purchased_coins = 20000 WHERE uid = ?').run(regularUid);
  ensureServerWallet(creatorUid, '@safaricreator');

  // Non-official account must be rejected from Demo VC provisioning
  const deniedProvision = provisionOfficialDemoVc(regularUid, '@regularfan');
  assert.equal(deniedProvision.ok, false, 'Regular users must never receive Demo VC');

  // Official account receives isolated 1,000,000 Demo VC
  const okProvision = provisionOfficialDemoVc(officialUid, '@vybeconnect01');
  assert.equal(okProvision.ok, true, 'Official @vybeconnect01 must be allowed Demo VC allocation');
  assert.equal(okProvision.wallet.demoCoins, OFFICIAL_DEMO_VC_ALLOCATION);
  assert.equal(okProvision.wallet.purchasedCoins, 0, 'Demo VC must never credit purchasedCoins');
  assert.equal(okProvision.wallet.bonusCoins, 0, 'Demo VC must never credit bonusCoins');

  // Non-official user attempting to send with fundingSource='demo' must be rejected (403)
  const deniedDemoSend = sendAuthoritativeGift({
    clientRequestId: 'req_denied_demo_1',
    senderUid: regularUid,
    senderHandle: '@regularfan',
    recipientUid: creatorUid,
    recipientHandle: '@safaricreator',
    giftId: 'safari_018',
    quantity: 1,
    fundingSource: 'demo',
    contextType: 'video',
    contextId: 'vid_1',
  });
  assert.equal(deniedDemoSend.ok, false);
  assert.equal(deniedDemoSend.statusCode, 403);

  // Official @vybeconnect01 sends African Elephant ($500 / 50,000 DEMO VC)
  const demoSend = sendAuthoritativeGift({
    clientRequestId: 'req_official_demo_elephant_1',
    senderUid: officialUid,
    senderHandle: '@vybeconnect01',
    recipientUid: creatorUid,
    recipientHandle: '@safaricreator',
    giftId: 'safari_018',
    quantity: 1,
    fundingSource: 'demo',
    contextType: 'live',
    contextId: 'live_demo_1',
  });
  assert.equal(demoSend.ok, true, 'Official Demo VC send must succeed');
  assert.equal(demoSend.giftEvent.isDemo, true);
  assert.equal(demoSend.giftEvent.fundingSource, 'demo');
  assert.equal(demoSend.giftEvent.creatorShareKes, 0);
  assert.equal(demoSend.giftEvent.platformShareKes, 0);
  assert.equal(demoSend.senderWallet.demoCoins, OFFICIAL_DEMO_VC_ALLOCATION - 50000);
  assert.equal(demoSend.senderWallet.purchasedCoins, 0);
  assert.equal(demoSend.senderWallet.giftSpendingVc, 0, 'Demo VC must not affect real giftSpendingVc');

  // Verify zero real creator/platform ledger rows were written for Demo VC
  const creatorWalletAfterDemo = ensureServerWallet(creatorUid, '@safaricreator');
  assert.equal(creatorWalletAfterDemo.availableEarningsKes, 0);
  assert.equal(creatorWalletAfterDemo.totalEarningsKes, 0);
  const earningsRowsAfterDemo = db
    .prepare('SELECT COUNT(*) as c FROM creator_earnings_ledger WHERE uid = ?')
    .get(creatorUid) as { c: number };
  assert.equal(earningsRowsAfterDemo.c, 0, 'Demo VC must create 0 creator_earnings_ledger rows');
  const platformRowsAfterDemo = db
    .prepare('SELECT COUNT(*) as c FROM platform_revenue_ledger')
    .get() as { c: number };
  assert.equal(platformRowsAfterDemo.c, 0, 'Demo VC must create 0 platform_revenue_ledger rows');

  // Duplicate Demo request id is idempotent and does not double-deduct
  const dupDemo = sendAuthoritativeGift({
    clientRequestId: 'req_official_demo_elephant_1',
    senderUid: officialUid,
    senderHandle: '@vybeconnect01',
    recipientUid: creatorUid,
    recipientHandle: '@safaricreator',
    giftId: 'safari_018',
    quantity: 1,
    fundingSource: 'demo',
    contextType: 'live',
    contextId: 'live_demo_1',
  });
  assert.equal(dupDemo.ok, true);
  assert.equal(dupDemo.duplicate, true);
  assert.equal(dupDemo.senderWallet.demoCoins, OFFICIAL_DEMO_VC_ALLOCATION - 50000);

  // Real purchase send: Lion (15,000 VC) with 70/30 split
  const realSend = sendAuthoritativeGift({
    clientRequestId: 'req_real_lion_1',
    senderUid: regularUid,
    senderHandle: '@regularfan',
    recipientUid: creatorUid,
    recipientHandle: '@safaricreator',
    giftId: 'safari_013',
    quantity: 1,
    fundingSource: 'purchased',
    contextType: 'video',
    contextId: 'vid_safari_1',
  });
  assert.equal(realSend.ok, true, 'Real purchased VC send must succeed');
  assert.equal(realSend.giftEvent.isDemo, false);
  assert.equal(realSend.senderWallet.purchasedCoins, 5000);
  const expectedGrossKes = Math.round(15000 * DEFAULT_ECONOMY_CONFIG.coinToKesRate * 100) / 100;
  const expectedCreatorKes = Math.round(expectedGrossKes * 0.7 * 100) / 100;
  const expectedPlatformKes = Math.round(expectedGrossKes * 0.3 * 100) / 100;
  assert.equal(realSend.giftEvent.creatorShareKes, expectedCreatorKes);
  assert.equal(realSend.giftEvent.platformShareKes, expectedPlatformKes);

  // Creator earnings balance reflects ONLY the real Lion, NOT the Demo Elephant
  const creatorWalletAfterReal = ensureServerWallet(creatorUid, '@safaricreator');
  assert.equal(creatorWalletAfterReal.availableEarningsKes, expectedCreatorKes);

  // Creator dashboard & leaderboard exclude Demo VC gifts completely
  const dash = getCreatorGiftDashboard(creatorUid, '@safaricreator');
  assert.equal(dash.totalGiftsReceived, 1, 'Demo gifts must be excluded from creator dashboard gift counts');
  assert.equal(dash.totalEarningsKes, expectedCreatorKes);
  const lb = getGiftLeaderboard('weekly');
  const demoSenderInLb = lb.topSupporters.find((e) => e.handle.toLowerCase() === '@vybeconnect01');
  assert.equal(demoSenderInLb, undefined, 'Demo VC gifts must never appear on gift leaderboards');

  // Insufficient balance rejected with zero deduction (remaining = 5,000 VC, try 15,000 VC Lion)
  const overSpend = sendAuthoritativeGift({
    clientRequestId: 'req_over_spend_1',
    senderUid: regularUid,
    senderHandle: '@regularfan',
    recipientUid: creatorUid,
    recipientHandle: '@safaricreator',
    giftId: 'safari_013',
    quantity: 1,
    fundingSource: 'purchased',
    contextType: 'video',
    contextId: 'vid_safari_2',
  });
  assert.equal(overSpend.ok, false, 'Insufficient balance must be rejected');
  assert.equal(ensureServerWallet(regularUid, '@regularfan').purchasedCoins, 5000);

  // Cleanup temp DB
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup failure
  }

  console.log(
    JSON.stringify({
      ok: true,
      safariGifts: safariGifts.length,
      legacyGifts: legacyGifts.length,
      totalCatalogue: INITIAL_GIFT_CATALOGUE.length,
      animationSpecs: SAFARI_ANIMATION_LIST.length,
      categories: VYBE_SAFARI_CATEGORY_NAMES.length,
      demoIsolationVerified: true,
      realSplit70_30Verified: true,
    })
  );
}

runTests().catch((err) => {
  console.error('VYBE SAFARI TEST FAILED:', err);
  process.exit(1);
});
