import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  KNOWN_SEEDED_DUMMY_UIDS,
  KNOWN_SEEDED_HANDLES,
  KNOWN_SEEDED_THREAD_IDS,
  isFakeOrSeededChatMessage,
  isFakeOrSeededChatThread,
} from '../src/utils/chatIntegrity';

async function main() {
  // 1. Exact matching unit checks
  for (const uid of KNOWN_SEEDED_DUMMY_UIDS) {
    assert.equal(isFakeOrSeededChatThread({ id: 't1', peerUid: uid, handle: '@someuser' }), true);
    assert.equal(
      isFakeOrSeededChatMessage({ threadId: 't1', senderUid: uid, senderHandle: '@someuser' }),
      true
    );
  }
  for (const handle of KNOWN_SEEDED_HANDLES) {
    assert.equal(isFakeOrSeededChatThread({ id: 't1', peerUid: 'uid_abc12345', handle }), true);
    assert.equal(
      isFakeOrSeededChatMessage({ threadId: 't1', senderUid: 'uid_abc12345', senderHandle: handle }),
      true
    );
  }
  for (const threadId of KNOWN_SEEDED_THREAD_IDS) {
    assert.equal(isFakeOrSeededChatThread({ id: threadId, peerUid: 'uid_abc12345', handle: '@real' }), true);
    assert.equal(isFakeOrSeededChatMessage({ threadId, senderUid: 'uid_abc12345', senderHandle: '@real' }), true);
  }

  // Bot flags blocked
  assert.equal(
    isFakeOrSeededChatMessage({ threadId: 'dm_a__b', senderUid: 'uid_abc12345', senderHandle: '@real', sender_type: 'bot' }),
    true
  );
  assert.equal(
    isFakeOrSeededChatMessage({ threadId: 'dm_a__b', senderUid: 'uid_abc12345', senderHandle: '@real', isBot: true }),
    true
  );
  assert.equal(
    isFakeOrSeededChatThread({ id: 'dm_a__b', peerUid: 'uid_abc12345', handle: '@real', is_bot: true }),
    true
  );

  // Real users, similar handles, and official account preserved
  assert.equal(
    isFakeOrSeededChatThread({ id: 'dm_a__b', peerUid: 'uid_real_user1', handle: '@zuri_decks_fan' }),
    false
  );
  assert.equal(
    isFakeOrSeededChatThread({
      id: 'dm_real__official',
      peerUid: 'official-vybeconnect01',
      handle: '@vybeconnect01',
      isOfficialAccount: true,
    }),
    false
  );
  assert.equal(
    isFakeOrSeededChatMessage({
      threadId: 'dm_real__official',
      senderUid: 'official-vybeconnect01',
      senderHandle: '@vybeconnect01',
      recipientUid: 'uid_real_user1',
      recipientHandle: '@zuri_decks_fan',
    }),
    false
  );

  // 2. Backend SQLite read-path filtering (non-destructive)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-chatfilter-'));
  process.env.VYBE_DB_PATH = path.join(tmpDir, 'test.sqlite');
  process.env.NODE_ENV = 'test';

  const { getSqlDb, resetSqlDbForTest } = await import('../server/sqlDb');
  const store = await import('../server/store');

  try {
    const db = getSqlDb();
    const now = new Date().toISOString();

    const realUser = store.upsertServerUserAccount({
      uid: 'uid_real_chat_1',
      handle: '@real_chat_one',
      displayName: 'Real Chat One',
      email: 'real1@gmail.com',
    });
    const similarReal = store.upsertServerUserAccount({
      uid: 'uid_real_similar',
      handle: '@zuri_decks_fan',
      displayName: 'Zuri Fan Real',
      email: 'zurifan@gmail.com',
    });

    // Inject unpurged fake account & DM directly into SQLite
    db.prepare(
      `INSERT INTO user_accounts (uid, handle, display_name, email, role, account_status, age_verified, created_at, updated_at)
       VALUES ('creator_zuri_decks', '@zuri_decks', 'Zuri Fake', '', 'user', 'active', 1, ?, ?)`
    ).run(now, now);
    db.prepare(
      `INSERT INTO user_accounts (uid, handle, display_name, email, role, account_status, age_verified, created_at, updated_at)
       VALUES ('uid_bot_kairo_legacy', '@dj_kairo_nbo', 'Kairo Bot', 'kairo@vybe.test', 'user', 'active', 1, ?, ?)`
    ).run(now, now);
    db.prepare(
      `INSERT INTO direct_messages (id, thread_id, sender_uid, sender_handle, recipient_uid, recipient_handle, text, delivery_status, read_status, created_at)
       VALUES ('dm_fake_1', 'dm-zuri', 'creator_zuri_decks', '@zuri_decks', ?, ?, 'Fake hi', 'sent', 0, ?)`
    ).run(realUser.uid, realUser.handle, now);
    db.prepare(
      `INSERT INTO direct_messages (id, thread_id, sender_uid, sender_handle, recipient_uid, recipient_handle, text, delivery_status, read_status, created_at)
       VALUES ('dm_real_1', 'dm_uid_real_chat_1__uid_real_similar', ?, ?, ?, ?, 'Real hello', 'sent', 0, ?)`
    ).run(similarReal.uid, similarReal.handle, realUser.uid, realUser.handle, now);

    // Messages read path hides fake DM and keeps real DM
    const inboxMsgs = store.listAllServerDirectMessagesForUser(realUser.uid, realUser.handle);
    assert.equal(inboxMsgs.length, 1);
    assert.equal(inboxMsgs[0]?.id, 'dm_real_1');

    const threadMsgs = store.listServerDirectMessages('dm-zuri');
    assert.equal(threadMsgs.length, 0);

    // Resolve & search hide unprotected seeded accounts, keep real & similar-handle humans
    assert.equal(store.resolvePublicVybeUser({ handle: '@zuri_decks' }), null);
    assert.equal(store.resolvePublicVybeUser({ uid: 'uid_bot_kairo_legacy' }), null);
    assert.ok(store.resolvePublicVybeUser({ handle: '@zuri_decks_fan' }));

    const searchResults = store.searchPublicVybeUsers({ viewerUid: realUser.uid, query: 'zuri' });
    assert.equal(
      searchResults.some((u) => u.handle.toLowerCase() === '@zuri_decks'),
      false
    );
    assert.equal(
      searchResults.some((u) => u.handle.toLowerCase() === '@zuri_decks_fan'),
      true
    );

    // A genuine account with a real Gmail reusing a legacy handle stays protected
    db.prepare(
      `INSERT INTO user_accounts (uid, handle, display_name, email, role, account_status, age_verified, created_at, updated_at)
       VALUES ('uid_real_person_amina', '@amina_ke', 'Real Amina', 'amina.real@gmail.com', 'user', 'active', 1, ?, ?)`
    ).run(now, now);
    assert.ok(store.resolvePublicVybeUser({ handle: '@amina_ke' }));

    console.log('ALL CHAT FAKE ACCOUNT FILTER TESTS PASSED');
  } finally {
    resetSqlDbForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
