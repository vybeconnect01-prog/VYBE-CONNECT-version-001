#!/usr/bin/env node
/**
 * Safe, reversible Firestore cleanup script for Vybe Connect seeded bot accounts.
 * Database: ai-studio-vybeconnect-0f1ebdcb-9084-441c-b173-e24a4d541e79
 *
 * Targets ONLY:
 *   - Legacy seeded bot handles (all 9 in src/utils/chatIntegrity.ts)
 *   - Legacy seeded bot IDs (all 18 in src/utils/chatIntegrity.ts)
 *   - Documents explicitly flagged with is_bot === true or isBot === true
 *   - Messages explicitly flagged with sender_type === 'bot' or tied to bot UIDs/handles
 *
 * Preserves ALL genuine users, wallets, transactions, creator earnings, media, and
 * the official @vybeconnect01 account.
 *
 * SAFE BY DEFAULT: Runs in READ-ONLY DRY-RUN mode unless --apply is explicitly passed.
 *
 * Prerequisites:
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
 *   (or authenticated gcloud / Railway environment with Firestore Admin IAM)
 *
 * Usage:
 *   npx tsx scripts/firestore_cleanup_bots.ts --backup=./firestore-bot-backup.json
 *   npx tsx scripts/firestore_cleanup_bots.ts --backup=./firestore-bot-backup.json --apply
 *   npx tsx scripts/firestore_cleanup_bots.ts --restore=./firestore-bot-backup.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  KNOWN_SEEDED_DUMMY_UIDS,
  KNOWN_SEEDED_HANDLES,
  KNOWN_SEEDED_THREAD_IDS,
  isPlaceholderTestEmail,
} from '../src/utils/chatIntegrity';

const DEFAULT_PROJECT_ID = 'gen-lang-client-0003053036';
const DEFAULT_DATABASE_ID = 'ai-studio-vybeconnect-0f1ebdcb-9084-441c-b173-e24a4d541e79';

const BOT_HANDLES = new Set<string>(KNOWN_SEEDED_HANDLES);

const BOT_UIDS = new Set<string>(KNOWN_SEEDED_DUMMY_UIDS);

const BOT_THREAD_IDS = new Set<string>(KNOWN_SEEDED_THREAD_IDS);

function getArgValue(prefix: string): string | null {
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() || null : null;
}

function normHandle(raw: unknown): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return '';
  return clean.startsWith('@') ? clean : `@${clean}`;
}

function initDb() {
  const projectId = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const databaseId = process.env.FIRESTORE_DATABASE_ID || DEFAULT_DATABASE_ID;
  const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
  return { db: getFirestore(app, databaseId), projectId, databaseId };
}

function reviveFirestoreValue(val: unknown): unknown {
  if (val && typeof val === 'object') {
    if (Array.isArray(val)) return val.map(reviveFirestoreValue);
    const rec = val as Record<string, unknown>;
    if (
      typeof rec._seconds === 'number' &&
      typeof rec._nanoseconds === 'number' &&
      Object.keys(rec).length === 2
    ) {
      return new Timestamp(rec._seconds, rec._nanoseconds);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      out[k] = reviveFirestoreValue(v);
    }
    return out;
  }
  return val;
}

async function restoreBackup(backupPath: string) {
  const { db, projectId, databaseId } = initDb();
  const payload = JSON.parse(fs.readFileSync(path.resolve(backupPath), 'utf8')) as {
    collections: Record<string, Array<{ path: string; data: Record<string, unknown> }>>;
  };
  let restored = 0;
  for (const docs of Object.values(payload.collections || {})) {
    for (const item of docs) {
      await db.doc(item.path).set(reviveFirestoreValue(item.data) as Record<string, unknown>, { merge: false });
      restored += 1;
    }
  }
  console.log(JSON.stringify({ mode: 'RESTORE', projectId, databaseId, restored }, null, 2));
}

async function main() {
  const apply = process.argv.includes('--apply');
  const backupPath = getArgValue('--backup=');
  const restorePath = getArgValue('--restore=');

  if (restorePath) {
    await restoreBackup(restorePath);
    return;
  }

  if (apply && !backupPath) {
    throw new Error('Refusing to run --apply without --backup=<path.json> so deletions stay reversible.');
  }

  const { db, projectId, databaseId } = initDb();

  const usersSnap = await db.collection('users').get();
  const matchedUsers: Array<{ path: string; id: string; data: Record<string, unknown> }> = [];
  const matchedBotUids = new Set<string>(BOT_UIDS);
  const protectedUids = new Set<string>(['official-vybeconnect01']);
  const protectedHandles = new Set<string>(['@vybeconnect01']);

  for (const doc of usersSnap.docs) {
    const data = doc.data();
    const uid = doc.id;
    const handle = normHandle(data.handle || data.username);
    const email = String(data.email || '').trim().toLowerCase();
    const isFlaggedBot = data.is_bot === true || data.isBot === true;
    const isLegacyPersona = BOT_UIDS.has(uid) || BOT_HANDLES.has(handle);
    const hasRealEmail = Boolean(email && !isPlaceholderTestEmail(email));

    if (uid === 'official-vybeconnect01') {
      protectedUids.add(uid);
      if (handle) protectedHandles.add(handle);
      continue;
    }

    const walletDoc = await db.collection('wallets').doc(uid).get();
    const wallet = walletDoc.data();
    const hasValue = Boolean(
      wallet && (Number(wallet.purchasedCoins || 0) > 0 || Number(wallet.earningsKes || 0) > 0 || Number(wallet.earningsUsd || 0) > 0)
    );

    // Protect any real-email or funded account even if its handle matches a legacy bot handle
    if (hasValue || (isLegacyPersona && hasRealEmail && !isFlaggedBot)) {
      protectedUids.add(uid);
      matchedBotUids.delete(uid);
      if (handle) protectedHandles.add(handle);
      continue;
    }

    if ((isLegacyPersona && !hasRealEmail) || isFlaggedBot) {
      matchedUsers.push({ path: doc.ref.path, id: uid, data });
      matchedBotUids.add(uid);
    }
  }

  for (const pUid of protectedUids) {
    matchedBotUids.delete(pUid);
  }
  const safeBotHandles = new Set(Array.from(BOT_HANDLES).filter((h) => !protectedHandles.has(h)));

  const messagesSnap = await db.collection('messages').get();
  const matchedMessages: Array<{ path: string; data: Record<string, unknown> }> = [];
  for (const doc of messagesSnap.docs) {
    const data = doc.data();
    const senderUid = String(data.senderUid || data.sender_uid || '');
    const recipientUid = String(data.recipientUid || data.recipient_uid || '');
    if (protectedUids.has(senderUid) && protectedUids.has(recipientUid)) continue;
    const senderHandle = normHandle(data.senderHandle || data.sender_handle);
    const recipientHandle = normHandle(data.recipientHandle || data.recipient_handle);
    const threadId = String(data.threadId || data.conversationId || '');
    if (
      data.sender_type === 'bot' ||
      BOT_THREAD_IDS.has(threadId) ||
      matchedBotUids.has(senderUid) ||
      matchedBotUids.has(recipientUid) ||
      safeBotHandles.has(senderHandle) ||
      safeBotHandles.has(recipientHandle)
    ) {
      matchedMessages.push({ path: doc.ref.path, data });
    }
  }

  const followsSnap = await db.collection('follows').get();
  const matchedFollows: Array<{ path: string; data: Record<string, unknown> }> = [];
  for (const doc of followsSnap.docs) {
    const data = doc.data();
    const followerUid = String(data.followerUid || data.follower_uid || '');
    const targetHandle = normHandle(data.targetHandle || data.target_handle);
    if (
      matchedBotUids.has(followerUid) ||
      (!protectedUids.has(followerUid) && safeBotHandles.has(targetHandle))
    ) {
      matchedFollows.push({ path: doc.ref.path, data });
    }
  }

  const matchesSnap = await db.collection('matches').get();
  const matchedMatches: Array<{ path: string; data: Record<string, unknown> }> = [];
  for (const doc of matchesSnap.docs) {
    const data = doc.data();
    const users = Array.isArray(data.users) ? data.users.map(String) : [];
    const ownerUid = String(data.uid || '');
    if (protectedUids.has(ownerUid)) continue;
    if (
      matchedBotUids.has(ownerUid) ||
      users.some((u) => matchedBotUids.has(u))
    ) {
      matchedMatches.push({ path: doc.ref.path, data });
    }
  }

  const presenceSnap = await db.collection('presence').get();
  const matchedPresence: Array<{ path: string; data: Record<string, unknown> }> = [];
  for (const doc of presenceSnap.docs) {
    if (matchedBotUids.has(doc.id)) {
      matchedPresence.push({ path: doc.ref.path, data: doc.data() });
    }
  }

  const videosSnap = await db.collection('videos').get();
  const matchedVideos: Array<{ path: string; data: Record<string, unknown> }> = [];
  for (const doc of videosSnap.docs) {
    const data = doc.data();
    const authorUid = String(data.authorUid || data.author_uid || '');
    if (protectedUids.has(authorUid)) continue;
    if (
      matchedBotUids.has(authorUid) ||
      safeBotHandles.has(normHandle(data.handle || data.authorHandle))
    ) {
      matchedVideos.push({ path: doc.ref.path, data });
    }
  }

  const statusesSnap = await db.collection('statuses').get();
  const matchedStatuses: Array<{ path: string; data: Record<string, unknown> }> = [];
  for (const doc of statusesSnap.docs) {
    const data = doc.data();
    const authorUid = String(data.authorUid || data.author_uid || '');
    if (protectedUids.has(authorUid)) continue;
    if (
      data.is_bot === true ||
      data.isBot === true ||
      matchedBotUids.has(authorUid) ||
      safeBotHandles.has(normHandle(data.authorHandle || data.author_handle))
    ) {
      matchedStatuses.push({ path: doc.ref.path, data });
    }
  }

  const backup = {
    exportedAt: new Date().toISOString(),
    projectId,
    databaseId,
    collections: {
      users: matchedUsers.map(({ path: p, data }) => ({ path: p, data })),
      messages: matchedMessages,
      follows: matchedFollows,
      matches: matchedMatches,
      presence: matchedPresence,
      videos: matchedVideos,
      statuses: matchedStatuses,
    },
  };

  if (backupPath) {
    fs.writeFileSync(path.resolve(backupPath), JSON.stringify(backup, null, 2), 'utf8');
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? 'APPLY' : 'DRY_RUN',
        projectId,
        databaseId,
        backupWritten: backupPath ? path.resolve(backupPath) : null,
        candidates: {
          users: matchedUsers.length,
          messages: matchedMessages.length,
          follows: matchedFollows.length,
          matches: matchedMatches.length,
          presence: matchedPresence.length,
          videos: matchedVideos.length,
          statuses: matchedStatuses.length,
        },
        sampleUsers: matchedUsers.slice(0, 10).map((u) => ({
          uid: u.id,
          handle: u.data.handle || u.data.username || '',
        })),
      },
      null,
      2
    )
  );

  if (!apply) {
    console.log('\nDry run complete — 0 Firestore documents modified. Review counts, export --backup, then pass --apply.');
    return;
  }

  const allPaths = [
    ...matchedMessages.map((d) => d.path),
    ...matchedFollows.map((d) => d.path),
    ...matchedMatches.map((d) => d.path),
    ...matchedPresence.map((d) => d.path),
    ...matchedVideos.map((d) => d.path),
    ...matchedStatuses.map((d) => d.path),
    ...matchedUsers.map((d) => d.path),
  ];

  for (let i = 0; i < allPaths.length; i += 400) {
    const batch = db.batch();
    for (const docPath of allPaths.slice(i, i + 400)) {
      batch.delete(db.doc(docPath));
    }
    await batch.commit();
  }

  console.log(JSON.stringify({ applied: true, deletedDocuments: allPaths.length }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
