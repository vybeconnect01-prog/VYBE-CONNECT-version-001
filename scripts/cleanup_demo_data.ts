#!/usr/bin/env node
/**
 * Safe, reversible cleanup script for Vybe Connect SQLite database.
 * Removes legacy seeded dummy/bot accounts (zuri_decks, milasolaire, dj_kairo_nbo, tobiwaves,
 * and legacy placeholder IDs), their associated conversations/messages/notifications, and
 * orphaned engagement/analytics rows — while strictly preserving all genuine user accounts,
 * official @vybeconnect01 account, wallets, creator earnings, and real messages/media.
 *
 * SAFE BY DEFAULT:
 *   - Opens the database READ-ONLY unless --apply or --restore is passed.
 *   - Never creates a new empty SQLite file if the target DB does not exist.
 *   - Supports --backup=<path.json> to export every row selected for deletion before cleanup.
 *   - Supports --restore=<path.json> to reversibly re-insert backed-up rows in a transaction.
 *
 * Usage:
 *   npx tsx scripts/cleanup_demo_data.ts
 *   npx tsx scripts/cleanup_demo_data.ts --backup=./bot-backup.json
 *   npx tsx scripts/cleanup_demo_data.ts --backup=./bot-backup.json --apply
 *   npx tsx scripts/cleanup_demo_data.ts --restore=./bot-backup.json
 */

import fs from 'node:fs';
import path from 'node:path';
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

function getArgValue(prefix: string): string | null {
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() || null : null;
}

function placeholders(arr: string[]): string {
  return arr.map(() => '?').join(',');
}

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
    .get(name) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function restoreFromBackup(dbPath: string, backupPath: string) {
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup file not found: ${backupPath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as {
    tables?: Record<string, Array<Record<string, unknown>>>;
  };
  const tables = parsed.tables || {};
  const db = new DatabaseSync(dbPath);
  const restoredCounts: Record<string, number> = {};
  const insertOrder = [
    'user_accounts',
    'social_posts',
    'post_comments',
    'direct_messages',
    'user_notifications',
    'friendships',
    'follows',
    'user_presence',
    'post_likes',
    'post_reposts',
    'post_saves',
    'post_views',
    'watch_history',
    'profile_views',
    'recommendation_events',
  ];

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const tableName of insertOrder) {
      const rows = tables[tableName];
      if (!rows || rows.length === 0 || !tableExists(db, tableName)) continue;
      let count = 0;
      for (const row of rows) {
        const cols = Object.keys(row);
        if (cols.length === 0) continue;
        const colSql = cols.map((c) => `"${c.replace(/"/g, '')}"`).join(', ');
        const qMarks = placeholders(cols);
        const vals = cols.map((c) => {
          const v = row[c];
          return v === undefined ? null : (v as string | number | bigint | Uint8Array | null);
        });
        db.prepare(`INSERT OR IGNORE INTO "${tableName}" (${colSql}) VALUES (${qMarks})`).run(...vals);
        count += 1;
      }
      restoredCounts[tableName] = count;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.close();
  }

  console.log(JSON.stringify({ mode: 'RESTORE', dbPath, backupPath, restoredCounts }, null, 2));
}

