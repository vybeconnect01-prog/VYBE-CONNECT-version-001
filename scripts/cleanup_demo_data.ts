#!/usr/bin/env node
/**
 * One-time safe cleanup script for Vybe Connect SQLite database.
 * Removes legacy demo/test threads, known seeded dummy/bot accounts, and orphaned messages/notifications.
 *
 * SAFE BY DEFAULT: Runs in --dry-run mode unless --apply is explicitly passed.
 *
 * Usage:
 *   npx tsx scripts/cleanup_demo_data.ts          # dry-run preview (0 writes)
 *   npx tsx scripts/cleanup_demo_data.ts --apply  # execute cleanup transaction
 *   VYBE_DB_PATH=.vybe-data/vybe.staging.sqlite npx tsx scripts/cleanup_demo_data.ts --apply
 */

import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const DEMO_HANDLES = [
  '@zuri_decks',
  '@dj_kairo_nbo',
  '@tobiwaves',
  '@milasolaire',
  '@amina_ke',
  '@tasha_v',
  '@dev_sam',
  '@nia_glow',
  '@kofi_builds',
];

const DEMO_UIDS = [
  'creator-zuri',
  'creator-nbo',
  'creator-tobi',
  'creator-mila',
  'creator-amina',
  'creator-kofi',
  'creator_zuri',
  'creator_mila',
  'creator_zuri_decks',
  'creator_dj_kairo',
  'creator_amina_ke',
  'creator_tobiwaves',
  'creator_milasolaire',
  'creator_tasha_v',
  'creator_dev_sam',
  'creator_nia_glow',
  'creator_kofi_builds',
  'guest-preview',
];

const DEMO_THREAD_IDS = [
  'dm-zuri',
  'dm-kairo',
  'dm-tobi',
  'dm-mila',
  'grp-builders',
];

const DEMO_POST_IDS = ['v1', 'v2', 'v3', 'v4'];

function resolveDbPath(): string {
  const override = process.env.VYBE_DB_PATH?.trim();
  if (override) return path.resolve(override);
  const env = (process.env.APP_ENV || process.env.NODE_ENV || 'development').toLowerCase();
  if (env === 'staging') return path.resolve(process.cwd(), '.vybe-data', 'vybe.staging.sqlite');
  return path.resolve(process.cwd(), '.vybe-data', 'vybe.sqlite');
}

function placeholders(arr: string[]): string {
  return arr.map(() => '?').join(',');
}

