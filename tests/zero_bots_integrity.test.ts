import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-zerobots-'));
  process.env.VYBE_DB_PATH = path.join(tmpDir, 'test.sqlite');
  process.env.NODE_ENV = 'test';

  const { getSqlDb, resetSqlDbForTest } = await import('../server/sqlDb');
  const store = await import('../server/store');
  const antiBot = await import('../server/antiBot');

  try {
    // 1. Seeded/fake data purge preserves legitimate accounts, posts, and wallets
    const db = getSqlDb();
    const now = new Date().toISOString();
    // Inject legacy dummy rows
    db.prepare(
      `INSERT OR IGNORE INTO user_accounts (uid, handle, display_name, email, role, account_status, age_verified, followers_count, following_count, created_at, updated_at)
       VALUES ('creator-zuri', '@zuri_decks', 'Zuri Dummy', '', 'user', 'active', 1, 12000, 50, ?, ?)`
    ).run(now, now);
    db.prepare(
      `INSERT INTO social_posts (id, author_uid, author_handle, author_name, caption, category, created_at)
       VALUES ('v1', 'creator-zuri', '@zuri_decks', 'Zuri Dummy', 'Seed post', 'Music', ?)`
    ).run(now);
    db.prepare(
      `INSERT OR IGNORE INTO friendships (id, requester_uid, requester_handle, requester_name, target_uid, target_handle, status, created_at, updated_at)
       VALUES ('fr_seed_amina_real', 'creator_amina_ke', '@amina.ke', 'Amina', 'real_u1', '@real_creator', 'pending', ?, ?)`
    ).run(now, now);
    db.prepare(
      `UPDATE user_accounts SET followers_count = 250000 WHERE uid = 'official-vybeconnect01'`
    ).run();

    db.prepare(
      `INSERT OR IGNORE INTO user_accounts (uid, handle, display_name, email, role, account_status, age_verified, followers_count, following_count, created_at, updated_at)
       VALUES ('legacy_random_mila_99', '@milasolaire', 'Mila Solaire', 'mila@vybe.test', 'user', 'active', 1, 8000, 20, ?, ?)`
    ).run(now, now);
    db.prepare(
      `INSERT INTO social_posts (id, author_uid, author_handle, author_name, caption, category, created_at)
       VALUES ('post_mila_legacy', 'legacy_random_mila_99', '@milasolaire', 'Mila Solaire', 'Legacy bot post', 'Art', ?)`
    ).run(now);
    db.prepare(
      `INSERT INTO direct_messages (id, thread_id, sender_uid, sender_handle, recipient_uid, recipient_handle, text, delivery_status, read_status, created_at)
       VALUES ('dm_bot_mila_1', 'dm-mila', 'legacy_random_mila_99', '@milasolaire', 'uid_alice_real', '@alice_real', 'Automated hello', 'sent', 0, ?)`
    ).run(now);
    db.prepare(
      `INSERT INTO user_notifications (id, uid, kind, sender_uid, sender_handle, sender_name, thread_id, title, body, read, created_at)
       VALUES ('notif_bot_mila_1', 'uid_alice_real', 'dm', 'legacy_random_mila_99', '@milasolaire', 'Mila Solaire', 'dm-mila', 'New DM', 'Automated hello', 0, ?)`
    ).run(now);
    db.prepare(
      `INSERT OR REPLACE INTO user_presence (uid, online, invisible, active_sessions, last_seen_at, updated_at)
       VALUES ('legacy_random_mila_99', 1, 0, 1, ?, ?)`
    ).run(now, now);

    // Legitimate real users (including one with a similar handle and real Gmail)
    const alice = store.upsertServerUserAccount({
      uid: 'uid_alice_real',
      handle: '@alice_real',
      displayName: 'Alice Real',
      email: 'alice@example.com',
    });
    const bob = store.upsertServerUserAccount({
      uid: 'uid_bob_real',
      handle: '@bob_real',
      displayName: 'Bob Real',
      email: 'bob@example.com',
    });
    const similarHuman = store.upsertServerUserAccount({
      uid: 'uid_human_similar',
      handle: '@zuri_decks_fan',
      displayName: 'Real Human Fan',
      email: 'fan@gmail.com',
    });
    assert.equal(alice.verified, false, 'Personal account must not be verified');
    assert.equal(bob.verified, false, 'Personal account must not be verified');
    assert.equal(similarHuman.verified, false, 'Personal account must not be verified');

    const purge = store.purgeSeededAndFakeDataIfNeeded();
    assert.ok(purge.removedDummyUsers >= 2, 'Expected both dummy users to be purged');
    assert.ok(purge.removedSeededPosts >= 2, 'Expected seeded posts v1 and post_mila_legacy to be purged');
    assert.ok(purge.removedSeededFriendships >= 1, 'Expected fr_seed friendship to be purged');
    assert.ok(purge.removedSeededMessages >= 1, 'Expected bot DM to be purged');
    assert.ok(purge.removedSeededNotifications >= 1, 'Expected bot notification to be purged');

    // Legitimate users survive
    assert.ok(store.getUserAccountByUid('uid_alice_real'), 'Legitimate user Alice must remain');
    assert.ok(store.getUserAccountByUid('uid_bob_real'), 'Legitimate user Bob must remain');
    assert.ok(store.getUserAccountByUid('uid_human_similar'), 'Similar-handle genuine human must remain');
    assert.equal(store.getUserAccountByUid('legacy_random_mila_99'), undefined, 'Handle-matched bot must be removed');
    const presenceLeft = db.prepare("SELECT COUNT(*) AS cnt FROM user_presence WHERE uid = 'legacy_random_mila_99'").get() as { cnt: number };
    assert.equal(presenceLeft.cnt, 0, 'Bot presence row must be removed');

    // Official account follower count reconciled to real DB count (0)
    const official = store.getUserAccountByUid('official-vybeconnect01');
    assert.equal(official?.followersCount, 0, 'Official account followers must reflect real DB count');
    assert.equal(official?.verified, true, 'Official account keeps blue badge');

    // 2. Follow integrity (no self-follow, no fake target, real counts)
    const selfFollow = store.toggleServerFollow('uid_alice_real', '@alice_real', true);
    assert.equal(selfFollow.ok, false, 'Self-follow must be blocked');

    const fakeFollow = store.toggleServerFollow('uid_alice_real', '@nonexistent_bot', true);
    assert.equal(fakeFollow.ok, false, 'Following nonexistent target must be blocked');

    const realFollow = store.toggleServerFollow('uid_alice_real', '@bob_real', true);
    assert.equal(realFollow.ok, true, 'Valid follow must succeed');
    assert.equal(realFollow.targetFollowersCount, 1);

    const dupFollow = store.toggleServerFollow('uid_alice_real', '@bob_real', true);
    assert.equal(dupFollow.targetFollowersCount, 1, 'Duplicate follow must not inflate count');

    // 3. Real post + deduplicated likes & qualified views
    const post = store.createServerSocialPost({
      id: 'post_real_1',
      authorUid: 'uid_alice_real',
      authorHandle: '@alice_real',
      authorName: 'Alice Real',
      caption: 'Authentic Nairobi street food vlog',
      category: 'Lifestyle',
    });

    // Duplicate likes from same user stay at 1
    const like1 = store.interactServerSocialPost(post.id, 'like', '@spoofed', undefined, {
      actorUid: 'uid_bob_real',
      desiredState: true,
    });
    const like2 = store.interactServerSocialPost(post.id, 'like', '@spoofed', undefined, {
      actorUid: 'uid_bob_real',
      desiredState: true,
    });
    assert.equal(like1?.likes, 1);
    assert.equal(like2?.likes, 1, 'Duplicate like must not inflate count');
    assert.equal(like2?.duplicateIgnored, true);

    // Author self-view does NOT count as qualified view
    const selfView = store.interactServerSocialPost(post.id, 'view', undefined, undefined, {
      actorUid: 'uid_alice_real',
      watchMs: 10000,
    });
    assert.equal(selfView?.views, 0, 'Self-view must not qualify');

    // Short bounce view (<2000ms) does NOT qualify
    const shortView = store.interactServerSocialPost(post.id, 'view', undefined, undefined, {
      actorUid: 'uid_bob_real',
      watchMs: 500,
    });
    assert.equal(shortView?.views, 0, 'Short bounce view must not qualify');

    // Genuine view (>=2000ms) from non-author qualifies ONCE
    const realView = store.interactServerSocialPost(post.id, 'view', undefined, undefined, {
      actorUid: 'uid_bob_real',
      watchMs: 4500,
    });
    const repeatView = store.interactServerSocialPost(post.id, 'view', undefined, undefined, {
      actorUid: 'uid_bob_real',
      watchMs: 9000,
    });
    assert.equal(realView?.views, 1, 'Genuine view must qualify');
    assert.equal(repeatView?.views, 1, 'Repeated view from same user must stay deduplicated');

    // 4. Authenticated comment binds authoritative handle (ignores spoofed handle)
    const cmt = store.interactServerSocialPost(post.id, 'comment', '@fake_admin', 'Great clip!', {
      actorUid: 'uid_bob_real',
    });
    assert.equal(cmt?.comments[0]?.userHandle, '@bob_real', 'Must use authoritative handle');

    // 5. Anti-bot risk engine: disposable email check & single-signal challenge (NO auto-ban)
    const ipHash = antiBot.hashIpAddress('203.0.113.42');
    const dispCheck = antiBot.assessRegistrationAttempt({
      email: 'bot@mailinator.com',
      deviceId: 'dev_test_001',
      ipHash,
    });
    assert.equal(dispCheck.allowed, false, 'Disposable email must trigger human challenge');
    assert.equal(dispCheck.challengeRequired, true);
    assert.ok(dispCheck.challenge?.id, 'Challenge ID must be issued');

    // Duplicate comment spam triggers challenge, NOT auto-suspension
    store.interactServerSocialPost(post.id, 'comment', undefined, 'check out my link', {
      actorUid: 'uid_bob_real',
    });
    store.interactServerSocialPost(post.id, 'comment', undefined, 'check out my link', {
      actorUid: 'uid_bob_real',
    });
    const spamRisk = antiBot.checkAndScoreInteractionRisk({
      uid: 'uid_bob_real',
      action: 'comment',
      ipHash,
      commentText: 'check out my link',
    });
    assert.equal(spamRisk.allowed, false);
    assert.equal(spamRisk.code, 'HUMAN_CHALLENGE_REQUIRED', 'Single signal must challenge, not auto-ban');
    assert.equal(antiBot.isAccountSuspended('uid_bob_real'), false, 'Account must NOT be auto-banned');

    // Challenge verification rejects wrong answer and passes right answer
    const wrongVerify = antiBot.verifyChallengeAnswer({
      challengeId: spamRisk.challenge!.id,
      answer: '999999',
      uid: 'uid_bob_real',
    });
    assert.equal(wrongVerify.ok, false);

    // Derive answer from math prompt to test valid solve
    const nums = spamRisk.challenge!.prompt.match(/\d+/g)?.map(Number) ?? [];
    const expectedAns = String(nums.reduce((sum, n) => sum + n, 0));
    const rightVerify = antiBot.verifyChallengeAnswer({
      challengeId: spamRisk.challenge!.id,
      answer: expectedAns,
      uid: 'uid_bob_real',
    });
    assert.equal(rightVerify.ok, true, 'Correct answer must pass challenge');

    // Replay must be rejected
    const replayVerify = antiBot.verifyChallengeAnswer({
      challengeId: spamRisk.challenge!.id,
      answer: expectedAns,
      uid: 'uid_bob_real',
    });
    assert.equal(replayVerify.ok, false, 'Passed challenge must not be reusable');

    // 6. Authentic creator rewards & promote & shop & brand deals
    const fakeClaim = store.claimCreatorRewardsFromViews({
      uid: 'uid_alice_real',
      handle: '@alice_real',
      clientTotalViews: 50000, // attempt to fabricate 50,000 views
    });
    assert.equal(fakeClaim.ok, false, 'Fabricated clientTotalViews must be rejected');

    // Give Alice VC for promote test
    db.prepare(
      `INSERT INTO wallets (uid, handle, purchased_coins, bonus_coins, gift_spending_vc, bonus_spending_vc, total_earnings_kes, pending_earnings_kes, available_earnings_kes, withdrawn_kes, daily_spent_vc, daily_reset_key, monthly_spent_vc, monthly_reset_key, updated_at)
       VALUES ('uid_alice_real', '@alice_real', 5000, 0, 0, 0, 0, 0, 0, 0, 0, '2026-12-18', 0, '2026-12', ?)
       ON CONFLICT(uid) DO UPDATE SET purchased_coins = 5000`
    ).run(now);
    const promo = store.promoteVideoPost({
      uid: 'uid_alice_real',
      handle: '@alice_real',
      postId: post.id,
      tierId: 'boost_starter',
    });
    assert.equal(promo.ok, true);
    assert.equal(promo.promo?.impressionsAdded, 0, 'Promote must NOT inject fake initial views');
    const postAfterPromo = store.getServerSocialPostById(post.id);
    assert.equal(postAfterPromo?.views, 1, 'Post views must remain authentic (1 real view)');

    // Self-purchase block in Creator Shop
    const shopRes = store.createCreatorShopItem({
      uid: 'uid_alice_real',
      handle: '@alice_real',
      title: 'Alice LUT Pack',
      category: 'Presets',
      priceUsd: 5,
    });
    assert.equal(shopRes.ok, true);
    const selfBuy = store.purchaseCreatorShopItem({
      buyerUid: 'uid_alice_real',
      buyerHandle: '@alice_real',
      itemId: shopRes.item!.id,
    });
    assert.equal(selfBuy.ok, false, 'Self-purchase must be blocked');

    // Brand campaign rejects insufficient verified views
    const brandAttempt = store.submitBrandCampaignDeal({
      uid: 'uid_alice_real',
      handle: '@alice_real',
      campaignId: 'camp_afrobeats_drop',
      postId: post.id,
    });
    assert.equal(brandAttempt.ok, false, 'Brand campaign must reject posts below min verified views');

    // 7. Admin anti-bot overview & manual suspend/restore
    const overview = antiBot.getAntiBotAdminOverview();
    assert.equal(overview.stats.verifiedLikes, 1);
    assert.equal(overview.stats.qualifiedViews, 1);
    assert.equal(overview.stats.verifiedFollows, 1);

    const suspendRes = antiBot.applyAdminAntiBotReview({
      adminUid: 'official-vybeconnect01',
      targetUid: 'uid_bob_real',
      action: 'suspend',
      reason: 'Confirmed abuse test',
    });
    assert.equal(suspendRes.ok, true);
    assert.equal(antiBot.isAccountSuspended('uid_bob_real'), true);

    const blockedWhileSuspended = antiBot.checkAndScoreInteractionRisk({
      uid: 'uid_bob_real',
      action: 'like',
      ipHash,
    });
    assert.equal(blockedWhileSuspended.code, 'ACCOUNT_SUSPENDED');

    const restoreRes = antiBot.applyAdminAntiBotReview({
      adminUid: 'official-vybeconnect01',
      targetUid: 'uid_bob_real',
      action: 'restore',
      reason: 'Appeal approved',
    });
    assert.equal(restoreRes.ok, true);
    assert.equal(antiBot.isAccountSuspended('uid_bob_real'), false);

    console.log('ALL 7 ZERO-BOTS INTEGRITY SAFEGUARDS PASSED');
  } finally {
    resetSqlDbForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