function main() {
  const apply = process.argv.includes('--apply');
  const backupPath = getArgValue('--backup=');
  const restorePath = getArgValue('--restore=');
  const dbPath = resolveDbPath();

  if (apply && !backupPath) {
    throw new Error('Refusing to run --apply without --backup=<path.json> so deletions stay reversible.');
  }

  if (restorePath) {
    restoreFromBackup(dbPath, path.resolve(restorePath));
    return;
  }

  if (!fs.existsSync(dbPath)) {
    console.log(
      JSON.stringify(
        {
          mode: apply ? 'APPLY' : 'DRY_RUN',
          dbPath,
          exists: false,
          message: 'No SQLite database file found at target path. Zero files created or modified.',
        },
        null,
        2
      )
    );
    return;
  }

  const db = new DatabaseSync(dbPath, { readOnly: !apply });
  if (!tableExists(db, 'user_accounts')) {
    console.log(
      JSON.stringify(
        {
          mode: apply ? 'APPLY' : 'DRY_RUN',
          dbPath,
          exists: true,
          initialized: false,
          message: 'SQLite database has no Vybe Connect tables yet. Zero rows modified.',
        },
        null,
        2
      )
    );
    db.close();
    return;
  }

  const lowerHandles = DEMO_HANDLES.map((h) => h.toLowerCase());
  const hasWallets = tableExists(db, 'wallets');
  const walletGuard = hasWallets
    ? 'AND uid NOT IN (SELECT uid FROM wallets WHERE purchased_coins > 0 OR total_earnings_kes > 0)'
    : '';

  const potentialUsers = db
    .prepare(
      `SELECT u.uid, u.handle, u.email${
        hasWallets
          ? ', COALESCE(w.purchased_coins, 0) AS purchased_coins, COALESCE(w.total_earnings_kes, 0) AS total_earnings_kes'
          : ', 0 AS purchased_coins, 0 AS total_earnings_kes'
      }
       FROM user_accounts u
       ${hasWallets ? 'LEFT JOIN wallets w ON w.uid = u.uid' : ''}
       WHERE u.uid = 'official-vybeconnect01'
          OR u.uid IN (${placeholders(DEMO_UIDS)})
          OR lower(u.handle) IN (${placeholders(lowerHandles)})`
    )
    .all(...DEMO_UIDS, ...lowerHandles) as Array<Record<string, unknown>>;

  const protectedUids = new Set<string>(['official-vybeconnect01']);
  const protectedHandles = new Set<string>(['@vybeconnect01']);
  for (const row of potentialUsers) {
    const uid = String(row.uid || '');
    const email = String(row.email || '').trim().toLowerCase();
    const hasRealEmail = Boolean(
      email &&
        !email.endsWith('@example.com') &&
        !email.endsWith('@test.local') &&
        !email.endsWith('@vybe.test')
    );
    const hasValue = Number(row.purchased_coins || 0) > 0 || Number(row.total_earnings_kes || 0) > 0;
    if (uid === 'official-vybeconnect01' || hasRealEmail || hasValue) {
      if (uid) protectedUids.add(uid);
      const h = String(row.handle || '').trim().toLowerCase();
      if (h) protectedHandles.add(h);
    }
  }

  const dummyUsers = db
    .prepare(
      `SELECT * FROM user_accounts
       WHERE uid != 'official-vybeconnect01'
         AND (uid IN (${placeholders(DEMO_UIDS)}) OR lower(handle) IN (${placeholders(lowerHandles)}))
         AND (email = '' OR lower(email) LIKE '%@example.com' OR lower(email) LIKE '%@test.local' OR lower(email) LIKE '%@vybe.test')
         ${walletGuard}`
    )
    .all(...DEMO_UIDS, ...lowerHandles) as Array<Record<string, unknown>>;

  const targetUids = dummyUsers.map((u) => String(u.uid));
  const rawUidPool = Array.from(new Set([...DEMO_UIDS, ...targetUids])).filter((u) => !protectedUids.has(u));
  const rawHandlePool = lowerHandles.filter((h) => !protectedHandles.has(h));
  const safeUidPool = rawUidPool.length > 0 ? rawUidPool : ['__none__'];
  const safeHandles = rawHandlePool.length > 0 ? rawHandlePool : ['__none__'];

  const demoMessages = tableExists(db, 'direct_messages')
    ? (db
        .prepare(
          `SELECT * FROM direct_messages
           WHERE thread_id IN (${placeholders(DEMO_THREAD_IDS)})
              OR sender_uid IN (${placeholders(safeUidPool)})
              OR recipient_uid IN (${placeholders(safeUidPool)})
              OR lower(sender_handle) IN (${placeholders(safeHandles)})
              OR lower(recipient_handle) IN (${placeholders(safeHandles)})`
        )
        .all(...DEMO_THREAD_IDS, ...safeUidPool, ...safeUidPool, ...safeHandles, ...safeHandles) as Array<
        Record<string, unknown>
      >)
    : [];

  const orphanedNotifications = tableExists(db, 'user_notifications')
    ? (db
        .prepare(
          `SELECT * FROM user_notifications
           WHERE uid NOT IN (SELECT uid FROM user_accounts)
              OR (source_message_id IS NOT NULL AND source_message_id != '' AND source_message_id NOT IN (SELECT id FROM direct_messages))
              OR thread_id IN (${placeholders(DEMO_THREAD_IDS)})
              OR sender_uid IN (${placeholders(safeUidPool)})
              OR lower(sender_handle) IN (${placeholders(safeHandles)})`
        )
        .all(...DEMO_THREAD_IDS, ...safeUidPool, ...safeHandles) as Array<Record<string, unknown>>)
    : [];

  const demoPosts = tableExists(db, 'social_posts')
    ? (db
        .prepare(
          `SELECT * FROM social_posts
           WHERE (id IN (${placeholders(DEMO_POST_IDS)}) AND author_uid IN (${placeholders(safeUidPool)}))
              OR author_uid IN (${placeholders(safeUidPool)})
              OR lower(author_handle) IN (${placeholders(safeHandles)})`
        )
        .all(...DEMO_POST_IDS, ...safeUidPool, ...safeUidPool, ...safeHandles) as Array<
        Record<string, unknown>
      >)
    : [];

  const demoPostIds = demoPosts.map((p) => String(p.id));
  const postComments =
    tableExists(db, 'post_comments') && demoPostIds.length > 0
      ? (db
          .prepare(`SELECT * FROM post_comments WHERE post_id IN (${placeholders(demoPostIds)})`)
          .all(...demoPostIds) as Array<Record<string, unknown>>)
      : [];

  const friendships = tableExists(db, 'friendships')
    ? (db
        .prepare(
          `SELECT * FROM friendships
           WHERE id LIKE 'fr_seed_%'
              OR requester_uid IN (${placeholders(safeUidPool)})
              OR target_uid IN (${placeholders(safeUidPool)})
              OR lower(requester_handle) IN (${placeholders(safeHandles)})
              OR lower(target_handle) IN (${placeholders(safeHandles)})`
        )
        .all(...safeUidPool, ...safeUidPool, ...safeHandles, ...safeHandles) as Array<Record<string, unknown>>)
    : [];

  const follows = tableExists(db, 'follows')
    ? (db
        .prepare(
          `SELECT * FROM follows
           WHERE follower_uid IN (${placeholders(safeUidPool)})
              OR lower(target_handle) IN (${placeholders(safeHandles)})`
        )
        .all(...safeUidPool, ...safeHandles) as Array<Record<string, unknown>>)
    : [];

  const userPresence = tableExists(db, 'user_presence')
    ? (db
        .prepare(`SELECT * FROM user_presence WHERE uid IN (${placeholders(safeUidPool)})`)
        .all(...safeUidPool) as Array<Record<string, unknown>>)
    : [];

  const postLikes = tableExists(db, 'post_likes')
    ? (db
        .prepare(`SELECT * FROM post_likes WHERE uid IN (${placeholders(safeUidPool)})`)
        .all(...safeUidPool) as Array<Record<string, unknown>>)
    : [];

  const postReposts = tableExists(db, 'post_reposts')
    ? (db
        .prepare(`SELECT * FROM post_reposts WHERE uid IN (${placeholders(safeUidPool)})`)
        .all(...safeUidPool) as Array<Record<string, unknown>>)
    : [];

  const postSaves = tableExists(db, 'post_saves')
    ? (db
        .prepare(`SELECT * FROM post_saves WHERE uid IN (${placeholders(safeUidPool)})`)
        .all(...safeUidPool) as Array<Record<string, unknown>>)
    : [];

  const postViews = tableExists(db, 'post_views')
    ? (db
        .prepare(`SELECT * FROM post_views WHERE uid IN (${placeholders(safeUidPool)})`)
        .all(...safeUidPool) as Array<Record<string, unknown>>)
    : [];

  const watchHistory = tableExists(db, 'watch_history')
    ? (db
        .prepare(
          `SELECT * FROM watch_history
           WHERE uid IN (${placeholders(safeUidPool)})
              OR creator_uid IN (${placeholders(safeUidPool)})
              OR lower(creator_handle) IN (${placeholders(safeHandles)})`
        )
        .all(...safeUidPool, ...safeUidPool, ...safeHandles) as Array<Record<string, unknown>>)
    : [];

  const profileViews = tableExists(db, 'profile_views')
    ? (db
        .prepare(
          `SELECT * FROM profile_views
           WHERE viewer_uid IN (${placeholders(safeUidPool)})
              OR target_uid IN (${placeholders(safeUidPool)})
              OR lower(target_handle) IN (${placeholders(safeHandles)})`
        )
        .all(...safeUidPool, ...safeUidPool, ...safeHandles) as Array<Record<string, unknown>>)
    : [];

  const recommendationEvents = tableExists(db, 'recommendation_events')
    ? (db
        .prepare(`SELECT * FROM recommendation_events WHERE uid IN (${placeholders(safeUidPool)})`)
        .all(...safeUidPool) as Array<Record<string, unknown>>)
    : [];

  const backupPayload = {
    exportedAt: new Date().toISOString(),
    dbPath,
    tables: {
      user_accounts: dummyUsers,
      direct_messages: demoMessages,
      user_notifications: orphanedNotifications,
      social_posts: demoPosts,
      post_comments: postComments,
      friendships,
      follows,
      user_presence: userPresence,
      post_likes: postLikes,
      post_reposts: postReposts,
      post_saves: postSaves,
      post_views: postViews,
      watch_history: watchHistory,
      profile_views: profileViews,
      recommendation_events: recommendationEvents,
    },
  };

  if (backupPath) {
    const resolvedBackup = path.resolve(backupPath);
    fs.writeFileSync(resolvedBackup, JSON.stringify(backupPayload, null, 2), 'utf8');
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? 'APPLY' : 'DRY_RUN',
        dbPath,
        backupWritten: backupPath ? path.resolve(backupPath) : null,
        candidates: {
          demoUsers: dummyUsers.length,
          demoMessages: demoMessages.length,
          orphanedNotifications: orphanedNotifications.length,
          demoPosts: demoPosts.length,
          postComments: postComments.length,
          friendships: friendships.length,
          follows: follows.length,
          userPresence: userPresence.length,
          postLikes: postLikes.length,
          postReposts: postReposts.length,
          postSaves: postSaves.length,
          postViews: postViews.length,
          watchHistory: watchHistory.length,
          profileViews: profileViews.length,
          recommendationEvents: recommendationEvents.length,
        },
        protectedAccountsSkipped: protectedUids.size - 1,
        sampleDemoUsers: dummyUsers.slice(0, 10).map((u) => ({
          uid: u.uid,
          handle: u.handle,
          email: u.email,
        })),
      },
      null,
      2
    )
  );

  if (!apply) {
    console.log('\nDry run complete — 0 rows modified. Pass --apply (with optional --backup=<file.json>) to execute cleanup.');
    db.close();
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const delMsgs = tableExists(db, 'direct_messages')
      ? db
          .prepare(
            `DELETE FROM direct_messages
             WHERE thread_id IN (${placeholders(DEMO_THREAD_IDS)})
                OR sender_uid IN (${placeholders(safeUidPool)})
                OR recipient_uid IN (${placeholders(safeUidPool)})
                OR lower(sender_handle) IN (${placeholders(safeHandles)})
                OR lower(recipient_handle) IN (${placeholders(safeHandles)})`
          )
          .run(...DEMO_THREAD_IDS, ...safeUidPool, ...safeUidPool, ...safeHandles, ...safeHandles)
      : { changes: 0 };

    const delNotifs = tableExists(db, 'user_notifications')
      ? db
          .prepare(
            `DELETE FROM user_notifications
             WHERE uid NOT IN (SELECT uid FROM user_accounts)
                OR (source_message_id IS NOT NULL AND source_message_id != '' AND source_message_id NOT IN (SELECT id FROM direct_messages))
                OR thread_id IN (${placeholders(DEMO_THREAD_IDS)})
                OR sender_uid IN (${placeholders(safeUidPool)})
                OR lower(sender_handle) IN (${placeholders(safeHandles)})`
          )
          .run(...DEMO_THREAD_IDS, ...safeUidPool, ...safeHandles)
      : { changes: 0 };

    const delPostComments =
      tableExists(db, 'post_comments') && demoPostIds.length > 0
        ? db
            .prepare(`DELETE FROM post_comments WHERE post_id IN (${placeholders(demoPostIds)})`)
            .run(...demoPostIds)
        : { changes: 0 };

    const delPosts = tableExists(db, 'social_posts')
      ? db
          .prepare(
            `DELETE FROM social_posts
             WHERE (id IN (${placeholders(DEMO_POST_IDS)}) AND author_uid IN (${placeholders(safeUidPool)}))
                OR author_uid IN (${placeholders(safeUidPool)})
                OR lower(author_handle) IN (${placeholders(safeHandles)})`
          )
          .run(...DEMO_POST_IDS, ...safeUidPool, ...safeUidPool, ...safeHandles)
      : { changes: 0 };

    const delFriendships = tableExists(db, 'friendships')
      ? db
          .prepare(
            `DELETE FROM friendships
             WHERE id LIKE 'fr_seed_%'
                OR requester_uid IN (${placeholders(safeUidPool)})
                OR target_uid IN (${placeholders(safeUidPool)})
                OR lower(requester_handle) IN (${placeholders(safeHandles)})
                OR lower(target_handle) IN (${placeholders(safeHandles)})`
          )
          .run(...safeUidPool, ...safeUidPool, ...safeHandles, ...safeHandles)
      : { changes: 0 };

    const delFollows = tableExists(db, 'follows')
      ? db
          .prepare(
            `DELETE FROM follows
             WHERE follower_uid IN (${placeholders(safeUidPool)})
                OR lower(target_handle) IN (${placeholders(safeHandles)})`
          )
          .run(...safeUidPool, ...safeHandles)
      : { changes: 0 };

    const delPresence = tableExists(db, 'user_presence')
      ? db
          .prepare(`DELETE FROM user_presence WHERE uid IN (${placeholders(safeUidPool)})`)
          .run(...safeUidPool)
      : { changes: 0 };

    const delLikes = tableExists(db, 'post_likes')
      ? db
          .prepare(`DELETE FROM post_likes WHERE uid IN (${placeholders(safeUidPool)})`)
          .run(...safeUidPool)
      : { changes: 0 };

    const delReposts = tableExists(db, 'post_reposts')
      ? db
          .prepare(`DELETE FROM post_reposts WHERE uid IN (${placeholders(safeUidPool)})`)
          .run(...safeUidPool)
      : { changes: 0 };

    const delSaves = tableExists(db, 'post_saves')
      ? db
          .prepare(`DELETE FROM post_saves WHERE uid IN (${placeholders(safeUidPool)})`)
          .run(...safeUidPool)
      : { changes: 0 };

    const delViews = tableExists(db, 'post_views')
      ? db
          .prepare(`DELETE FROM post_views WHERE uid IN (${placeholders(safeUidPool)})`)
          .run(...safeUidPool)
      : { changes: 0 };

    const delWatch = tableExists(db, 'watch_history')
      ? db
          .prepare(
            `DELETE FROM watch_history
             WHERE uid IN (${placeholders(safeUidPool)})
                OR creator_uid IN (${placeholders(safeUidPool)})
                OR lower(creator_handle) IN (${placeholders(safeHandles)})`
          )
          .run(...safeUidPool, ...safeUidPool, ...safeHandles)
      : { changes: 0 };

    const delProfileViews = tableExists(db, 'profile_views')
      ? db
          .prepare(
            `DELETE FROM profile_views
             WHERE viewer_uid IN (${placeholders(safeUidPool)})
                OR target_uid IN (${placeholders(safeUidPool)})
                OR lower(target_handle) IN (${placeholders(safeHandles)})`
          )
          .run(...safeUidPool, ...safeUidPool, ...safeHandles)
      : { changes: 0 };

    const delRecEvents = tableExists(db, 'recommendation_events')
      ? db
          .prepare(`DELETE FROM recommendation_events WHERE uid IN (${placeholders(safeUidPool)})`)
          .run(...safeUidPool)
      : { changes: 0 };

    const delUsers = db
      .prepare(
        `DELETE FROM user_accounts
         WHERE uid != 'official-vybeconnect01'
           AND (uid IN (${placeholders(safeUidPool)}) OR lower(handle) IN (${placeholders(safeHandles)}))
           AND (email = '' OR lower(email) LIKE '%@example.com' OR lower(email) LIKE '%@test.local' OR lower(email) LIKE '%@vybe.test')
           ${walletGuard}`
      )
      .run(...safeUidPool, ...safeHandles);

    db.exec('COMMIT');
    console.log(
      JSON.stringify(
        {
          applied: true,
          deleted: {
            demoMessages: Number(delMsgs.changes ?? 0),
            orphanedNotifications: Number(delNotifs.changes ?? 0),
            postComments: Number(delPostComments.changes ?? 0),
            demoPosts: Number(delPosts.changes ?? 0),
            friendships: Number(delFriendships.changes ?? 0),
            follows: Number(delFollows.changes ?? 0),
            userPresence: Number(delPresence.changes ?? 0),
            postLikes: Number(delLikes.changes ?? 0),
            postReposts: Number(delReposts.changes ?? 0),
            postSaves: Number(delSaves.changes ?? 0),
            postViews: Number(delViews.changes ?? 0),
            watchHistory: Number(delWatch.changes ?? 0),
            profileViews: Number(delProfileViews.changes ?? 0),
            recommendationEvents: Number(delRecEvents.changes ?? 0),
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
