import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import {
  buildSafeDmPreviewLabel,
  computeThreadUnreadCount,
  computeTotalInboxUnread,
  isQuarantinedE2eeMessage,
} from '../src/lib/inboxUnread';
import type { DirectMessageThread, InboxNotification } from '../src/types/vybe';

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-prod-inbox-'));
  const dbPath = path.join(tmpDir, 'vybe.test.sqlite');
  process.env.NODE_ENV = 'test';
  process.env.APP_ENV = 'staging';
  process.env.VYBE_DB_PATH = dbPath;

  const { getSqlDbPath, resolveAppEnvironment, getSqlDb } = await import('../server/sqlDb');
  assert.equal(resolveAppEnvironment(), 'staging');
  assert.equal(getSqlDbPath(), path.resolve(dbPath));

  delete process.env.VYBE_DB_PATH;
  assert.ok(getSqlDbPath().endsWith('vybe.staging.sqlite'), 'staging should use vybe.staging.sqlite by default');
  process.env.VYBE_DB_PATH = dbPath;

  const {
    ensureServerWallet,
    createServerDirectMessageWithStatus,
    listAllServerDirectMessagesForUser,
    isUserParticipantInThread,
    deleteServerDirectMessageThread,
    createUserNotification,
    getUnreadNotificationCountForUid,
    markConversationMessagesRead,
  } = await import('../server/store');

  // Initialize DB schema
  getSqlDb();

  // 1. Brand-new users start with 0 conversations
  const u1 = 'real_user_alpha_001';
  const u2 = 'real_user_beta_002';
  const u3 = 'real_user_gamma_003';
  ensureServerWallet(u1, '@alpha_real');
  ensureServerWallet(u2, '@beta_real');
  ensureServerWallet(u3, '@gamma_real');

  assert.equal(listAllServerDirectMessagesForUser(u1, '@alpha_real').length, 0);
  assert.equal(getUnreadNotificationCountForUid(u1), 0);

  // 2. Real 2-user text + voice + idempotency (`clientRequestId`)
  const first = createServerDirectMessageWithStatus({
    threadId: `dm_${u1}__${u2}`,
    senderUid: u1,
    senderHandle: '@alpha_real',
    recipientUid: u2,
    recipientHandle: '@beta_real',
    text: 'Hello real world',
    messageType: 'text',
    clientRequestId: 'cid-msg-1',
  });
  assert.equal(first.duplicate, false);

  const dup = createServerDirectMessageWithStatus({
    threadId: `dm_${u1}__${u2}`,
    senderUid: u1,
    senderHandle: '@alpha_real',
    recipientUid: u2,
    recipientHandle: '@beta_real',
    text: 'Hello real world',
    messageType: 'text',
    clientRequestId: 'cid-msg-1',
  });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.message.id, first.message.id);

  createUserNotification({
    uid: u2,
    kind: 'dm',
    senderUid: u1,
    senderHandle: '@alpha_real',
    senderName: 'Alpha',
    threadId: first.message.conversationId,
    sourceMessageId: first.message.id,
    title: 'Alpha',
    body: 'Hello real world',
  });
  assert.equal(getUnreadNotificationCountForUid(u2), 1);

  // 3. Strict participant ownership check (non-participant u3 rejected!)
  assert.equal(isUserParticipantInThread(first.message.conversationId!, u1, '@alpha_real'), true);
  assert.equal(isUserParticipantInThread(first.message.conversationId!, u2, '@beta_real'), true);
  assert.equal(isUserParticipantInThread(first.message.conversationId!, u3, '@gamma_real'), false);

  const unauthorizedDel = deleteServerDirectMessageThread({
    threadId: first.message.conversationId!,
    uid: u3,
    handle: '@gamma_real',
  });
  assert.equal(unauthorizedDel.authorized, false);
  assert.equal(listAllServerDirectMessagesForUser(u2, '@beta_real').length, 1);

  // 4. Mark read clears unread count reliably
  markConversationMessagesRead({
    recipientUid: u2,
    recipientHandle: '@beta_real',
    threadId: first.message.conversationId,
  });
  assert.equal(getUnreadNotificationCountForUid(u2), 0);

  // 5. Authorized participant delete removes thread messages & notifications
  const authorizedDel = deleteServerDirectMessageThread({
    threadId: first.message.conversationId!,
    uid: u1,
    handle: '@alpha_real',
  });
  assert.equal(authorizedDel.authorized, true);
  assert.equal(authorizedDel.deletedMessages, 1);
  assert.equal(listAllServerDirectMessagesForUser(u1, '@alpha_real').length, 0);

  // 6. Single-source-of-truth unread helpers (exclude muted, archived, failed, quarantined)
  const sampleThreads: DirectMessageThread[] = [
    {
      id: 't1',
      handle: '@beta_real',
      name: 'Beta',
      initials: 'BR',
      preview: 'Hi',
      time: '12:00',
      unread: true,
      unreadCount: 99, // intentionally stale — helper computes from real messages!
      messages: [
        { id: 'm1', sender: '@beta_real', text: 'Real unread', time: '12:00', isMe: false, readStatus: false, deliveryStatus: 'delivered' },
        { id: 'm2', sender: '@beta_real', text: '[Encrypted message — peer key unavailable on this device]', time: '12:01', isMe: false, readStatus: false, e2eeDecryptFailed: true, e2eeErrorReason: 'missing_peer_key' },
        { id: 'm3', sender: '@alpha_real', text: 'Failed out', time: '12:02', isMe: true, uploadStatus: 'failed' },
      ],
    },
    {
      id: 't2',
      handle: '@muted',
      name: 'Muted',
      initials: 'MU',
      preview: 'Muted msg',
      time: '12:00',
      unread: true,
      muted: true,
      messages: [{ id: 'm4', sender: '@muted', text: 'Shh', time: '12:00', isMe: false, readStatus: false }],
    },
    {
      id: 't3',
      handle: '@archived',
      name: 'Archived',
      initials: 'AR',
      preview: 'Old msg',
      time: '12:00',
      unread: true,
      archived: true,
      messages: [{ id: 'm5', sender: '@archived', text: 'Old', time: '12:00', isMe: false, readStatus: false }],
    },
  ];
  assert.equal(computeThreadUnreadCount(sampleThreads[0]), 1);
  assert.equal(computeThreadUnreadCount(sampleThreads[1]), 0);
  assert.equal(computeThreadUnreadCount(sampleThreads[2]), 0);
  assert.equal(isQuarantinedE2eeMessage(sampleThreads[0].messages[1]), true);
  assert.equal(
    buildSafeDmPreviewLabel('text', '[Encrypted message — peer key unavailable on this device]', undefined, undefined, { e2eeDecryptFailed: true, e2eeErrorReason: 'missing_peer_key' }),
    'Encrypted message · Key sync needed'
  );

  const sampleNotifs: InboxNotification[] = [
    { id: 1, category: 'dm', text: 'dup dm', time: '1m', unread: true },
    { id: 2, category: 'social', text: 'Liked your video', time: '2m', unread: true },
  ];
  assert.equal(computeTotalInboxUnread(sampleThreads, sampleNotifs), 2); // 1 real unread DM + 1 social

  // 7. Cleanup script dry-run + apply removes only demo/bot/orphaned rows and preserves real users
  const rawDb = new DatabaseSync(dbPath);
  rawDb.prepare(
    `INSERT INTO user_accounts (uid, handle, display_name, email, role, account_status, age_verified, created_at, updated_at)
     VALUES (?, '@alpha_real', 'Alpha Real', 'alpha@vybeconnect.app', 'user', 'active', 1, '2026-01-01', '2026-01-01')`
  ).run(u1);
  rawDb.prepare(
    `INSERT INTO user_accounts (uid, handle, display_name, email, role, account_status, age_verified, created_at, updated_at)
     VALUES ('creator_zuri_decks', '@zuri_decks', 'Zuri', '', 'user', 'active', 1, '2026-01-01', '2026-01-01')`
  ).run();
  rawDb.prepare(
    `INSERT INTO direct_messages (id, thread_id, sender_uid, sender_handle, recipient_uid, recipient_handle, text, message_type, delivery_status, read_status, created_at)
     VALUES ('dm_demo_1', 'dm-zuri', 'creator_zuri_decks', '@zuri_decks', ?, '@alpha_real', 'Shared studio snapshot.jpg', 'text', 'sent', 0, '2026-01-01')`
  ).run(u1);
  rawDb.close();

  const dryOut = execFileSync('npx', ['tsx', 'scripts/cleanup_demo_data.ts'], {
    env: { ...process.env, VYBE_DB_PATH: dbPath },
    encoding: 'utf8',
  });
  assert.ok(dryOut.includes('"DRY_RUN"'));
  assert.ok(dryOut.includes('"demoUsers": 1'));
  assert.ok(dryOut.includes('"demoMessages": 1'));

  assert.throws(
    () =>
      execFileSync('npx', ['tsx', 'scripts/cleanup_demo_data.ts', '--apply'], {
        env: { ...process.env, VYBE_DB_PATH: dbPath },
        encoding: 'utf8',
        stdio: 'pipe',
      }),
    'cleanup_demo_data.ts --apply must refuse to run without --backup='
  );

  const backupPath = path.join(tmpDir, 'cleanup-backup.json');
  const applyOut = execFileSync(
    'npx',
    ['tsx', 'scripts/cleanup_demo_data.ts', '--apply', `--backup=${backupPath}`],
    {
      env: { ...process.env, VYBE_DB_PATH: dbPath },
      encoding: 'utf8',
    }
  );
  assert.ok(applyOut.includes('"applied": true'));
  assert.ok(fs.existsSync(backupPath), 'Cleanup backup JSON must be written before apply');
  const backupData = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as {
    tables?: { user_accounts?: Array<{ handle?: string }>; direct_messages?: Array<{ id?: string }> };
  };
  assert.equal(backupData.tables?.user_accounts?.length, 1);
  assert.equal(backupData.tables?.direct_messages?.length, 1);

  const verifyDb = new DatabaseSync(dbPath);
  const demoRemaining = verifyDb
    .prepare("SELECT COUNT(*) AS cnt FROM user_accounts WHERE lower(handle) = '@zuri_decks'")
    .get() as { cnt: number };
  const realRemaining = verifyDb
    .prepare("SELECT COUNT(*) AS cnt FROM user_accounts WHERE uid = ?")
    .get(u1) as { cnt: number };
  verifyDb.close();

  assert.equal(demoRemaining.cnt, 0);
  assert.equal(realRemaining.cnt, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('PASS: production_inbox_audit.test.ts');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