function main() {
  const apply = process.argv.includes('--apply');
  const dbPath = resolveDbPath();
  const db = new DatabaseSync(dbPath);

  const lowerHandles = DEMO_HANDLES.map((h) => h.toLowerCase());

  const dummyUsers = db
    .prepare(
      `SELECT uid, handle, email FROM user_accounts
       WHERE (uid IN (${placeholders(DEMO_UIDS)}) OR lower(handle) IN (${placeholders(lowerHandles)}))
         AND (email = '' OR email LIKE '%@example.com' OR email LIKE '%@test.local')
         AND uid NOT IN (SELECT uid FROM wallets WHERE purchased_coins > 0 OR total_earnings_kes > 0)`
    )
    .all(...DEMO_UIDS, ...lowerHandles) as Array<{ uid: string; handle: string; email: string }>;

  const demoMessages = db
    .prepare(
      `SELECT id, thread_id, sender_handle, recipient_handle FROM direct_messages
       WHERE thread_id IN (${placeholders(DEMO_THREAD_IDS)})
          OR sender_uid IN (${placeholders(DEMO_UIDS)})
          OR recipient_uid IN (${placeholders(DEMO_UIDS)})
          OR lower(sender_handle) IN (${placeholders(lowerHandles)})
          OR lower(recipient_handle) IN (${placeholders(lowerHandles)})
          OR text = 'Shared studio snapshot.jpg'`
    )
    .all(...DEMO_THREAD_IDS, ...DEMO_UIDS, ...DEMO_UIDS, ...lowerHandles, ...lowerHandles) as Array<{
    id: string;
    thread_id: string;
  }>;

  const orphanedNotifications = db
    .prepare(
      `SELECT id FROM user_notifications
       WHERE uid NOT IN (SELECT uid FROM user_accounts)
          OR (source_message_id IS NOT NULL AND source_message_id != '' AND source_message_id NOT IN (SELECT id FROM direct_messages))
          OR thread_id IN (${placeholders(DEMO_THREAD_IDS)})
          OR lower(sender_handle) IN (${placeholders(lowerHandles)})`
    )
    .all(...DEMO_THREAD_IDS, ...lowerHandles) as Array<{ id: string }>;

  const demoPosts = db
    .prepare(
      `SELECT id FROM social_posts
       WHERE id IN (${placeholders(DEMO_POST_IDS)})
          OR author_uid IN (${placeholders(DEMO_UIDS)})
          OR lower(author_handle) IN (${placeholders(lowerHandles)})`
    )
    .all(...DEMO_POST_IDS, ...DEMO_UIDS, ...lowerHandles) as Array<{ id: string }>;

  const orphanedMessages = db
    .prepare(
      `SELECT id FROM direct_messages
       WHERE (sender_uid IS NULL OR sender_uid = '')
         AND (recipient_uid IS NULL OR recipient_uid = '')`
    )
    .all() as Array<{ id: string }>;

  console.log(
    JSON.stringify(
      {
        mode: apply ? 'APPLY' : 'DRY_RUN',
        dbPath,
        candidates: {
          demoUsers: dummyUsers.length,
          demoMessages: demoMessages.length,
          orphanedMessages: orphanedMessages.length,
          orphanedNotifications: orphanedNotifications.length,
          demoPosts: demoPosts.length,
        },
        sampleDemoUsers: dummyUsers.slice(0, 10),
      },
      null,
      2
    )
  );

  if (!apply) {
    console.log('\nDry run complete — 0 rows modified. Pass --apply to execute cleanup.');
    db.close();
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const delMsgs = db
      .prepare(
        `DELETE FROM direct_messages
         WHERE thread_id IN (${placeholders(DEMO_THREAD_IDS)})
            OR sender_uid IN (${placeholders(DEMO_UIDS)})
            OR recipient_uid IN (${placeholders(DEMO_UIDS)})
            OR lower(sender_handle) IN (${placeholders(lowerHandles)})
            OR lower(recipient_handle) IN (${placeholders(lowerHandles)})
            OR text = 'Shared studio snapshot.jpg'
            OR ((sender_uid IS NULL OR sender_uid = '') AND (recipient_uid IS NULL OR recipient_uid = ''))`
      )
      .run(...DEMO_THREAD_IDS, ...DEMO_UIDS, ...DEMO_UIDS, ...lowerHandles, ...lowerHandles);

    const delNotifs = db
      .prepare(
        `DELETE FROM user_notifications
         WHERE uid NOT IN (SELECT uid FROM user_accounts)
            OR (source_message_id IS NOT NULL AND source_message_id != '' AND source_message_id NOT IN (SELECT id FROM direct_messages))
            OR thread_id IN (${placeholders(DEMO_THREAD_IDS)})
            OR lower(sender_handle) IN (${placeholders(lowerHandles)})`
      )
      .run(...DEMO_THREAD_IDS, ...lowerHandles);

    const delPosts = db
      .prepare(
        `DELETE FROM social_posts
         WHERE id IN (${placeholders(DEMO_POST_IDS)})
            OR author_uid IN (${placeholders(DEMO_UIDS)})
            OR lower(author_handle) IN (${placeholders(lowerHandles)})`
      )
      .run(...DEMO_POST_IDS, ...DEMO_UIDS, ...lowerHandles);

    const delUsers = db
      .prepare(
        `DELETE FROM user_accounts
         WHERE (uid IN (${placeholders(DEMO_UIDS)}) OR lower(handle) IN (${placeholders(lowerHandles)}))
           AND (email = '' OR email LIKE '%@example.com' OR email LIKE '%@test.local')
           AND uid NOT IN (SELECT uid FROM wallets WHERE purchased_coins > 0 OR total_earnings_kes > 0)`
      )
      .run(...DEMO_UIDS, ...lowerHandles);

    db.exec('COMMIT');
    console.log(
      JSON.stringify(
        {
          applied: true,
          deleted: {
            demoMessages: Number(delMsgs.changes ?? 0),
            orphanedNotifications: Number(delNotifs.changes ?? 0),
            demoPosts: Number(delPosts.changes ?? 0),
            demoUsers: Number(delUsers.changes ?? 0),
          },
        },
        null,
        2
      )
    );
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.close();
  }
}

main();
